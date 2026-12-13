import { useEffect, useRef, useState } from "react";
import { SymbolPicker } from "./SymbolPicker";

// Records one completed sale. Follows the AddTransaction popover pattern so the
// interaction matches the rest of the app.

function todayKey() {
  const ist = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  return ist.toISOString().slice(0, 10);
}

const emptyForm = (sellDate) => ({
  symbol: "",
  kind: "STOCK",
  holder_id: "",
  qty: "",
  buy_price: "",
  sell_price: "",
  charges: "",
  sell_date: sellDate,
  buy_date: "",
  ipo_funded_by: "",
  notes: "",
});

export function RecordSale({ holders = [], defaultSellDate, onAdd, onAdded }) {
  const fallbackDate = defaultSellDate || todayKey();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(() => emptyForm(fallbackDate));
  const [busy, setBusy] = useState(false);
  const popRef = useRef(null);

  // The default sell date arrives with /profit/meta, which resolves after first
  // paint. Adopt it only while the field is untouched, so it never overwrites a
  // date the user has already chosen.
  useEffect(() => {
    if (!defaultSellDate) return;
    setForm((f) => (f.sell_date === "" || f.sell_date === todayKey() ? { ...f, sell_date: defaultSellDate } : f));
  }, [defaultSellDate]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (popRef.current && !popRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const isIpo = form.kind === "IPO";
  const noHolders = holders.length === 0;

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);

    const body = {
      symbol: form.symbol.trim().toUpperCase(),
      kind: form.kind,
      holder_id: form.holder_id,
      qty: Number(form.qty),
      buy_price: Number(form.buy_price),
      sell_price: Number(form.sell_price),
      charges: form.charges === "" ? 0 : Number(form.charges),
      sell_date: form.sell_date,
      buy_date: form.buy_date || null,
      // Only meaningful for an IPO; sending it for a normal stock would attach a
      // funding source the UI never shows.
      ipo_funded_by: isIpo ? form.ipo_funded_by : null,
      notes: form.notes.trim() || null,
    };

    const ok = await onAdd(body);
    setBusy(false);
    if (!ok) return;

    // Keep the dates: consecutive entries are usually from the same statement.
    setForm((f) => ({ ...emptyForm(f.sell_date), holder_id: f.holder_id, buy_date: f.buy_date }));
    setOpen(false);
    onAdded?.();
  }

  return (
    <div className="pop-wrap">
      <button type="button" className="btn-primary" onClick={() => setOpen((o) => !o)}>
        + Record sale
      </button>

      {open && (
        <form className="pop pm-pop" ref={popRef} onSubmit={submit}>
          <div className="pop-h">Record a sale</div>

          {noHolders ? (
            <div className="fld-hint">
              Add an account holder first — every sale is recorded against one.
            </div>
          ) : (
            <>
              <label className="fld">
                <span>Symbol</span>
                <SymbolPicker
                  value={form.symbol}
                  onChange={(symbol) => setForm((f) => ({ ...f, symbol }))}
                  autoFocus
                />
              </label>

              <div className="fld">
                <span>Type</span>
                <div className="seg">
                  {["STOCK", "IPO"].map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={`seg-i${form.kind === k ? " on" : ""}`}
                      onClick={() => setForm((f) => ({ ...f, kind: k }))}
                    >
                      {k === "STOCK" ? "Normal stock" : "IPO"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="fld">
                <span>Account holder</span>
                <div className="pm-chips">
                  {holders.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      className={`pm-chip${form.holder_id === h.id ? " on" : ""}`}
                      onClick={() => setForm((f) => ({ ...f, holder_id: h.id }))}
                    >
                      {h.name}
                    </button>
                  ))}
                </div>
              </div>

              {isIpo && (
                <div className="fld">
                  <span>Money debited from</span>
                  <div className="pm-chips">
                    {holders.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        className={`pm-chip${form.ipo_funded_by === h.id ? " on" : ""}`}
                        onClick={() => setForm((f) => ({ ...f, ipo_funded_by: h.id }))}
                      >
                        {h.name}
                        {h.bank_name ? ` · ${h.bank_name}` : ""}
                      </button>
                    ))}
                  </div>
                  <div className="fld-hint">Whose bank account funded the application.</div>
                </div>
              )}

              <div className="fld-row">
                <label className="fld">
                  <span>Quantity</span>
                  <input type="number" step="any" min="0" value={form.qty} onChange={set("qty")} required />
                </label>
                <label className="fld">
                  <span>Charges</span>
                  <input type="number" step="any" min="0" value={form.charges} onChange={set("charges")} placeholder="0" />
                </label>
              </div>

              <div className="fld-row">
                <label className="fld">
                  <span>Purchase amount (per unit)</span>
                  <input type="number" step="any" min="0" value={form.buy_price} onChange={set("buy_price")} required />
                </label>
                <label className="fld">
                  <span>Sell amount (per unit)</span>
                  <input type="number" step="any" min="0" value={form.sell_price} onChange={set("sell_price")} required />
                </label>
              </div>

              <div className="fld-row">
                <label className="fld">
                  <span>Sold on</span>
                  <input type="date" value={form.sell_date} max={todayKey()} onChange={set("sell_date")} required />
                </label>
                <label className="fld">
                  <span>Bought on</span>
                  <input type="date" value={form.buy_date} max={form.sell_date || todayKey()} onChange={set("buy_date")} />
                </label>
              </div>
              <div className="fld-hint">
                Purchase date is optional — add it and the entry also shows short/long term and a tax estimate.
              </div>

              <label className="fld">
                <span>Notes</span>
                <input type="text" value={form.notes} onChange={set("notes")} placeholder="Optional" />
              </label>
            </>
          )}

          <div className="pop-actions">
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={busy || noHolders || !form.holder_id || (isIpo && !form.ipo_funded_by)}
            >
              {busy ? "Saving…" : "Record sale"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
