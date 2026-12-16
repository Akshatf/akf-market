// RECONSTRUCTED except two recovered fragments: the symbol-search route and the
// GET transactions route (both kept verbatim). The rest was lost and is rebuilt
// against CONTRACT.md. No passcode gate (the original shared-passcode gate is not
// recoverable; the rest of the API is open too).
import express from "express";
import { wrapAsync } from "../asyncRoute.js";
import { searchSymbols, invalidateSearchCache } from "./search.js";
import {
  listPortfolios, getPortfolio, createPortfolio, renamePortfolio, deletePortfolio,
  allTxns, listTxns, addTxn, getTxn, updateTxn, deleteTxn,
} from "./store.js";
import { buildSummary, buildOverview } from "./summary.js";
import { getHistory } from "./history.js";
import { registerExtraSymbols } from "../quoteCache.js";

export const portfolioRouter = express.Router();

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });
const notFound = (message) => Object.assign(new Error(message), { status: 404 });
// Lookups are owner-scoped, so another user's portfolio reads as "not found".
async function ownPortfolio(id) {
  const p = await getPortfolio(id);
  if (!p) throw notFound("Portfolio not found");
  return p;
}
const normalizeSymbol = (s) => String(s || "").trim().toUpperCase();

function parseTxn(body) {
  const symbol = normalizeSymbol(body?.symbol);
  if (!symbol) throw badRequest("symbol is required");
  const side = String(body?.side || "").toUpperCase();
  if (side !== "BUY" && side !== "SELL") throw badRequest("side must be BUY or SELL");
  const qty = Number(body?.qty);
  const price = Number(body?.price);
  if (!(qty > 0)) throw badRequest("qty must be a positive number");
  if (!(price >= 0) || body?.price === "" || body?.price == null) throw badRequest("price must be a number");
  const date = String(body?.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw badRequest("date must be YYYY-MM-DD");
  const fees = body?.fees === "" || body?.fees == null ? 0 : Number(body.fees);
  if (!(fees >= 0)) throw badRequest("fees must be zero or more");
  return { symbol, side, qty, price, fees, date, notes: body?.notes ? String(body.notes).trim() : null };
}

// ---- Portfolios ----------------------------------------------------------------

portfolioRouter.get("/portfolios", wrapAsync(async (req, res) => {
  res.json({ portfolios: await listPortfolios() });
}));

// One call for the combined Overview: every portfolio's summary and transactions.
// Registered before /portfolios/:id so "overview" is never read as an id.
portfolioRouter.get("/portfolios/overview", wrapAsync(async (req, res) => {
  res.json(await buildOverview());
}));

portfolioRouter.post("/portfolios", wrapAsync(async (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name) throw badRequest("name is required");
  res.json(await createPortfolio(name));
}));

portfolioRouter.patch("/portfolios/:id", wrapAsync(async (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name) throw badRequest("name is required");
  await ownPortfolio(req.params.id);
  res.json(await renamePortfolio(req.params.id, name));
}));

portfolioRouter.delete("/portfolios/:id", wrapAsync(async (req, res) => {
  await ownPortfolio(req.params.id);
  await deletePortfolio(req.params.id);
  res.json({ status: "ok" });
}));

portfolioRouter.get("/portfolios/:id/summary", wrapAsync(async (req, res) => {
  res.json(await buildSummary(await ownPortfolio(req.params.id)));
}));

portfolioRouter.get("/portfolios/:id/history", wrapAsync(async (req, res) => {
  await ownPortfolio(req.params.id);
  res.json({ points: await getHistory(req.params.id) });
}));

// ---- Symbol search -----------------------------------------------------------

// Backs the autocomplete on the transaction form. Picking from a list is what stops
// a typo creating a second, unpriceable position for the same company.
portfolioRouter.get(
  "/portfolios/:id/symbol-search",
  wrapAsync(async (req, res) => {
    const txns = await allTxns();
    const held = [
      ...new Set(txns.filter((t) => t.portfolio_id === req.params.id).map((t) => t.symbol)),
    ];
    res.json({
      results: await searchSymbols(req.query.q, { heldFirst: held }),
    });
  })
);

// ---- Transactions ------------------------------------------------------------

portfolioRouter.get(
  "/portfolios/:id/transactions",
  wrapAsync(async (req, res) => {
    await ownPortfolio(req.params.id);

    const all = await listTxns(req.params.id, { symbol: req.query.symbol });
    const limit = Math.min(Number(req.query.limit) || 200, 1000);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    res.json({
      transactions: all.slice(offset, offset + limit).map(({ _id, ...rest }) => ({ id: _id, ...rest })),
      total: all.length,
    });
  })
);

portfolioRouter.post("/portfolios/:id/transactions", wrapAsync(async (req, res) => {
  await ownPortfolio(req.params.id);
  const txn = parseTxn(req.body);
  const created = await addTxn({ portfolio_id: req.params.id, ...txn });
  invalidateSearchCache();
  registerExtraSymbols([txn.symbol]);
  res.json(created);
}));

portfolioRouter.patch("/portfolios/:id/transactions/:txnId", wrapAsync(async (req, res) => {
  const existing = await getTxn(req.params.txnId);
  if (!existing || existing.portfolio_id !== req.params.id) throw notFound("Transaction not found");
  const { id, _id, portfolio_id, created_at, ...current } = existing;
  const txn = parseTxn({ ...current, ...req.body });
  invalidateSearchCache();
  res.json(await updateTxn(req.params.txnId, txn));
}));

portfolioRouter.delete("/portfolios/:id/transactions/:txnId", wrapAsync(async (req, res) => {
  const existing = await getTxn(req.params.txnId);
  if (!existing || existing.portfolio_id !== req.params.id) throw notFound("Transaction not found");
  await deleteTxn(req.params.txnId);
  invalidateSearchCache();
  res.json({ status: "ok" });
}));
