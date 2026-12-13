// RECONSTRUCTED: persistence for portfolios and their buy/sell transactions.
import { getDb } from "../db.js";

const portfolios = () => getDb().collection("portfolios");
const txns = () => getDb().collection("portfolio_txns");

const strip = ({ _id, ...rest }) => ({ id: _id, ...rest });

export async function listPortfolios() {
  const all = (await portfolios().find({}).toArray()).map(strip);
  return all.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

export async function getPortfolio(id) {
  const d = await portfolios().findOne({ _id: id });
  return d ? strip(d) : null;
}

export async function createPortfolio(name) {
  const doc = { name, created_at: new Date().toISOString() };
  const { insertedId } = await portfolios().insertOne(doc);
  return { id: insertedId, ...doc };
}

export async function renamePortfolio(id, name) {
  await portfolios().updateOne({ _id: id }, { $set: { name } });
  return getPortfolio(id);
}

export async function deletePortfolio(id) {
  await txns().deleteMany({ portfolio_id: id });
  await getDb().collection("portfolio_snapshots").deleteMany({ portfolio_id: id });
  await portfolios().deleteOne({ _id: id });
}

export async function allTxns() {
  return txns().find({}).toArray();
}

// Newest first, as the transactions list is shown.
export async function listTxns(portfolioId, { symbol } = {}) {
  const filter = { portfolio_id: portfolioId };
  if (symbol) filter.symbol = String(symbol).toUpperCase();
  const all = await txns().find(filter).toArray();
  return all.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.created_at).localeCompare(String(a.created_at)));
}

export async function addTxn(doc) {
  const full = { ...doc, created_at: new Date().toISOString() };
  const { insertedId } = await txns().insertOne(full);
  return { id: insertedId, ...full };
}

export async function getTxn(id) {
  return txns().findOne({ _id: id });
}

export async function updateTxn(id, patch) {
  await txns().updateOne({ _id: id }, { $set: patch });
  const d = await getTxn(id);
  return d ? strip(d) : null;
}

export async function deleteTxn(id) {
  await txns().deleteOne({ _id: id });
}
