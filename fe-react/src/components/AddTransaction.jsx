// RECONSTRUCTED
import { useEffect, useRef, useState } from "react";
import { post } from "../lib/api";
import { SymbolPicker } from "./SymbolPicker";
import { fmtInr, todayKey } from "../lib/format";

// Popover form that records one BUY/SELL against a portfolio. Same trigger-button +
// anchored-panel pattern as RecordSale and the alert popovers.
const empty = () => ({ symbol: "", side: "BUY", qty: "", price: "", date: todayKey(), fees: "", notes: "" });

export function AddTransaction({ portfolioId, onAdded, setMsg }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const popRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (popRef.current && !popRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const qty = Number(form.qty);
  const price = Number(form.price);
  const total = qty > 0 && price >= 0 ? qty * price : null;

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await post(`/api/portfolios/${portfolioId}/transactions`, {
        symbol: form.symbol.trim().toUpperCase(),
        side: form.side,
        qty,
        price,
        fees: form.fees === "" ? 0 : Number(form.fees),
        date: form.date,
        notes: form.notes.trim() || null,
      });
      setMsg?.(`${form.side === "BUY" ? "Bought" : "Sold"} ${qty} ${form.symbol.trim().toUpperCase()} recorded.`);
      // Keep side and date: entries usually come in batches from one statement.
      setForm((f) => ({ ...empty(), side: f.side, date: f.date }));
      setOpen(false);
      onAdded?.();
    } catch (err) {
      setMsg?.(err.message || "Couldn't save the transaction.", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pop-wrap">
      <button type="button" className="btn-primary" onClick={() => setOpen((o) => !o)}>
        + Add transaction
      </button>

      {open && (
        <form className="pop" ref={popRef} onSubmit={submit}>
          <div className="pop-h">Record a transaction</div>

          <div className="seg">
            {["BUY", "SELL"].map((s) => (
              <button
                key={s}
                type="button"
                className={`seg-i${form.side === s ? ` on ${s.toLowerCase()}` : ""}`}
                onClick={() => setForm((f) => ({ ...f, side: s }))}
              >
                {s === "BUY" ? "Buy" : "Sell"}
              </button>
            ))}
          </div>

          <label className="fld">
            <span>Symbol</span>
            <SymbolPicker
              portfolioId={portfolioId}
              value={form.symbol}
              onChange={(symbol) => setForm((f) => ({ ...f, symbol }))}
              autoFocus
            />
          </label>

          <div className="fld-row">
            <label className="fld">
              <span>Quantity</span>
              <input type="number" step="any" min="0" value={form.qty} onChange={set("qty")} required />
            </label>
            <label className="fld">
              <span>Price</span>
              <input type="number" step="any" min="0" value={form.price} onChange={set("price")} required />
            </label>
          </div>

          <div className="fld-row">
            <label className="fld">
              <span>Date</span>
              <input type="date" value={form.date} max={todayKey()} onChange={set("date")} required />
            </label>
            <label className="fld">
              <span>Fees</span>
              <input type="number" step="any" min="0" value={form.fees} onChange={set("fees")} placeholder="0" />
            </label>
          </div>

          <label className="fld">
            <span>Notes</span>
            <input type="text" value={form.notes} onChange={set("notes")} placeholder="Optional" />
          </label>

          {total !== null && <div className="txn-total">Total {fmtInr(total)}</div>}

          <div className="pop-actions">
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={busy || !form.symbol.trim() || !form.qty || form.price === ""}>
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
