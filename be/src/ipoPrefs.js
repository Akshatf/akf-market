// RECONSTRUCTED: per-IPO notification opt-in/out. Mainboard issues notify by default,
// SME issues default to off; an explicit choice (stored in "ipo_prefs") overrides that.
import { getDb } from "./db.js";

export const defaultFor = (isSme) => !isSme;

export async function allPrefs() {
  const docs = await getDb().collection("ipo_prefs").find({}).toArray();
  return Object.fromEntries(docs.map((d) => [d.symbol, d.notify]));
}

export async function setPref(symbol, notify) {
  const sym = String(symbol || "").trim().toUpperCase();
  if (!sym) throw new Error("symbol required");
  await getDb().collection("ipo_prefs").updateOne(
    { symbol: sym },
    { $set: { symbol: sym, notify: Boolean(notify) } },
    { upsert: true }
  );
  return { symbol: sym, notify: Boolean(notify) };
}

export async function filterNotifiable(issues) {
  const prefs = await allPrefs();
  return issues.filter((i) => {
    const explicit = prefs[String(i.symbol || "").toUpperCase()];
    return explicit === undefined ? defaultFor(i.is_sme) : explicit;
  });
}
