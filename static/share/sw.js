// codemonkey.games/share service worker: the Android share target.
//
// Share to "To shmupX" (this page, installed) and Android posts what was
// shared to /share/receive as multipart form data. This worker catches that
// POST and sends each kind straight to the part of shmupX that takes it:
//
//   - images (screenshots, photos, GIFs): kept in Cache Storage under
//     /share/inbox/<id>, then MV Creator opens with ?shared=N and puts them on
//     its picture lane (/share/inbox.html hands them over, since MV Creator
//     may be on mv.codemonkey.games, a different origin from this one)
//   - a link that starts with mv.codemonkey.games: opened as is (it is MV
//     Creator), with the images landing in that project when both come
//   - anything else (other links, plain text): not taken; the page says so
//
// Nothing is uploaded. Every other request goes to the network as usual.
const INBOX = "share-inbox";
const MV_HOST = "mv.codemonkey.games";
const MV_HOME = "https://mv.codemonkey.games/mv/";
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|heic|heif|bmp)$/i;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.pathname === "/share/receive") {
    e.respondWith(receive(e.request));
  }
});

/** Is this shared file a picture? By its type, or its name when the type is blank. */
function isImage(file) {
  return (file.type || "").startsWith("image/") || (!file.type && IMAGE_EXT.test(file.name || ""));
}

/** Every mv.codemonkey.games link in the shared text, as https URLs. */
function mvLinks(...texts) {
  const out = [];
  for (const text of texts) {
    for (const m of String(text || "").matchAll(/(?<![\w./:@-])(?:https?:\/\/)?mv\.codemonkey\.games(?![\w.-])[^\s<>"']*/gi)) {
      try {
        const url = new URL(/^https?:\/\//i.test(m[0]) ? m[0] : `https://${m[0]}`);
        if (url.hostname.toLowerCase() !== MV_HOST) continue;
        url.protocol = "https:";
        url.username = url.password = "";
        url.port = "";
        out.push(url.href.replace(/[).,!?;:]+$/, ""));
      } catch { /* not a URL after all */ }
    }
  }
  return out;
}

async function receive(request) {
  const back = (q) => Response.redirect(new URL(`/share/?${q}`, self.location).href, 303);
  let images = [];
  let links = [];
  try {
    const form = await request.formData();
    const files = form.getAll("shots").filter((f) => f && typeof f === "object" && "size" in f);
    images = files.filter(isImage);
    links = mvLinks(form.get("url"), form.get("text"), form.get("title"));
    const cache = await caches.open(INBOX);
    const stamp = Date.now();
    let n = 0;
    for (const file of images) {
      const id = `${stamp}-${n++}`;
      await cache.put(
        new Request(new URL(`/share/inbox/${id}`, self.location).href),
        new Response(file, {
          headers: {
            "content-type": file.type || "application/octet-stream",
            "x-filename": encodeURIComponent(file.name || `shared-${id}`),
            "x-received": String(stamp),
          },
        }),
      );
    }
  } catch (err) {
    return back(`error=${encodeURIComponent(err?.message || "share failed")}`);
  }
  if (!images.length && !links.length) return back("ignored=1");
  const to = new URL(links[0] || MV_HOME);
  if (images.length) to.searchParams.set("shared", String(images.length));
  return Response.redirect(to.href, 303);
}
