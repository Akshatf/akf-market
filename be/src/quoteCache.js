// RECONSTRUCTED: in-memory quote cache. A sweep refreshes every watchlist symbol, the
// header indices and any extra symbols (portfolio holdings outside the master lists);
// getQuotesFor() fetches arbitrary symbols on demand with a short TTL.
import { fetchQuotes, toYfSymbol, isMarketOpen, INDEX_DEFS } from "./market.js";
import { sweepLists } from "./customSymbols.js";
import { asSystem } from "./context.js";

const OPEN_SWEEP_MS = Number(process.env.SWEEP_OPEN_MS || 60 * 1000);
const CLOSED_SWEEP_MS = Number(process.env.SWEEP_CLOSED_MS || 10 * 60 * 1000);
const ON_DEMAND_TTL_MS = 60 * 1000;

let entries = []; // { symbol, sector, list, custom }
const extras = new Set(); // bare symbols to price although they are not on a list
const rows = new Map(); // bare symbol -> quote
const onDemand = new Map(); // bare symbol -> { at, quote }
let indexQuotes = [];
let asOf = null;
let timer = null;
let sweeping = null;

const bare = (yf) => yf.replace(/\.(NS|BO|BSE)$/i, "");

export async function refreshEntries() {
  const { stocks, etfs } = await sweepLists();
  entries = [
    ...stocks.map((r) => ({ ...r, list: "stocks" })),
    ...etfs.map((r) => ({ ...r, list: "etfs" })),
  ];
  // Kick a sweep so new symbols get a price without waiting for the next interval;
  // not awaited, so the add-symbol request returns immediately.
  sweep().catch(() => {});
}

export function registerExtraSymbols(symbols) {
  let added = false;
  for (const s of symbols) {
    const sym = String(s || "").trim().toUpperCase();
    if (sym && !extras.has(sym)) {
      extras.add(sym);
      added = true;
    }
  }
  if (!added) return;
  // A sweep already in flight was started with the old symbol list. Queue one more
  // pass instead of dropping the request, or new symbols would wait a full sweep
  // interval (10 min when the market is closed) for a price.
  if (sweeping) resweep = true;
  else sweep().catch(() => {});
}

let resweep = false;

export async function sweep() {
  if (sweeping) return sweeping;
  // Runs as the system even when a request kicked it off, so it never inherits
  // (and is never limited by) that user's context.
  sweeping = asSystem(async () => {
    try {
      const t0 = Date.now();
      const symbols = [...new Set([...entries.map((e) => e.symbol), ...extras])];
      console.log(`[sweep] start: ${symbols.length} symbols, nse=${asOf !== null}`);
      const yfSymbols = symbols.map(toYfSymbol);
      const idxSymbols = INDEX_DEFS.map((d) => d.symbol);
      const quotes = await fetchQuotes([...yfSymbols, ...idxSymbols], { nse: asOf !== null });

      symbols.forEach((s, i) => {
        const q = quotes[yfSymbols[i]];
        if (q) rows.set(s, q);
      });
      indexQuotes = INDEX_DEFS.map((d) => ({ ...d, ...(quotes[d.symbol] || { price: null, prev_close: null, pct_change: null }) }));
      asOf = new Date().toISOString();
      const priced = symbols.filter((s) => rows.get(s)?.price != null).length;
      console.log(`[sweep] done in ${Date.now() - t0}ms: ${priced}/${symbols.length} priced, ${indexQuotes.filter((i) => i.price != null).length}/${indexQuotes.length} indices`);
    } catch (err) {
      console.error("[quoteCache] sweep failed:", err.message || err);
    } finally {
      sweeping = null;
      if (resweep) {
        resweep = false;
        sweep().catch(() => {});
      }
    }
  });
  return sweeping;
}

function schedule() {
  timer = setTimeout(async () => {
    await sweep();
    schedule();
  }, isMarketOpen() ? OPEN_SWEEP_MS : CLOSED_SWEEP_MS);
  timer.unref?.();
}

export async function startQuoteCache() {
  await refreshEntries();
  schedule();
}

export function stopQuoteCache() {
  clearTimeout(timer);
}

const blank = { price: null, open: null, prev_close: null, pct_change: null, pct_from_open: null, day_low: null, day_high: null, week_low: null, week_high: null };

// lists: the caller's own watchlist (mergedLists() in their request context).
export function getMasterQuotes(lists) {
  const shape = (e, list) => ({ symbol: e.symbol, sector: e.sector, list, custom: Boolean(e.custom), ...blank, ...(rows.get(e.symbol) || {}) });
  return {
    as_of: asOf,
    stocks: lists.stocks.map((e) => shape(e, "stocks")),
    etfs: lists.etfs.map((e) => shape(e, "etfs")),
    global: indexQuotes.map((d) => ({
      symbol: d.key, name: d.label, yf_symbol: d.symbol, sector: "Global", list: "global", custom: false, ...blank,
      price: d.price ?? null, prev_close: d.prev_close ?? null, pct_change: d.pct_change ?? null,
      open: d.open ?? null, day_low: d.day_low ?? null, day_high: d.day_high ?? null, week_low: d.week_low ?? null, week_high: d.week_high ?? null,
    })),
  };
}

export function getIndices() {
  return {
    as_of: asOf,
    indices: indexQuotes.map((d) => ({ key: d.key, label: d.label, symbol: d.symbol, price: d.price ?? null, prev_close: d.prev_close ?? null, pct_change: d.pct_change ?? null })),
  };
}

// Latest known quote for a bare symbol, from the sweep or the on-demand cache.
export function peekQuote(symbol) {
  return rows.get(symbol) || onDemand.get(symbol)?.quote || null;
}

const inFlight = new Map(); // bare symbol -> Promise<quote|null>, shared by concurrent callers

export async function getQuotesFor(symbols) {
  const wanted = [...new Set(symbols.map((s) => String(s).toUpperCase()))];
  const out = {};
  const need = [];
  const waits = [];
  for (const s of wanted) {
    const swept = rows.get(s);
    const cached = onDemand.get(s);
    if (swept) out[s] = swept;
    else if (cached && Date.now() - cached.at < ON_DEMAND_TTL_MS) out[s] = cached.quote;
    else if (inFlight.has(s)) waits.push(inFlight.get(s).then((q) => q && (out[s] = q)));
    else need.push(s);
  }
  if (need.length) {
    // One batched Yahoo request for everything missing. The NSE path is paced one
    // symbol at a time (~1s each), which made a 30-holding summary take ~35s; the
    // background sweep still refreshes these symbols from NSE afterwards.
    const yf = need.map(toYfSymbol);
    const batch = fetchQuotes(yf, { nse: false });
    need.forEach((s, i) => {
      const p = batch
        .then((fetched) => {
          const q = fetched[yf[i]] || null;
          if (q) onDemand.set(s, { at: Date.now(), quote: q });
          return q;
        })
        .catch(() => null)
        .finally(() => inFlight.delete(s));
      inFlight.set(s, p);
      waits.push(p.then((q) => q && (out[s] = q)));
    });
  }
  await Promise.all(waits);
  return out;
}
