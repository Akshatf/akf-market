// RECONSTRUCTED
import { useCallback, useEffect, useState } from "react";
import { del, get, post } from "../lib/api";
import { RecordSale } from "../components/RecordSale";
import { fmtDate, fmtInr, fmtNum, fmtSigned, dirOf, isNum } from "../lib/format";

function HoldersCard({ holders, onChanged, setMsg }) {
  const [name, setName] = useState("");
  const [bank, setBank] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await post("/api/profit/holders", { name: name.trim(), bank_name: bank.trim() || null });
      setMsg(`${name.trim()} added.`);
      setName("");
      setBank("");
      onChanged();
    } catch (err) {
      setMsg(err.message || "Couldn't add holder.", true);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (h) => {
    if (!window.confirm(`Remove ${h.name}? Their recorded sales may be affected.`)) return;
    try {
      await del(`/api/profit/holders/${h.id}`);
      setMsg(`${h.name} removed.`);
      onChanged();
    } catch (err) {
      setMsg(err.message || "Couldn't remove holder.", true);
    }
  };

  return (
    <div className="card" style={{ flex: "0 0 auto" }}>
      <div className="card-h">
        <span>Account holders</span>
        <span className="cnt">{holders.length}</span>
        <span className="sp" />
        <span className="sec-note">Every sale is recorded against one</span>
      </div>
      <div className="hold-list">
        {holders.map((h) => (
          <div className="hold-item" key={h.id}>
            <span className="nm">{h.name}</span>
            {h.bank_name && <span className="bk">{h.bank_name}</span>}
            <span className="sp" />
            <button type="button" className="row-x" title="Remove" onClick={() => remove(h)}>
              ×
            </button>
          </div>
        ))}
        {!holders.length && <div className="fld-hint">No holders yet.</div>}
      </div>
      <form className="hold-form" onSubmit={add}>
        <input className="np-in" placeholder="Holder name" value={name} onChange={(e) => setName(e.target.value)} required />
        <input className="np-in" placeholder="Bank (optional)" value={bank} onChange={(e) => setBank(e.target.value)} />
        <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>
          Add holder
        </button>
      </form>
    </div>
  );
}

export function ProfitsPage({ setMsg }) {
  const [meta, setMeta] = useState(null);
  const [holders, setHolders] = useState([]);
  const [fy, setFy] = useState("");
  const [data, setData] = useState(null);

  const loadMeta = useCallback(async () => {
    try {
      setMeta(await get("/api/profit/meta"));
    } catch (err) {
      setMsg(`Couldn't load profit settings: ${err.message}`, true);
    }
  }, [setMsg]);

  const loadHolders = useCallback(async () => {
    try {
      const d = await get("/api/profit/holders");
      setHolders(d.holders || []);
    } catch (err) {
      setMsg(`Couldn't load holders: ${err.message}`, true);
    }
  }, [setMsg]);

  const loadSales = useCallback(async () => {
    try {
      setData(await get(`/api/profit/sales${fy ? `?fy=${encodeURIComponent(fy)}` : ""}`));
    } catch (err) {
      setMsg(`Couldn't load sales: ${err.message}`, true);
    }
  }, [fy, setMsg]);

  useEffect(() => {
    loadMeta();
    loadHolders();
  }, [loadMeta, loadHolders]);

  useEffect(() => {
    loadSales();
  }, [loadSales]);

  // RecordSale reports success through the boolean this returns.
  const addSale = async (body) => {
    try {
      await post("/api/profit/sales", body);
      setMsg(`Sale of ${body.symbol} recorded.`);
      return true;
    } catch (err) {
      setMsg(err.message || "Couldn't record the sale.", true);
      return false;
    }
  };

  const removeSale = async (s) => {
    if (!window.confirm(`Delete the ${s.symbol} sale of ${s.sell_date}?`)) return;
    try {
      await del(`/api/profit/sales/${s.id}`);
      setMsg("Sale deleted.");
      loadSales();
    } catch (err) {
      setMsg(err.message || "Couldn't delete.", true);
    }
  };

  const sum = data?.summary;
  const sales = data?.sales || [];
  const totalTax = sum?.total_tax;
  const profitDir = dirOf(sum?.total_profit);

  return (
    <div className="page solo on" id="page-profits" style={{ padding: 0 }}>
      <div className="pf">
        <div className="pf-head">
          <div>
            <span className="pf-eyebrow">Profit manager</span>
            <h1 className="pf-h1">Realised profits</h1>
            <div className="pf-sub">Completed sales, per account holder, with a tax estimate where the purchase date is known.</div>
          </div>
          <div className="pf-actions">
            <RecordSale holders={holders} defaultSellDate={meta?.default_sell_date} onAdd={addSale} onAdded={loadSales} />
          </div>
        </div>

        <div className="seg pm-filter">
          {["", ...(meta?.financial_years || [])].map((k) => (
            <button key={k || "all"} type="button" className={`seg-i${fy === k ? " on" : ""}`} onClick={() => setFy(k)}>
              {k ? `FY ${k}` : "All time"}
            </button>
          ))}
        </div>

        <div className="stat-row">
          <div className={`stat ${profitDir === "up" ? "s-gain" : profitDir === "down" ? "s-loss" : ""}`}>
            <div className="stat-l">Total profit</div>
            <div className={`stat-v mono ${profitDir === "flat" ? "" : profitDir}`}>{sum ? fmtSigned(sum.total_profit) : "—"}</div>
            <div className="stat-d">{sum ? `${sum.count} sale${sum.count === 1 ? "" : "s"}` : ""}</div>
          </div>
          <div className="stat">
            <div className="stat-l">Charges</div>
            <div className="stat-v mono">{sum ? fmtInr(sum.total_charges) : "—"}</div>
          </div>
          <div className="stat s-tax">
            <div className="stat-l">Estimated tax</div>
            <div className="stat-v mono">{isNum(totalTax) ? fmtInr(totalTax) : "—"}</div>
            <div className="stat-d">Only sales with a purchase date</div>
          </div>
          {(sum?.by_holder || []).map((h) => (
            <div className="stat" key={h.holder_id}>
              <div className="stat-l">{h.name}</div>
              <div className={`stat-v mono ${dirOf(h.profit) === "flat" ? "" : dirOf(h.profit)}`}>{fmtSigned(h.profit)}</div>
            </div>
          ))}
        </div>

        <div className="card" style={{ flex: "0 0 auto" }}>
          <div className="card-h">
            <span>Sales</span>
            <span className="cnt">{sales.length}</span>
          </div>
          {sales.length ? (
            <div className="tbl">
              <table className="pf-tbl">
                <thead>
                  <tr>
                    <th>Sold on</th>
                    <th>Symbol</th>
                    <th>Holder</th>
                    <th className="r">Qty</th>
                    <th className="r">Buy</th>
                    <th className="r">Sell</th>
                    <th className="r">Charges</th>
                    <th className="r">Profit</th>
                    <th>Term</th>
                    <th className="r">Tax est.</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {sales.map((s) => {
                    const d = dirOf(s.profit);
                    return (
                      <tr key={s.id}>
                        <td>{fmtDate(s.sell_date)}</td>
                        <td>
                          <span className="pf-name">{s.symbol}</span>
                          {s.kind === "IPO" && <span className="tag pm-ipo">IPO</span>}
                          {s.notes && <div className="pf-meta">{s.notes}</div>}
                        </td>
                        <td>
                          {s.holder_name}
                          {s.kind === "IPO" && s.ipo_funded_by && <div className="pm-funded">funded by {s.ipo_funded_by}</div>}
                        </td>
                        <td className="r mono">{fmtNum(s.qty, 0)}</td>
                        <td className="r mono">{fmtNum(s.buy_price)}</td>
                        <td className="r mono">{fmtNum(s.sell_price)}</td>
                        <td className="r mono">{fmtNum(s.charges)}</td>
                        <td className="r">
                          <span className={`chg ${d} mono`}>{fmtSigned(s.profit)}</span>
                        </td>
                        <td>
                          {s.term ? (
                            <>
                              <span className={`tag ${s.term === "LONG" ? "pm-ltcg" : "pm-stcg"}`}>{s.term === "LONG" ? "LTCG" : "STCG"}</span>
                              {isNum(s.holding_days) && <span className="pm-faint"> {s.holding_days}d</span>}
                            </>
                          ) : (
                            <span className="pm-faint">—</span>
                          )}
                        </td>
                        <td className="r mono">{isNum(s.tax_estimate) ? fmtInr(s.tax_estimate) : <span className="pm-faint">—</span>}</td>
                        <td className="r">
                          <button type="button" className="row-x" title="Delete" onClick={() => removeSale(s)}>
                            ×
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">
              <div className="empty-t">{data ? "No sales recorded" : "Loading…"}</div>
              {data && <div className="empty-s">Add an account holder, then use "+ Record sale".</div>}
            </div>
          )}
        </div>

        <HoldersCard
          holders={holders}
          onChanged={() => {
            loadHolders();
            loadSales();
          }}
          setMsg={setMsg}
        />
      </div>
    </div>
  );
}
