import { useEffect, useRef, useState } from "react";
import { SymbolPicker } from "../components/SymbolPicker";

// One alert row. Read-only by default; the Edit button swaps the values for inputs
// with Save / Cancel, so nothing changes by accident while scrolling or clicking.
function AlertRow({ kind, item, onUpdate, onRemove }) {
  const periodic = kind === "periodic";
  const initial = periodic ? item.interval_minutes : item.threshold_percent;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(initial));
  const [tPrice, setTPrice] = useState(item.target_price ?? "");
  const [tDir, setTDir] = useState(item.target_direction || "above");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const startEdit = () => {
    setValue(String(initial));
    setTPrice(item.target_price ?? "");
    setTDir(item.target_direction || "above");
    setEditing(true);
  };

  const save = async () => {
    const v = parseFloat(value);
    if (!v || v <= 0) return;
    setBusy(true);
    let ok = true;
    if (periodic) {
      const p = parseFloat(tPrice);
      const body = { interval_minutes: v };
      if (p > 0) {
        body.target_price = p;
        body.target_direction = tDir;
      } else if (item.target_price != null) {
        body.target_price = null;
      }
      ok = await onUpdate(kind, item.id, body);
    } else if (v !== item.threshold_percent) {
      ok = await onUpdate(kind, item.id, v);
    }
    setBusy(false);
    if (ok) setEditing(false);
  };

  const onKey = (e) => {
    if (e.key === "Enter") save();
    if (e.key === "Escape") setEditing(false);
  };

  return (
    <div className={`nitem${editing ? " editing" : ""}`}>
      <div className="l">
        <span className="s">{item.symbol}</span>
        {periodic && item.target_price != null && (
          <span className={`tchip ${item.target_hit_at ? "hit" : ""}`}>
            {item.target_hit_at ? "✓ hit" : item.target_direction === "below" ? "▼ below" : "▲ above"} ₹{item.target_price}
          </span>
        )}
      </div>

      <div className="r">
        {editing ? (
          <>
            {periodic && (
              <span className="tgt">
                <select value={tDir} onChange={(e) => setTDir(e.target.value)} title="Notify when the price goes">
                  <option value="above">Above</option>
                  <option value="below">Below</option>
                </select>
                <input
                  className="edit-in mono"
                  type="number"
                  min="0"
                  step="0.05"
                  placeholder="₹ target"
                  value={tPrice}
                  onChange={(e) => setTPrice(e.target.value)}
                  onKeyDown={onKey}
                  title="Target price (leave empty for none)"
                />
              </span>
            )}
            <input
              autoFocus
              className="edit-in mono"
              type="number"
              min={periodic ? 1 : 0.1}
              step={periodic ? 1 : 0.1}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={onKey}
            />
            <span className="unit">{periodic ? "min" : "%"}</span>
            <button type="button" className="ibtn save" disabled={busy} onClick={save}>
              {busy ? "…" : "Save"}
            </button>
            <button type="button" className="ibtn" disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            <span className="val mono">
              {initial}
              <span className="unit">{periodic ? " min" : "%"}</span>
            </span>
            {!confirming && (
              <button type="button" className="ibtn" onClick={startEdit}>
                Edit
              </button>
            )}
            {confirming ? (
              <span className="confirm">
                <span className="cq">Remove {item.symbol}?</span>
                <button
                  type="button"
                  className="ibtn danger"
                  disabled={removing}
                  onClick={async () => {
                    setRemoving(true);
                    await onRemove(kind, item.id);
                  }}
                >
                  {removing ? "…" : "Remove"}
                </button>
                <button type="button" className="ibtn" disabled={removing} onClick={() => setConfirming(false)}>
                  Keep
                </button>
              </span>
            ) : (
              <button type="button" className="x" title="Remove" onClick={() => setConfirming(true)}>
                ×
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// "+ Add alert" popover: a symbol autocomplete (shared with the transaction forms,
// so typing a ticker behaves the same everywhere) plus the interval/threshold value.
// Follows the same trigger-button + anchored-panel pattern as RecordSale.
function AddAlertPopover({ kind, onAdd }) {
  const periodic = kind === "periodic";
  const [open, setOpen] = useState(false);
  const [symbol, setSymbol] = useState("");
  const [value, setValue] = useState(periodic ? "30" : "5");
  const [busy, setBusy] = useState(false);
  const [targetPrice, setTargetPrice] = useState("");
  const [targetDir, setTargetDir] = useState("above");
  const popRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (popRef.current && !popRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    const sym = symbol.trim().toUpperCase();
    const v = periodic ? parseInt(value, 10) : parseFloat(value);
    if (!sym || !v || v <= 0 || busy) return;
    setBusy(true);
    const tp = parseFloat(targetPrice);
    const ok = await onAdd(
      kind,
      sym,
      v,
      periodic && tp > 0 ? { targetPrice: tp, targetDirection: targetDir } : {}
    );
    setBusy(false);
    if (!ok) return;
    setSymbol("");
    setTargetPrice("");
    setTargetDir("above");
    setValue(periodic ? "30" : "5");
    setOpen(false);
  };

  return (
    <div className="pop-wrap">
      <button type="button" className="b pill" onClick={() => setOpen((o) => !o)}>
        + Add alert
      </button>

      {open && (
        <form className="pop" ref={popRef} onSubmit={submit}>
          <div className="pop-h">{periodic ? "New periodic snapshot" : "New threshold breach"}</div>

          <label className="fld">
            <span>Symbol</span>
            <SymbolPicker
              endpoint="/api/symbols/search"
              heldLabel="already alerted"
              value={symbol}
              onChange={setSymbol}
              autoFocus
            />
          </label>

          <label className="fld">
            <span>{periodic ? "Snapshot every" : "Breach threshold"}</span>
            <input
              type="number"
              min={periodic ? 1 : 0.1}
              step={periodic ? 1 : 0.1}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              required
            />
          </label>
          <div className="fld-hint">
            {periodic ? "Minutes between snapshots." : "Percent move that counts as a breach."}
          </div>

          {periodic && (
            <>
              <div className="fld-row">
                <label className="fld" style={{ flex: "0 0 112px" }}>
                  <span>Also alert when</span>
                  <select value={targetDir} onChange={(e) => setTargetDir(e.target.value)}>
                    <option value="above">Price above</option>
                    <option value="below">Price below</option>
                  </select>
                </label>
                <label className="fld">
                  <span>Target ₹</span>
                  <input
                    type="number"
                    min="0"
                    step="0.05"
                    placeholder="optional"
                    value={targetPrice}
                    onChange={(e) => setTargetPrice(e.target.value)}
                  />
                </label>
              </div>
              <div className="fld-hint">You'll get one extra notification the moment the price crosses it.</div>
            </>
          )}

          <div className="pop-actions">
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={busy || !symbol.trim() || !value}>
              {busy ? "Adding…" : "Add"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function AlertsPage({ alerts }) {
  const { periodic, threshold, update, remove, add } = alerts;

  const section = (kind, items, dotClass, title, note) => (
    <div className="card" style={{ flex: "0 0 auto" }}>
      <div className="card-h">
        <span className="blk-t">
          <span className={dotClass} />
          {title}
        </span>
        <span className="cnt">{items.length}</span>
        <span className="sp" />
        <span className="sec-note">{note}</span>
        <AddAlertPopover kind={kind} onAdd={add} />
      </div>
      <div>
        {items.length ? (
          items.map((it) => (
            <AlertRow key={it.id} kind={kind} item={it} onUpdate={update} onRemove={remove} />
          ))
        ) : (
          <div className="empty-pane">
            <div className="big">🔔</div>
            Nothing here yet — add a symbol above.
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="page solo on" id="page-alerts">
      {/* Side-by-side columns rather than two stacked full-width rows: the rows left
          most of the width empty and pushed the second list below the fold. */}
      <div className="alerts-cols">
        {section(
          "periodic",
          periodic,
          "dot-v",
          "Periodic snapshots",
          "Click Edit to change the interval or target"
        )}
        {section(
          "threshold",
          threshold,
          "dot-a",
          "Threshold breaches",
          "Click Edit to change the %"
        )}
      </div>
    </div>
  );
}
