// codemonkey.games/share service worker: the Android share target.
//
// Share PNGs to "To Termux" (this page, installed) and Android posts them to
// /share/receive as multipart form data. This worker catches that POST,
// keeps each file in Cache Storage under /share/inbox/<id> (nothing is
// uploaded anywhere), and sends the page to /share/?received=N, which hands
// them to the Termux receiver on 127.0.0.1. Every other request goes to the
// network as usual.
const INBOX = "share-inbox";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.pathname === "/share/receive") {
    e.respondWith(receive(e.request));
  }
});

async function receive(request) {
  let count = 0;
  try {
    const form = await request.formData();
    const files = form.getAll("shots").filter((f) => f && typeof f === "object" && "size" in f);
    const cache = await caches.open(INBOX);
    const stamp = Date.now();
    for (const file of files) {
      const id = `${stamp}-${count++}`;
      await cache.put(
        new Request(new URL(`/share/inbox/${id}`, self.location).href),
        new Response(file, {
          headers: {
            "content-type": file.type || "application/octet-stream",
            "x-filename": encodeURIComponent(file.name || `shared-${id}.png`),
            "x-received": String(stamp),
          },
        }),
      );
    }
  } catch (err) {
    return Response.redirect(
      new URL(`/share/?error=${encodeURIComponent(err?.message || "share failed")}`, self.location).href,
      303,
    );
  }
  return Response.redirect(new URL(`/share/?received=${count}`, self.location).href, 303);
}
