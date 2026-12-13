// RECONSTRUCTED: keeps portfolio-held symbols that are outside the master lists priced.
import { allTxns } from "./store.js";
import { sweepLists } from "../customSymbols.js";
import { registerExtraSymbols } from "../quoteCache.js";

export async function syncPortfolioSymbols() {
  const { stocks, etfs } = await sweepLists();
  const known = new Set([...stocks, ...etfs].map((r) => r.symbol));
  const held = [...new Set((await allTxns()).map((t) => t.symbol))].filter((s) => !known.has(s));
  if (held.length) registerExtraSymbols(held);
}
