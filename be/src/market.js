// RECONSTRUCTED: the first ~150 lines, the middle section and the tail of this file were
// lost; the bodies of fetchQuotes, fetchQuoteFromNse, fetchQuoteWithRetry (start) and
// the batch retry loop are the recovered originals. Everything else is rebuilt.
import YahooFinance from "yahoo-finance2";
import { NseIndia } from "stock-nse-india";

const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey", "ripHistorical"] });
const nseIndia = new NseIndia();

// ---- Market clocks -----------------------------------------------------------

const MARKETS = {
  NSE: { label: "NSE / BSE", tz: "Asia/Kolkata", open: "09:15", close: "15:30" },
  US: { label: "US (NYSE / Nasdaq)", tz: "America/New_York", open: "09:30", close: "16:00" },
  UK: { label: "London (LSE)", tz: "Europe/London", open: "08:00", close: "16:30" },
  JP: { label: "Tokyo (TSE)", tz: "Asia/Tokyo", open: "09:00", close: "15:00" },
  HK: { label: "Hong Kong (HKEX)", tz: "Asia/Hong_Kong", open: "09:30", close: "16:00" },
};

// Wall-clock time in a zone, as a Date whose *local* fields read that wall time.
function wallClock(tz, at = new Date()) {
  return new Date(at.toLocaleString("en-US", { timeZone: tz }));
}

export function nowIst() {
  return wallClock("Asia/Kolkata");
}

function atTime(day, hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d;
}

const isWeekday = (d) => d.getDay() >= 1 && d.getDay() <= 5;

function sessionOpen(cfg, now) {
  return isWeekday(now) && now >= atTime(now, cfg.open) && now < atTime(now, cfg.close);
}

export function isMarketOpen(now = nowIst()) {
  return sessionOpen(MARKETS.NSE, now);
}

function nextOpenOf(cfg, now) {
  for (let i = 0; i < 9; i++) {
    const day = new Date(now);
    day.setDate(day.getDate() + i);
    const open = atTime(day, cfg.open);
    if (isWeekday(day) && open > now) return open;
  }
  return now;
}

function lastCloseOf(cfg, now) {
  for (let i = 0; i < 9; i++) {
    const day = new Date(now);
    day.setDate(day.getDate() - i);
    const close = atTime(day, cfg.close);
    if (isWeekday(day) && close <= now) return close;
  }
  return now;
}

export function msUntilMarketOpen(now = nowIst()) {
  return sessionOpen(MARKETS.NSE, now) ? 0 : Math.max(0, nextOpenOf(MARKETS.NSE, now) - now);
}

function marketStatus(key) {
  const cfg = MARKETS[key];
  const now = wallClock(cfg.tz);
  const isOpen = sessionOpen(cfg, now);
  const nextOpen = nextOpenOf(cfg, now);
  const lastClose = lastCloseOf(cfg, now);
  // The Date objects above carry the market's wall-clock time in their local fields, so
  // ISO/UTC would shift them. Emit plain local-time strings instead.
  const stamp = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ` +
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

  return {
    key,
    label: cfg.label,
    timezone: cfg.tz,
    is_open: isOpen,
    local_time: stamp(now),
    opens_at: cfg.open,
    closes_at: cfg.close,
    ms_until_open: isOpen ? 0 : Math.max(0, nextOpen - now),
    next_open: stamp(nextOpen),
    last_close: stamp(lastClose),
  };
}

export function allMarketStatuses() {
  return Object.keys(MARKETS).map(marketStatus);
}

// ---- Index tickers (header bar + Global page) ---------------------------------

export const INDEX_DEFS = [
  { key: "NIFTY", label: "NIFTY 50", symbol: "^NSEI" },
  { key: "SENSEX", label: "SENSEX", symbol: "^BSESN" },
  { key: "BANKNIFTY", label: "BANK NIFTY", symbol: "^NSEBANK" },
  { key: "SP500", label: "S&P 500", symbol: "^GSPC" },
  { key: "NASDAQ", label: "NASDAQ", symbol: "^IXIC" },
  { key: "DOW", label: "DOW JONES", symbol: "^DJI" },
  { key: "FTSE", label: "FTSE 100", symbol: "^FTSE" },
  { key: "NIKKEI", label: "NIKKEI 225", symbol: "^N225" },
  { key: "HSI", label: "HANG SENG", symbol: "^HSI" },
  { key: "GOLD", label: "GOLD", symbol: "GC=F" },
  { key: "CRUDE", label: "CRUDE OIL", symbol: "CL=F" },
  { key: "USDINR", label: "USD/INR", symbol: "INR=X" },
];

export const HEADER_INDEX_KEYS = ["NIFTY", "SENSEX", "BANKNIFTY", "SP500", "NASDAQ", "GOLD", "USDINR"];

export function toYfSymbol(symbol) {
  const normalized = symbol.trim().toUpperCase();
  return normalized.includes(".") || normalized.startsWith("^") || normalized.includes("=")
    ? normalized
    : `${normalized}.NS`;
}

function bareSymbol(yfSymbol) {
  return yfSymbol.replace(/\.(NS|BSE)$/i, "");
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function pctChange(price, base) {
  if (price == null || base == null || base === 0) return null;
  return Number((((price - base) / base) * 100).toFixed(2));
}

// NSE's own unofficial API - authoritative for NSE symbols, no suffix needed.
// Bypassed for anything with a non-NSE suffix (.BO is Yahoo's BSE suffix) since
// NSE only knows its own listings.
// Returns null on any failure (bad symbol, session/WAF block, network error) - caller falls back to Yahoo.
async function fetchQuoteFromNse(yfSymbol) {
  if (/\.(BO|BSE)$/i.test(yfSymbol)) return null;
  if (!/\.NS$/i.test(yfSymbol)) return null; // indices / futures / FX are Yahoo-only
  try {
    const data = await nseIndia.getEquityDetails(bareSymbol(yfSymbol));
    const info = data?.priceInfo;
    if (!info || info.lastPrice == null) return null;

    const week = info.weekHighLow || {};
    const day = info.intraDayHighLow || {};
    // When NSE's direct quote endpoint is WAF-blocked, the package falls back to a
    // pre-open snapshot whose mapper copies the 52-week range into intraDayHighLow.
    // Identical ranges mean we have no real intraday data - report null rather than the 52w range.
    const dayIsReal = day.min != null && day.max != null && !(day.min === week.min && day.max === week.max);

    return {
      price: info.lastPrice,
      open: info.open,
      prevClose: info.previousClose,
      dayLow: dayIsReal ? day.min : null,
      dayHigh: dayIsReal ? day.max : null,
      weekLow: week.min ?? null,
      weekHigh: week.max ?? null,
    };
  } catch (error) {
    nseErrors.set(String(error?.message || error).slice(0, 120), (nseErrors.get(String(error?.message || error).slice(0, 120)) || 0) + 1);
    return null;
  }
}

// Reasons NSE lookups failed since the last fetchQuotes summary (message -> count).
const nseErrors = new Map();

async function fetchQuoteWithRetry(sym, retries = 3, baseDelayMs = 3000) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await yahooFinance.quote(sym);
    } catch (error) {
      const isRateLimited = /Too Many Requests/i.test(error.message || "");
      if (!isRateLimited || attempt >= retries) throw error;
      const jitter = Math.random() * 1000;
      await sleep(baseDelayMs * 2 ** attempt + jitter);
    }
  }
}

// RECONSTRUCTED: true when neither NSE nor Yahoo knows the symbol. Network failures
// are NOT "not found" - an outage must not reject a valid symbol.
export async function symbolNotFound(yfSymbol) {
  try {
    const nse = NSE_ENABLED ? await fetchQuoteFromNse(yfSymbol) : null;
    if (nse) return false;
    const q = await fetchQuoteWithRetry(yfSymbol, 1, 1500);
    return !q || q.regularMarketPrice == null;
  } catch (error) {
    const msg = String(error?.message || "");
    return /not found|no data found|delisted|invalid symbol/i.test(msg);
  }
}

// RECONSTRUCTED: map a Yahoo quote into the same shape the NSE branch produces.
function shapeYahooQuote(q) {
  const price = q.regularMarketPrice;
  if (price == null) return null;
  const open = q.regularMarketOpen ?? null;
  const prevClose = q.regularMarketPreviousClose ?? null;
  return {
    price,
    open,
    prev_close: prevClose,
    pct_from_open: pctChange(price, open),
    pct_change: q.regularMarketChangePercent != null
      ? Number(q.regularMarketChangePercent.toFixed(2))
      : pctChange(price, prevClose),
    day_low: q.regularMarketDayLow ?? null,
    day_high: q.regularMarketDayHigh ?? null,
    week_low: q.fiftyTwoWeekLow ?? null,
    week_high: q.fiftyTwoWeekHigh ?? null,
  };
}

// Yahoo's quote endpoint accepts an array, so one request covers a whole batch.
const YAHOO_BATCH_SIZE = Number(process.env.YAHOO_BATCH_SIZE || 50);

// Spacing between the (unbatchable) NSE calls. Set NSE_SPACING_MS=0 to disable NSE
// pacing, or NSE_ENABLED=false to skip NSE entirely and use Yahoo only.
const NSE_SPACING_MS = Number(process.env.NSE_SPACING_MS || 350);
const NSE_ENABLED = process.env.NSE_ENABLED !== "false";

async function fetchYahooBatch(symbols, retries = 3, baseDelayMs = 3000) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await yahooFinance.quote(symbols);
      return Array.isArray(res) ? res : res ? [res] : [];
    } catch (error) {
      // A blocked crumb request (datacenter IPs) won't recover by waiting; fail fast
      // so the crumb-free chart fallback can take over.
      const isRateLimited = /Too Many Requests/i.test(error.message || "") && !/crumb/i.test(error.message || "");
      if (!isRateLimited || attempt >= retries) throw error;
      const jitter = Math.random() * 1000;
      await sleep(baseDelayMs * 2 ** attempt + jitter);
    }
  }
}

// Crumb-free fallback: Yahoo's chart endpoint needs no crumb/cookie, so it still works
// when the quote endpoint refuses our IP (e.g. cloud hosts). Open and previous close
// come from the daily candles (last bar = current/latest session).
async function fetchYahooChartQuote(sym) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=5d&interval=1d`;
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`chart ${res.status}`);
  const r = (await res.json())?.chart?.result?.[0];
  const m = r?.meta;
  if (!m || m.regularMarketPrice == null) return null;
  const q = r.indicators?.quote?.[0] || {};
  const closes = (q.close || []).filter((v) => v != null);
  const opens = (q.open || []).filter((v) => v != null);
  const prev = closes.length >= 2 ? closes[closes.length - 2] : m.chartPreviousClose ?? null;
  return shapeYahooQuote({
    regularMarketPrice: m.regularMarketPrice,
    regularMarketOpen: opens.length ? opens[opens.length - 1] : null,
    regularMarketPreviousClose: prev,
    regularMarketDayLow: m.regularMarketDayLow,
    regularMarketDayHigh: m.regularMarketDayHigh,
    fiftyTwoWeekLow: m.fiftyTwoWeekLow,
    fiftyTwoWeekHigh: m.fiftyTwoWeekHigh,
  });
}

export async function fetchYahooCharts(symbols, concurrency = 6) {
  const out = {};
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, symbols.length) }, async () => {
    while (i < symbols.length) {
      const sym = symbols[i++];
      try {
        const q = await fetchYahooChartQuote(sym);
        if (q) out[sym] = q;
      } catch { /* leave this symbol unpriced */ }
    }
  }));
  return out;
}

// NSE is preferred per symbol (it is the authoritative source and carries the fuller
// payload), but it has no batch endpoint, so anything NSE misses is collected and
// fetched from Yahoo in bulk. Previously every miss was its own Yahoo call, which put
// us at ~1200 requests/hour against an undocumented limit of roughly 100-200 - the
// cause of the persistent "Too Many Requests" failures.
// `nse: false` skips the (slow, paced) NSE pass - used for the first sweep after boot so
// prices appear in seconds; later sweeps refine them from NSE.
export async function fetchQuotes(symbols, { nse = NSE_ENABLED } = {}) {
  if (!symbols.length) return {};

  const t0 = Date.now();
  const result = {};
  const needYahoo = [];
  let nseOk = 0, yahooOk = 0, chartOk = 0;
  nseErrors.clear();

  for (const [index, sym] of symbols.entries()) {
    // Only pace the NSE calls; the Yahoo side is now batched, not looped.
    if (nse && index > 0 && NSE_SPACING_MS > 0) await sleep(NSE_SPACING_MS);
    let nseQuote = null;
    if (nse) {
      try {
        nseQuote = await fetchQuoteFromNse(sym);
      } catch {
        /* fall through to Yahoo */
      }
    }
    if (nseQuote) {
      nseOk++;
      const { price, open, prevClose, dayLow, dayHigh, weekLow, weekHigh } = nseQuote;
      result[sym] = {
        price,
        open,
        prev_close: prevClose,
        pct_from_open: pctChange(price, open),
        pct_change: pctChange(price, prevClose),
        day_low: dayLow,
        day_high: dayHigh,
        week_low: weekLow,
        week_high: weekHigh,
      };
    } else {
      needYahoo.push(sym);
    }
  }

  for (let i = 0; i < needYahoo.length; i += YAHOO_BATCH_SIZE) {
    const batch = needYahoo.slice(i, i + YAHOO_BATCH_SIZE);
    try {
      const quotes = await fetchYahooBatch(batch);
      for (const q of quotes) {
        // Match on the symbol Yahoo echoes back, since the response order is not
        // guaranteed to mirror the request.
        const key = q?.symbol;
        if (!key) continue;
        const shaped = shapeYahooQuote(q);
        if (shaped) { result[key] = shaped; yahooOk++; }
      }
    } catch (error) {
      console.error(
        `fetchQuotes: Yahoo batch of ${batch.length} failed:`,
        error.message || error
      );
      const viaChart = await fetchYahooCharts(batch);
      Object.assign(result, viaChart);
      chartOk += Object.keys(viaChart).length;
      console.log(`[quotes] chart fallback priced ${Object.keys(viaChart).length}/${batch.length}`);
    }
  }

  const missing = symbols.filter((s) => !result[s]);
  console.log(
    `[quotes] ${symbols.length} requested | nse=${nse ? nseOk : "skipped"} yahoo=${yahooOk} chart=${chartOk} missing=${missing.length} | ${Date.now() - t0}ms` +
      (missing.length ? ` | unpriced: ${missing.slice(0, 8).join(",")}${missing.length > 8 ? ",..." : ""}` : "")
  );
  if (nse && nseErrors.size) {
    const top = [...nseErrors].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m, n]) => `"${m}" x${n}`).join("; ");
    console.log(`[quotes] NSE failures: ${top}`);
  }
  return result;
}


// ---- Index history (landing-page charts) ----------------------------------------
const RANGES = {
  "1d": { days: 5, interval: "5m", intraday: true },
  "1w": { days: 7, interval: "1h" },
  "1m": { days: 35, interval: "1d" },
  "6m": { days: 190, interval: "1d" },
  "1y": { days: 370, interval: "1d" },
  "5y": { days: 1830, interval: "1wk" },
};
const histCache = new Map();
const HIST_TTL_MS = 5 * 60 * 1000;

export async function fetchIndexHistory(key, range = "1m") {
  const def = INDEX_DEFS.find((d) => d.key === key);
  const cfg = RANGES[range];
  if (!def || !cfg) return null;

  const cacheKey = `${key}:${range}`;
  const hit = histCache.get(cacheKey);
  if (hit && Date.now() - hit.at < HIST_TTL_MS) return hit.data;

  const res = await yahooFinance.chart(def.symbol, {
    period1: new Date(Date.now() - cfg.days * 864e5),
    interval: cfg.interval,
  });
  let points = (res.quotes || [])
    .filter((q) => q.close != null)
    .map((q) => ({ t: new Date(q.date).getTime(), v: q.close }));

  // 1d = the most recent trading session only; the 5-day fetch just guarantees a
  // session exists on weekends and holidays.
  if (cfg.intraday && points.length) {
    const dayOf = (t) => new Date(t + 5.5 * 36e5).toISOString().slice(0, 10);
    const lastDay = dayOf(points[points.length - 1].t);
    points = points.filter((p) => dayOf(p.t) === lastDay);
  }

  const data = { key, label: def.label, range, points };
  histCache.set(cacheKey, { at: Date.now(), data });
  return data;
}
