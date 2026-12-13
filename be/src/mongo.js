// MongoDB backend for db.js, used when MONGODB_URI is set.
//
// It mirrors jsonStore.js exactly, including one detail that matters: document ids
// are UUID strings, not ObjectIds. Routes look records up by the id in the URL
// (e.g. { _id: req.params.id }), and the data migrated from the JSON store already
// uses UUIDs, so new documents get one too instead of Mongo's default ObjectId.
import crypto from "crypto";
import { MongoClient } from "mongodb";

let client = null;
let db = null;

const newId = () => crypto.randomUUID();
const hasId = (filter) => Object.prototype.hasOwnProperty.call(filter || {}, "_id");

function collection(name) {
  const col = db.collection(name);
  return {
    find: (filter = {}) => col.find(filter),
    findOne: (filter = {}) => col.findOne(filter),
    insertOne: (doc) => col.insertOne({ _id: newId(), ...doc }),
    insertMany: (docs) => col.insertMany(docs.map((d) => ({ _id: newId(), ...d }))),
    updateOne(filter, update, opts = {}) {
      // An upsert that inserts must also get a UUID. If the filter names the _id,
      // Mongo already uses it (and $setOnInsert on _id would then be an error).
      const u = opts.upsert && !hasId(filter) && !update.$set?._id
        ? { ...update, $setOnInsert: { ...(update.$setOnInsert || {}), _id: newId() } }
        : update;
      return col.updateOne(filter, u, opts);
    },
    deleteOne: (filter) => col.deleteOne(filter),
    deleteMany: (filter = {}) => col.deleteMany(filter),
    countDocuments: (filter = {}) => col.countDocuments(filter),
    // jsonStore uses this only to create its file; Mongo creates collections on first write.
    createIndex: async () => {},
  };
}

export async function connectMongo() {
  client = new MongoClient(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 15000,
    appName: "akf-market",
  });
  await client.connect();
  // The database name comes from the URI path (.../akf?...); "akf" if it has none.
  db = client.db(process.env.MONGODB_DB || undefined);
  if (db.databaseName === "test") db = client.db("akf");
  await db.command({ ping: 1 });
  console.log(`[db] MongoDB connected (database "${db.databaseName}")`);
}

export function mongoDb() {
  if (!db) throw new Error("MongoDB is not connected");
  return { collection };
}

export async function closeMongo() {
  await client?.close();
  client = null;
  db = null;
}
