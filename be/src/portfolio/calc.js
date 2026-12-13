// RECONSTRUCTED: average-cost position maths. Transactions are replayed oldest-first;
// a sell realises profit against the running average cost of the shares held.
export function computePositions(txns) {
  const sorted = [...txns].sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.created_at).localeCompare(String(b.created_at)));
  const map = new Map();
  const anomalies = [];

  for (const t of sorted) {
    const p = map.get(t.symbol) || { symbol: t.symbol, qty: 0, cost: 0, bought_qty: 0, bought_cost: 0, sold_qty: 0, sold_value: 0, realized: 0 };
    const fees = Number(t.fees) || 0;
    if (t.side === "BUY") {
      p.qty += t.qty;
      p.cost += t.qty * t.price + fees;
      p.bought_qty += t.qty;
      p.bought_cost += t.qty * t.price + fees;
    } else {
      if (t.qty > p.qty + 1e-9) {
        anomalies.push({ symbol: t.symbol, message: `Sold ${t.qty} on ${t.date} but only ${p.qty} were held.` });
      }
      const sellQty = Math.min(t.qty, p.qty);
      const avg = p.qty > 0 ? p.cost / p.qty : 0;
      p.realized += t.qty * t.price - fees - avg * sellQty;
      p.cost -= avg * sellQty;
      p.qty -= sellQty;
      p.sold_qty += t.qty;
      p.sold_value += t.qty * t.price - fees;
    }
    map.set(t.symbol, p);
  }
  return { positions: [...map.values()], anomalies };
}

export function allocationBySector(holdings) {
  const total = holdings.reduce((s, h) => s + (h.value || 0), 0);
  const by = new Map();
  for (const h of holdings) by.set(h.sector || "Unclassified", (by.get(h.sector || "Unclassified") || 0) + (h.value || 0));
  return [...by.entries()]
    .map(([label, value]) => ({ label, value: round(value), weight_pct: total ? round((value / total) * 100) : 0 }))
    .sort((a, b) => b.value - a.value);
}

export const round = (n, d = 2) => (n == null || !Number.isFinite(n) ? null : Number(n.toFixed(d)));
