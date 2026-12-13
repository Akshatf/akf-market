// Per-request user context. Every API request runs inside runAs(userId), and
// db.js reads currentOwner() to scope user-owned collections to that user, so no
// route can read or change another user's records - including by guessing an id.
//
// Background work (price sweep, snapshots) runs with no owner and sees every user's
// data. The alert jobs run once per user inside runAs(owner), so the notifier only
// ever reaches that user's own devices and email.
import { AsyncLocalStorage } from "async_hooks";

const store = new AsyncLocalStorage();

// Signed-out requests to public routes get this owner: any user-owned query they
// make matches nothing, instead of falling back to the unscoped system view.
export const ANONYMOUS = "__anonymous__";

export const currentOwner = () => store.getStore()?.owner ?? null;

export const runAs = (owner, fn) => store.run({ owner }, fn);

// For work started from inside a request that must see all users (e.g. the quote
// sweep kicked off by adding a symbol): without this it would inherit the caller.
export const asSystem = (fn) => store.run({ owner: null }, fn);
