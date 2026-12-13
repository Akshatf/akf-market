// RECONSTRUCTED: the curated base lists live in data/symbols.json; symbols the user adds
// from the UI are stored in the "custom_symbols" collection and merged on top.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { getDb } from "./db.js";
import { asSystem } from "./context.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const base = JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "data", "symbols.json"), "utf-8"));

const LISTS = ["stocks", "etfs"];
const norm = (s) => String(s || "").trim().toUpperCase();

export async function listCustom() {
  const docs = await getDb().collection("custom_symbols").find({}).toArray();
  return docs.map(({ _id, ...rest }) => rest);
}

// Base symbols the user deleted from the watchlist. The curated file is never edited;
// these are filtered out on read, and re-adding the symbol from the UI un-hides it.
async function hiddenSet() {
  const docs = await getDb().collection("hidden_symbols").find({}).toArray();
  return new Set(docs.map((d) => d.symbol));
}

export async function mergedLists() {
  const [custom, hidden] = await Promise.all([listCustom(), hiddenSet()]);
  const out = { stocks: [], etfs: [] };
  for (const l of LISTS) out[l] = base[l].filter((r) => !hidden.has(r.symbol)).map((r) => ({ ...r, custom: false }));
  for (const c of custom) {
    // A custom entry for a base symbol overrides its sector rather than duplicating it.
    const list = LISTS.includes(c.list) ? c.list : "stocks";
    const existing = out[list].find((r) => r.symbol === c.symbol);
    if (existing) Object.assign(existing, { sector: c.sector, custom: true });
    else out[list].push({ symbol: c.symbol, sector: c.sector, custom: true });
  }
  return out;
}

// Everything the price sweep must cover: the base lists plus every user's added
// symbols. Hidden symbols stay in - hiding is one user's view, not a global removal.
export function sweepLists() {
  return asSystem(async () => {
    const custom = await listCustom();
    const out = { stocks: [], etfs: [] };
    for (const l of LISTS) out[l] = base[l].map((r) => ({ ...r, custom: false }));
    for (const c of custom) {
      const list = LISTS.includes(c.list) ? c.list : "stocks";
      if (!out[list].some((r) => r.symbol === c.symbol)) out[list].push({ symbol: c.symbol, sector: c.sector, custom: true });
    }
    return out;
  });
}

export async function allSectors() {
  const { stocks, etfs } = await mergedLists();
  return [...new Set([...stocks, ...etfs].map((r) => r.sector).filter(Boolean))].sort();
}

export async function addCustom({ symbol, sector, list = "stocks" }) {
  const sym = norm(symbol);
  const sec = String(sector || "").trim();
  if (!sym || !sec) throw new Error("symbol and sector are required");
  if (!LISTS.includes(list)) throw new Error(`list must be one of ${LISTS.join(", ")}`);
  const merged = await mergedLists();
  if ([...merged.stocks, ...merged.etfs].some((r) => r.symbol === sym && !r.custom)) {
    throw new Error(`${sym} is already in the watchlist`);
  }
  await getDb().collection("hidden_symbols").deleteMany({ symbol: sym });
  await getDb().collection("custom_symbols").updateOne(
    { symbol: sym },
    { $set: { symbol: sym, sector: sec, list } },
    { upsert: true }
  );
  return { symbol: sym, sector: sec, list, custom: true };
}

export async function updateCustom(symbol, patch) {
  const sym = norm(symbol);
  const col = getDb().collection("custom_symbols");
  const doc = await col.findOne({ symbol: sym });
  if (!doc) throw new Error(`${sym} is not a custom symbol`);
  const next = { symbol: sym, sector: patch.sector?.trim() || doc.sector, list: patch.list || doc.list };
  if (!LISTS.includes(next.list)) throw new Error(`list must be one of ${LISTS.join(", ")}`);
  await col.updateOne({ symbol: sym }, { $set: next });
  return { ...next, custom: true };
}

// Removes a symbol from the watchlist, whether the user added it or it came from the
// curated base lists (those are hidden, since data/symbols.json is not edited).
export async function removeSymbol(symbol) {
  const sym = norm(symbol);
  const res = await getDb().collection("custom_symbols").deleteOne({ symbol: sym });
  const inBase = LISTS.some((l) => base[l].some((r) => r.symbol === sym));
  if (inBase) {
    await getDb().collection("hidden_symbols").updateOne({ symbol: sym }, { $set: { symbol: sym } }, { upsert: true });
  }
  if (!res.deletedCount && !inBase) throw new Error(`${sym} is not in the watchlist`);
  return { symbol: sym, removed: true };
}
