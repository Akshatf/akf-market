// RECONSTRUCTED: daily portfolio value snapshots (for the history chart).
import { getDb } from "../db.js";
import { listPortfolios } from "./store.js";
import { buildSummary } from "./summary.js";
import { nowIst, isMarketOpen } from "../market.js";

const snaps = () => getDb().collection("portfolio_snapshots");
const todayKey = () => {
  const d = nowIst();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function snapshotOne(portfolio, date) {
  const s = await buildSummary(portfolio);
  await snaps().updateOne(
    { portfolio_id: portfolio.id, date },
    // Snapshots are written by the system job, so the owner is copied from the portfolio.
    { $set: { portfolio_id: portfolio.id, owner_id: portfolio.owner_id, date, value: s.totals.current_value, invested: s.totals.invested } },
    { upsert: true }
  );
}

export async function runSnapshot() {
  const date = todayKey();
  for (const p of await listPortfolios()) await snapshotOne(p, date);
}

// No-op when today's snapshot exists, or on weekends / before the close.
export async function catchUpSnapshot() {
  const now = nowIst();
  if (now.getDay() === 0 || now.getDay() === 6 || isMarketOpen(now)) return;
  if (now.getHours() * 60 + now.getMinutes() < 15 * 60 + 40) return;
  const date = todayKey();
  for (const p of await listPortfolios()) {
    if (!(await snaps().findOne({ portfolio_id: p.id, date }))) await snapshotOne(p, date);
  }
}

export async function getHistory(portfolioId) {
  const docs = await snaps().find({ portfolio_id: portfolioId }).toArray();
  return docs
    .map(({ date, value, invested }) => ({ date, value, invested }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
