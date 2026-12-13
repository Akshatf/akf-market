// RECONSTRUCTED
import { useCallback, useEffect, useState } from "react";
import { get, post } from "../lib/api";
import { fmtDate, fmtNum, fmtPct, dirOf, isNum } from "../lib/format";

const SECTIONS = [
  ["live", "Live now", "live"],
  ["upcoming", "Upcoming", "open-soon"],
  ["closed", "Closed - awaiting listing", "done"],
  ["listed", "Recently listed", "done"],
];

function IpoCard({ ipo, kind, onToggle, busy }) {
  const on = Boolean(ipo.notify_effective);
  const hot = isNum(ipo.subscription) && ipo.subscription >= 1;
  const d = dirOf(ipo.pct_since_ipo);
  return (
    <div className={`ipo-row${kind === "live" ? " open" : ""}`} style={{ cursor: "default" }}>
      <div className="ipo-main">
        <div className="ipo-nm">
          <span className="nmtxt">{ipo.name || ipo.symbol}</span>
          <span className={`ipo-tag ${ipo.is_sme ? "sme" : "main"}`}>{ipo.is_sme ? "SME" : "Mainboard"}</span>
        </div>
        <div className="ipo-sub">
          <span>{ipo.symbol}</span>
          {ipo.price_band && <span>Band {ipo.price_band}</span>}
          {ipo.issue_size && <span>Size {ipo.issue_size}</span>}
        </div>
      </div>

      <div className="ipo-figs">
        <div className="ipo-fig">
          <div className="k">Opens</div>
          <div className="ipo-sub-x mono">{fmtDate(ipo.open_date)}</div>
        </div>
        <div className="ipo-fig">
          <div className="k">Closes</div>
          <div className="ipo-sub-x mono">{fmtDate(ipo.close_date)}</div>
        </div>
        {kind !== "listed" && (
          <div className="ipo-fig">
            <div className="k">Subscribed</div>
            <div className={`ipo-sub-x ${hot ? "hot" : "cool"} mono`}>
              {isNum(ipo.subscription) ? `${fmtNum(ipo.subscription)}x` : "—"}
            </div>
          </div>
        )}
        {ipo.listing_date && (
          <div className="ipo-fig">
            <div className="k">Listing</div>
            <div className="ipo-sub-x mono">{fmtDate(ipo.listing_date)}</div>
          </div>
        )}
      </div>

      {kind === "listed" && (
        <div className="ipo-figs">
          <div className="ipo-fig">
            <div className="k">Price</div>
            <div className={`ipo-price ${d} ipo-px mono`}>{fmtNum(ipo.price)}</div>
          </div>
          <div className="ipo-fig">
            <div className="k">Issue price</div>
            <div className="ipo-sub-x mono">{fmtNum(ipo.issue_price)}</div>
          </div>
          <div className="ipo-fig">
            <div className="k">Since IPO</div>
            <div className={`ipo-price ${d} ipo-px mono`}>{fmtPct(ipo.pct_since_ipo)}</div>
          </div>
          <div className="ipo-fig">
            <div className="k">Today</div>
            <div className={`ipo-price ${dirOf(ipo.pct_change)} ipo-px mono`}>{fmtPct(ipo.pct_change)}</div>
          </div>
        </div>
      )}

      <div className="ipo-foot">
        <span className={`ipo-timer ${SECTIONS.find((s) => s[0] === kind)[2]}`}>
          <span className="dot" />
          {kind === "live" ? "Open for bids" : kind === "upcoming" ? "Opening soon" : kind === "closed" ? "Bidding closed" : "Listed"}
        </span>
        <button
          type="button"
          className={`ipo-notify${on ? " on" : ""}`}
          disabled={busy}
          title={ipo.notify_pref === null ? "Following the default for this IPO" : "Your choice"}
          onClick={() => onToggle(ipo)}
        >
          {on ? "Notifying" : "Notify me"}
        </button>
      </div>
    </div>
  );
}

export function IposPage({ setMsg }) {
  const [data, setData] = useState(null);
  const [busySym, setBusySym] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await get("/api/ipos"));
    } catch (err) {
      setMsg?.(`Couldn't load IPOs: ${err.message}`, true);
    }
  }, [setMsg]);

  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  const toggle = async (ipo) => {
    setBusySym(ipo.symbol);
    try {
      const notify = !ipo.notify_effective;
      await post("/api/ipo-notify", { symbol: ipo.symbol, notify });
      setMsg?.(`${notify ? "Notifications on" : "Notifications off"} for ${ipo.symbol}.`);
      await load();
    } catch (err) {
      setMsg?.(err.message || "Couldn't update.", true);
    } finally {
      setBusySym(null);
    }
  };

  return (
    <div className="page solo on" id="page-ipos">
      <div className="page-scroll">
        <div className="page-head" style={{ padding: 0 }}>
          <div>
            <h1 className="page-h1">IPOs</h1>
            <div className="page-sub">Live, upcoming and recently listed issues. Toggle the bell to be notified.</div>
          </div>
        </div>
        {!data && <div className="empty-pane">Loading…</div>}
        {data &&
          SECTIONS.map(([key, title]) => {
            const items = data[key] || [];
            return (
              <div key={key} className="card" style={{ flex: "0 0 auto" }}>
                <div className="sec-head">
                  <span className="t">{title}</span>
                  <span className="c">{items.length}</span>
                </div>
                {items.length ? (
                  <div className="ipo-grid">
                    {items.map((ipo) => (
                      <IpoCard key={ipo.symbol} ipo={ipo} kind={key} onToggle={toggle} busy={busySym === ipo.symbol} />
                    ))}
                  </div>
                ) : (
                  <div className="empty-pane">Nothing here right now.</div>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}
