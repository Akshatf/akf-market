// RECONSTRUCTED
import { useCallback, useEffect, useRef, useState } from "react";
import { SignInButton, UserButton, useAuth } from "@clerk/react";
import { get } from "./lib/api";
import { fmtNum, fmtPct, dirOf, isNum } from "./lib/format";
import { useAlerts } from "./hooks/useAlerts";
import { WatchlistPage } from "./pages/WatchlistPage";
import { GlobalPage } from "./pages/GlobalPage";
import { PortfolioPage } from "./pages/PortfolioPage";
import { ProfitsPage } from "./pages/ProfitsPage";
import { IposPage } from "./pages/IposPage";
import { AlertsPage } from "./pages/AlertsPage";
import Landing from "./pages/Landing";

const ICONS = {
  watchlist: "M3 17l5-6 4 4 8-10M3 21h18",
  global: "M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
  portfolio: "M4 7h16v12H4zM9 7V5h6v2M4 12h16",
  profits: "M12 3v18M16 7.5c0-1.4-1.8-2.5-4-2.5s-4 1.1-4 2.5 1.8 2.3 4 2.5 4 1.1 4 2.5-1.8 2.5-4 2.5-4-1.1-4-2.5",
  ipos: "M5 19l4-4M14 5c4 0 5 1 5 5-3 4-6 6-9 7l-3-3c1-3 3-6 7-9zM15 9h.01",
  alerts: "M6 9a6 6 0 1112 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 004 0",
};

const NAV = [
  ["watchlist", "Watchlist"],
  ["global", "Global"],
  ["portfolio", "Portfolio"],
  ["profits", "Profits"],
  ["ipos", "IPOs"],
  ["alerts", "Alerts"],
];

const POLL_MS = 30000;

function readTheme() {
  try {
    return localStorage.getItem("akf-theme-v2") || "dark";
  } catch {
    return "dark";
  }
}

function istClock() {
  return new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });
}

// Shown when the dashboard is opened while signed out. Sign-in opens as a modal, so
// it needs no route of its own (this app uses #app for its view).
function SignInGate({ onHome }) {
  return (
    <div className="gate auth-gate">
      <div className="gate-card">
        <div className="gate-ico">📈</div>
        <h1 className="gate-h">Sign in to AKF</h1>
        <p className="gate-s">Your watchlist, portfolios and alerts are private to your account.</p>
        <SignInButton mode="modal">
          <button type="button" className="gate-btn">Sign in</button>
        </SignInButton>
        <button type="button" className="link-b" onClick={onHome}>Back to home</button>
      </div>
    </div>
  );
}

export default function App() {
  const { isSignedIn } = useAuth();
  const [page, setPage] = useState(() => {
    try {
      return localStorage.getItem("akf-page") || "watchlist";
    } catch {
      return "watchlist";
    }
  });
  const [theme, setTheme] = useState(readTheme);
  const [collapsed, setCollapsed] = useState(false);
  const [view, setView] = useState(() => (window.location.hash === "#app" ? "app" : "landing"));
  const [master, setMaster] = useState(null);
  const [indices, setIndices] = useState(null);
  const [markets, setMarkets] = useState([]);
  const [loadErr, setLoadErr] = useState("");
  const [toasts, setToasts] = useState([]);
  const [clock, setClock] = useState(istClock);
  const toastId = useRef(0);

  // Global toast. Stable identity: useAlerts depends on it.
  const setMsg = useCallback((text, isError = false) => {
    if (!text) return;
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-3), { id, text, isError: Boolean(isError) }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), isError ? 6000 : 3500);
  }, []);

  const alerts = useAlerts(setMsg, Boolean(isSignedIn));

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("akf-theme-v2", theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem("akf-page", page);
    } catch {
      /* ignore */
    }
  }, [page]);

  useEffect(() => {
    const t = setInterval(() => setClock(istClock()), 1000);
    return () => clearInterval(t);
  }, []);

  const loadMaster = useCallback(async () => {
    try {
      const d = await get("/api/quotes/master");
      setMaster(d);
      setLoadErr("");
    } catch (err) {
      setLoadErr(`Couldn't load quotes: ${err.message}`);
    }
  }, []);

  const loadHeader = useCallback(async () => {
    try {
      setIndices(await get("/api/indices"));
    } catch {
      /* header is best-effort */
    }
    try {
      const m = await get("/api/markets");
      setMarkets(m.markets || []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    loadMaster();
    loadHeader();
    const t = setInterval(() => {
      loadMaster();
      loadHeader();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [loadMaster, loadHeader]);

  const headerIdx = (() => {
    if (!indices) return [];
    const list = indices.indices || [];
    const keys = indices.header_keys;
    if (!keys || !keys.length) return list;
    return keys.map((k) => list.find((i) => i.key === k)).filter(Boolean);
  })();

  const marketOpen = Boolean(indices?.market_open);

  const enter = (target) => {
    if (target) setPage(target);
    window.location.hash = "app";
    setView("app");
  };
  const goHome = () => {
    history.replaceState(null, "", window.location.pathname);
    setView("landing");
  };

  if (view === "landing") return <Landing onEnter={enter} />;
  if (!isSignedIn) return <SignInGate onHome={goHome} />;

  let body;
  if (page === "watchlist") {
    body = <WatchlistPage master={master} alerts={alerts} setMsg={setMsg} onSymbolsChanged={loadMaster} />;
  } else if (page === "global") {
    body = <GlobalPage master={master} markets={markets} setMsg={setMsg} />;
  } else if (page === "portfolio") {
    body = <PortfolioPage setMsg={setMsg} />;
  } else if (page === "profits") {
    body = <ProfitsPage setMsg={setMsg} />;
  } else if (page === "ipos") {
    body = <IposPage setMsg={setMsg} />;
  } else {
    body = <AlertsPage alerts={alerts} setMsg={setMsg} />;
  }

  return (
    <div className="app has-rail">
      <aside className={`rail${collapsed ? " collapsed" : ""}`}>
        <div className="rail-top">
          <button type="button" className="rail-logo" title="Home" onClick={goHome}>📈</button>
          <button type="button" className="rail-collapse" title="Collapse" onClick={() => setCollapsed((c) => !c)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d={collapsed ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} /></svg>
          </button>
        </div>
        <nav className="rail-items">
          {NAV.map(([key, label]) => (
            <button key={key} type="button" title={label} className={`rail-i${page === key ? " on" : ""}`} onClick={() => setPage(key)}>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[key]} /></svg>
              <span className="rail-lbl">{label}</span>
              {key === "alerts" && alerts.total > 0 && <span className="rail-b">{alerts.total}</span>}
            </button>
          ))}
        </nav>
      </aside>
      <div className="app-main">
      <header className="topbar">
        <button type="button" className="brand" title="Home" onClick={goHome}>
          <div className="logo">📈</div>
          <div className="brand-tx">
            <b>AKF</b>
            <span>MARKET WATCH</span>
          </div>
        </button>

        <div className="idx-strip">
          {headerIdx.map((ix) => {
            const d = dirOf(ix.pct_change);
            return (
              <div key={ix.key} className={`idx ${d === "flat" ? "" : d}${isNum(ix.price) ? "" : " empty"}`}>
                <div className="nm">{ix.label}</div>
                <div className="vl">
                  <span className="pv mono">{fmtNum(ix.price)}</span>
                  <span className="pc mono">{fmtPct(ix.pct_change)}</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mkt">
          <span className={`badge${marketOpen ? " open" : ""}`}>
            <span className="d" />
            {marketOpen ? "Market open" : "Market closed"}
          </span>
          <span className="clock mono">{clock}</span>
          <button
            type="button"
            className="theme-btn"
            title="Toggle theme"
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          >
            <svg className="ic-sun" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            </svg>
            <svg className="ic-moon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />
            </svg>
          </button>
          <div className="user-btn">
            <UserButton />
          </div>
        </div>
      </header>


      {loadErr && <div className="banner warn err-banner">{loadErr}</div>}

      <div className="app-body">{body}</div>
      </div>

      <div className="toast-wrap">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast${t.isError ? " err" : ""}`}
            onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}
          >
            <span className="toast-ic">{t.isError ? "!" : "✓"}</span>
            <span className="toast-tx">{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
