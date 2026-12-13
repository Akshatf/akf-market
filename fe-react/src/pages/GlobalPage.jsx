// RECONSTRUCTED
import { useMemo, useState } from "react";
import { fmtNum, fmtPct, dirOf, isNum, fmtDuration } from "../lib/format";

// Global markets: live cards for the "global" quote list, plus the open/closed
// state and next session of each exchange.
export function GlobalPage({ master, markets }) {
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (master?.global || []).filter(
      (r) => !needle || r.symbol.toLowerCase().includes(needle) || (r.sector || "").toLowerCase().includes(needle)
    );
  }, [master, q]);

  return (
    <div className="page solo on" id="page-global">
      <div className="page-scroll">
        <div className="card" style={{ flex: "0 0 auto" }}>
          <div className="card-h">
            <span>Markets</span>
            <span className="cnt">{markets.length}</span>
            <span className="sp" />
            <span className="sec-note">Exchange hours and next session</span>
          </div>
          <div className="grid g3" style={{ padding: 16 }}>
            {markets.map((m) => (
              <div key={m.key} className="gcard mcard">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <span className="lbl">{m.label}</span>
                  <span className={`mstate${m.is_open ? " open" : ""}`}>
                    <span className="d" />
                    {m.is_open ? "Open" : "Closed"}
                  </span>
                </div>
                <div className="mrow">
                  <span className="k">Local time</span>
                  <span className="v mono">{m.local_time || "—"}</span>
                </div>
                <div className="mrow">
                  <span className="k">Hours</span>
                  <span className="v mono">
                    {m.opens_at || "—"} – {m.closes_at || "—"}
                  </span>
                </div>
                {!m.is_open && (
                  <div className="mrow">
                    <span className="k">Opens in</span>
                    <span className="v mono">{fmtDuration(m.ms_until_open) || "—"}</span>
                  </div>
                )}
                {m.timezone && <div className="feed">{m.timezone}</div>}
              </div>
            ))}
            {!markets.length && <div className="empty-pane">No market data yet.</div>}
          </div>
        </div>

        <div className="card" style={{ flex: "0 0 auto" }}>
          <div className="card-h">
            <span>Global indices &amp; commodities</span>
            <span className="cnt">{rows.length}</span>
            <span className="sp" />
            <input className="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="grid g3" style={{ padding: 16 }}>
            {rows.map((r) => {
              const d = dirOf(r.pct_change);
              return (
                <div key={r.symbol} className="gcard">
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span className="lbl">{r.symbol}</span>
                    {r.sector && <span className="region-tag">{r.sector}</span>}
                  </div>
                  <div className="val mono">{fmtNum(r.price)}</div>
                  <div className={`sub ${d === "flat" ? "" : d} mono`}>
                    {fmtPct(r.pct_change)}
                    {isNum(r.price) && isNum(r.prev_close) && (
                      <span className="feed" style={{ marginLeft: 8 }}>
                        prev {fmtNum(r.prev_close)}
                      </span>
                    )}
                  </div>
                  <div className="foot mono">
                    <span>
                      Day {fmtNum(r.day_low)} – {fmtNum(r.day_high)}
                    </span>
                    <span>
                      52W {fmtNum(r.week_low)} – {fmtNum(r.week_high)}
                    </span>
                  </div>
                </div>
              );
            })}
            {!rows.length && <div className="empty-pane">{master ? "Nothing to show." : "Loading…"}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
