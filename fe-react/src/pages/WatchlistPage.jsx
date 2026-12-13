// RECONSTRUCTED: lines 1-439 of this file were lost; the head (imports, helpers,
// PageNumbers / WatchPopover / RowMenu, state, handlers and the JSX down to
// the table body) was rebuilt from usage evidence. The tail below is original.
import { useEffect, useMemo, useRef, useState } from "react";
import { del, get, patch } from "../lib/api";
import { AddSymbol } from "../components/AddSymbol";
import { NotifyBlock } from "../components/NotifyBlock";
import { fmtNum, fmtPct, dirOf, isNum } from "../lib/format";

const PAGE_SIZE = 25;
const ORDER_KEY = "akf-custom-order";
const SIDE_KEY = "akf-wl-side";
// Below this width the alerts panel is a slide-over drawer instead of a column.
const NARROW_MQ = "(max-width: 1150px)";

function useMedia(query) {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const fn = () => setOn(mq.matches);
    fn();
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, [query]);
  return on;
}
const DEFAULT_PERIODIC = 30;
const DEFAULT_THRESHOLD = 5;

function loadOrder() {
  try {
    return JSON.parse(localStorage.getItem(ORDER_KEY)) || {};
  } catch {
    return {};
  }
}

// Position (0-100) of v inside [lo, hi]; null if it cannot be placed.
function posIn(v, lo, hi) {
  if (!isNum(v) || !isNum(lo) || !isNum(hi) || hi <= lo) return null;
  return Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
}

const SORTS = {
  symbol: (r) => r.symbol,
  price: (r) => r.price,
  pct_change: (r) => r.pct_change,
  pct_from_open: (r) => r.pct_from_open,
  week: (r) => posIn(r.price, r.week_low, r.week_high),
};

// Page-number buttons with ellipsis gaps: 1 … 4 5 6 … 20
function PageNumbers({ page, pages, onGo }) {
  const items = [];
  const want = new Set([1, pages, page - 1, page, page + 1]);
  let prev = 0;
  for (let n = 1; n <= pages; n++) {
    if (!want.has(n)) continue;
    if (n - prev > 1) items.push({ gap: true, key: `g${n}` });
    items.push({ n, key: `n${n}` });
    prev = n;
  }
  return (
    <div className="pg-pages">
      {items.map((it) =>
        it.gap ? (
          <span key={it.key} className="pg-n gap">
            …
          </span>
        ) : (
          <button
            key={it.key}
            type="button"
            className={`pg-n${it.n === page ? " on" : ""}`}
            onClick={() => onGo(it.n)}
          >
            {it.n}
          </button>
        )
      )}
    </div>
  );
}

// "Watch" popover on a row: tick periodic and/or threshold alerts for the symbol,
// set the value, save. Existing alerts show ticked and can be edited or unticked.
function WatchPopover({ symbol, alerts }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef(null);
  const per = alerts.periodic.find((a) => a.symbol === symbol);
  const thr = alerts.threshold.find((a) => a.symbol === symbol);
  const [st, setSt] = useState({ p: false, pv: "", t: false, tv: "" });

  useEffect(() => {
    if (!open) return undefined;
    setSt({
      p: Boolean(per),
      pv: String(per ? per.interval_minutes : DEFAULT_PERIODIC),
      t: Boolean(thr),
      tv: String(thr ? thr.threshold_percent : DEFAULT_THRESHOLD),
    });
    const onDoc = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const save = async () => {
    setBusy(true);
    const pv = parseInt(st.pv, 10);
    const tv = parseFloat(st.tv);
    if (st.p && pv > 0) {
      if (!per) await alerts.add("periodic", symbol, pv);
      else if (per.interval_minutes !== pv) await alerts.update("periodic", per.id, pv);
    } else if (!st.p && per) await alerts.remove("periodic", per.id);
    if (st.t && tv > 0) {
      if (!thr) await alerts.add("threshold", symbol, tv);
      else if (thr.threshold_percent !== tv) await alerts.update("threshold", thr.id, tv);
    } else if (!st.t && thr) await alerts.remove("threshold", thr.id);
    setBusy(false);
    setOpen(false);
  };

  const watched = Boolean(per || thr);
  return (
    <span className="wrap-watch" ref={wrapRef}>
      <button
        type="button"
        className="watch"
        style={watched ? { opacity: 1, color: "var(--violet)", borderColor: "var(--violet)" } : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {watched ? "Watching" : "Watch"}
      </button>
      {open && (
        <div className="wpop">
          <div className="wpop-t">Alerts for {symbol}</div>
          <label className="wopt">
            <input type="checkbox" checked={st.p} onChange={(e) => setSt((s) => ({ ...s, p: e.target.checked }))} />
            <span className="wl">
              <span className="wn">Periodic snapshot</span>
              <span className="wd">every N minutes</span>
            </span>
            <input
              className="wv"
              type="number"
              min="1"
              disabled={!st.p}
              value={st.pv}
              onChange={(e) => setSt((s) => ({ ...s, pv: e.target.value }))}
            />
          </label>
          <label className="wopt">
            <input type="checkbox" checked={st.t} onChange={(e) => setSt((s) => ({ ...s, t: e.target.checked }))} />
            <span className="wl">
              <span className="wn">Threshold breach</span>
              <span className="wd">move of N percent</span>
            </span>
            <input
              className="wv"
              type="number"
              min="0.1"
              step="0.1"
              disabled={!st.t}
              value={st.tv}
              onChange={(e) => setSt((s) => ({ ...s, tv: e.target.value }))}
            />
          </label>
          <div className="wpop-a">
            <button type="button" className="b gh" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="button" className={`b${busy ? " ld" : ""}`} disabled={busy} onClick={save}>
              Save
            </button>
          </div>
        </div>
      )}
    </span>
  );
}

// "..." row menu. Every symbol can be removed from the watchlist; user-added (custom)
// symbols can also change sector or move between lists.
function RowMenu({ row, onChanged, setMsg }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [sectors, setSectors] = useState([]);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) {
      setConfirm(false);
      return undefined;
    }
    if (row.custom) {
      get("/api/sectors")
        .then((d) => setSectors(d.sectors || []))
        .catch(() => setSectors([]));
    }
    const onDoc = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("touchstart", onDoc);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("touchstart", onDoc);
    };
  }, [open, row.custom]);

  const url = `/api/symbols/${encodeURIComponent(row.symbol)}`;
  const run = async (fn, okText) => {
    try {
      await fn();
      setMsg(okText);
      setOpen(false);
      onChanged?.();
    } catch (err) {
      setMsg(err.message || "Failed.", true);
    }
  };

  const other = row.list === "etfs" ? "stocks" : "etfs";
  return (
    <span className="wrap-watch" ref={wrapRef}>
      <button type="button" className="row-dots" title="More" aria-label={`More actions for ${row.symbol}`} onClick={() => setOpen((o) => !o)}>
        ⋯
      </button>
      {open && (
        <div className="wpop cmenu">
          <div className="wpop-t">{row.symbol}</div>
          {row.custom && (
            <>
              <select
                className="sel"
                style={{ width: "100%", marginBottom: 6 }}
                value={row.sector || ""}
                onChange={(e) => run(() => patch(url, { sector: e.target.value }), `${row.symbol} moved to ${e.target.value}.`)}
              >
                {[...new Set([row.sector, ...sectors].filter(Boolean))].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="cm-i"
                onClick={() => run(() => patch(url, { list: other }), `${row.symbol} moved to ${other === "etfs" ? "ETFs" : "Stocks"}.`)}
              >
                Move to {other === "etfs" ? "ETFs" : "Stocks"}
              </button>
            </>
          )}
          {confirm ? (
            <div className="cm-confirm">
              <span>Remove {row.symbol}?</span>
              <button type="button" className="ibtn" onClick={() => setConfirm(false)}>
                Cancel
              </button>
              <button type="button" className="ibtn danger" onClick={() => run(() => del(url), `${row.symbol} removed from the watchlist.`)}>
                Remove
              </button>
            </div>
          ) : (
            <button type="button" className="cm-i danger" onClick={() => setConfirm(true)}>
              Remove from watchlist
            </button>
          )}
        </div>
      )}
    </span>
  );
}

function RangeBar({ row }) {
  const { price, day_low: dl, day_high: dh, week_low: wl, week_high: wh } = row;
  if (!isNum(wl) || !isNum(wh) || wh <= wl) return <span className="na">—</span>;
  const m = posIn(price, wl, wh);
  const dlp = posIn(dl, wl, wh);
  const dhp = posIn(dh, wl, wh);
  return (
    <div className="bar-c">
      <div className="bar-n mono">
        <span>{fmtNum(wl)}</span>
        <span>{fmtNum(wh)}</span>
      </div>
      <div className="bar">
        <div className="bar-f" />
        {dlp !== null && dhp !== null && (
          <div className="bar-day" style={{ left: `${dlp}%`, width: `${Math.max(1, dhp - dlp)}%` }} />
        )}
      </div>
      {m !== null && (
        <div style={{ position: "relative", width: 132, height: 0 }}>
          <div className="bar-m" style={{ left: `calc(${m}% - 1.5px)`, top: -12 }} />
        </div>
      )}
    </div>
  );
}

export function WatchlistPage({ master, alerts, setMsg, onSymbolsChanged }) {
  const [tab, setTab] = useState("stocks");
  const [q, setQ] = useState("");
  const [sector, setSector] = useState("All");
  const [sort, setSort] = useState({ key: "custom", dir: "asc" });
  const [page, setPage] = useState(1);
  const [sideOpen, setSideOpen] = useState(() => {
    try {
      return localStorage.getItem(SIDE_KEY) !== "0";
    } catch {
      return true;
    }
  });
  // The drawer (narrow screens) is not persisted: it should never open by itself on load.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const narrow = useMedia(NARROW_MQ);
  const sideVisible = narrow ? drawerOpen : sideOpen;
  const [customOrder, setCustomOrder] = useState(loadOrder);
  const [dropTarget, setDropTarget] = useState(null); // { sym, pos: "above" | "below" }
  const [overKind, setOverKind] = useState(null);
  const [pending, setPending] = useState(null); // { kind, symbol, value }
  const dragSym = useRef(null);

  const all = master?.[tab] || [];
  const counts = { stocks: master?.stocks?.length || 0, etfs: master?.etfs?.length || 0 };

  useEffect(() => {
    setPage(1);
  }, [tab, q, sector, sort]);

  useEffect(() => {
    setSector("All");
  }, [tab]);

  const sectors = useMemo(() => {
    const m = new Map();
    all.forEach((r) => m.set(r.sector || "Other", (m.get(r.sector || "Other") || 0) + 1));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [all]);

  // Every row of this tab in the active sort order (before search / sector filter),
  // so a drag-reorder always works from what is on screen.
  const ordered = useMemo(() => {
    const list = [...all];
    if (sort.key === "custom") {
      const idx = new Map((customOrder[tab] || []).map((s, i) => [s, i]));
      return list
        .map((r, i) => ({ r, i }))
        .sort((a, b) => (idx.has(a.r.symbol) ? idx.get(a.r.symbol) : 1e6 + a.i) - (idx.has(b.r.symbol) ? idx.get(b.r.symbol) : 1e6 + b.i))
        .map((x) => x.r);
    }
    const get_ = SORTS[sort.key];
    const dir = sort.dir === "asc" ? 1 : -1;
    return list.sort((a, b) => {
      const x = get_(a);
      const y = get_(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1; // missing values always last
      if (y == null) return -1;
      return (typeof x === "string" ? x.localeCompare(y) : x - y) * dir;
    });
  }, [all, sort, customOrder, tab]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return ordered.filter(
      (r) =>
        (sector === "All" || (r.sector || "Other") === sector) &&
        (!needle || r.symbol.toLowerCase().includes(needle) || (r.sector || "").toLowerCase().includes(needle))
    );
  }, [ordered, q, sector]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pages);
  const start = (safePage - 1) * PAGE_SIZE;
  const pageRows = rows.slice(start, start + PAGE_SIZE);

  const toggleSort = (key) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "symbol" ? "asc" : "desc" }));

  const th = (key, label) => (
    <th className={`sortable${sort.key === key ? " sorted" : ""}`} onClick={() => toggleSort(key)}>
      {label}
      <span className="ar">{sort.key === key ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}</span>
    </th>
  );

  // ---- drag a row: reorder within the table, or drop on a sidebar list to alert ----
  const onRowDrop = (targetSym, pos) => {
    const from = dragSym.current;
    dragSym.current = null;
    setDropTarget(null);
    if (!from || from === targetSym) return;
    const base = ordered.map((r) => r.symbol).filter((s) => s !== from);
    const at = base.indexOf(targetSym);
    if (at < 0) return;
    base.splice(pos === "below" ? at + 1 : at, 0, from);
    const next = { ...customOrder, [tab]: base };
    setCustomOrder(next);
    setSort({ key: "custom", dir: "asc" });
    try {
      localStorage.setItem(ORDER_KEY, JSON.stringify(next));
    } catch {
      /* ordering just will not persist */
    }
  };

  const quickAdd = async (kind, symbol, value) => {
    const ok = await alerts.add(kind, symbol, value);
    if (ok) setPending(null);
    return ok;
  };

  const dropProps = (kind) => ({
    className: `drop${overKind === kind ? " over" : ""}`,
    onDragOver: (e) => {
      if (!dragSym.current) return;
      e.preventDefault();
      setOverKind(kind);
    },
    onDragLeave: () => setOverKind((k) => (k === kind ? null : k)),
    onDrop: (e) => {
      e.preventDefault();
      setOverKind(null);
      const symbol = dragSym.current;
      dragSym.current = null;
      setDropTarget(null);
      if (!symbol) return;
      setPending({ kind, symbol, value: String(kind === "periodic" ? DEFAULT_PERIODIC : DEFAULT_THRESHOLD) });
    },
  });

  const sidebarList = (kind, items) => {
    const periodic = kind === "periodic";
    return (
      <>
        {pending?.kind === kind && (
          <div className="dcfg">
            <span className="s">{pending.symbol}</span>
            <input
              type="number"
              min={periodic ? 1 : 0.1}
              step={periodic ? 1 : 0.1}
              value={pending.value}
              autoFocus
              onChange={(e) => setPending((p) => ({ ...p, value: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const v = periodic ? parseInt(pending.value, 10) : parseFloat(pending.value);
                  if (v > 0) quickAdd(kind, pending.symbol, v);
                }
                if (e.key === "Escape") setPending(null);
              }}
            />
            <span className="item-m">{periodic ? "min" : "%"}</span>
            <button
              type="button"
              className="b"
              onClick={() => {
                const v = periodic ? parseInt(pending.value, 10) : parseFloat(pending.value);
                if (v > 0) quickAdd(kind, pending.symbol, v);
              }}
            >
              Add
            </button>
            <button type="button" className="b gh" onClick={() => setPending(null)}>
              ×
            </button>
          </div>
        )}
        {items.map((it) => (
          <div className="item" key={it.id}>
            <div className="item-l">
              <span className="item-s">{it.symbol}</span>
              <span className="item-m">{periodic ? `every ${it.interval_minutes} min` : `±${it.threshold_percent}%`}</span>
            </div>
            <button type="button" className="x" title="Remove" onClick={() => alerts.remove(kind, it.id)}>
              ×
            </button>
          </div>
        ))}
        {!items.length && pending?.kind !== kind && <div className="zero">Drag a row here</div>}
      </>
    );
  };

  const asOf = master?.as_of ? new Date(master.as_of).toLocaleTimeString("en-IN") : null;

  const toggleSide = (next) => {
    if (narrow) {
      setDrawerOpen(next);
      return;
    }
    setSideOpen(next);
    try {
      localStorage.setItem(SIDE_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
  };

  return (
    <div className={`page on wl${sideVisible ? "" : " no-side"}`} id="page-watchlist">
      <div className="card">
        <div className="card-h">
          <div className="tabs">
            {[
              ["stocks", "Stocks"],
              ["etfs", "ETFs"],
            ].map(([k, label]) => (
              <button key={k} type="button" className={`tab${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>
                {label}
                <span className="ct">{counts[k]}</span>
              </button>
            ))}
          </div>
          <input className="search" placeholder="Search symbol or sector" value={q} onChange={(e) => setQ(e.target.value)} />
          <AddSymbol tab={tab} onAdded={onSymbolsChanged} setMsg={setMsg} />
          <span className="sp" />
          {sort.key !== "custom" && (
            <button type="button" className="chip-b" onClick={() => setSort({ key: "custom", dir: "asc" })}>
              Reset to my order
            </button>
          )}
          <span className="feed">{asOf ? `Updated ${asOf}` : ""}</span>
          <button
            type="button"
            className={`side-tgl${sideVisible ? " on" : ""}`}
            title={sideVisible ? "Hide alerts panel" : "Show alerts panel"}
            aria-pressed={sideVisible}
            onClick={() => toggleSide(!sideVisible)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M15 4v16" />
            </svg>
            <span className="side-tgl-l">Alerts</span>
            {alerts.total > 0 && <span className="side-tgl-n">{alerts.total}</span>}
          </button>
        </div>

        <div className="toolbar">
          <div className="chips">
            <button type="button" className={`chip-b${sector === "All" ? " on" : ""}`} onClick={() => setSector("All")}>
              All<span className="n">{all.length}</span>
            </button>
            {sectors.map(([s, n]) => (
              <button key={s} type="button" className={`chip-b${sector === s ? " on" : ""}`} onClick={() => setSector(s)}>
                {s}
                <span className="n">{n}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="tbl">
          <table>
            <thead>
              <tr>
                {th("symbol", "Symbol")}
                {th("price", "Price")}
                {th("pct_change", "Change")}
                {th("pct_from_open", "From open")}
                <th>Day range</th>
                {th("week", "52W range")}
                <th />
              </tr>
            </thead>
            <tbody>
              {!master && (
                <tr>
                  <td colSpan={7} className="na" style={{ textAlign: "center", padding: 30 }}>
                    Loading quotes…
                  </td>
                </tr>
              )}
              {master && !pageRows.length && (
                <tr>
                  <td colSpan={7} className="na" style={{ textAlign: "center", padding: 30 }}>
                    No symbols match.
                  </td>
                </tr>
              )}
              {pageRows.map((r) => {
                const d = dirOf(r.pct_change);
                const o = dirOf(r.pct_from_open);
                const dt = dropTarget && dropTarget.sym === r.symbol ? ` drop-${dropTarget.pos}` : "";
                return (
                  <tr
                    key={r.symbol}
                    className={dt}
                    draggable
                    onDragStart={(e) => {
                      dragSym.current = r.symbol;
                      e.dataTransfer.effectAllowed = "copyMove";
                      e.dataTransfer.setData("text/plain", r.symbol);
                      e.currentTarget.classList.add("dragging");
                    }}
                    onDragEnd={(e) => {
                      dragSym.current = null;
                      setDropTarget(null);
                      setOverKind(null);
                      e.currentTarget.classList.remove("dragging");
                    }}
                    onDragOver={(e) => {
                      if (!dragSym.current) return;
                      e.preventDefault();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pos = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
                      setDropTarget((t) => (t && t.sym === r.symbol && t.pos === pos ? t : { sym: r.symbol, pos }));
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      onRowDrop(r.symbol, dropTarget && dropTarget.sym === r.symbol ? dropTarget.pos : "above");
                    }}
                  >
                    <td>
                      <div className="sym-c">
                        <span className="grip">⋮⋮</span>
                        <div>
                          <div className="sym">{r.symbol}</div>
                          <div className="rng">{r.sector}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px mono">{fmtNum(r.price)}</td>
                    <td>
                      <span className={`chg ${d} mono`}>{fmtPct(r.pct_change)}</span>
                    </td>
                    <td>
                      <span className={`chg ${o} mono`}>{fmtPct(r.pct_from_open)}</span>
                    </td>
                    <td className="rng mono">
                      {isNum(r.day_low) && isNum(r.day_high) ? `${fmtNum(r.day_low)} – ${fmtNum(r.day_high)}` : "—"}
                    </td>
                    <td>
                      <RangeBar row={r} />
                    </td>
                    <td>
                      <div className="cell-act">
                        <WatchPopover symbol={r.symbol} alerts={alerts} />
                        <RowMenu row={r} onChanged={onSymbolsChanged} setMsg={setMsg} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="tbl-foot">
          <span className="pg-i">
            {rows.length
              ? `Showing ${start + 1}–${Math.min(start + PAGE_SIZE, rows.length)} of ${rows.length}`
              : "No results"}
          </span>
          <div className="pg-nav">
            <button type="button" className="pg-b" title="First page" disabled={safePage <= 1} onClick={() => setPage(1)}>
              «
            </button>
            <button type="button" className="pg-b" title="Previous page" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              ‹ Prev
            </button>
            <PageNumbers page={safePage} pages={pages} onGo={setPage} />
            <button type="button" className="pg-b" title="Next page" disabled={safePage >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))}>
              Next ›
            </button>
            <button type="button" className="pg-b" title="Last page" disabled={safePage >= pages} onClick={() => setPage(pages)}>
              »
            </button>
          </div>
        </div>
      </div>

      {sideVisible && narrow && <div className="side-back" onClick={() => setDrawerOpen(false)} />}
      {sideVisible && (
      <aside className={`side${narrow ? " drawer" : ""}`}>
        <div className="blk">
          <div className="blk-h">
            <span className="blk-t">
              <span className="dot-v" />
              Periodic snapshots
            </span>
            <span className="blk-h-r">
              <span className="cnt">{alerts.periodic.length}</span>
              <button type="button" className="side-x" title="Close panel" aria-label="Close alerts panel" onClick={() => toggleSide(false)}>
                ×
              </button>
            </span>
          </div>
          <div {...dropProps("periodic")}>
            <div>{sidebarList("periodic", alerts.periodic)}</div>
          </div>
          <form
            className="mini"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = e.currentTarget;
              const symbol = f.symbol.value.trim().toUpperCase();
              const v = parseInt(f.interval.value, 10);
              if (await alerts.add("periodic", symbol, v)) f.reset();
            }}
          >
            <input name="symbol" placeholder="Symbol" required />
            <input name="interval" className="w" type="number" min="5" placeholder="min" required />
            <button type="submit" className="b">
              Add
            </button>
          </form>
        </div>

        <div className="blk">
          <div className="blk-h">
            <span className="blk-t">
              <span className="dot-a" />
              Threshold breaches
            </span>
            <span className="cnt">{alerts.threshold.length}</span>
          </div>
          <div {...dropProps("threshold")}>
            <div>{sidebarList("threshold", alerts.threshold)}</div>
          </div>
          <form
            className="mini"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = e.currentTarget;
              const symbol = f.symbol.value.trim().toUpperCase();
              const v = parseFloat(f.percent.value);
              if (await alerts.add("threshold", symbol, v)) f.reset();
            }}
          >
            <input name="symbol" placeholder="Symbol" required />
            <input name="percent" className="w" type="number" step="0.1" min="0.1" placeholder="%" required />
            <button type="submit" className="b">
              Add
            </button>
          </form>
        </div>

        <NotifyBlock setMsg={setMsg} />
      </aside>
      )}
    </div>
  );
}
