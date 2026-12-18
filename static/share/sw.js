// codemonkey.games/share service worker: the Android share target.
//
// Share to "To shmupX" (this page, installed) and Android posts what was
// shared to /share/receive as multipart form data. This worker catches that
// POST and sends each kind straight to the part of shmupX that takes it:
//
//   - images (screenshots, photos, GIFs), text files, lyrics and PDFs: kept
//     in Cache Storage under /share/inbox/<id>, then MV Creator opens with
//     ?shared=N (/share/inbox.html hands them over, since MV Creator may be
//     on mv.codemonkey.games, a different origin from this one). There,
//     screenshots go on the IMAGES lane; a note's words (a text file, a PDF,
//     a photo of a page read by OCR) become a music video of their own.
//   - a note shared as text (Keep, Notion, a message): kept the same way as
//     note.txt, so it becomes a music video too
//   - a link that starts with mv.codemonkey.games: opened as is (it is MV
//     Creator), with anything shared beside it landing in that project
//   - anything else (a bare link elsewhere): not taken; the page says so
//
// Nothing is uploaded. Every other request goes to the network as usual.
const INBOX = "share-inbox";
const MV_HOST = "mv.codemonkey.games";
const MV_HOME = "https://mv.codemonkey.games/mv/";
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|heic|heif|bmp)$/i;
const TEXT_EXT = /\.(txt|md|markdown|text|vtt|srt|lrc|csv|pdf)$/i;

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

/** A shared file MV Creator can read words from: text, lyrics or a PDF. */
function isDocument(file) {
  const type = (file.type || "").toLowerCase();
  return type.startsWith("text/") || type === "application/pdf" || type === "application/x-subrip" ||
    TEXT_EXT.test(file.name || "");
}

/**
 * The words of a note shared as text, with every link taken out, or "" when
 * it isn't a note. A share with a link in it is a link, so its title and a
 * few words of text don't count: it needs more than six words of its own.
 * Without a link, more than two words is a note.
 */
function noteText(title, text, url) {
  const LINK = /(?:https?:\/\/|www\.)\S+|(?<![\w./:@-])mv\.codemonkey\.games\S*/gi;
  const hasLink = !!String(url || "").trim() || LINK.test(String(text || ""));
  const strip = (t) => String(t || "").replace(/\r\n?/g, "\n").replace(LINK, " ").trim();
  let body = strip(text);
  const head = strip(title);
  // Notes apps send a title and the text; a title that only repeats the
  // start of the text adds nothing.
  if (!hasLink && head && !body.startsWith(head)) body = body ? `${head}\n${body}` : head;
  const words = (body.match(/\p{L}[\p{L}'’-]*/gu) ?? []).length;
  return words > (hasLink ? 6 : 2) ? body : "";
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
    images = files.filter((f) => isImage(f) || isDocument(f));
    links = mvLinks(form.get("url"), form.get("text"), form.get("title"));
    const note = noteText(form.get("title"), form.get("text"), form.get("url"));
    if (note) images.push(new File([note], "note.txt", { type: "text/plain" }));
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
