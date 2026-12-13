// RECONSTRUCTED (restored from a recovered read of the original)
import { useEffect, useRef, useState } from "react";
import { get, post } from "../lib/api";

// "+ Add" control for the watchlist toolbar. Lets a symbol be added to an existing
// sector or to a brand-new one - a sector exists purely by virtue of a symbol using
// it, so creating one is the same action as adding the first symbol to it.
export function AddSymbol({ tab, onAdded, setMsg }) {
  const [open, setOpen] = useState(false);
  const [sectors, setSectors] = useState([]);
  const [symbol, setSymbol] = useState("");
  const [sector, setSector] = useState("");
  const [newSector, setNewSector] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    get("/api/sectors")
      .then((d) => {
        setSectors(d.sectors || []);
        setSector((prev) => prev || (d.sectors || [])[0] || "");
      })
      .catch(() => setSectors([]));
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, [open]);

  const chosenSector = creating ? newSector.trim() : sector;
  const canAdd = symbol.trim() && chosenSector;

  const submit = async () => {
    if (!canAdd) return;
    setBusy(true);
    try {
      const added = await post("/api/symbols", {
        symbol: symbol.trim().toUpperCase(),
        sector: chosenSector,
        list: tab === "etfs" ? "etfs" : "stocks",
      });
      setMsg(`${added.symbol} added to ${added.sector}.`);
      setSymbol("");
      setNewSector("");
      setCreating(false);
      setOpen(false);
      onAdded?.();
    } catch (err) {
      setMsg(err.message || "Couldn't add symbol.", true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span style={{ position: "relative", display: "inline-block" }} ref={wrapRef}>
      <button
        type="button"
        className="chip-b"
        title="Add a symbol or sector"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        + Add
      </button>

      {open && (
        <div className="wpop add-sym" onClick={(e) => e.stopPropagation()}>
          <div className="as-head">
            <div className="as-ic">＋</div>
            <div>
              <div className="as-t">Add to {tab === "etfs" ? "ETFs" : "Stocks"}</div>
              <div className="as-s">Track a new NSE symbol in your watchlist</div>
            </div>
          </div>

          <label className="fld">
            <span>Symbol</span>
            <input
              autoFocus
              placeholder="e.g. DIXON"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.toUpperCase())}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canAdd) submit();
              }}
            />
          </label>

          <label className="fld">
            <span>{creating ? "New sector" : "Sector"}</span>
            {creating ? (
              <input
                placeholder="e.g. Defence"
                value={newSector}
                onChange={(e) => setNewSector(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canAdd) submit();
                }}
              />
            ) : (
              <select value={sector} onChange={(e) => setSector(e.target.value)}>
                {sectors.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            )}
          </label>

          <button type="button" className="link-b as-link" onClick={() => setCreating((v) => !v)}>
            {creating ? "← Pick an existing sector" : "+ Create a new sector"}
          </button>

          <div className="pop-actions">
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn-primary" disabled={!canAdd || busy} onClick={submit}>
              {busy ? "Adding…" : "Add symbol"}
            </button>
          </div>
        </div>
      )}
    </span>
  );
}
