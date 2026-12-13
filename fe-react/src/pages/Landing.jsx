import { useEffect, useState } from "react";
import { Show, SignInButton, UserButton } from "@clerk/react";
import { get } from "../lib/api";
import { fmtNum, fmtPct, dirOf, isNum } from "../lib/format";

const FEATURES = [
  ["📊", "watchlist", "Live watchlist", "NSE stocks and ETFs with day change, 52-week range and sector grouping, refreshed every 30 seconds."],
  ["🔔", "alerts", "Smart alerts", "Periodic snapshots per stock and threshold alerts when a stock moves past your limit. Delivered as browser push, 5 seconds apart."],
  ["💼", "portfolio", "Portfolio tracking", "Holdings, average price, day P&L and allocation by stock and sector, with a value history chart."],
  ["💰", "profits", "Profit ledger", "Record sales, see realised profit by financial year, holding term and an estimated tax figure."],
  ["🚀", "ipos", "IPO radar", "Live, upcoming and listed issues with subscription status and closing-day reminders."],
  ["🌍", "global", "Global markets", "Track world indices and open/close status across exchanges in one place."],
];

const RANGES = [
  ["1d", "1D"],
  ["1w", "1W"],
  ["1m", "1M"],
  ["6m", "6M"],
  ["1y", "1Y"],
  ["5y", "5Y"],
];

function Spark({ points }) {
  if (!points || points.length < 2) return <div className="lp-chart lp-chart-empty">Loading chart…</div>;
  const W = 400;
  const H = 150;
  const vs = points.map((p) => p.v);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const span = hi - lo || 1;
  const xy = points.map((p, i) => [(i / (points.length - 1)) * W, H - 10 - ((p.v - lo) / span) * (H - 30)]);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const up = vs[vs.length - 1] >= vs[0];
  const c = up ? "#00d09c" : "#eb5b3c";
  const id = up ? "lpg-up" : "lpg-dn";
  return (
    <svg className="lp-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c} stopOpacity=".32" />
          <stop offset="1" stopColor={c} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${W} ${H} L0 ${H}Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={c} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export default function Landing({ onEnter }) {
  const [idx, setIdx] = useState(null);
  const [master, setMaster] = useState(null);
  const [series, setSeries] = useState("NIFTY");
  const [range, setRange] = useState("1d");
  const [points, setPoints] = useState(null);
  const [pfName, setPfName] = useState("");

  useEffect(() => {
    let alive = true;
    const load = () =>
      get("/api/indices")
        .then((d) => alive && setIdx(d))
        .catch(() => {});
    load();
    const t = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    get("/api/quotes/master")
      .then(setMaster)
      .catch(() => {});
  }, []);

  // Portfolio history is daily only, so the intraday range maps onto the last month.
  useEffect(() => {
    let alive = true;
    setPoints(null);
    const done = (p) => alive && setPoints(p);
    if (series === "PORTFOLIO") {
      get("/api/portfolios")
        .then(async (r) => {
          const pf = (r.portfolios || [])[0];
          if (!pf) return done([]);
          setPfName(pf.name);
          const h = await get(`/api/portfolios/${pf.id}/history`);
          const all = (h.points || []).map((p) => ({ t: new Date(p.date).getTime(), v: p.value }));
          const days = { "1d": 7, "1w": 7, "1m": 31, "6m": 186, "1y": 366, "5y": 1830 }[range];
          done(all.filter((p) => p.t >= Date.now() - days * 864e5));
        })
        .catch(() => done([]));
    } else {
      get(`/api/index-history?key=${series}&range=${range}`)
        .then((d) => done(d.points || []))
        .catch(() => done([]));
    }
    return () => {
      alive = false;
    };
  }, [series, range]);

  const first = points?.[0]?.v;
  const last = points?.[points.length - 1]?.v;
  const chg = isNum(first) && isNum(last) && first ? ((last - first) / first) * 100 : null;
  const movers = [...(master?.stocks || [])]
    .filter((r) => isNum(r.pct_change) && isNum(r.price))
    .sort((a, b) => Math.abs(b.pct_change) - Math.abs(a.pct_change))
    .slice(0, 4);

  const open = Boolean(idx?.market_open);
  const list = (idx?.indices || []).slice(0, 6);

  return (
    <div className="lp">
      <div className="lp-in">
        <nav className="lp-nav">
          <div className="lp-brand">
            <div className="lp-logo">📈</div>
            <div>
              AKF
              <small>MARKET WATCH</small>
            </div>
          </div>
          <div className="lp-nav-r">
            <span className={`lp-status${open ? " open" : ""}`}>
              <i />
              {idx ? (open ? "Market open" : "Market closed") : "Connecting…"}
            </span>
            <Show when="signed-out">
              <SignInButton mode="modal">
                <button type="button" className="lp-btn sm ghost">Sign in</button>
              </SignInButton>
            </Show>
            <button type="button" className="lp-btn sm" onClick={() => onEnter()}>
              Open dashboard
            </button>
            <Show when="signed-in">
              <UserButton />
            </Show>
          </div>
        </nav>

        <header className="lp-hero">
          <div>
            <span className="lp-pill">● Built for Indian markets</span>
            <h1>
              Your money, <em>watched</em> every minute.
            </h1>
            <p className="lp-sub">
              Watchlist, portfolio, profits and IPOs in one dark, fast dashboard, with alerts that reach your browser
              the moment a stock moves.
            </p>
            <div className="lp-cta">
              <button type="button" className="lp-btn" onClick={() => onEnter()}>
                Get started →
              </button>
              <button
                type="button"
                className="lp-btn ghost"
                onClick={() => document.getElementById("lp-features")?.scrollIntoView({ behavior: "smooth" })}
              >
                See features
              </button>
            </div>
          </div>

          <div className="lp-mock">
            <div className="lp-tabs">
              {[["NIFTY", "Nifty 50"], ["SENSEX", "Sensex"], ["BANKNIFTY", "Bank Nifty"], ["PORTFOLIO", "My portfolio"]].map(([k, l]) => (
                <button key={k} type="button" className={series === k ? "on" : ""} onClick={() => setSeries(k)}>
                  {l}
                </button>
              ))}
            </div>
            <div className="lp-big">
              <strong>{isNum(last) ? (series === "PORTFOLIO" ? `₹${fmtNum(last, 0)}` : fmtNum(last)) : "—"}</strong>
              <span className={chg == null ? "" : chg >= 0 ? "up" : "dn"}>{fmtPct(chg)}</span>
              {series === "PORTFOLIO" && pfName && <em>{pfName}</em>}
            </div>
            {points && points.length === 0 ? (
              <div className="lp-chart lp-chart-empty">
                {series === "PORTFOLIO" ? "No portfolio history yet. Add transactions to see it." : "Chart unavailable right now."}
              </div>
            ) : (
              <Spark points={points} />
            )}
            <div className="lp-ranges">
              {RANGES.map(([k, l]) => (
                <button key={k} type="button" className={range === k ? "on" : ""} onClick={() => setRange(k)}>
                  {l}
                </button>
              ))}
            </div>
            {movers.length > 0 && (
              <div className="lp-rows">
                <div className="lp-mock-h">
                  <span>BIGGEST MOVERS TODAY</span>
                </div>
                {movers.map((r) => (
                  <div className="lp-row" key={r.symbol}>
                    <div>
                      <b>{r.symbol}</b>
                      <span>{r.sector}</span>
                    </div>
                    <div className="px">
                      <strong>₹{fmtNum(r.price)}</strong>
                      <span className={r.pct_change >= 0 ? "up" : "dn"}>{fmtPct(r.pct_change)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </header>

        {list.length > 0 && (
          <div className="lp-idx">
            {list.map((ix) => {
              const d = dirOf(ix.pct_change);
              return (
                <div key={ix.key}>
                  <div className="n">{ix.label}</div>
                  <div className="v">{isNum(ix.price) ? fmtNum(ix.price) : "—"}</div>
                  <div className={`c ${d === "up" ? "up" : d === "down" ? "dn" : ""}`}>{fmtPct(ix.pct_change)}</div>
                </div>
              );
            })}
          </div>
        )}

        <section className="lp-sec" id="lp-features">
          <div className="lp-in" style={{ padding: 0 }}>
            <h2>Everything you track, in one place</h2>
            <p>No tab-hopping between broker apps. Open it, see where you stand, get pinged when it matters.</p>
            <div className="lp-grid">
              {FEATURES.map(([ic, page, t, d]) => (
                <button type="button" className="lp-card" key={t} onClick={() => onEnter(page)}>
                  <div className="lp-ic">{ic}</div>
                  <h3>{t}</h3>
                  <p>{d}</p>
                  <span className="lp-go">Open →</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-band">
          <h2>Ready when the market opens at 9:15</h2>
          <p>Turn on browser notifications once and the alerts take care of the rest.</p>
          <button type="button" className="lp-btn" onClick={() => onEnter()}>
            Open dashboard →
          </button>
        </section>

        <footer className="lp-foot">AKF Market Watch · prices are delayed and for information only</footer>
      </div>
    </div>
  );
}
