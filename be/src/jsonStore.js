// RECONSTRUCTED: file-backed store exposing the Mongo-style collection API that db.js
// promises (find/findOne/insertOne/insertMany/updateOne/deleteOne/deleteMany/
// countDocuments/createIndex, $set + upsert). One JSON file per collection in data/store/.
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = process.env.JSON_STORE_DIR || path.resolve(__dirname, "..", "data", "store");

const cache = new Map();
const timers = new Map();

function file(name) {
  return path.join(DIR, `${name}.json`);
}

function load(name) {
  if (cache.has(name)) return cache.get(name);
  let docs = [];
  try {
    docs = JSON.parse(fs.readFileSync(file(name), "utf-8"));
  } catch {
    docs = [];
  }
  cache.set(name, docs);
  return docs;
}

function flush(name) {
  clearTimeout(timers.get(name));
  timers.delete(name);
  fs.mkdirSync(DIR, { recursive: true });
  // Per-process tmp name: two backends sharing one store would otherwise rename each other's tmp file away.
  const tmp = `${file(name)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cache.get(name) || [], null, 2));
  fs.renameSync(tmp, file(name));
}

// Writes are coalesced so a burst of updates costs one disk write.
function save(name) {
  if (timers.has(name)) return;
  timers.set(name, setTimeout(() => flush(name), 50));
}

function getPath(doc, p) {
  return p.split(".").reduce((o, k) => (o == null ? undefined : o[k]), doc);
}

function setPath(doc, p, value) {
  const keys = p.split(".");
  let o = doc;
  for (const k of keys.slice(0, -1)) {
    if (o[k] == null || typeof o[k] !== "object") o[k] = {};
    o = o[k];
  }
  o[keys[keys.length - 1]] = value;
}

function matchField(actual, cond) {
  if (cond && typeof cond === "object" && !Array.isArray(cond)) {
    return Object.entries(cond).every(([op, v]) => {
      switch (op) {
        case "$exists": return (actual !== undefined) === Boolean(v);
        case "$lt": return actual != null && actual < v;
        case "$lte": return actual != null && actual <= v;
        case "$gt": return actual != null && actual > v;
        case "$gte": return actual != null && actual >= v;
        case "$ne": return actual !== v;
        case "$in": return v.includes(actual);
        case "$nin": return !v.includes(actual);
        default: return false;
      }
    });
  }
  return actual === cond;
}

function matches(doc, filter = {}) {
  return Object.entries(filter).every(([k, cond]) => matchField(getPath(doc, k), cond));
}

const clone = (x) => JSON.parse(JSON.stringify(x));

function collection(name) {
  return {
    find(filter = {}) {
      let out = load(name).filter((d) => matches(d, filter)).map(clone);
      const cursor = {
        sort(spec) {
          const [[k, dir]] = Object.entries(spec);
          out.sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (dir < 0 ? -1 : 1));
          return cursor;
        },
        limit(n) { out = out.slice(0, n); return cursor; },
        skip(n) { out = out.slice(n); return cursor; },
        async toArray() { return out; },
      };
      return cursor;
    },
    async findOne(filter = {}) {
      const d = load(name).find((x) => matches(x, filter));
      return d ? clone(d) : null;
    },
    async insertOne(doc) {
      const d = { _id: crypto.randomUUID(), ...clone(doc) };
      load(name).push(d);
      save(name);
      return { insertedId: d._id };
    },
    async insertMany(docs) {
      const ids = [];
      for (const doc of docs) ids.push((await this.insertOne(doc)).insertedId);
      return { insertedCount: ids.length, insertedIds: ids };
    },
    async updateOne(filter, update, { upsert = false } = {}) {
      const docs = load(name);
      let d = docs.find((x) => matches(x, filter));
      if (!d) {
        if (!upsert) return { matchedCount: 0, modifiedCount: 0 };
        d = { _id: crypto.randomUUID() };
        for (const [k, v] of Object.entries(filter)) {
          if (!k.startsWith("$") && (v === null || typeof v !== "object")) setPath(d, k, v);
        }
        docs.push(d);
      }
      for (const [k, v] of Object.entries(update.$set || {})) setPath(d, k, clone(v));
      for (const [k, v] of Object.entries(update.$inc || {})) setPath(d, k, (getPath(d, k) || 0) + v);
      for (const k of Object.keys(update.$unset || {})) setPath(d, k, undefined);
      save(name);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async deleteOne(filter) {
      const docs = load(name);
      const i = docs.findIndex((x) => matches(x, filter));
      if (i >= 0) docs.splice(i, 1);
      save(name);
      return { deletedCount: i >= 0 ? 1 : 0 };
    },
    async deleteMany(filter = {}) {
      const docs = load(name);
      const keep = docs.filter((x) => !matches(x, filter));
      const deletedCount = docs.length - keep.length;
      cache.set(name, keep);
      if (deletedCount) save(name);
      return { deletedCount };
    },
    async countDocuments(filter = {}) {
      return load(name).filter((d) => matches(d, filter)).length;
    },
    async createIndex() {
      load(name);
      if (!fs.existsSync(file(name))) flush(name);
    },
  };
}

const db = { collection };

export async function connectJsonStore() {
  fs.mkdirSync(DIR, { recursive: true });
}

export function jsonDb() {
  return db;
}

export async function closeJsonStore() {
  for (const name of [...timers.keys()]) flush(name);
}
