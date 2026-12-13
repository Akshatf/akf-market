// RECONSTRUCTED
import React from "react";
import { createRoot } from "react-dom/client";
import { ClerkProvider, useAuth } from "@clerk/react";
import "./app.css";
import "./rebuilt.css";
import "./theme.css";
import "./mobile.css";
import App from "./App.jsx";
import { setTokenGetter } from "./lib/api";

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

// Waits for Clerk, hands its token getter to the API client, and keys the app by
// user: signing out or switching accounts remounts it, so no state (portfolios,
// alerts, toasts) from one user can survive into another's session.
function AuthedApp() {
  const { isLoaded, userId, getToken } = useAuth();
  // Set during render, not in an effect: App's own effects fire first and must
  // already send the token.
  setTokenGetter(userId ? () => getToken() : null);
  if (!isLoaded) return <div className="boot">Loading…</div>;
  return <App key={userId || "signed-out"} />;
}

const root = createRoot(document.getElementById("root"));

if (!PUBLISHABLE_KEY) {
  root.render(
    <div className="boot">
      Sign-in is not configured: set VITE_CLERK_PUBLISHABLE_KEY in fe-react/.env.local and restart Vite.
    </div>
  );
} else {
  root.render(
    <React.StrictMode>
      <ClerkProvider publishableKey={PUBLISHABLE_KEY} afterSignOutUrl="/">
        <AuthedApp />
      </ClerkProvider>
    </React.StrictMode>
  );
}
