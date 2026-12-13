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

const server = app.listen(PORT, () => console.log(`API listening on http://localhost:${PORT}`));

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
