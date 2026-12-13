// RECONSTRUCTED: IPO feed from NSE's public endpoints (current / upcoming / past issues),
// normalised into live / upcoming / closed / listed lists and cached in memory.
import { NseIndia } from "stock-nse-india";

const nse = new NseIndia();
const REFRESH_MS = 30 * 60 * 1000;

let cache = { as_of: null, live: [], upcoming: [], closed: [], listed: [] };
let timer = null;

const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

// "09-Oct-2026" -> "2026-10-09"; anything unparseable ("-", "") -> null.
function isoDate(s) {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(String(s || "").trim());
  if (!m) return null;
  const mon = MONTHS[m[2].toUpperCase()];
  return mon ? `${m[3]}-${String(mon).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

const num = (v) => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) && String(v ?? "").trim() !== "" ? n : null;
};

async function fetchEndpoint(ep) {
  const d = await nse.getDataByEndpoint(ep);
  return Array.isArray(d) ? d : d?.data || [];
}

function fromCurrent(rows) {
  const bySymbol = new Map();
  for (const r of rows) {
    const cur = bySymbol.get(r.symbol);
    // One row per investor category; "Total" (or the best-subscribed row) represents the issue.
    if (!cur || r.category === "Total" || (cur.category !== "Total" && num(r.noOfTime) > num(cur.noOfTime))) {
      bySymbol.set(r.symbol, r);
    }
  }
  return [...bySymbol.values()].map((r) => ({
    symbol: r.symbol,
    name: r.companyName,
    is_sme: r.series === "SM",
    series: r.series,
    open_date: isoDate(r.issueStartDate),
    close_date: isoDate(r.issueEndDate),
    listing_date: null,
    price_band: r.issuePrice || null,
    issue_size: num(r.issueSize),
    subscription: num(r.noOfTime),
  }));
}

function fromUpcoming(rows) {
  return rows.map((r) => ({
    symbol: r.symbol,
    name: r.companyName,
    is_sme: r.series === "SM",
    series: r.series,
    open_date: isoDate(r.issueStartDate),
    close_date: isoDate(r.issueEndDate),
    listing_date: null,
    price_band: r.issuePrice || null,
    issue_size: num(r.issueSize),
    subscription: null,
  }));
}

function fromPast(rows) {
  return rows.map((r) => ({
    symbol: r.symbol,
    name: r.companyName || r.company,
    is_sme: /sme/i.test(r.securityType || ""),
    series: r.securityType || null,
    open_date: isoDate(r.ipoStartDate),
    close_date: isoDate(r.ipoEndDate),
    listing_date: isoDate(r.listingDate),
    // Once listed NSE collapses the band to the final issue price.
    price_band: r.listingDate && r.listingDate !== "-" && r.issuePrice && r.issuePrice !== "-" ? r.issuePrice : r.priceRange || null,
    issue_size: null,
    subscription: null,
  }));
}

export async function refreshIpos() {
  const [current, upcoming, past] = await Promise.allSettled([
    fetchEndpoint("/api/ipo-current-issue"),
    fetchEndpoint("/api/all-upcoming-issues?category=ipo"),
    fetchEndpoint("/api/public-past-issues"),
  ]);
  const ok = (r) => (r.status === "fulfilled" ? r.value : null);
  if (!ok(current) && !ok(upcoming) && !ok(past)) {
    console.warn("[ipo] refresh failed:", current.reason?.message || current.reason);
    return cache;
  }

  const live = fromCurrent(ok(current) || []);
  const liveSyms = new Set(live.map((i) => i.symbol));
  const up = fromUpcoming(ok(upcoming) || []).filter((i) => !liveSyms.has(i.symbol));
  const pastRows = fromPast(ok(past) || []).filter((i) => !liveSyms.has(i.symbol));
  const byDateDesc = (k) => (a, b) => String(b[k] || "").localeCompare(String(a[k] || ""));

  cache = {
    as_of: new Date().toISOString(),
    live,
    upcoming: up.sort((a, b) => String(a.open_date || "").localeCompare(String(b.open_date || ""))),
    // Closed: bidding is over but the share has not listed yet.
    closed: pastRows.filter((i) => !i.listing_date).sort(byDateDesc("close_date")).slice(0, 30),
    listed: pastRows.filter((i) => i.listing_date).sort(byDateDesc("listing_date")).slice(0, 120),
  };
  return cache;
}

export function getIpos() {
  return cache;
}

export function startIpoRefresh() {
  if (timer) return;
  refreshIpos().catch((err) => console.error("[ipo] initial refresh error", err.message || err));
  timer = setInterval(() => refreshIpos().catch(() => {}), REFRESH_MS);
  timer.unref?.();
}

export function stopIpoRefresh() {
  clearInterval(timer);
  timer = null;
}
