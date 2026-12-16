import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { getDb } from "./db.js";
import { fetchIndexHistory, toYfSymbol, symbolNotFound, isMarketOpen, msUntilMarketOpen, allMarketStatuses, HEADER_INDEX_KEYS } from "./market.js";
import { notify } from "./notifier.js";
import { getMasterQuotes, getIndices, getQuotesFor } from "./quoteCache.js";
import { getIpos } from "./ipo.js";
import { allPrefs, setPref, defaultFor } from "./ipoPrefs.js";
import { listCustom, addCustom, updateCustom, removeSymbol, allSectors, mergedLists } from "./customSymbols.js";
import { refreshEntries } from "./quoteCache.js";
import { wrapAsync } from "./asyncRoute.js";
import { currentOwner, asSystem } from "./context.js";
import { portfolioRouter } from "./portfolio/routes.js";
import { profitRouter } from "./profits/routes.js";
import { searchSymbols } from "./portfolio/search.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const router = express.Router();

// Portfolio endpoints carry their own passcode gate; everything else stays public.
router.use(portfolioRouter);
router.use(profitRouter);

router.get("/vapid-public-key", (req, res) => {
  // Same dual meaning as in notifier.js: a path locally, the key itself on Render
  // where there is no key file to read.
  const value = process.env.VAPID_PUBLIC_KEY_B64URL_PATH || "vapid_public_key.txt";
  const keyPath = path.resolve(__dirname, "..", value);
  const key = fs.existsSync(keyPath) ? fs.readFileSync(keyPath, "utf-8").trim() : value.trim();
  if (!key || key.endsWith(".txt")) {
    return res.status(500).json({ error: "VAPID public key not configured" });
  }
  res.json({ key });
});

router.post("/subscribe", wrapAsync(async (req, res) => {
  const payload = req.body;
  if (!payload || !payload.endpoint || !payload.keys) {
    return res.status(400).json({ error: "Invalid subscription payload" });
  }

  const subscription = {
    subscription: {
      endpoint: payload.endpoint,
      keys: payload.keys,
    },
    email: payload.email || null,
  };

  // A device belongs to whoever subscribed it last: if another account had this
  // browser subscribed, drop that, or this device would get both users' alerts.
  const me = currentOwner();
  await asSystem(() =>
    getDb().collection("subscriptions").deleteMany({ "subscription.endpoint": payload.endpoint, owner_id: { $ne: me } })
  );

  await getDb().collection("subscriptions").updateOne(
    { "subscription.endpoint": payload.endpoint },
    { $set: subscription },
    { upsert: true }
  );

  res.json({ status: "ok" });
}));

router.get("/periodic", wrapAsync(async (req, res) => {
  const items = await getDb().collection("periodic_items").find({}).toArray();
  res.json(items.map((item) => {
    const { _id, ...rest } = item;
    return { id: _id.toString(), ...rest };
  }));
}));

// Optional price target on a periodic item: notify once when the price crosses it.
// Returns { ok, fields } where fields is the $set fragment; null clears the target.
function parseTarget(body) {
  const has = body && ("target_price" in body || "target_direction" in body);
  if (!has) return { ok: true, fields: {} };
  const price = body.target_price;
  if (price === null || price === "" || price === undefined) {
    return { ok: true, fields: { target_price: null, target_direction: null, target_hit_at: null } };
  }
  const n = Number(price);
  const dir = String(body.target_direction || "").toLowerCase();
  if (!Number.isFinite(n) || n <= 0) return { ok: false, detail: "target_price must be a positive number" };
  if (dir !== "above" && dir !== "below") return { ok: false, detail: "target_direction must be 'above' or 'below'" };
  return { ok: true, fields: { target_price: n, target_direction: dir, target_hit_at: null } };
}

router.post("/periodic", wrapAsync(async (req, res) => {
  const { symbol, interval_minutes, skip_validation } = req.body;
  if (!symbol || !interval_minutes) {
    return res.status(400).json({ detail: "Missing symbol or interval_minutes" });
  }
  const target = parseTarget(req.body);
  if (!target.ok) return res.status(400).json({ detail: target.detail });

  // IPO symbols have no quote until they list, so callers adding one opt out of
  // the equity lookup rather than being rejected (or waiting out its retries).
  if (!skip_validation && (await symbolNotFound(toYfSymbol(symbol)))) {
    return res.status(400).json({ detail: `Couldn't find '${symbol}' on NSE/BSE.` });
  }

  await getDb().collection("periodic_items").updateOne(
    { symbol: symbol.toUpperCase(), interval_minutes },
    { $set: { symbol: symbol.toUpperCase(), interval_minutes, ...target.fields } },
    { upsert: true }
  );
  res.json({ status: "ok" });
}));

router.patch("/periodic/:id", wrapAsync(async (req, res) => {
  const fields = {};
  if (req.body && "interval_minutes" in req.body) {
    const interval_minutes = Number(req.body.interval_minutes);
    if (!interval_minutes || interval_minutes < 1) {
      return res.status(400).json({ detail: "interval_minutes must be a positive number" });
    }
    fields.interval_minutes = interval_minutes;
  }
  const target = parseTarget(req.body);
  if (!target.ok) return res.status(400).json({ detail: target.detail });
  Object.assign(fields, target.fields);
  if (!Object.keys(fields).length) return res.status(400).json({ detail: "Nothing to update" });

  const r = await getDb().collection("periodic_items").updateOne({ _id: req.params.id }, { $set: fields });
  if (!r.matchedCount) return res.status(404).json({ detail: "Alert not found" });
  res.json({ status: "ok" });
}));

router.delete("/periodic/:id", wrapAsync(async (req, res) => {
  const r = await getDb().collection("periodic_items").deleteOne({ _id: req.params.id });
  if (!r.deletedCount) return res.status(404).json({ detail: "Alert not found" });
  res.json({ status: "ok" });
}));

router.get("/threshold", wrapAsync(async (req, res) => {
  const items = await getDb().collection("threshold_items").find({}).toArray();
  res.json(items.map((item) => {
    const { _id, ...rest } = item;
    return { id: _id.toString(), ...rest };
  }));
}));

router.post("/threshold", wrapAsync(async (req, res) => {
  const { symbol, threshold_percent, skip_validation } = req.body;
  if (!symbol || threshold_percent == null) {
    return res.status(400).json({ detail: "Missing symbol or threshold_percent" });
  }

  if (!skip_validation && (await symbolNotFound(toYfSymbol(symbol)))) {
    return res.status(400).json({ detail: `Couldn't find '${symbol}' on NSE/BSE.` });
  }

  await getDb().collection("threshold_items").updateOne(
    { symbol: symbol.toUpperCase() },
    { $set: { symbol: symbol.toUpperCase(), threshold_percent, day_open: null, day_key: null, last_state: "normal" } },
    { upsert: true }
  );
  res.json({ status: "ok" });
}));

router.patch("/threshold/:id", wrapAsync(async (req, res) => {
  const threshold_percent = Number(req.body?.threshold_percent);
  if (!threshold_percent || threshold_percent <= 0) {
    return res.status(400).json({ detail: "threshold_percent must be a positive number" });
  }
  const r = await getDb().collection("threshold_items").updateOne(
    { _id: req.params.id },
    { $set: { threshold_percent } }
  );
  if (!r.matchedCount) return res.status(404).json({ detail: "Alert not found" });
  res.json({ status: "ok" });
}));

router.delete("/threshold/:id", wrapAsync(async (req, res) => {
  const r = await getDb().collection("threshold_items").deleteOne({ _id: req.params.id });
  if (!r.deletedCount) return res.status(404).json({ detail: "Alert not found" });
  res.json({ status: "ok" });
}));

// The caller's own watchlist: base lists minus what they removed, plus what they added.
// Signed out (landing page) that is just the base lists.
router.get("/quotes/master", wrapAsync(async (req, res) => {
  res.json(getMasterQuotes(await mergedLists()));
}));

router.get("/indices", (req, res) => {
  const { as_of, indices } = getIndices();
  res.json({
    as_of,
    indices,
    header_keys: HEADER_INDEX_KEYS,
    market_open: isMarketOpen(),
    ms_until_open: msUntilMarketOpen(),
  });
});

router.get("/index-history", wrapAsync(async (req, res) => {
  const data = await fetchIndexHistory(String(req.query.key || "NIFTY").toUpperCase(), String(req.query.range || "1m"));
  if (!data) return res.status(400).json({ detail: "Unknown index or range" });
  res.json(data);
}));

// Each issue carries notify_effective so the UI can render the toggle without
// re-deriving the mainboard/SME default rule client-side.
router.get("/ipos", wrapAsync(async (req, res) => {
  const cache = getIpos();
  const prefs = await allPrefs();
  const decorate = (list) =>
    (list || []).map((i) => {
      const explicit = prefs[String(i.symbol || "").toUpperCase()];
      return {
        ...i,
        notify_pref: explicit === undefined ? null : explicit,
        notify_effective: explicit === undefined ? defaultFor(i.is_sme) : explicit,
      };
    });

  // Listed issues are trading now, so attach a live quote: current price, previous
  // close, and the day / 52-week ranges. Fetched on demand (see getQuotesFor) rather
  // than swept, since most of the 120 are never scrolled to.
  // Trimmed to the most recent 10 mainboard + 5 SME. The full 120 is mostly stale
  // history, and capping it also bounds how many on-demand quotes we fetch.
  const allListed = cache.listed || [];
  const byDate = (a, b) => String(b.listing_date || "").localeCompare(String(a.listing_date || ""));
  const listed = [
    ...allListed.filter((i) => !i.is_sme).sort(byDate).slice(0, 10),
    ...allListed.filter((i) => i.is_sme).sort(byDate).slice(0, 5),
  ].sort(byDate);

  const quoteMap = await getQuotesFor(listed.map((i) => i.symbol).filter(Boolean));
  // For a listed issue NSE collapses price_band to the final issue price, so it is
  // the cost basis for "how has this done since listing". Ranges ("Rs.400 to Rs.425")
  // and the "######" debt placeholder yield no basis, hence the digits-only test.
  const issuePrice = (band) => {
    const s = String(band || "").trim();
    if (!s || !/^[\d.,]+$/.test(s)) return null;
    const n = Number(s.replace(/,/g, ""));
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const withQuotes = listed.map((i) => {
    const q = quoteMap[i.symbol];
    if (!q) return i;
    const basis = issuePrice(i.price_band);
    const price = q.price ?? null;
    return {
      ...i,
      price,
      prev_close: q.prev_close ?? null,
      pct_change: q.pct_change ?? null,
      day_low: q.day_low ?? null,
      day_high: q.day_high ?? null,
      week_low: q.week_low ?? null,
      week_high: q.week_high ?? null,
      issue_price: basis,
      pct_since_ipo:
        basis != null && price != null ? Number((((price - basis) / basis) * 100).toFixed(2)) : null,
    };
  });

  res.json({
    ...cache,
    live: decorate(cache.live),
    upcoming: decorate(cache.upcoming),
    closed: decorate(cache.closed),
    listed: withQuotes,
  });
}));

router.post("/ipo-notify", wrapAsync(async (req, res) => {
  const { symbol, notify: want } = req.body || {};
  if (!symbol || typeof want !== "boolean") {
    return res.status(400).json({ detail: "symbol and boolean notify required" });
  }
  try {
    res.json(await setPref(symbol, want));
  } catch (err) {
    res.status(400).json({ detail: err.message });
  }
}));

// Sector list for the "add symbol" picker: every sector in use, base or custom.
router.get("/sectors", wrapAsync(async (req, res) => {
  res.json({ sectors: await allSectors(), custom: await listCustom() });
}));

router.post("/symbols", wrapAsync(async (req, res) => {
  const { symbol, sector, list } = req.body || {};
  if (!symbol || !sector) {
    return res.status(400).json({ detail: "symbol and sector are required" });
  }
  try {
    // Reject symbols with no quote before persisting, so a typo cannot pollute the
    // sweep with a permanently-empty row. skip_validation exists for pre-listing IPOs.
    if (!req.body.skip_validation && (await symbolNotFound(toYfSymbol(symbol)))) {
      return res.status(400).json({ detail: `Couldn't find '${symbol}' on NSE/BSE.` });
    }
    const added = await addCustom({ symbol, sector, list });
    // Rebuild the sweep list so the new symbol gets quotes without a restart.
    await refreshEntries();
    res.json(added);
  } catch (err) {
    res.status(400).json({ detail: err.message });
  }
}));

router.patch("/symbols/:symbol", wrapAsync(async (req, res) => {
  try {
    const updated = await updateCustom(req.params.symbol, req.body || {});
    await refreshEntries();
    res.json(updated);
  } catch (err) {
    res.status(400).json({ detail: err.message });
  }
}));

router.delete("/symbols/:symbol", wrapAsync(async (req, res) => {
  try {
    const removed = await removeSymbol(req.params.symbol);
    await refreshEntries();
    res.json(removed);
  } catch (err) {
    res.status(400).json({ detail: err.message });
  }
}));

// Portfolio-agnostic symbol autocomplete, for pickers (like the alerts add-forms)
// that are not scoped to one portfolio's holdings.
router.get("/symbols/search", wrapAsync(async (req, res) => {
  const [periodic, threshold] = await Promise.all([
    getDb().collection("periodic_items").find({}).toArray(),
    getDb().collection("threshold_items").find({}).toArray(),
  ]);
  const already = [...periodic, ...threshold].map((i) => i.symbol);
  res.json({ results: await searchSymbols(req.query.q, { heldFirst: already }) });
}));

router.get("/markets", (req, res) => {
  res.json({ markets: allMarketStatuses() });
});

// Sends a test push/email to the signed-in user's own devices only: the notifier
// reads subscriptions through the request's user context.
router.post("/test-notification", wrapAsync(async (req, res) => {
  const title = req.body?.title || "Test notification";
  const body = req.body?.body || `This is a test alert sent at ${new Date().toISOString()}.`;
  await notify(title, body);
  res.json({ status: "ok" });
}));
