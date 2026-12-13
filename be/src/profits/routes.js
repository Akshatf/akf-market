// RECONSTRUCTED: realised-sales ledger ("Profits"): account holders plus recorded sales,
// with holding period, short/long-term classification and a rough tax estimate.
import express from "express";
import { getDb } from "../db.js";
import { wrapAsync } from "../asyncRoute.js";
import { nowIst } from "../market.js";

export const profitRouter = express.Router();

const holders = () => getDb().collection("profit_holders");
const sales = () => getDb().collection("profit_sales");
const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const r2 = (n) => Number(n.toFixed(2));

// Indian financial year label for a date: 2025-04-01..2026-03-31 -> "2025-26".
function fyOf(date) {
  const [y, m] = date.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

// Rough listed-equity estimate: STCG 20% (held a year or less), LTCG 12.5%.
// Ignores the annual LTCG exemption, loss set-off and surcharge: it is an estimate.
function decorate(s, holderNames) {
  const profit = r2((s.sell_price - s.buy_price) * s.qty - (s.charges || 0));
  let holding_days = null;
  let term = null;
  let tax = null;
  if (s.buy_date && isDate(s.buy_date)) {
    holding_days = Math.round((Date.parse(s.sell_date) - Date.parse(s.buy_date)) / 86400000);
    term = holding_days > 365 ? "LONG" : "SHORT";
    tax = profit > 0 ? r2(profit * (term === "LONG" ? 0.125 : 0.2)) : 0;
  }
  const { _id, ...rest } = s;
  return {
    id: _id, ...rest,
    holder_name: holderNames.get(s.holder_id) || null,
    profit, holding_days, term, tax_estimate: tax,
  };
}

function parseSale(body, holderIds) {
  const symbol = String(body?.symbol || "").trim().toUpperCase();
  if (!symbol) throw badRequest("symbol is required");
  const kind = body?.kind === "IPO" ? "IPO" : "STOCK";
  if (!holderIds.has(body?.holder_id)) throw badRequest("Pick an account holder");
  const qty = Number(body?.qty);
  const buy_price = Number(body?.buy_price);
  const sell_price = Number(body?.sell_price);
  const charges = body?.charges === "" || body?.charges == null ? 0 : Number(body.charges);
  if (!(qty > 0)) throw badRequest("qty must be a positive number");
  if (!(buy_price >= 0) || !(sell_price >= 0)) throw badRequest("buy and sell amounts must be numbers");
  if (!(charges >= 0)) throw badRequest("charges must be zero or more");
  if (!isDate(body?.sell_date)) throw badRequest("sell_date must be YYYY-MM-DD");
  const buy_date = body?.buy_date || null;
  if (buy_date && !isDate(buy_date)) throw badRequest("buy_date must be YYYY-MM-DD");
  if (buy_date && buy_date > body.sell_date) throw badRequest("Bought-on date is after the sold-on date");
  const ipo_funded_by = kind === "IPO" ? body?.ipo_funded_by || null : null;
  if (kind === "IPO" && !holderIds.has(ipo_funded_by)) throw badRequest("Pick who funded the IPO application");
  return {
    symbol, kind, holder_id: body.holder_id, qty, buy_price, sell_price, charges,
    sell_date: body.sell_date, buy_date, ipo_funded_by,
    notes: body?.notes ? String(body.notes).trim() : null,
  };
}

const holderIdSet = async () => new Set((await holders().find({}).toArray()).map((h) => h._id));
const holderNameMap = async () => new Map((await holders().find({}).toArray()).map((h) => [h._id, h.name]));

profitRouter.get("/profit/meta", wrapAsync(async (req, res) => {
  const today = ymd(nowIst());
  const all = await sales().find({}).toArray();
  const fys = new Set([fyOf(today), ...all.map((s) => fyOf(s.sell_date))]);
  res.json({ default_sell_date: today, today, financial_years: [...fys].sort().reverse() });
}));

// ---- Holders -----------------------------------------------------------------

profitRouter.get("/profit/holders", wrapAsync(async (req, res) => {
  const all = await holders().find({}).toArray();
  res.json({ holders: all.map(({ _id, ...r }) => ({ id: _id, ...r })) });
}));

profitRouter.post("/profit/holders", wrapAsync(async (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name) throw badRequest("name is required");
  const doc = { name, bank_name: String(req.body?.bank_name || "").trim() || null };
  const { insertedId } = await holders().insertOne(doc);
  res.json({ id: insertedId, ...doc });
}));

profitRouter.patch("/profit/holders/:id", wrapAsync(async (req, res) => {
  const patch = {};
  if (req.body?.name != null) patch.name = String(req.body.name).trim();
  if (req.body?.bank_name != null) patch.bank_name = String(req.body.bank_name).trim() || null;
  if (patch.name === "") throw badRequest("name cannot be empty");
  await holders().updateOne({ _id: req.params.id }, { $set: patch });
  const d = await holders().findOne({ _id: req.params.id });
  if (!d) throw badRequest("Holder not found");
  const { _id, ...rest } = d;
  res.json({ id: _id, ...rest });
}));

profitRouter.delete("/profit/holders/:id", wrapAsync(async (req, res) => {
  const used = await sales().countDocuments({ holder_id: req.params.id });
  if (used) throw badRequest(`This holder has ${used} recorded sale(s); remove them first.`);
  await holders().deleteOne({ _id: req.params.id });
  res.json({ status: "ok" });
}));

// ---- Sales -------------------------------------------------------------------

profitRouter.get("/profit/sales", wrapAsync(async (req, res) => {
  const names = await holderNameMap();
  let all = (await sales().find({}).toArray()).map((s) => decorate(s, names));
  if (req.query.fy) all = all.filter((s) => fyOf(s.sell_date) === req.query.fy);
  all.sort((a, b) => b.sell_date.localeCompare(a.sell_date));

  const byHolder = new Map();
  for (const s of all) byHolder.set(s.holder_id, (byHolder.get(s.holder_id) || 0) + s.profit);
  res.json({
    sales: all,
    summary: {
      total_profit: r2(all.reduce((t, s) => t + s.profit, 0)),
      total_charges: r2(all.reduce((t, s) => t + (s.charges || 0), 0)),
      total_tax: r2(all.reduce((t, s) => t + (s.tax_estimate || 0), 0)),
      count: all.length,
      by_holder: [...byHolder.entries()].map(([holder_id, profit]) => ({ holder_id, name: names.get(holder_id) || "Unknown", profit: r2(profit) })),
    },
  });
}));

profitRouter.post("/profit/sales", wrapAsync(async (req, res) => {
  const doc = parseSale(req.body, await holderIdSet());
  const { insertedId } = await sales().insertOne(doc);
  res.json(decorate({ _id: insertedId, ...doc }, await holderNameMap()));
}));

profitRouter.patch("/profit/sales/:id", wrapAsync(async (req, res) => {
  const existing = await sales().findOne({ _id: req.params.id });
  if (!existing) throw badRequest("Sale not found");
  const { _id, ...current } = existing;
  const doc = parseSale({ ...current, ...req.body }, await holderIdSet());
  await sales().updateOne({ _id: req.params.id }, { $set: doc });
  res.json(decorate({ _id: req.params.id, ...doc }, await holderNameMap()));
}));

profitRouter.delete("/profit/sales/:id", wrapAsync(async (req, res) => {
  await sales().deleteOne({ _id: req.params.id });
  res.json({ status: "ok" });
}));
