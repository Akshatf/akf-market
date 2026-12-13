// RECONSTRUCTED
// Push service worker: shows a notification from a JSON payload {title, body, tag, dir}.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "AKF", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "AKF";
  // A push that ends without showNotification makes Chrome show its generic "site has
  // been updated in the background" card instead of the alert, so any failure here falls
  // back to a bare notification rather than dropping the message.
  event.waitUntil(
    self.registration
      .showNotification(title, {
        body: data.body || "",
        tag: data.tag || undefined,
        // NOTE: data.dir is "up"/"down" (price direction), not a text direction. Passing it
        // as the Notification `dir` option throws a TypeError and no alert is shown.
        dir: "auto",
        icon: "/icon.png",
        badge: "/icon.png",
      })
      .catch((err) => {
        console.error("[sw] showNotification failed, retrying plain:", err);
        return self.registration.showNotification(title, { body: data.body || "" });
      })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if ("focus" in c) return c.focus();
      return self.clients.openWindow("/");
    })
  );
});
