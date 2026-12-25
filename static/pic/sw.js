// link.codemonkey.games/pic service worker: the picture share target.
//
// Share a picture to "Link it" (this page, installed) and Android posts it to
// /pic/receive as multipart form data. This worker catches that POST, keeps
// the first picture in Cache Storage at /pic/inbox/latest and opens the page
// with ?shared=1, which uploads it, makes the short link and copies it.
// Every other request goes to the network as usual.
const INBOX = "pic-inbox";
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|heic|heif|bmp)$/i;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.pathname === "/pic/receive") {
    e.respondWith(receive(e.request));
  }
});

async function receive(request) {
  let form;
  try {
    form = await request.formData();
  } catch {
    return Response.redirect("/pic/?error=" + encodeURIComponent("the share came through empty"), 303);
  }
  const file = form.getAll("pic").find((f) =>
    f && typeof f === "object" && ((f.type || "").startsWith("image/") || IMAGE_EXT.test(f.name || ""))
  );
  if (!file) {
    return Response.redirect("/pic/?error=" + encodeURIComponent("that share had no picture in it"), 303);
  }
  const cache = await caches.open(INBOX);
  await cache.put(
    "/pic/inbox/latest",
    new Response(file, {
      headers: {
        "content-type": file.type || "application/octet-stream",
        "x-file-name": encodeURIComponent(file.name || ""),
      },
    }),
  );
  return Response.redirect("/pic/?shared=" + Date.now(), 303);
}
