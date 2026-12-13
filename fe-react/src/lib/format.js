// RECONSTRUCTED
// Small display helpers shared by the rebuilt pages.
export const isNum = (v) => typeof v === "number" && Number.isFinite(v);

export function fmtNum(v, digits = 2) {
  if (!isNum(v)) return "—";
  return v.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtInr(v, digits = 2) {
  if (!isNum(v)) return "—";
  return `₹${fmtNum(v, digits)}`;
}

export function fmtPct(v, digits = 2) {
  if (!isNum(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`;
}

export function fmtSigned(v, digits = 2) {
  if (!isNum(v)) return "—";
  return `${v > 0 ? "+" : v < 0 ? "-" : ""}₹${fmtNum(Math.abs(v), digits)}`;
}

export const dirOf = (v) => (!isNum(v) || v === 0 ? "flat" : v > 0 ? "up" : "down");

export function fmtDate(s) {
  if (!s) return "—";
  const d = new Date(String(s).length <= 10 ? `${s}T00:00:00` : s);
  if (Number.isNaN(d.getTime())) return String(s);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function todayKey() {
  const ist = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const p = (n) => String(n).padStart(2, "0");
  return `${ist.getFullYear()}-${p(ist.getMonth() + 1)}-${p(ist.getDate())}`;
}

export function fmtDuration(ms) {
  if (!isNum(ms) || ms < 0) return "";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}
