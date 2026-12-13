// RECONSTRUCTED: last-resort name search via Yahoo ("Milky Mist" -> MILKYMIST).
import YahooFinance from "yahoo-finance2";

const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

export async function lookupSymbols(q) {
  try {
    const res = await yahooFinance.search(q, { quotesCount: 8, newsCount: 0 });
    return (res.quotes || [])
      .filter((r) => r.symbol && /\.(NS|BO)$/i.test(r.symbol))
      .map((r) => ({
        symbol: r.symbol.replace(/\.(NS|BO)$/i, "").toUpperCase(),
        sector: r.sector || r.industry || null,
        name: r.shortname || r.longname || null,
        kind: "yahoo",
        exchange: /\.NS$/i.test(r.symbol) ? "NSE" : "BSE",
        held: false,
      }));
  } catch {
    return [];
  }
}
