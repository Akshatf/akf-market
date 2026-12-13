// Clerk authentication for /api. Every route needs a signed-in user except the
// public market-data routes the landing page reads. The request then runs as that
// user (context.js), which is what scopes the database to their own records.
import { clerkMiddleware, getAuth } from "@clerk/express";
import { runAs, ANONYMOUS } from "./context.js";

// Market data only: none of these touch a user-owned collection. /quotes/master
// returns the base watchlist when signed out and the user's own list when signed in.
const PUBLIC = new Set([
  "GET /indices",
  "GET /index-history",
  "GET /markets",
  "GET /vapid-public-key",
  "GET /quotes/master",
]);

const configured = Boolean(process.env.CLERK_SECRET_KEY && process.env.CLERK_PUBLISHABLE_KEY);
if (!configured) {
  console.error("[auth] CLERK_SECRET_KEY / CLERK_PUBLISHABLE_KEY not set - every protected route will return 503.");
}
const clerk = configured ? clerkMiddleware() : (req, res, next) => next();

function gate(req, res, next) {
  const userId = configured ? getAuth(req).userId : null;
  if (userId) return runAs(userId, next);
  if (PUBLIC.has(`${req.method} ${req.path}`)) return runAs(ANONYMOUS, next);
  if (!configured) return res.status(503).json({ detail: "Sign-in is not configured on the server." });
  return res.status(401).json({ detail: "Please sign in." });
}

export const requireUser = [clerk, gate];
