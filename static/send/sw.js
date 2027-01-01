// link.codemonkey.games/send service worker: the share-to-link target.
//
// Share a link or a picture to "Send" (this page, installed) and Android
// posts it to /send/receive as multipart form data. This worker catches
// that POST, keeps the share in Cache Storage, and opens the page with
// ?shared=1. The page then sends it to /api/share with the passphrase.
// Every other request goes to the network as usual.
const INBOX = "send-inbox";
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|heic|heif|bmp)$/i;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.pathname === "/send/receive") {
    e.respondWith(receive(e.request));
  }
});

function isImage(file) {
  return (file.type || "").startsWith("image/") ||
    (!file.type && IMAGE_EXT.test(file.name || ""));
}

async function receive(request) {
  const back = (q) =>
    Response.redirect(new URL(`/send/?${q}`, self.location).href, 303);
  try {
    const form = await request.formData();
    const cache = await caches.open(INBOX);
    const meta = {
      title: String(form.get("title") || ""),
      text: String(form.get("text") || ""),
      url: String(form.get("url") || ""),
    };
    await cache.put(
      new Request(new URL("/send/inbox/meta", self.location).href),
      new Response(JSON.stringify(meta), {
        headers: { "content-type": "application/json" },
      }),
    );
    const files = [
      ...form.getAll("files"),
      ...form.getAll("file"),
      ...form.getAll("pic"),
    ].filter((f) => f && typeof f === "object" && "size" in f);
    const image = files.find((f) => isImage(f));
    if (image) {
      await cache.put(
        new Request(new URL("/send/inbox/file", self.location).href),
        new Response(image, {
          headers: {
            "content-type": image.type || "application/octet-stream",
            "x-filename": encodeURIComponent(image.name || "image"),
          },
        }),
      );
    } else {
      await cache.delete(
        new Request(new URL("/send/inbox/file", self.location).href),
      );
    }
    if (!image && !meta.url && !meta.text && !meta.title) {
      return back("error=" + encodeURIComponent("that share was empty"));
    }
  } catch (err) {
    return back(
      "error=" + encodeURIComponent(err?.message || "share failed"),
    );
  }
  return back("shared=" + Date.now());
}
