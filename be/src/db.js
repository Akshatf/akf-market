// Storage selector. Today this is the JSON file store; setting MONGODB_URI (and
// installing the `mongodb` driver) switches to real MongoDB with no other change.
//
// Both backends expose an identical collection API (find/findOne/insertOne/
// insertMany/updateOne/deleteOne/deleteMany/countDocuments/createIndex, with $set
// and upsert). That is what lets routes.js, scheduler.js, customSymbols.js,
// ipoPrefs.js and notifier.js stay unaware of which one is running.
//
// mongo.js is imported lazily rather than at the top of the file on purpose: a
// static import would require the `mongodb` package to be installed even when the
// JSON store is the one being used.
import { connectJsonStore, jsonDb, closeJsonStore } from "./jsonStore.js";
import { currentOwner } from "./context.js";

// Collections whose documents belong to one user (field owner_id). Inside a request
// every query on these is limited to the signed-in user; see context.js.
export const OWNED_COLLECTIONS = new Set([
  "portfolios", "portfolio_txns", "portfolio_snapshots",
  "periodic_items", "threshold_items", "fired_slots",
  "subscriptions", "custom_symbols", "hidden_symbols", "ipo_prefs",
  "profit_holders", "profit_sales",
]);

// Wraps a collection so every filter carries owner_id and every new document gets it.
function scoped(col, owner) {
  const own = (filter = {}) => ({ ...filter, owner_id: owner });
  const stamp = (doc) => ({ ...doc, owner_id: owner });
  return {
    find: (filter) => col.find(own(filter)),
    findOne: (filter) => col.findOne(own(filter)),
    insertOne: (doc) => col.insertOne(stamp(doc)),
    insertMany: (docs) => col.insertMany(docs.map(stamp)),
    updateOne(filter, update, opts) {
      // owner_id is never writable through an update; an upsert takes it from the filter.
      const { owner_id: _ignored, ...set } = update.$set || {};
      return col.updateOne(own(filter), { ...update, ...(update.$set ? { $set: set } : {}) }, opts);
    },
    deleteOne: (filter) => col.deleteOne(own(filter)),
    deleteMany: (filter) => col.deleteMany(own(filter)),
    countDocuments: (filter) => col.countDocuments(own(filter)),
    createIndex: (...a) => col.createIndex(...a),
  };
}

const useMongo = Boolean(process.env.MONGODB_URI);

let mongo = null;

export async function connectDb() {
  if (useMongo) {
    mongo = await import("./mongo.js");
    await mongo.connectMongo();
    return;
  }

  await connectJsonStore();
  // Touch the collections the app writes on a cold start so their files exist
  // before the first request, matching the previous behaviour.
  await Promise.all([
    jsonDb().collection("subscriptions").createIndex(),
    jsonDb().collection("periodic_items").createIndex(),
    jsonDb().collection("threshold_items").createIndex(),
    jsonDb().collection("fired_slots").createIndex(),
  ]);
}

function rawDb() {
  return useMongo ? mongo.mongoDb() : jsonDb();
}

export function getDb() {
  const db = rawDb();
  const owner = currentOwner();
  if (!owner) return db; // background jobs: every user's data
  return { collection: (name) => (OWNED_COLLECTIONS.has(name) ? scoped(db.collection(name), owner) : db.collection(name)) };
}

export async function closeDb() {
  return useMongo && mongo ? mongo.closeMongo() : closeJsonStore();
}

export function isMongo() {
  return useMongo;
}
