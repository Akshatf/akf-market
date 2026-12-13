import { useEffect, useRef, useState } from "react";
import { get } from "../lib/api";

// Symbol autocomplete. Typing "HDFC" should offer HDFCBANK rather than letting a
// near-miss through: a misspelling creates a second position for the same company
// that can never be priced, and splits its history in two.
//
// Scoped to one portfolio's holdings by default (portfolioId); pass a
// portfolio-agnostic endpoint instead (e.g. for the alerts pickers, which aren't
// tied to any single portfolio) and heldLabel to relabel what "held" means there.
export function SymbolPicker({ portfolioId, endpoint, heldLabel = "held", value, onChange, autoFocus }) {
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // Set once a suggestion is chosen, and cleared by any further typing.
  const [picked, setPicked] = useState(Boolean(value));
  const wrapRef = useRef(null);
  const debounceRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Debounced so a fast typist does not fire a request per keystroke.
  useEffect(() => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      try {
        const url = endpoint || `/api/portfolios/${portfolioId}/symbol-search`;
        const d = await get(`${url}?q=${encodeURIComponent(value || "")}`);
        setResults(d.results || []);
        setActive(0);
      } catch {
        /* suggestions are an aid, not a requirement - typing still works */
      }
    }, 160);
    return () => clearTimeout(debounceRef.current);
  }, [value, portfolioId, endpoint]);

  function choose(row) {
    onChange(row.symbol);
    setPicked(true);
    setOpen(false);
  }

  function onKeyDown(e) {
    if (!open || !results.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      // Enter picks the highlighted suggestion instead of submitting the form,
      // which is what makes keyboard entry safe from typos.
      e.preventDefault();
      choose(results[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  const unmatched = value && picked === false && !results.some((r) => r.symbol === value.toUpperCase());

  return (
    <div className="ac-wrap" ref={wrapRef}>
      <input
        value={value}
        autoFocus={autoFocus}
        placeholder="Start typing, e.g. HDFC"
        autoComplete="off"
        onChange={(e) => {
          onChange(e.target.value.toUpperCase());
          setPicked(false);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        required
      />

      {open && (
        <div className="ac-list">
          {results.length === 0 ? (
            <div className="ac-empty">
              {value ? (
                <>
                  <div>Nothing found for &ldquo;{value}&rdquo;</div>
                  <div className="ac-empty-s">
                    If it is a recent listing, type the exact NSE symbol and continue —
                    it is checked when you save.
                  </div>
                </>
              ) : (
                "Start typing a symbol"
              )}
            </div>
          ) : (
            results.map((r, i) => (
              <button
                key={r.symbol}
                type="button"
                className={`ac-i${i === active ? " on" : ""}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(r)}
              >
                <span className="ac-sym">{r.symbol}</span>
                {r.held && <span className="ac-held">{heldLabel}</span>}
                {r.kind === "lookup" && <span className="ac-new">new</span>}
                <span className="ac-sec">{r.sector || r.name || r.exchange || ""}</span>
              </button>
            ))
          )}
        </div>
      )}

      {/* A warning, not a block: a genuinely new listing may not be in the lists
          yet, and the server validates the symbol on save regardless. */}
      {unmatched && !open && (
        <div className="fld-hint" style={{ color: "var(--amber)" }}>
          Not in the known list — check the spelling
        </div>
      )}
    </div>
  );
}
