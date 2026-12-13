// One-time copy of the JSON file store (data/store/*.json) into MongoDB.
//
//   node scripts/migrate-json-to-mongo.js
//
// Reads MONGODB_URI from .env. Every document keeps its _id, and each one is
// written with replaceOne+upsert, so running it again is safe: it overwrites the
// same records rather than duplicating them. The JSON files are only read.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { MongoClient } from "mongodb";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "..", ".env") });

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set in be/.env");
  process.exit(1);
}
const dir = process.env.JSON_STORE_DIR || path.resolve(__dirname, "..", "data", "store");

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
await client.connect();
let db = client.db(process.env.MONGODB_DB || undefined);
if (db.databaseName === "test") db = client.db("akf");
console.log(`Connected. Copying ${dir} -> database "${db.databaseName}"\n`);

let failed = false;
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
  const name = file.replace(/\.json$/, "");
  const docs = JSON.parse(fs.readFileSync(path.join(dir, file), "utf-8"));
  if (!Array.isArray(docs)) {
    console.log(`  skip ${name}: not an array`);
    continue;
  }
  const col = db.collection(name);
  if (docs.length) {
    await col.bulkWrite(
      docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })),
      { ordered: false }
    );
  }
  const inMongo = await col.countDocuments();
  const ok = inMongo >= docs.length;
  if (!ok) failed = true;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${name.padEnd(22)} json=${String(docs.length).padStart(4)}  mongo=${String(inMongo).padStart(4)}`);
}

await client.close();
console.log(failed ? "\nSome collections did not copy fully." : "\nDone. All collections copied.");
process.exit(failed ? 1 : 0);
