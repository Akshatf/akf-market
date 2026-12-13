import cron from "node-cron";
import { nowIst, isMarketOpen, toYfSymbol, fetchQuotes } from "./market.js";
import { getDb } from "./db.js";
import { runAs } from "./context.js";
import { notify, notifyBatch, notifyIpoClosing, sendPushToAll, sendEmailToAll } from "./notifier.js";
import { renderDigest } from "./emailTemplate.js";
import { getIpos, refreshIpos } from "./ipo.js";
import { filterNotifiable } from "./ipoPrefs.js";
import { runSnapshot, catchUpSnapshot } from "./portfolio/history.js";
import { syncPortfolioSymbols } from "./portfolio/quotes.js";

function minutesSinceOpen(now) {
  const open = new Date(now);
  open.setHours(9, 15, 0, 0);
  return Math.floor((now - open) / 60000);
}

// Tasks are tracked so shutdown can stop them; a cron firing mid-drain would open
// database work against a client that is already closing.
const tasks = [];

function register(task) {
  tasks.push(task);
  return task;
}

export function stopJobs() {
  for (const task of tasks) {
    try {
      task.stop();
    } catch {
      /* a task that never started has nothing to stop */
    }
  }
  tasks.length = 0;
}

// Every user who could receive an alert: anyone with a device/email subscription,
// an alert, or an IPO preference. Read as the system so it sees all users.
async function alertOwners() {
  const db = getDb();
  const lists = await Promise.all(
    ["subscriptions", "periodic_items", "threshold_items", "ipo_prefs"].map((c) => db.collection(c).find({}).toArray())
  );
  return [...new Set(lists.flat().map((d) => d.owner_id).filter(Boolean))];
}

// Runs an alert job once per user, inside that user's context: it then reads only
// their alerts, dedupes against only their fired_slots, and the notifier sends only
// to their own subscriptions. One user's failure does not stop the others.
function perOwner(name, job) {
  return async (...args) => {
    for (const owner of await alertOwners()) {
      try {
        await runAs(owner, () => job(...args));
      } catch (err) {
        console.error(`${name} error for ${owner}`, err);
      }
    }
  };
}

const runPeriodic = perOwner("checkPeriodic", () => checkPeriodic());
const runPriceTargets = perOwner("checkPriceTargets", () => checkPriceTargets());
const runThresholds = perOwner("checkThresholds", () => checkThresholds());
const runDigest = perOwner("sendDigest", (label) => sendDigest(label));
const runIpoClosing = perOwner("checkIpoClosing", (label) => checkIpoClosing(label));

export function scheduleJobs() {
  register(cron.schedule("5 * * * * *", () => {
    runPeriodic().catch((err) => console.error("checkPeriodic error", err));
  }));
  register(cron.schedule("20 * * * * *", () => {
    runPriceTargets().catch((err) => console.error("checkPriceTargets error", err));
  }));
  register(cron.schedule("35 * * * * *", () => {
    runThresholds().catch((err) => console.error("checkThresholds error", err));
  }));

  // Daily portfolio value snapshot at 15:45 IST - 15 minutes after the 15:30 close,
  // so the closing prices have settled into the sweep cache.
  register(cron.schedule(
    "45 15 * * 1-5",
    () => {
      runSnapshot().catch((err) => console.error("runSnapshot error", err));
    },
    { timezone: "Asia/Kolkata" }
  ));

  // The free host sleeps when idle, so the 15:45 slot is genuinely missed on quiet
  // days. Retry hourly until today's snapshot exists; catchUpSnapshot is a no-op
  // once it does.
  register(cron.schedule(
    "20 16-21 * * 1-5",
    () => {
      catchUpSnapshot().catch((err) => console.error("catchUpSnapshot error", err));
    },
    { timezone: "Asia/Kolkata" }
  ));

  // Portfolio symbols outside the master lists have to be registered into the sweep
  // after a restart, or they stay unpriced until the next write.
  syncPortfolioSymbols().catch((err) => console.error("syncPortfolioSymbols error", err));

  // fired_slots is append-only during normal operation: every periodic fire and IPO
  // reminder adds a row and nothing ever removed one. checkPeriodic reads the whole
  // collection once per item per minute, so unbounded growth is a steady slowdown.
  // Dedupe keys are same-day, so a 7-day window is far wider than anything needs.
  register(cron.schedule(
    "0 3 * * *",
    () => {
      pruneFiredSlots().catch((err) => console.error("pruneFiredSlots error", err));
    },
    { timezone: "Asia/Kolkata" }
  ));

  // One consolidated email of every watched symbol, three times a market day.
  for (const [cronExpr, label] of [["30 9 * * 1-5", "9:30 AM"], ["30 12 * * 1-5", "12:30 PM"], ["0 15 * * 1-5", "3:00 PM"]]) {
    register(cron.schedule(
      cronExpr,
      () => {
        runDigest(label).catch((err) => console.error("sendDigest error", err));
      },
      { timezone: "Asia/Kolkata" }
    ));
  }

  // IPO closing-day reminders at 12:00 and 16:00 IST. Pinned to Asia/Kolkata so
  // the slots hold regardless of the host's timezone. 16:00 is after the 15:30
  // equity close on purpose - IPO application windows run later than the market.
  for (const [hour, label] of [[12, "12:00 PM"], [16, "4:00 PM"]]) {
    register(cron.schedule(
      `0 ${hour} * * *`,
      () => {
        runIpoClosing(label).catch((err) => console.error("checkIpoClosing error", err));
      },
      { timezone: "Asia/Kolkata" }
    ));
  }
}

const FIRED_SLOT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function pruneFiredSlots() {
  const cutoff = Date.now() - FIRED_SLOT_TTL_MS;
  const res = await getDb().collection("fired_slots").deleteMany({ fired_at: { $lt: cutoff } });
  if (res.deletedCount) console.log(`[maintenance] pruned ${res.deletedCount} fired_slots`);
}

// Fires on the close date only. Issues the user has opted out of are dropped by
// filterNotifiable, which also applies the SME-default-off rule.
async function checkIpoClosing(slotLabel) {
  const now = nowIst();
  const todayKey = now.toISOString().slice(0, 10);

  const { live } = getIpos();
  const closingToday = (live || []).filter((i) => i.close_date === todayKey);
  if (!closingToday.length) return;

  const wanted = await filterNotifiable(closingToday);
  if (!wanted.length) {
    console.log(`[ipo] ${closingToday.length} closing today, all opted out`);
    return;
  }

  const slotKey = `ipo:${todayKey}:${slotLabel}`;
  const already = await getDb().collection("fired_slots").findOne({ slot_key: slotKey });
  if (already) return;
  await getDb().collection("fired_slots").insertOne({ slot_key: slotKey, fired_at: Date.now() });

  // The cached feed can be up to 30 minutes old; pull it fresh so the message
  // carries the subscription figure as of this slot, not the last refresh.
  try {
    await refreshIpos();
  } catch (err) {
    console.warn("[ipo] pre-reminder refresh failed, using cached data:", err.message || err);
  }
  const fresh = (getIpos().live || []).filter((i) => i.close_date === todayKey);
  const freshWanted = await filterNotifiable(fresh);
  await notifyIpoClosing(freshWanted.length ? freshWanted : wanted, slotLabel, todayKey);
}

async function checkPeriodic() {
  const now = nowIst();
  if (!isMarketOpen(now)) return;

  const items = await getDb().collection("periodic_items").find({}).toArray();
  if (!items.length) return;

  const minutesElapsed = minutesSinceOpen(now);
  if (minutesElapsed < 0) return;

  const byInterval = new Map();
  for (const item of items) {
    const interval = item.interval_minutes;
    if (minutesElapsed % interval !== 0) continue;
    const slotKey = `periodic:${item.symbol}:${interval}:${now.toISOString().slice(0, 10)}:${minutesElapsed}`;
    const fired = await getDb().collection("fired_slots").findOne({ slot_key: slotKey });
    if (fired) continue;
    if (!byInterval.has(interval)) byInterval.set(interval, []);
    byInterval.get(interval).push({ symbol: item.symbol, slotKey });
  }

  for (const [interval, entries] of byInterval.entries()) {
    const symbols = entries.map((entry) => toYfSymbol(entry.symbol));
    const quotes = await fetchQuotes(symbols);
    const updates = [];

    for (const [index, entry] of entries.entries()) {
      // Isolated per symbol: one malformed quote (e.g. a missing prev_close) must
      // not throw out of the loop and silently skip every symbol queued after it
      // in this interval group, nor leave their fired_slots unwritten.
      try {
        const q = quotes[symbols[index]];
        if (!q) {
          console.warn(`[checkPeriodic] no quote for ${entry.symbol}, skipping this slot`);
          continue;
        }
        // Against the previous close, not the session open. NSE reports `open`
        // as the last traded price for many symbols, which made "from open"
        // read +0.00% on every alert; prev_close is always a real prior figure.
        const pct = q.pct_change ?? q.pct_from_open;
        const dir = pct == null ? "flat" : pct > 0 ? "up" : pct < 0 ? "down" : "flat";
        const rupees =
          pct != null && q.prev_close != null ? q.price - q.prev_close : null;

        // Title carries the symbol and price; the body leads with the signed move
        // so the number is the first thing read. The arrow duplicates the icon
        // colour for anyone who cannot distinguish red from green.
        const arrow = dir === "up" ? "▲" : dir === "down" ? "▼" : "•";
        const body =
          pct == null
            ? "Change unavailable"
            : `${arrow} ${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%` +
              (rupees != null ? `  (${rupees >= 0 ? "+" : "−"}₹${Math.abs(rupees).toFixed(2)})` : "") +
              `  ·  prev ${q.prev_close != null ? `₹${q.prev_close.toFixed(2)}` : "unavailable"}`;

        // The coloured dot lives in the TITLE text, which macOS renders verbatim.
        // Icon/badge images are unreliable there: Chrome on macOS shows the app
        // logo in the small slot and treats `badge` as a monochrome mask, so an
        // image alone gave every alert the same green square.
        const dot = dir === "up" ? "🟢" : dir === "down" ? "🔴" : "⚪";

        updates.push({
          title: `${dot} ${entry.symbol}   ₹${q.price.toFixed(2)}`,
          body,
          tag: `periodic:${entry.symbol}`,
          dir,
        });
        await getDb().collection("fired_slots").insertOne({ slot_key: entry.slotKey, fired_at: Date.now() });
      } catch (err) {
        console.error(`[checkPeriodic] failed for ${entry.symbol}:`, err.message || err);
      }
    }

    if (updates.length) {
      // Push only: emails are consolidated into the 9:30 / 12:30 / 3:00 digest.
      await notifyBatch(`Market update (${interval} min)`, updates, { email: false });
    }
  }
}

async function checkThresholds() {
  const now = nowIst();
  if (!isMarketOpen(now)) return;

  const items = await getDb().collection("threshold_items").find({}).toArray();
  if (!items.length) return;

  const todayKey = now.toISOString().slice(0, 10);
  const symbols = items.map((item) => toYfSymbol(item.symbol));
  const quotes = await fetchQuotes(symbols);

  for (let idx = 0; idx < items.length; idx++) {
    // Isolated per symbol: one bad quote or a failed write must not throw out of
    // the loop and leave every item after it in the list unchecked this tick.
    try {
      const item = items[idx];
      const q = quotes[symbols[idx]];
      if (!q) {
        console.warn(`[checkThresholds] no quote for ${item.symbol}, skipping this tick`);
        continue;
      }

      let dayOpen = item.day_open;
      if (item.day_key !== todayKey || dayOpen == null) {
        dayOpen = q.open || q.price;
        await getDb().collection("threshold_items").updateOne(
          { _id: item._id },
          { $set: { day_open: dayOpen, day_key: todayKey, last_state: item.last_state || "normal" } }
        );
      }
      if (!dayOpen) continue;

      const pctChange = ((q.price - dayOpen) / dayOpen) * 100;
      const breached = Math.abs(pctChange) >= item.threshold_percent;
      const wasBreached = item.last_state === "breached";

      if (breached && !wasBreached) {
        const direction = pctChange > 0 ? "up" : "down";
        await notify(
          `${pctChange > 0 ? "🟢" : "🔴"} ${item.symbol} moved ${direction} ${Math.abs(pctChange).toFixed(2)}%`,
          `${item.symbol} is now ₹${q.price.toFixed(2)}, ${pctChange >= 0 ? "+" : ""}${pctChange.toFixed(2)}% from today's open of ₹${dayOpen.toFixed(2)} (threshold: ${item.threshold_percent}%).`
        );
        await getDb().collection("threshold_items").updateOne(
          { _id: item._id },
          { $set: { last_state: "breached" } }
        );
      } else if (!breached && wasBreached) {
        await getDb().collection("threshold_items").updateOne(
          { _id: item._id },
          { $set: { last_state: "normal" } }
        );
      }
    } catch (err) {
      console.error(`[checkThresholds] failed for ${items[idx]?.symbol}:`, err.message || err);
    }
  }
}

// Fires once when a periodic item's price crosses its target. The hit is stored on
// the item (target_hit_at) so it is not repeated; editing the target re-arms it.
async function checkPriceTargets() {
  const now = nowIst();
  if (!isMarketOpen(now)) return;

  const items = (await getDb().collection("periodic_items").find({}).toArray()).filter(
    (i) => i.target_price != null && i.target_direction && !i.target_hit_at
  );
  if (!items.length) return;

  const symbols = items.map((i) => toYfSymbol(i.symbol));
  const quotes = await fetchQuotes(symbols);

  for (const [idx, item] of items.entries()) {
    try {
      const q = quotes[symbols[idx]];
      if (!q || q.price == null) continue;
      const hit = item.target_direction === "above" ? q.price >= item.target_price : q.price <= item.target_price;
      if (!hit) continue;

      await getDb().collection("periodic_items").updateOne(
        { _id: item._id },
        { $set: { target_hit_at: Date.now(), target_hit_price: q.price } }
      );
      const pct = q.pct_change;
      await sendPushToAll(
        `🎯 ${item.symbol} ${item.target_direction === "above" ? "above" : "below"} ₹${item.target_price}`,
        `Now ₹${q.price.toFixed(2)}${pct != null ? `  (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}% today)` : ""}`,
        { tag: `target:${item.symbol}`, trend: item.target_direction === "above" ? "up" : "down" }
      );
    } catch (err) {
      console.error(`[checkPriceTargets] failed for ${item.symbol}:`, err.message || err);
    }
  }
}

async function sendDigest(slotLabel) {
  const now = nowIst();
  if (!isMarketOpen(now)) return;

  const todayKey = now.toISOString().slice(0, 10);
  const slotKey = `digest:${todayKey}:${slotLabel}`;
  if (await getDb().collection("fired_slots").findOne({ slot_key: slotKey })) return;
  await getDb().collection("fired_slots").insertOne({ slot_key: slotKey, fired_at: Date.now() });

  const periodic = await getDb().collection("periodic_items").find({}).toArray();
  const threshold = await getDb().collection("threshold_items").find({}).toArray();
  const symbols = [...new Set([...periodic, ...threshold].map((i) => i.symbol))];
  if (!symbols.length) return;

  const yf = symbols.map(toYfSymbol);
  const quotes = await fetchQuotes(yf);
  const rows = symbols
    .map((symbol, i) => {
      const q = quotes[yf[i]];
      return q ? { symbol, price: q.price, pct: q.pct_change ?? q.pct_from_open ?? null } : null;
    })
    .filter(Boolean)
    .sort((a, b) => Math.abs(b.pct ?? 0) - Math.abs(a.pct ?? 0));
  if (!rows.length) return;

  // nowIst() is a UTC-shifted Date, so shift the stored epoch the same way to compare dates.
  const targetsHit = periodic
    .filter((i) => i.target_hit_at && new Date(i.target_hit_at + 5.5 * 36e5).toISOString().slice(0, 10) === todayKey)
    .map((i) => ({ symbol: i.symbol, dir: i.target_direction, target: i.target_price, price: i.target_hit_price }));

  const { subject, html, text } = renderDigest({
    slotLabel,
    dateLabel: now.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }),
    rows,
    targetsHit,
  });
  await sendEmailToAll(subject, text, html);
}
