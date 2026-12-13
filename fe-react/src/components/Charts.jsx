// Small dependency-free SVG charts with hover tooltips. Colours come from the
// --cat-N / --up / --down tokens so they follow the theme.
import { useRef, useState } from "react";
import { fmtInr, fmtNum } from "../lib/format";

export const catColor = (i) => `var(--cat-${(i % 6) + 1})`;

export function compact(v) {
  const a = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)}Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(2)}L`;
  if (a >= 1e3) return `${sign}₹${(a / 1e3).toFixed(1)}K`;
  return `${sign}₹${a.toFixed(0)}`;
}

function useTip() {
  const ref = useRef(null);
  const [tip, setTip] = useState(null);
  const show = (e, content) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, content });
  };
  return { ref, tip, show, hide: () => setTip(null) };
}

function Tip({ tip }) {
  if (!tip) return null;
  const flip = tip.x > tip.w * 0.6;
  return (
    <div
      className="ctip"
      style={{ left: tip.x, top: tip.y, transform: `translate(${flip ? "calc(-100% - 14px)" : "14px"}, 14px)` }}
    >
      {tip.content}
    </div>
  );
}

// ---------------------------------------------------------------- Donut
export function DonutChart({ data, centerLabel = "Total", format = compact }) {
  const { ref, tip, show, hide } = useTip();
  const [hot, setHot] = useState(null);
  const items = data.filter((d) => d.value > 0);
  const total = items.reduce((s, d) => s + d.value, 0);
  if (!total) return <div className="chart-empty">No data yet.</div>;

  const R = 78;
  const C = 2 * Math.PI * R;
  let acc = 0;
  const cur = hot != null ? items[hot] : null;

  return (
    <div className="donut-wrap" ref={ref} onMouseLeave={() => { hide(); setHot(null); }}>
      <svg viewBox="0 0 220 220" className="donut">
        <g transform="rotate(-90 110 110)">
          {items.map((d, i) => {
            const len = (d.value / total) * C;
            const el = (
              <circle
                key={d.label}
                cx="110"
                cy="110"
                r={R}
                fill="none"
                stroke={d.color || catColor(i)}
                strokeWidth={hot === i ? 34 : 26}
                strokeDasharray={`${Math.max(len - 1.5, 0)} ${C - Math.max(len - 1.5, 0)}`}
                strokeDashoffset={-acc}
                opacity={hot == null || hot === i ? 1 : 0.35}
                style={{ transition: "stroke-width .15s, opacity .15s", cursor: "pointer" }}
                onMouseEnter={() => setHot(i)}
                onMouseMove={(e) =>
                  show(
                    e,
                    <>
                      <b>{d.label}</b>
                      <div>{format(d.value)}</div>
                      <div className="mut">{((d.value / total) * 100).toFixed(1)}%</div>
                    </>
                  )
                }
                onMouseLeave={() => { setHot(null); hide(); }}
              />
            );
            acc += len;
            return el;
          })}
        </g>
        <text x="110" y="102" textAnchor="middle" className="donut-l">
          {cur ? cur.label : centerLabel}
        </text>
        <text x="110" y="126" textAnchor="middle" className="donut-v">
          {format(cur ? cur.value : total)}
        </text>
        {cur && (
          <text x="110" y="144" textAnchor="middle" className="donut-l">
            {((cur.value / total) * 100).toFixed(1)}%
          </text>
        )}
      </svg>
      <div className="legend">
        {items.map((d, i) => (
          <div
            key={d.label}
            className={`lg-i${hot === i ? " on" : ""}`}
            onMouseEnter={() => setHot(i)}
            onMouseLeave={() => setHot(null)}
          >
            <i style={{ background: d.color || catColor(i) }} />
            <span className="lg-n">{d.label}</span>
            <span className="lg-p mono">{((d.value / total) * 100).toFixed(1)}%</span>
          </div>
        ))}
      </div>
      <Tip tip={tip} />
    </div>
  );
}

// ---------------------------------------------------------------- Grouped bars
// series: [{ key, label, color }]; data: [{ label, values: { [key]: number } }]
export function GroupedBars({ data, series }) {
  const { ref, tip, show, hide } = useTip();
  const [hot, setHot] = useState(null);
  if (!data.length) return <div className="chart-empty">No data yet.</div>;

  const W = 640;
  const H = 280;
  const pad = { l: 58, r: 12, t: 12, b: 46 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const max = Math.max(1, ...data.flatMap((d) => series.map((s) => d.values[s.key] || 0)));
  const step = 10 ** Math.floor(Math.log10(max));
  const top = Math.ceil(max / step) * step;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => top * f);
  const gw = iw / data.length;
  const bw = Math.min(30, (gw * 0.7) / series.length);

  return (
    <div className="chart-box" ref={ref} onMouseLeave={() => { hide(); setHot(null); }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg">
        {ticks.map((t) => {
          const y = pad.t + ih - (t / top) * ih;
          return (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y} y2={y} className="grid" />
              <text x={pad.l - 8} y={y + 4} textAnchor="end" className="axis">
                {compact(t)}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const gx = pad.l + i * gw + gw / 2;
          return (
            <g
              key={d.label}
              onMouseEnter={() => setHot(i)}
              onMouseMove={(e) =>
                show(
                  e,
                  <>
                    <b>{d.label}</b>
                    {series.map((s) => (
                      <div key={s.key}>
                        <i className="dot" style={{ background: s.color }} />
                        {s.label}: {fmtInr(d.values[s.key] || 0, 0)}
                      </div>
                    ))}
                    {d.note && <div className="mut">{d.note}</div>}
                  </>
                )
              }
            >
              <rect x={pad.l + i * gw} y={pad.t} width={gw} height={ih} fill="transparent" />
              {hot === i && <rect x={pad.l + i * gw + 2} y={pad.t} width={gw - 4} height={ih} className="hover-band" />}
              {series.map((s, k) => {
                const v = d.values[s.key] || 0;
                const h = (v / top) * ih;
                const x = gx - (series.length * bw) / 2 + k * bw;
                return (
                  <rect key={s.key} x={x} y={pad.t + ih - h} width={bw - 2} height={h} rx="3" fill={s.color} opacity={hot == null || hot === i ? 1 : 0.45} />
                );
              })}
              <text x={gx} y={H - 22} textAnchor="middle" className="axis">
                {d.label.length > 11 ? `${d.label.slice(0, 10)}…` : d.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="legend row">
        {series.map((s) => (
          <div className="lg-i" key={s.key}>
            <i style={{ background: s.color }} />
            <span className="lg-n">{s.label}</span>
          </div>
        ))}
      </div>
      <Tip tip={tip} />
    </div>
  );
}

// ---------------------------------------------------------------- Horizontal bars
// items: [{ label, value, display, sub, tone }]
export function HBars({ items }) {
  const { ref, tip, show, hide } = useTip();
  if (!items.length) return <div className="chart-empty">No data yet.</div>;
  const max = Math.max(1, ...items.map((i) => Math.abs(i.value)));
  return (
    <div className="hbars" ref={ref} onMouseLeave={hide}>
      {items.map((it, i) => (
        <div
          className="hb-row"
          key={it.label}
          onMouseMove={(e) =>
            show(
              e,
              <>
                <b>{it.label}</b>
                <div>{it.display}</div>
                {it.sub && <div className="mut">{it.sub}</div>}
              </>
            )
          }
        >
          <span className="hb-n">{it.label}</span>
          <div className="hb-track">
            <i
              style={{
                width: `${Math.max(2, (Math.abs(it.value) / max) * 100)}%`,
                background: it.tone === "down" ? "var(--down)" : it.tone === "up" ? "var(--up)" : catColor(i),
              }}
            />
          </div>
          <span className={`hb-v mono ${it.tone || ""}`}>{it.display}</span>
        </div>
      ))}
      <Tip tip={tip} />
    </div>
  );
}

// ---------------------------------------------------------------- Line / area
// points: [{ t: ms, v: number }]
export function LineChart({ points, format = (v) => fmtInr(v, 0), color = "var(--up)" }) {
  const { ref, tip, show, hide } = useTip();
  const [hi, setHi] = useState(null);
  if (!points || points.length < 2) return <div className="chart-empty">Not enough data points yet.</div>;

  const W = 640;
  const H = 260;
  const pad = { l: 58, r: 14, t: 14, b: 28 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const vs = points.map((p) => p.v);
  const lo = Math.min(...vs);
  const hiV = Math.max(...vs);
  const span = hiV - lo || 1;
  const lo2 = lo - span * 0.08;
  const span2 = span * 1.16;
  const X = (t) => pad.l + ((t - t0) / (t1 - t0 || 1)) * iw;
  const Y = (v) => pad.t + ih - ((v - lo2) / span2) * ih;

  const line = points.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(" ");
  const area = `${line} L${X(t1)} ${pad.t + ih} L${X(t0)} ${pad.t + ih}Z`;
  const ticks = [0, 0.5, 1].map((f) => lo2 + span2 * f);
  const dateTicks = [t0, t0 + (t1 - t0) / 2, t1];
  const fmtD = (t) => new Date(t).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });

  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * W;
    const t = t0 + ((fx - pad.l) / iw) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i].t - t) < Math.abs(points[best].t - t)) best = i;
    setHi(best);
    show(
      e,
      <>
        <b>{new Date(points[best].t).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</b>
        <div>{format(points[best].v)}</div>
      </>
    );
  };

  return (
    <div className="chart-box" ref={ref} onMouseLeave={() => { hide(); setHi(null); }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" onMouseMove={onMove}>
        <defs>
          <linearGradient id="lcg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity=".28" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={Y(t)} y2={Y(t)} className="grid" />
            <text x={pad.l - 8} y={Y(t) + 4} textAnchor="end" className="axis">
              {compact(t)}
            </text>
          </g>
        ))}
        {dateTicks.map((t, i) => (
          <text key={t} x={X(t)} y={H - 8} textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"} className="axis">
            {fmtD(t)}
          </text>
        ))}
        <path d={area} fill="url(#lcg)" />
        <path d={line} fill="none" stroke={color} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
        {hi != null && (
          <g>
            <line x1={X(points[hi].t)} x2={X(points[hi].t)} y1={pad.t} y2={pad.t + ih} className="cross" />
            <circle cx={X(points[hi].t)} cy={Y(points[hi].v)} r="5" fill={color} stroke="var(--surface)" strokeWidth="2" />
          </g>
        )}
      </svg>
      <Tip tip={tip} />
    </div>
  );
}

export { fmtNum };
