// RECONSTRUCTED: server entry point (the original was never opened in the session).
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import cors from "cors";

dotenv.config();

const { connectDb, closeDb } = await import("./db.js");
const { router } = await import("./routes.js");
const { scheduleJobs, stopJobs } = await import("./scheduler.js");
const { startQuoteCache, stopQuoteCache } = await import("./quoteCache.js");
const { startIpoRefresh, stopIpoRefresh } = await import("./ipo.js");
const { requireUser } = await import("./auth.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8000);

const app = express();
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(",") || true }));
app.use(express.json({ limit: "1mb" }));

// One line per API request: method, path, status, duration. /health is skipped (pinged often).
app.use("/api", (req, res, next) => {
  const t0 = Date.now();
  res.on("finish", () => {
    const ms = Date.now() - t0;
    console.log(`[http] ${req.method} ${req.originalUrl.split("?")[0]} ${res.statusCode} ${ms}ms${ms > 3000 ? " SLOW" : ""}`);
  });
  next();
});

app.get("/health", (req, res) => res.json({ status: "ok" }));
app.use("/icon.png", express.static(path.resolve(__dirname, "..", "static", "icon.png")));
app.use("/api", requireUser, router);

// Errors thrown with a `status` (validation failures) go out as 4xx with a `detail`.
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(`[${req.method} ${req.originalUrl}]`, err);
  res.status(status).json({ detail: err.message || "Internal error" });
});

await connectDb();
await startQuoteCache();
startIpoRefresh();
scheduleJobs();

const server = app.listen(PORT, () => {
  console.log(`API listening on port ${PORT}`);
  const on = (v) => (v ? "set" : "MISSING");
  console.log(
    `[config] node=${process.version} db=${process.env.MONGODB_URI ? "mongo" : "json-file"} ` +
      `clerk=${on(process.env.CLERK_SECRET_KEY && process.env.CLERK_PUBLISHABLE_KEY)} ` +
      `cors=${process.env.CORS_ORIGIN || "ANY (CORS_ORIGIN not set)"} ` +
      `nse=${process.env.NSE_ENABLED === "false" ? "off" : "on"} ` +
      `smtp=${on(process.env.SMTP_HOST && process.env.SMTP_PASSWORD)} ` +
      `vapid=${on(process.env.VAPID_PRIVATE_KEY_PATH)} ` +
      `mem=${Math.round(process.memoryUsage().rss / 1048576)}MB`
  );
});

// Memory check every 5 min: Render's free plan has 512MB and kills the process past it.
setInterval(() => {
  const m = process.memoryUsage();
  console.log(`[mem] rss=${Math.round(m.rss / 1048576)}MB heap=${Math.round(m.heapUsed / 1048576)}MB`);
}, 5 * 60 * 1000).unref();

async function shutdown() {
  console.log("Shutting down...");
  stopJobs();
  stopQuoteCache();
  stopIpoRefresh();
  server.close();
  await closeDb();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
