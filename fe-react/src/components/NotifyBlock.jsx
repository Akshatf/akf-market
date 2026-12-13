import { useCallback, useEffect, useRef, useState } from "react";
import { API, get, post } from "../lib/api";

// VAPID keys arrive base64url-encoded; PushManager wants raw bytes.
function b64ToU8(s) {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export function NotifyBlock({ setMsg }) {
  const [pushOn, setPushOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const subRef = useRef(null);

  const refreshPill = useCallback(async () => {
    if (!("serviceWorker" in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      subRef.current = sub;
      setPushOn(Boolean(sub));
    } catch {
      /* no registration yet */
    }
  }, []);

  useEffect(() => {
    refreshPill();
  }, [refreshPill]);

  const enablePush = async () => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setMsg("Push not supported here.", true);
      return;
    }
    setBusy(true);
    try {
      // sw.js must be same-origin as the page, so it stays a relative path even
      // though the API lives on another host.
      const reg = await navigator.serviceWorker.register("/sw.js");
      if ((await Notification.requestPermission()) !== "granted") {
        setMsg("Permission denied.", true);
        return;
      }
      const { key } = await get("/api/vapid-public-key");
      // Reuse the registration this browser already has. Calling subscribe()
      // unconditionally mints a NEW endpoint, and since the server upserts on
      // endpoint, the old row survives - so every re-enable added another
      // subscription and the device got one duplicate notification per row.
      let existing = await reg.pushManager.getSubscription();
      // A subscription made under a different VAPID key (e.g. the server's keys were
      // regenerated) is silently rejected by the push service, so drop it and resubscribe.
      if (existing) {
        const have = existing.options?.applicationServerKey;
        const want = b64ToU8(key);
        const same =
          have && have.byteLength === want.length && new Uint8Array(have).every((b, i) => b === want[i]);
        if (!same) {
          await existing.unsubscribe();
          existing = null;
        }
      }
      const sub =
        existing ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: b64ToU8(key),
        }));
      await post("/api/subscribe", sub.toJSON());
      subRef.current = sub;
      setMsg("Push enabled.");
      refreshPill();
    } catch (err) {
      setMsg(`Failed: ${err.message}`, true);
    } finally {
      setBusy(false);
    }
  };

  const saveEmail = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const email = form.email.value.trim();
    if (!email) return;
    setBusy(true);
    try {
      // An email-only subscriber has no push keys, so it is stored against a
      // synthetic endpoint that keeps it distinct in the same collection.
      const existing = subRef.current?.toJSON?.();
      await post("/api/subscribe", {
        endpoint: existing?.endpoint || `email-only:${email}`,
        keys: existing?.keys || { p256dh: "", auth: "" },
        email,
      });
      setMsg(`Email saved — alerts will go to ${email}.`);
      form.reset();
    } catch (err) {
      setMsg(`Failed: ${err.message}`, true);
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    setBusy(true);
    try {
      const title = "Test notification";
      const body = `This is a test alert sent at ${new Date().toLocaleTimeString("en-IN")}.`;
      await post("/api/test-notification", { title, body });
      setPreview({ title, body });
      setMsg("Test notification sent.");
    } catch (err) {
      setMsg(`Failed: ${err.message}`, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="blk">
      <div className="blk-h">
        <span className="blk-t">
          <span className="dot-t" />
          Notifications
        </span>
        <span className={`pill${pushOn ? " on" : ""}`}>
          <span className="d" />
          {pushOn ? "On" : "Off"}
        </span>
      </div>

      <button type="button" className={`b wide${busy ? " ld" : ""}`} onClick={enablePush} disabled={busy}>
        Enable browser push
      </button>

      <form className="mini" onSubmit={saveEmail}>
        <input name="email" type="email" placeholder="you@example.com" />
        <button type="submit" className="b gh">
          Save
        </button>
      </form>

      <button
        type="button"
        className={`b tl wide${busy ? " ld" : ""}`}
        style={{ marginTop: 9 }}
        onClick={sendTest}
        disabled={busy}
      >
        Send test notification
      </button>

      {preview && (
        <div className="npv on">
          <img src={`${API}/icon.png`} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} />
          <div>
            <div className="ap">AKF · now</div>
            <div className="ti">{preview.title}</div>
            <div className="bd">{preview.body}</div>
          </div>
        </div>
      )}
    </div>
  );
}
