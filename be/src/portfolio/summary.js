// RECONSTRUCTED: builds the portfolio summary (holdings, closed positions, allocation).
import { listTxns, listPortfolios, allTxns } from "./store.js";
import { computePositions, allocationBySector, round } from "./calc.js";
import { sweepLists } from "../customSymbols.js";
import { getQuotesFor } from "../quoteCache.js";

// Sector is reference data, so it comes from the full symbol universe: a stock the
// user removed from their watchlist still has a sector in their portfolio.
async function sectorMap() {
  const { stocks, etfs } = await sweepLists();
  return new Map([...stocks, ...etfs].map((r) => [r.symbol, r.sector]));
}

const openSymbols = (txns) => computePositions(txns).positions.filter((p) => p.qty > 1e-9).map((p) => p.symbol);

// Newest first, matching listTxns().
const byNewest = (a, b) => String(b.date).localeCompare(String(a.date)) || String(b.created_at).localeCompare(String(a.created_at));

// ctx lets a caller that builds many summaries (the overview) load transactions,
// quotes and sectors once and share them, instead of each summary fetching its own.
export async function buildSummary(portfolio, ctx = {}) {
  const txns = ctx.txns || (await listTxns(portfolio.id));
  const { positions, anomalies } = computePositions(txns);
  const sectors = ctx.sectors || (await sectorMap());

  const open = positions.filter((p) => p.qty > 1e-9);
  const quotes = ctx.quotes || (open.length ? await getQuotesFor(open.map((p) => p.symbol)) : {});

  const holdings = open.map((p) => {
    const q = quotes[p.symbol];
    const price = q?.price ?? null;
    const value = price != null ? price * p.qty : null;
    if (price == null) anomalies.push({ symbol: p.symbol, message: "No live price available - value excluded." });
    return {
      symbol: p.symbol,
      sector: sectors.get(p.symbol) || null,
      qty: round(p.qty, 4),
      avg_price: round(p.cost / p.qty),
      invested: round(p.cost),
      price,
      value: round(value),
      pnl: value != null ? round(value - p.cost) : null,
      pnl_pct: value != null && p.cost ? round(((value - p.cost) / p.cost) * 100) : null,
      day_change_pct: q?.pct_change ?? null,
      day_pnl: q?.prev_close != null && price != null ? (price - q.prev_close) * p.qty : null,
    };
  });

  const closed = positions
    .filter((p) => p.sold_qty > 0 && p.qty <= 1e-9)
    .map((p) => ({
      symbol: p.symbol,
      qty: round(p.sold_qty, 4),
      buy_avg: p.bought_qty ? round(p.bought_cost / p.bought_qty) : null,
      sell_avg: p.sold_qty ? round(p.sold_value / p.sold_qty) : null,
      realized_pnl: round(p.realized),
    }));

  const alloc = holdings
    .filter((h) => h.value != null)
    .map((h) => ({ label: h.symbol, value: h.value }))
    .sort((a, b) => b.value - a.value);
  const total = alloc.reduce((s, a) => s + a.value, 0);
  alloc.forEach((a) => (a.weight_pct = total ? round((a.value / total) * 100) : 0));

  const invested = holdings.reduce((s, h) => s + h.invested, 0);
  const currentValue = holdings.reduce((s, h) => s + (h.value ?? h.invested), 0);
  const dayPnl = holdings.reduce((s, h) => s + (h.day_pnl || 0), 0);
  const realized = positions.reduce((s, p) => s + p.realized, 0);

  return {
    portfolio,
    totals: {
      invested: round(invested),
      current_value: round(currentValue),
      pnl: round(currentValue - invested),
      pnl_pct: invested ? round(((currentValue - invested) / invested) * 100) : null,
      day_pnl: round(dayPnl),
      realized_pnl: round(realized),
    },
    holdings: holdings
      .map(({ day_pnl, ...h }) => ({ ...h, weight_pct: alloc.find((a) => a.label === h.symbol)?.weight_pct ?? null }))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0)),
    closed,
    allocation: { by_stock: alloc, by_sector: allocationBySector(holdings) },
    anomalies,
    as_of: new Date().toISOString(),
  };
}

// Every portfolio's summary plus its transactions, in one response. All open symbols
// across all portfolios are priced in a single getQuotesFor() call.
export async function buildOverview() {
  const [portfolios, txns, sectors] = await Promise.all([listPortfolios(), allTxns(), sectorMap()]);
  const byPf = new Map(portfolios.map((p) => [p.id, []]));
  for (const t of txns) byPf.get(t.portfolio_id)?.push(t);
  for (const list of byPf.values()) list.sort(byNewest);

  const symbols = [...new Set(portfolios.flatMap((p) => openSymbols(byPf.get(p.id))))];
  const quotes = symbols.length ? await getQuotesFor(symbols) : {};

  const rows = await Promise.all(
    portfolios.map(async (p) => {
      const list = byPf.get(p.id);
      return {
        portfolio: p,
        summary: await buildSummary(p, { txns: list, quotes, sectors }),
        transactions: list.map(({ _id, ...rest }) => ({ id: _id, ...rest })),
      };
    })
  );
  return { portfolios: rows, as_of: new Date().toISOString() };
}
