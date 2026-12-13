// RECONSTRUCTED: full NSE symbol universe (~2000 names), fetched once and cached, so a
// recent listing outside the curated lists is still findable in the pickers.
import { NseIndia } from "stock-nse-india";

const nse = new NseIndia();
let all = null;
let loading = null;
let failedAt = 0;

async function load() {
  if (all) return all;
  if (Date.now() - failedAt < 5 * 60 * 1000) return [];
  loading ??= (async () => {
    try {
      const symbols = await nse.getAllStockSymbols();
      all = (symbols || []).map((s) => String(typeof s === "string" ? s : s.symbol).toUpperCase());
    } catch (err) {
      failedAt = Date.now();
      console.warn("[nseSymbols] could not load symbol list:", err.message || err);
      all = null;
    } finally {
      loading = null;
    }
    return all || [];
  })();
  return loading;
}

export async function searchNse(q, limit = 12) {
  const list = await load();
  const hits = list.filter((s) => s.includes(q));
  hits.sort((a, b) => (a.startsWith(q) ? 0 : 1) - (b.startsWith(q) ? 0 : 1) || a.length - b.length || a.localeCompare(b));
  return hits.slice(0, limit).map((symbol) => ({ symbol, sector: null, kind: "nse", exchange: "NSE" }));
}
