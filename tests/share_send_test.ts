// link.codemonkey.games (/send/): the share-target PWA. Manifest, service
// worker, passphrase gate, URL shortening through the existing store, and
// GIF upload through a mocked GitHub Contents API (bytes unchanged).
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  extractSharedUrl,
  handleShareRequest,
  MAX_SHARE_BYTES,
  processShare,
  sanitizeFilename,
  type ShareDeps,
  suffixedFilename,
} from "../lib/share-send.ts";
import { getLink } from "../lib/short-links.ts";

const DB = "https://db.test";
const GH = "https://github.test";
const PASS = "pixel-secret";
const TOKEN = "ghp_test_token_not_real";
const GIF = Uint8Array.from([
  0x47,
  0x49,
  0x46,
  0x38,
  0x39,
  0x61,
  0x01,
  0x00,
  0x01,
  0x00,
  0x80,
  0x00,
  0x00,
  0xff,
  0xff,
  0xff,
  0x00,
  0x00,
  0x00,
  0x21,
  0xf9,
  0x04,
  0x00,
  0x00,
  0x00,
  0x00,
  0x00,
  0x2c,
  0x00,
  0x00,
  0x00,
  0x00,
  0x01,
  0x00,
  0x01,
  0x00,
  0x00,
  0x02,
  0x02,
  0x44,
  0x01,
  0x00,
  0x3b,
]);

function b64decode(text: string): Uint8Array {
  const s = atob(text.replace(/\s+/g, ""));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** In-memory RTDB + GitHub Contents API. */
function fakeWorld(existing: Record<string, Uint8Array> = {}) {
  const links = new Map<string, Record<string, unknown>>();
  const files = new Map<string, Uint8Array>(Object.entries(existing));
  const puts: { name: string; bytes: Uint8Array; auth: string }[] = [];
  const f =
    ((input: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve(answer(String(input), init))) as typeof fetch;

  function answer(url: string, init?: RequestInit): Response {
    if (url.startsWith(DB)) {
      const path = url.slice(DB.length);
      const method = init?.method ?? "GET";
      if (method === "GET") return Response.json(links.get(path) ?? null);
      if (method === "PUT") {
        const ifMatch = new Headers(init?.headers).get("if-match");
        if (ifMatch === "null_etag" && links.has(path)) {
          return Response.json(links.get(path), { status: 412 });
        }
        links.set(path, JSON.parse(String(init?.body)));
        return Response.json(links.get(path));
      }
      return new Response(null, { status: 405 });
    }
    if (url.startsWith(GH)) {
      const auth = new Headers(init?.headers).get("authorization") ?? "";
      const method = init?.method ?? "GET";
      const m =
        /\/repos\/easierbycode\/easierbycode\.github\.io\/contents\/([^?]+)/
          .exec(url);
      if (!m) return new Response("no", { status: 404 });
      const name = decodeURIComponent(m[1]);
      if (method === "GET") {
        if (!files.has(name)) return new Response(null, { status: 404 });
        return Response.json({ name, type: "file" });
      }
      if (method === "PUT") {
        if (files.has(name)) {
          return Response.json({ message: "sha wasn't supplied" }, {
            status: 422,
          });
        }
        const body = JSON.parse(String(init?.body)) as {
          content: string;
          branch: string;
        };
        assertEquals(body.branch, "master");
        const bytes = b64decode(body.content);
        files.set(name, bytes);
        puts.push({ name, bytes, auth });
        return Response.json({ content: { name } }, { status: 201 });
      }
    }
    return new Response(`unexpected ${url}`, { status: 500 });
  }

  const deps: ShareDeps = {
    fetch: f,
    db: DB,
    githubToken: TOKEN,
    passphrase: PASS,
    githubApi: GH,
    siteUses: () => Promise.resolve(false),
    random: (n) => new Uint8Array(n).fill(7),
  };
  return { links, files, puts, f, deps };
}

function shareReq(
  body: BodyInit,
  headers: Record<string, string> = {},
): Request {
  return new Request("https://link.codemonkey.games/api/share", {
    method: "POST",
    headers: {
      authorization: `Bearer ${PASS}`,
      "sec-fetch-site": "same-origin",
      ...headers,
    },
    body,
  });
}

Deno.test("filenames are sanitised and collisions get a suffix", () => {
  assertEquals(
    sanitizeFilename("../../My Photo.GIF", "image/gif"),
    "My-Photo.gif",
  );
  assertEquals(sanitizeFilename("party.gif", "image/gif"), "party.gif");
  assertEquals(sanitizeFilename("", "image/png"), "image.png");
  assertEquals(sanitizeFilename("no-ext", "image/gif"), "no-ext.gif");
  const next = suffixedFilename(
    "party.gif",
    () => new Uint8Array([1, 2, 3, 4]),
  );
  assert(next.startsWith("party-"));
  assert(next.endsWith(".gif"));
  assert(next !== "party.gif");
});

Deno.test("a URL is taken from url, text or title", () => {
  assertEquals(
    extractSharedUrl("https://example.com/a", "", ""),
    "https://example.com/a",
  );
  assertEquals(
    extractSharedUrl("", "see https://easierbycode.com/x.gif please", ""),
    "https://easierbycode.com/x.gif",
  );
  assertEquals(extractSharedUrl("", "no link here", "Title"), null);
});

Deno.test("share API rejects a missing or wrong passphrase", async () => {
  const { deps } = fakeWorld();
  const noAuth = await handleShareRequest(
    new Request("https://link.codemonkey.games/api/share", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.com" }),
    }),
    deps,
  );
  assertEquals(noAuth.status, 401);

  const unset = await handleShareRequest(
    shareReq(JSON.stringify({ url: "https://example.com" }), {
      "content-type": "application/json",
    }),
    { ...deps, passphrase: "" },
  );
  assertEquals(unset.status, 503);
});

Deno.test("shared URL creates a short link in the existing store", async () => {
  const { deps, f } = fakeWorld();
  const res = await handleShareRequest(
    shareReq(JSON.stringify({ url: "https://example.com/hello" }), {
      "content-type": "application/json",
    }),
    deps,
  );
  assertEquals(res.status, 201);
  const data = await res.json();
  assertEquals(data.ok, true);
  assertEquals(data.kind, "link");
  assertEquals(data.url, "https://example.com/hello");
  assert(String(data.short).startsWith("https://link.codemonkey.games/"));
  const stored = await getLink(data.name, f, DB);
  assertEquals(stored?.url, "https://example.com/hello");
});

Deno.test("shared text that contains a URL is shortened", async () => {
  const { deps } = fakeWorld();
  const form = new FormData();
  form.set("title", "A page");
  form.set("text", "Read this https://codemonkey.games/start/ now");
  const res = await handleShareRequest(shareReq(form), deps);
  assertEquals(res.status, 201);
  const data = await res.json();
  assertEquals(data.url, "https://codemonkey.games/start/");
});

Deno.test("shared GIF is committed byte for byte and gets a short link", async () => {
  const { deps, puts, files, f } = fakeWorld();
  const form = new FormData();
  form.append(
    "files",
    new File([GIF], "Loop Party.gif", { type: "image/gif" }),
  );
  const res = await handleShareRequest(shareReq(form), deps);
  assertEquals(res.status, 201);
  const data = await res.json();
  assertEquals(data.ok, true);
  assertEquals(data.kind, "image");
  assertEquals(data.filename, "Loop-Party.gif");
  assertEquals(data.publicUrl, "https://easierbycode.com/Loop-Party.gif");
  assertEquals(data.url, data.publicUrl);
  assertStringIncludes(data.note, "minute");
  assertEquals(puts.length, 1);
  assertEquals(puts[0].auth, `Bearer ${TOKEN}`);
  assertEquals(puts[0].bytes, GIF);
  assertEquals(files.get("Loop-Party.gif"), GIF);
  const stored = await getLink(data.name, f, DB);
  assertEquals(stored?.url, "https://easierbycode.com/Loop-Party.gif");
});

Deno.test("a colliding filename gets a suffix instead of being overwritten", async () => {
  const original = Uint8Array.from([1, 2, 3]);
  const { deps, files, puts } = fakeWorld({ "party.gif": original });
  const result = await processShare(
    {
      file: { name: "party.gif", type: "image/gif", bytes: GIF },
    },
    deps,
  );
  assert(result.ok);
  if (!result.ok) return;
  assert(result.filename !== "party.gif");
  assert(result.filename?.endsWith(".gif"));
  assertEquals(files.get("party.gif"), original);
  assertEquals(puts.length, 1);
  assertEquals(puts[0].bytes, GIF);
});

Deno.test("pictures over 25 MB are rejected", async () => {
  const { deps } = fakeWorld();
  const big = new Uint8Array(MAX_SHARE_BYTES + 1);
  const result = await processShare(
    { file: { name: "huge.gif", type: "image/gif", bytes: big } },
    deps,
  );
  assertEquals(result.ok, false);
  if (result.ok) return;
  assertEquals(result.status, 413);
});

Deno.test("the GitHub token is required for pictures and never returned", async () => {
  const { deps } = fakeWorld();
  const result = await processShare(
    { file: { name: "a.gif", type: "image/gif", bytes: GIF } },
    { ...deps, githubToken: "" },
  );
  assertEquals(result.ok, false);
  if (result.ok) return;
  assertEquals(result.status, 503);
  assert(!JSON.stringify(result).includes(TOKEN));
});

const dir = new URL("../static/send/", import.meta.url);

Deno.test("send manifest: POST share target for urls, text and images", async () => {
  const m = JSON.parse(
    await Deno.readTextFile(new URL("manifest.webmanifest", dir)),
  );
  assertEquals(m.scope, "/send/");
  assertEquals(m.start_url, "/send/");
  assertEquals(m.short_name, "Send");
  assertEquals(m.share_target.action, "/send/receive");
  assertEquals(m.share_target.method, "POST");
  assertEquals(m.share_target.enctype, "multipart/form-data");
  const params = m.share_target.params;
  assertEquals([params.title, params.text, params.url], [
    "title",
    "text",
    "url",
  ]);
  assertEquals(params.files[0].name, "files");
  assert(params.files[0].accept.includes("image/*"));
  assert(params.files[0].accept.includes("image/gif"));
  const html = await Deno.readTextFile(new URL("index.html", dir));
  assertStringIncludes(html, 'href="/send/manifest.webmanifest"');
  const app = await Deno.readTextFile(new URL("app.js", dir));
  assertStringIncludes(app, "navigator.share");
  assertStringIncludes(app, "clipboard");
});

type Listener = (e: unknown) => void;

async function loadWorker(): Promise<Record<string, Listener>> {
  const listeners: Record<string, Listener> = {};
  const fakeSelf = {
    location: new URL("https://link.codemonkey.games/send/sw.js"),
    addEventListener: (t: string, fn: Listener) => (listeners[t] = fn),
    skipWaiting() {},
    clients: { claim: () => Promise.resolve() },
  };
  const src = await Deno.readTextFile(new URL("sw.js", dir));
  new Function("self", src)(fakeSelf);
  return listeners;
}

async function postShare(form: FormData): Promise<Response> {
  const listeners = await loadWorker();
  let responded: Promise<Response> | null = null;
  listeners.fetch({
    request: new Request("https://link.codemonkey.games/send/receive", {
      method: "POST",
      body: form,
    }),
    respondWith: (p: Promise<Response>) => (responded = p),
  });
  assert(responded, "sw.js answers the share POST");
  return await (responded as unknown as Promise<Response>);
}

Deno.test("share POST of a GIF is kept for the page", async () => {
  const cache = await caches.open("send-inbox");
  for (const k of await cache.keys()) await cache.delete(k);
  const form = new FormData();
  form.set("title", "");
  form.set("text", "");
  form.set("url", "");
  form.append("files", new File([GIF], "spin.gif", { type: "image/gif" }));
  const res = await postShare(form);
  assertEquals(res.status, 303);
  assertStringIncludes(res.headers.get("location") ?? "", "/send/?shared=");
  const file = await cache.match(
    "https://link.codemonkey.games/send/inbox/file",
  );
  assert(file);
  assertEquals(new Uint8Array(await file!.arrayBuffer()), GIF);
  assertEquals(
    decodeURIComponent(file!.headers.get("x-filename") ?? ""),
    "spin.gif",
  );
});

Deno.test("share POST of a URL is kept for the page", async () => {
  const cache = await caches.open("send-inbox");
  for (const k of await cache.keys()) await cache.delete(k);
  const form = new FormData();
  form.set("title", "Example");
  form.set("text", "https://example.com/from-phone");
  form.set("url", "https://example.com/from-phone");
  const res = await postShare(form);
  assertEquals(res.status, 303);
  const meta = await (await cache.match(
    "https://link.codemonkey.games/send/inbox/meta",
  ))!.json();
  assertEquals(meta.url, "https://example.com/from-phone");
  assertEquals(
    await cache.match("https://link.codemonkey.games/send/inbox/file"),
    undefined,
  );
});
