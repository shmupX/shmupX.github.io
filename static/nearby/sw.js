// Nearby service worker: installable share target, offline shell.
//
// Share to "Nearby" and the browser opens /nearby/receive with title, text
// and url. GET lands on this worker only after install; the page reads the
// query. POST is rewritten to the same GET so the page can prefill. The
// shell (page, script, QR encoder, styles) is cached so Share, QR, Copy and
// the open-in shortcuts still work with no network. /api/nearby is never
// cached.

const CACHE = "nearby-shell-v2";
const SHELL = [
  "/nearby/",
  "/nearby/index.html",
  "/nearby/app.js",
  "/nearby/nearby.css",
  "/nearby/qr.js",
  "/nearby/manifest.webmanifest",
  "/nearby/sw.js",
  "/fonts/launcher.css",
  "/house-style.css",
  "/app-icons/icon-192.png",
  "/app-icons/icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() =>
      self.skipWaiting()
    ),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.pathname === "/nearby/receive") {
    e.respondWith(receive(e.request));
    return;
  }
  if (e.request.method !== "GET") return;
  if (url.pathname.startsWith("/api/")) return;
  if (url.pathname === "/nearby/receive") return;
  if (!url.pathname.startsWith("/nearby/") && !SHELL.includes(url.pathname)) {
    return;
  }
  e.respondWith(fromCache(e.request));
});

async function receive(request) {
  const back = (q) =>
    Response.redirect(new URL(`/nearby/${q}`, self.location).href, 303);
  try {
    const form = await request.formData();
    const q = new URLSearchParams();
    for (const key of ["title", "text", "url"]) {
      const v = form.get(key);
      if (typeof v === "string" && v.trim()) q.set(key, v);
    }
    const s = q.toString();
    return back(s ? `?${s}` : "");
  } catch (err) {
    return back(`?error=${encodeURIComponent(err?.message || "share failed")}`);
  }
}

async function fromCache(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  try {
    const fresh = await fetch(request);
    if (fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch {
    if (hit) return hit;
    if (request.mode === "navigate") {
      const page = await cache.match("/nearby/");
      if (page) return page;
    }
    throw new Error("offline");
  }
}
