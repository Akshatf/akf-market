// Symbol lookup for the transaction form, so a holding is picked rather than typed.
// A misspelling creates a position that can never be priced and silently splits a
// stock's history in two, which is the thing this exists to prevent.
import { mergedLists } from "../customSymbols.js";
import { allTxns } from "./store.js";
import { lookupSymbols } from "./lookup.js";
import { searchNse } from "./nseSymbols.js";

let cache = null;
let cachedAt = 0;
const TTL_MS = 5 * 60 * 1000;

async function universe() {
  if (cache && Date.now() - cachedAt < TTL_MS) return cache;

  const { stocks, etfs } = await mergedLists();
  const rows = [
    ...stocks.map((s) => ({ symbol: s.symbol, sector: s.sector, kind: "stock" })),
    ...etfs.map((s) => ({ symbol: s.symbol, sector: s.sector, kind: "etf" })),
  ];

  // Symbols already held but absent from the master lists still need to be
  // suggestible, or editing an existing holding would offer nothing.
  const known = new Set(rows.map((r) => r.symbol));
  for (const t of await allTxns()) {
    if (!known.has(t.symbol)) {
      known.add(t.symbol);
      rows.push({ symbol: t.symbol, sector: null, kind: "held" });
    }
  }

  cache = rows;
  cachedAt = Date.now();
  return rows;
}

// Invalidated after a write so a newly added symbol is suggestible immediately.
export function invalidateSearchCache() {
  cache = null;
}

// Ranked so an exact ticker wins, then prefix, then substring. Typing "HDFC"
// should put HDFCBANK above a name that merely contains those letters.
function score(row, q) {
  const s = row.symbol;
  if (s === q) return 0;
  if (s.startsWith(q)) return 1;
  if (s.includes(q)) return 2;
  if ((row.sector || "").toUpperCase().includes(q)) return 3;
  return -1;
}

export async function searchSymbols(query, { limit = 12, heldFirst = [] } = {}) {
  const q = String(query || "").trim().toUpperCase();
  const rows = await universe();
  const heldSet = new Set(heldFirst);

  // An empty query is the field being focused: offer what is already held, since
  // that is overwhelmingly what a sell is about.
  if (!q) {
    return rows
      .filter((r) => heldSet.has(r.symbol))
      .slice(0, limit)
      .map((r) => ({ ...r, held: true }));
  }

  const local = rows
    .map((r) => ({ row: r, rank: score(r, q) }))
    .filter((x) => x.rank >= 0)
    .sort((a, b) => {
      // Something already in the portfolio outranks an equally-good match.
      const aHeld = heldSet.has(a.row.symbol) ? 0 : 1;
      const bHeld = heldSet.has(b.row.symbol) ? 0 : 1;
      if (aHeld !== bHeld) return aHeld - bHeld;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.row.symbol.localeCompare(b.row.symbol);
    })
    .slice(0, limit)
    .map((x) => ({ ...x.row, held: heldSet.has(x.row.symbol) }));

  // The curated lists cover ~105 names, which is far short of the ~2,000 listed on
  // NSE - every recent listing falls outside them. The full exchange list fills the
  // gap from a single cached fetch, so a stock that IPO'd last week is findable.
  if (local.length >= limit) return local;

  const seenSym = new Set(local.map((r) => r.symbol));
  const out = [...local];

  for (const row of await searchNse(q, limit)) {
    if (!seenSym.has(row.symbol)) {
      seenSym.add(row.symbol);
      out.push({ ...row, held: heldSet.has(row.symbol) });
    }
  }

  // Yahoo search is the last resort - it matches on company NAME, so "Milky Mist"
  // finds MILKYMIST where a symbol-prefix search cannot. It is rate-limited, hence
  // last and only when nothing else matched.
  if (out.length === 0) {
    for (const row of await lookupSymbols(q)) {
      if (!seenSym.has(row.symbol)) {
        seenSym.add(row.symbol);
        out.push(row);
      }
    }
  }

  return out.slice(0, limit);
}
