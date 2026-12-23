/* NOHIVO service worker: app shell cache for installed use on iPhone and Android.
   API calls and private files are never cached. */
const VERSION = "nohivo-v6";
const SHELL = ["/", "/offline.html", "/manifest.webmanifest", "/favicon.svg", "/icons/apple-touch-icon.png", "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/files/")) return;

  // Pages: network first, so users always get the latest version; cached shell when offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // The offline copy is the client app's page; NOHIVO PRO, RIDE, ADMIN, STORE, PLACE and LINGO pages name another app (manifest, icon).
          if (!/^\/(pro|devenir-pro|ride|admin|store|place|lingo|lingerie)(\/|$)/.test(url.pathname)) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put("/", copy));
          }
          return res;
        })
        .catch(() => caches.match("/").then((r) => r || caches.match("/offline.html"))),
    );
    return;
  }

  // Built assets have hashed names and never change: cache first.
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/images/")) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
        }
        return res;
      })),
    );
  }
});

/* ---------------- Push notifications: incoming calls ring even when the app is closed ---------------- */

const isApple = /iPhone|iPad|Macintosh/.test(self.navigator.userAgent) && !/Chrome|Android|Firefox/.test(self.navigator.userAgent);
// Long vibration, repeated, like a phone call (Android only; iPhone uses its own pattern).
const RING_VIBRATION = [800, 400, 800, 400, 800, 400, 800, 400, 800, 400, 800];

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  event.waitUntil(handlePush(data));
});

async function handlePush(data) {
  const kind = data.kind || "test";
  const tag = data.tag || "nohivo";

  if (kind === "call.close") {
    const open = await self.registration.getNotifications({ tag });
    open.forEach((n) => n.close());
    return;
  }

  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const visible = windows.some((w) => w.visibilityState === "visible");
  // The open app already rings and shows the call screen (or the new order). Apple devices must still show every push.
  if ((kind === "call" || kind === "ride" || kind === "store" || kind === "mission" || kind === "pay") && visible && !isApple) return;

  const options = {
    body: data.body || "",
    tag,
    renotify: true,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: { url: data.url || "/", callId: data.callId || null, kind },
    timestamp: Date.now(),
  };
  if (kind === "call") {
    options.requireInteraction = true;
    options.vibrate = RING_VIBRATION;
    options.actions = [
      { action: "answer", title: "Répondre / Answer" },
      { action: "decline", title: "Refuser / Decline" },
    ];
  } else if (kind === "ride") {
    // A new order for the nearest riders and drivers: stays on screen and vibrates like a call until opened.
    options.requireInteraction = true;
    options.vibrate = RING_VIBRATION;
    options.actions = [{ action: "open", title: "Voir la course / See the ride" }];
  } else if (kind === "mission") {
    // A WORKERS mission for the nearest Workers of the service: rings like a call until opened; the first to accept takes it.
    options.requireInteraction = true;
    options.vibrate = RING_VIBRATION;
    options.actions = [{ action: "open", title: "Voir la mission / See the job" }];
  } else if (kind === "pay") {
    // « Payer le Workers »: the Workers has finished; rings like a call until the client opens it.
    options.requireInteraction = true;
    options.vibrate = RING_VIBRATION;
    options.actions = [{ action: "open", title: "Payer / Pay" }];
  } else if (kind === "store") {
    // A client's order for the NOHIVO STORE suppliers who ticked the product: rings like a call until opened.
    options.requireInteraction = true;
    options.vibrate = RING_VIBRATION;
    options.actions = [{ action: "open", title: "Voir la demande / See the request" }];
  } else {
    options.vibrate = [200, 100, 200];
  }
  await self.registration.showNotification(data.title || "NOHIVO", options);
}

self.addEventListener("notificationclick", (event) => {
  const n = event.notification;
  const data = n.data || {};
  n.close();
  if (event.action === "decline" && data.callId) {
    event.waitUntil(
      fetch(`/api/v1/calls/${data.callId}/end`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}" })
        .catch(() => null),
    );
    return;
  }
  event.waitUntil(openApp(data.url || "/"));
});

async function openApp(path) {
  const url = new URL(path, self.location.origin).href;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const w of windows) {
    if (new URL(w.url).origin !== self.location.origin) continue;
    try {
      await w.focus();
      if ("navigate" in w) await w.navigate(url);
      return;
    } catch {
      // Fall through and open a new window.
    }
  }
  if (self.clients.openWindow) await self.clients.openWindow(url);
}
