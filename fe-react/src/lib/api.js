// RECONSTRUCTED
export const API = import.meta.env.VITE_API_URL || "";

// Set from React (main.jsx) to Clerk's getToken, so every request carries the
// signed-in user's session token. Plain module state: api.js is not a hook.
let tokenGetter = null;
export function setTokenGetter(fn) {
  tokenGetter = fn;
}

async function request(method, path, body) {
  const opts = { method, headers: {} };
  const token = tokenGetter ? await tokenGetter().catch(() => null) : null;
  if (token) opts.headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${API}${path}`, opts);
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok) {
    throw new Error((data && (data.detail || data.error)) || res.statusText || `HTTP ${res.status}`);
  }
  return data;
}

export const get = (path) => request("GET", path);
export const post = (path, body) => request("POST", path, body ?? {});
export const patch = (path, body) => request("PATCH", path, body ?? {});
export const del = (path) => request("DELETE", path);
