// Gives every record that has no owner yet to one Clerk user. Run once after the
// switch to per-user data, with your own Clerk user id (user_...):
//
//   npm run assign-owner -- user_2abc...
//
// Records without an owner_id are invisible to everyone until this runs. Records
// that already have an owner are never touched, so running it again is safe.
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { MongoClient } from "mongodb";
import { OWNED_COLLECTIONS } from "../src/db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "..", ".env"), quiet: true });

const owner = process.argv[2];
if (!/^user_[A-Za-z0-9]+$/.test(owner || "")) {
  console.error("Usage: npm run assign-owner -- user_xxxxxxxx   (your Clerk user id)");
  process.exit(1);
}
if (!process.env.MONGODB_URI) {
  console.error("MONGODB_URI is not set in be/.env");
  process.exit(1);
}

const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
await client.connect();
let db = client.db(process.env.MONGODB_DB || undefined);
if (db.databaseName === "test") db = client.db("akf");

console.log(`Assigning unowned records in "${db.databaseName}" to ${owner}\n`);
for (const name of [...OWNED_COLLECTIONS].sort()) {
  const col = db.collection(name);
  const res = await col.updateMany({ owner_id: { $exists: false } }, { $set: { owner_id: owner } });
  const left = await col.countDocuments({ owner_id: { $exists: false } });
  console.log(`  ${name.padEnd(22)} assigned=${String(res.modifiedCount).padStart(5)}  still unowned=${left}`);
}
await client.close();
console.log("\nDone.");
