import { useEffect, useMemo, useState } from "react";
import { get } from "../lib/api";
import { fmtInr, fmtPct, fmtSigned, dirOf } from "../lib/format";
import { DonutChart, GroupedBars, HBars, LineChart, compact } from "./Charts";

const tone = (v) => (dirOf(v) === "flat" ? "" : dirOf(v));

function Stat({ label, value, sub, t }) {
  return (
    <div className={`stat${t === "up" ? " s-gain" : t === "down" ? " s-loss" : ""}`}>
      <div className="stat-l">{label}</div>
      <div className={`stat-v ${t || ""} mono`}>{value}</div>
      {sub != null && <div className={`stat-d ${t || ""}`}>{sub}</div>}
    </div>
  );
}

function Card({ title, note, children, wide }) {
  return (
    <div className={`card ov-card${wide ? " wide" : ""}`}>
      <div className="card-h">
        <span className="blk-t">{title}</span>
        <span className="sp" />
        {note && <span className="sec-note">{note}</span>}
      </div>
      <div className="ov-body">{children}</div>
    </div>
  );
}

// Combined view across every portfolio, from ONE request: /api/portfolios/overview
// returns every portfolio's summary and transactions with all holdings priced in a
// single batch. (It used to fire summary + transactions per portfolio, 2N requests
// that each re-fetched the same quotes and took minutes to settle.)
export function PortfolioOverview({ portfolios, onOpen, setMsg }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    let busy = false;
    const load = async () => {
      // A slow response must not stack another request on top of it every 30s.
      if (busy) return;
      busy = true;
      try {
        const d = await get("/api/portfolios/overview");
        const wanted = new Set(portfolios.map((p) => p.id));
        const rows = (d.portfolios || [])
          .filter((r) => wanted.has(r.portfolio.id))
          .map((r) => ({ p: r.portfolio, summary: r.summary, txns: r.transactions || [] }));
        if (alive) setData(rows);
      } catch (err) {
        if (alive) setMsg?.(`Couldn't load overview: ${err.message}`, true);
      } finally {
        busy = false;
      }
    };
    load();
    const t = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [portfolios, setMsg]);

  const v = useMemo(() => {
    if (!data) return null;
    const sum = (f) => data.reduce((s, r) => s + (f(r.summary.totals) || 0), 0);
    const invested = sum((t) => t.invested);
    const value = sum((t) => t.current_value);
    const pnl = value - invested;
    const day = sum((t) => t.day_pnl);
    const realized = sum((t) => t.realized_pnl);

    // Merge the same stock held in several portfolios.
    const bySym = new Map();
    for (const r of data)
      for (const h of r.summary.holdings) {
        const cur = bySym.get(h.symbol) || { symbol: h.symbol, invested: 0, value: 0, qty: 0 };
        cur.invested += h.invested || 0;
        cur.value += h.value || 0;
        cur.qty += h.qty || 0;
        bySym.set(h.symbol, cur);
      }
    const holdings = [...bySym.values()].map((h) => ({ ...h, pnl: h.value - h.invested, pct: h.invested ? ((h.value - h.invested) / h.invested) * 100 : 0 }));

    const bySector = new Map();
    for (const r of data)
      for (const a of r.summary.allocation?.by_sector || []) bySector.set(a.label, (bySector.get(a.label) || 0) + (a.value || 0));

    // Capital deployed over time: running total of buys minus sells by date.
    const flows = new Map();
    for (const r of data)
      for (const t of r.txns) {
        const amt = t.qty * t.price + (t.fees || 0);
        flows.set(t.date, (flows.get(t.date) || 0) + (t.side === "BUY" ? amt : -amt));
      }
    let run = 0;
    const timeline = [...flows.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([d, amt]) => ({ t: new Date(`${d}T00:00:00`).getTime(), v: (run += amt) }));
    if (timeline.length) timeline.push({ t: Date.now(), v: run });

    return { invested, value, pnl, pnlPct: invested ? (pnl / invested) * 100 : null, day, realized, holdings, bySector, timeline };
  }, [data]);

  if (!data || !v) return <div className="empty-pane">Loading overview…</div>;

  const perPf = data.map((r) => ({ id: r.p.id, name: r.p.name, ...r.summary.totals, count: r.summary.holdings.length }));
  const topHoldings = [...v.holdings].sort((a, b) => b.value - a.value).slice(0, 10);
  const movers = [...v.holdings].sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl)).slice(0, 10);

  return (
    <>
      <div className="stat-row">
        <Stat label="Total invested" value={fmtInr(v.invested, 0)} sub={`${data.length} portfolios`} />
        <Stat label="Current value" value={fmtInr(v.value, 0)} />
        <Stat label="Unrealised P&L" value={fmtSigned(v.pnl, 0)} sub={fmtPct(v.pnlPct)} t={tone(v.pnl)} />
        <Stat label="Day P&L" value={fmtSigned(v.day, 0)} t={tone(v.day)} />
        <Stat label="Realised P&L" value={fmtSigned(v.realized, 0)} t={tone(v.realized)} />
      </div>

      <div className="ov-grid">
        <Card title="Value by portfolio" note="Hover a slice">
          <DonutChart
            centerLabel="Total value"
            data={perPf.map((p) => ({ label: p.name, value: p.current_value }))}
          />
        </Card>

        <Card title="Invested vs current value" note="Per portfolio">
          <GroupedBars
            series={[
              { key: "inv", label: "Invested", color: "var(--cat-1)" },
              { key: "val", label: "Current value", color: "var(--cat-2)" },
            ]}
            data={perPf.map((p) => ({
              label: p.name,
              values: { inv: p.invested, val: p.current_value },
              note: `P&L ${fmtSigned(p.pnl, 0)} (${fmtPct(p.pnl_pct)})`,
            }))}
          />
        </Card>

        <Card title="Capital deployed over time" note="Cumulative buys less sells" wide>
          <LineChart points={v.timeline} color="var(--cat-1)" />
        </Card>

        <Card title="Top 10 holdings" note="By current value, all portfolios merged">
          <HBars
            items={topHoldings.map((h) => ({
              label: h.symbol,
              value: h.value,
              display: compact(h.value),
              sub: `${fmtSigned(h.pnl, 0)} (${fmtPct(h.pct)}) · invested ${compact(h.invested)}`,
            }))}
          />
        </Card>

        <Card title="Biggest gains and losses" note="Absolute P&L">
          <HBars
            items={movers.map((h) => ({
              label: h.symbol,
              value: h.pnl,
              display: fmtSigned(h.pnl, 0),
              sub: `${fmtPct(h.pct)} on ${compact(h.invested)} invested`,
              tone: h.pnl >= 0 ? "up" : "down",
            }))}
          />
        </Card>

        <Card title="Sector mix" note="Combined">
          <DonutChart centerLabel="Total" data={[...v.bySector.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)} />
        </Card>

        <Card title="Day P&L by portfolio" note="Today's move">
          <HBars
            items={[...perPf]
              .sort((a, b) => Math.abs(b.day_pnl) - Math.abs(a.day_pnl))
              .map((p) => ({
                label: p.name,
                value: p.day_pnl,
                display: fmtSigned(p.day_pnl, 0),
                tone: p.day_pnl >= 0 ? "up" : "down",
              }))}
          />
        </Card>
      </div>

      <div className="card" style={{ flex: "0 0 auto" }}>
        <div className="card-h">
          <span className="blk-t">All portfolios</span>
          <span className="sp" />
          <span className="sec-note">Click a row to open it</span>
        </div>
        <div className="tbl">
          <table className="pf-tbl">
            <thead>
              <tr>
                <th>Portfolio</th>
                <th className="r">Holdings</th>
                <th className="r">Invested</th>
                <th className="r">Value</th>
                <th className="r">P&amp;L</th>
                <th className="r">Day</th>
              </tr>
            </thead>
            <tbody>
              {perPf.map((p) => (
                <tr key={p.id} className="pf-row" onClick={() => onOpen(String(p.id))}>
                  <td>
                    <b>{p.name}</b>
                  </td>
                  <td className="r mono">{p.count}</td>
                  <td className="r mono">{fmtInr(p.invested, 0)}</td>
                  <td className="r mono">{fmtInr(p.current_value, 0)}</td>
                  <td className={`r mono ${tone(p.pnl)}`}>
                    {fmtSigned(p.pnl, 0)} <span className="chg-sub">{fmtPct(p.pnl_pct)}</span>
                  </td>
                  <td className={`r mono ${tone(p.day_pnl)}`}>{fmtSigned(p.day_pnl, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
