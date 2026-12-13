// RECONSTRUCTED
import { useCallback, useEffect, useRef, useState } from "react";
import { del, get, post, patch } from "../lib/api";
import { AddTransaction } from "../components/AddTransaction";
import { PortfolioOverview } from "../components/PortfolioOverview";
import { DonutChart } from "../components/Charts";
import { fmtDate, fmtInr, fmtNum, fmtPct, fmtSigned, dirOf } from "../lib/format";

const OVERVIEW = "overview";
const TXN_LIMIT = 50;

function Stat({ label, value, sub, tone }) {
  return (
    <div className={`stat${tone === "up" ? " s-gain" : tone === "down" ? " s-loss" : ""}`}>
      <div className="stat-l">{label}</div>
      <div className={`stat-v ${tone || ""} mono`}>{value}</div>
      {sub != null && <div className={`stat-d ${tone || ""}`}>{sub}</div>}
    </div>
  );
}

function CreatePortfolio({ onCreate }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    const ok = await onCreate(name.trim());
    setBusy(false);
    if (ok) {
      setName("");
      setOpen(false);
    }
  };

  return (
    <div className="create-wrap" ref={ref}>
      <button type="button" className="btn-primary" onClick={() => setOpen((o) => !o)}>
        + New portfolio
      </button>
      {open && (
        <form className="create-pop" onSubmit={submit}>
          <h3>New portfolio</h3>
          <p>Give it a name, e.g. Long term or Trading.</p>
          <input className="create-in" autoFocus placeholder="Portfolio name" value={name} onChange={(e) => setName(e.target.value)} />
          <div className="pop-actions">
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>
              Create
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function AllocBars({ items }) {
  if (!items?.length) return <div className="empty"><div className="empty-s">No data yet.</div></div>;
  return (
    <div className="alloc-bars">
      {items.map((a, i) => (
        <div className="subbar-row" key={a.label}>
          <span className="nm" title={a.label}>
            {a.label}
          </span>
          <div className="subbar">
            <i style={{ width: `${Math.max(1, Math.min(100, a.weight_pct || 0))}%`, background: `var(--cat-${(i % 6) + 1})` }} />
          </div>
          <span className="xv mono">{fmtNum(a.weight_pct, 1)}%</span>
        </div>
      ))}
    </div>
  );
}

export function PortfolioPage({ setMsg }) {
  const [portfolios, setPortfolios] = useState(null);
  // Always land on the combined overview; a specific portfolio is opened from there.
  const [selId, setSelId] = useState(OVERVIEW);
  const [summary, setSummary] = useState(null);
  const [txns, setTxns] = useState({ transactions: [], total: 0 });
  const [tab, setTab] = useState("holdings");
  const [allocBy, setAllocBy] = useState("by_stock");
  const [txnLimit, setTxnLimit] = useState(TXN_LIMIT);
  const [renaming, setRenaming] = useState(false);
  const [renameVal, setRenameVal] = useState("");

  const loadPortfolios = useCallback(async () => {
    try {
      const d = await get("/api/portfolios");
      const list = d.portfolios || [];
      setPortfolios(list);
      setSelId((cur) => (cur === OVERVIEW || list.some((p) => String(p.id) === String(cur)) ? cur : OVERVIEW));
    } catch (err) {
      setPortfolios([]);
      setMsg(`Couldn't load portfolios: ${err.message}`, true);
    }
  }, [setMsg]);

  useEffect(() => {
    loadPortfolios();
  }, [loadPortfolios]);

  useEffect(() => {
    setSummary(null);
    setTxns({ transactions: [], total: 0 });
    setTxnLimit(TXN_LIMIT);
  }, [selId]);

  const isOverview = selId === OVERVIEW;
  const loadDetail = useCallback(async () => {
    if (!selId || selId === OVERVIEW) return;
    try {
      const [s, t] = await Promise.all([
        get(`/api/portfolios/${selId}/summary`),
        get(`/api/portfolios/${selId}/transactions?limit=${txnLimit}&offset=0`),
      ]);
      setSummary(s);
      setTxns({ transactions: t.transactions || [], total: t.total || 0 });
    } catch (err) {
      setMsg(`Couldn't load portfolio: ${err.message}`, true);
    }
  }, [selId, txnLimit, setMsg]);

  useEffect(() => {
    loadDetail();
    if (!selId || selId === OVERVIEW) return undefined;
    const t = setInterval(loadDetail, 30000);
    return () => clearInterval(t);
  }, [loadDetail, selId]);

  const create = async (name) => {
    try {
      const p = await post("/api/portfolios", { name });
      setMsg(`Portfolio "${p.name}" created.`);
      await loadPortfolios();
      setSelId(String(p.id));
      return true;
    } catch (err) {
      setMsg(err.message || "Couldn't create.", true);
      return false;
    }
  };

  const rename = async (e) => {
    e.preventDefault();
    if (!renameVal.trim()) return;
    try {
      await patch(`/api/portfolios/${selId}`, { name: renameVal.trim() });
      setRenaming(false);
      await loadPortfolios();
      loadDetail();
    } catch (err) {
      setMsg(err.message || "Couldn't rename.", true);
    }
  };

  const removePortfolio = async () => {
    if (!window.confirm("Delete this portfolio and all of its transactions?")) return;
    try {
      await del(`/api/portfolios/${selId}`);
      setMsg("Portfolio deleted.");
      setSelId(OVERVIEW);
      await loadPortfolios();
    } catch (err) {
      setMsg(err.message || "Couldn't delete.", true);
    }
  };

  const removeTxn = async (t) => {
    if (!window.confirm(`Delete this ${t.side} of ${t.qty} ${t.symbol}?`)) return;
    try {
      await del(`/api/portfolios/${selId}/transactions/${t.id}`);
      setMsg("Transaction deleted.");
      loadDetail();
    } catch (err) {
      setMsg(err.message || "Couldn't delete.", true);
    }
  };

  if (portfolios === null) {
    return (
      <div className="page solo on" id="page-portfolio">
        <div className="empty-pane">Loading…</div>
      </div>
    );
  }

  const tot = summary?.totals;
  const pnlDir = dirOf(tot?.pnl);
  const dayDir = dirOf(tot?.day_pnl);
  const current = isOverview ? null : portfolios.find((p) => String(p.id) === String(selId));

  return (
    <div className="page solo on" id="page-portfolio" style={{ padding: 0 }}>
      <div className="pf">
        <div className="pf-head">
          <div>
            <span className="pf-eyebrow">Portfolio</span>
            {renaming ? (
              <form className="np" onSubmit={rename}>
                <input className="np-in" autoFocus value={renameVal} onChange={(e) => setRenameVal(e.target.value)} />
                <button type="submit" className="btn-primary btn-sm">
                  Save
                </button>
                <button type="button" className="btn-ghost btn-sm" onClick={() => setRenaming(false)}>
                  Cancel
                </button>
              </form>
            ) : (
              <h1 className="pf-h1">{isOverview ? (portfolios.length ? "Overview" : "No portfolio yet") : current ? current.name : "No portfolio yet"}</h1>
            )}
            {isOverview && portfolios.length > 0 && (
              <div className="pf-sub">
                <span>All {portfolios.length} portfolios combined</span>
              </div>
            )}
            {current && (
              <div className="pf-sub">
                <button
                  type="button"
                  className="link-b"
                  onClick={() => {
                    setRenameVal(current.name);
                    setRenaming(true);
                  }}
                >
                  Rename
                </button>
                <button type="button" className="link-b" style={{ color: "var(--down)" }} onClick={removePortfolio}>
                  Delete
                </button>
                {summary?.as_of && <span>Updated {new Date(summary.as_of).toLocaleTimeString("en-IN")}</span>}
              </div>
            )}
          </div>
          <div className="pf-actions">
            {portfolios.length > 0 && (
              <select className="sel sel-lg" value={selId} onChange={(e) => setSelId(e.target.value)}>
                <option value={OVERVIEW}>Overview (all)</option>
                {portfolios.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <CreatePortfolio onCreate={create} />
            {selId && !isOverview && <AddTransaction portfolioId={selId} onAdded={loadDetail} setMsg={setMsg} />}
          </div>
        </div>

        {!portfolios.length && (
          <div className="card">
            <div className="empty">
              <div className="empty-t">Create your first portfolio</div>
              <div className="empty-s">A portfolio tracks your buys and sells and works out holdings, profit and allocation.</div>
            </div>
          </div>
        )}

        {isOverview && portfolios.length > 0 && (
          <PortfolioOverview portfolios={portfolios} onOpen={setSelId} setMsg={setMsg} />
        )}

        {selId && !isOverview && !summary && <div className="empty-pane">Loading portfolio…</div>}

        {summary && !isOverview && (
          <>
            {summary.anomalies?.length > 0 && (
              <div className="banner warn">
                {summary.anomalies.map((a, i) => (
                  <div key={i}>
                    <b>{a.symbol}</b>: {a.message}
                  </div>
                ))}
              </div>
            )}

            <div className="stat-row">
              <Stat label="Invested" value={fmtInr(tot.invested)} />
              <Stat label="Current value" value={fmtInr(tot.current_value)} />
              <Stat label="Unrealised P&L" value={fmtSigned(tot.pnl)} sub={fmtPct(tot.pnl_pct)} tone={pnlDir === "flat" ? "" : pnlDir} />
              <Stat label="Day P&L" value={fmtSigned(tot.day_pnl)} tone={dayDir === "flat" ? "" : dayDir} />
              <Stat label="Realised P&L" value={fmtSigned(tot.realized_pnl)} tone={dirOf(tot.realized_pnl) === "flat" ? "" : dirOf(tot.realized_pnl)} />
            </div>

            <div className="pf-tabs">
              {[
                ["holdings", `Holdings (${summary.holdings.length})`],
                ["transactions", `Transactions (${txns.total})`],
                ["allocation", "Allocation"],
              ].map(([k, label]) => (
                <button key={k} type="button" className={`pf-tab${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>
                  {label}
                </button>
              ))}
            </div>

            {tab === "holdings" && (
              <div className="card" style={{ flex: "0 0 auto" }}>
                {summary.holdings.length ? (
                  <div className="tbl">
                    <table className="pf-tbl">
                      <thead>
                        <tr>
                          <th>Symbol</th>
                          <th className="r">Qty</th>
                          <th className="r">Avg price</th>
                          <th className="r">Price</th>
                          <th className="r">Invested</th>
                          <th className="r">Value</th>
                          <th className="r">P&amp;L</th>
                          <th className="r">Day</th>
                          <th className="r">Weight</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.holdings.map((h) => {
                          const d = dirOf(h.pnl);
                          return (
                            <tr key={h.symbol} className="pf-row">
                              <td>
                                <div className="pf-name">{h.symbol}</div>
                                <div className="pf-meta">{h.sector}</div>
                              </td>
                              <td className="r mono">{fmtNum(h.qty, 0)}</td>
                              <td className="r mono">{fmtNum(h.avg_price)}</td>
                              <td className="r mono">{fmtNum(h.price)}</td>
                              <td className="r mono">{fmtInr(h.invested)}</td>
                              <td className="r mono">{fmtInr(h.value)}</td>
                              <td className="r">
                                <div className={`mc ${d}`}>
                                  <span className="mc-v mono">{fmtSigned(h.pnl)}</span>
                                  <span className="mc-p mono">{fmtPct(h.pnl_pct)}</span>
                                </div>
                              </td>
                              <td className="r">
                                <span className={`chg ${dirOf(h.day_change_pct)} mono`}>{fmtPct(h.day_change_pct)}</span>
                              </td>
                              <td className="r pf-w mono">{fmtNum(h.weight_pct, 1)}%</td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={4}>Total</td>
                          <td className="r mono">{fmtInr(tot.invested)}</td>
                          <td className="r mono">{fmtInr(tot.current_value)}</td>
                          <td className="r mono">{fmtSigned(tot.pnl)}</td>
                          <td />
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <div className="empty">
                    <div className="empty-t">No open holdings</div>
                    <div className="empty-s">Add a transaction to see holdings here.</div>
                  </div>
                )}
                {summary.closed?.length > 0 && (
                  <div className="closed">
                    <div className="closed-h">Closed positions</div>
                    {summary.closed.map((c) => (
                      <div className="closed-r" key={c.symbol}>
                        <span>
                          <b>{c.symbol}</b> <span className="pf-meta">{fmtNum(c.qty, 0)} @ {fmtNum(c.buy_avg)} → {fmtNum(c.sell_avg)}</span>
                        </span>
                        <span className={`mono ${dirOf(c.realized_pnl)}`} style={{ color: `var(--${dirOf(c.realized_pnl) === "flat" ? "muted" : dirOf(c.realized_pnl)})` }}>
                          {fmtSigned(c.realized_pnl)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "transactions" && (
              <div className="card" style={{ flex: "0 0 auto" }}>
                {txns.transactions.length ? (
                  <div className="tbl">
                    <table className="pf-tbl">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Symbol</th>
                          <th>Side</th>
                          <th className="r">Qty</th>
                          <th className="r">Price</th>
                          <th className="r">Fees</th>
                          <th>Notes</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {txns.transactions.map((t) => (
                          <tr key={t.id}>
                            <td>{fmtDate(t.date)}</td>
                            <td className="pf-name">{t.symbol}</td>
                            <td>
                              <span className={`tag ${t.side === "BUY" ? "buy" : "sell"}`}>{t.side}</span>
                            </td>
                            <td className="r mono">{fmtNum(t.qty, 0)}</td>
                            <td className="r mono">{fmtNum(t.price)}</td>
                            <td className="r mono">{fmtNum(t.fees)}</td>
                            <td className="pf-meta">{t.notes || ""}</td>
                            <td className="r">
                              <button type="button" className="row-x" title="Delete" onClick={() => removeTxn(t)}>
                                ×
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty">
                    <div className="empty-t">No transactions</div>
                    <div className="empty-s">Use "+ Add transaction" to record your first buy.</div>
                  </div>
                )}
                {txns.total > txns.transactions.length && (
                  <div className="tbl-foot">
                    <span className="pg-i">
                      Showing {txns.transactions.length} of {txns.total}
                    </span>
                    <button type="button" className="pg-b" onClick={() => setTxnLimit((n) => n + TXN_LIMIT)}>
                      Load more
                    </button>
                  </div>
                )}
              </div>
            )}

            {tab === "allocation" && (
              <div className="card" style={{ flex: "0 0 auto" }}>
                <div className="card-h">
                  <span>Allocation</span>
                  <div className="seg seg-sm">
                    {[
                      ["by_stock", "By stock"],
                      ["by_sector", "By sector"],
                    ].map(([k, label]) => (
                      <button key={k} type="button" className={`seg-i${allocBy === k ? " on" : ""}`} onClick={() => setAllocBy(k)}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <DonutChart
                    centerLabel="Total"
                    data={(summary.allocation?.[allocBy] || []).map((a) => ({ label: a.label, value: a.value }))}
                  />
                <AllocBars items={summary.allocation?.[allocBy]} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
