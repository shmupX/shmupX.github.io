import { assert, assertEquals } from "@std/assert";
import {
  createImageLink,
  createLink,
  getImage,
  getLink,
  IMAGE_PREFIX,
  isBot,
  linkKey,
  nameFromPath,
  normalizeDestination,
  normalizeName,
  openDestination,
  pointsAtItself,
  randomName,
  RESERVED_NAMES,
  sealDestination,
  shortLinkResponse,
} from "../lib/short-links.ts";

const DB = "https://db.test";
const PHONE_UA =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

/** An in-memory stand-in for the database's REST API (PUT if-match, PATCH increment, GET). */
function fakeDb() {
  const store = new Map<string, Record<string, unknown>>();
  const f =
    ((input: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve(answer(input, init))) as typeof fetch;
  function answer(input: RequestInfo | URL, init?: RequestInit): Response {
    const url = String(input);
    const path = url.slice(DB.length);
    const method = init?.method ?? "GET";
    if (method === "GET") {
      return Response.json(store.get(path) ?? null);
    }
    if (method === "PUT") {
      const ifMatch = new Headers(init?.headers).get("if-match");
      if (ifMatch === "null_etag" && store.has(path)) {
        return Response.json(store.get(path), { status: 412 });
      }
      store.set(path, JSON.parse(String(init?.body)));
      return Response.json(store.get(path));
    }
    if (method === "PATCH") {
      const body = JSON.parse(String(init?.body));
      const cur = store.get(path) ?? {};
      if (body.views?.[".sv"]?.increment) {
        cur.views = (Number(cur.views) || 0) + body.views[".sv"].increment;
      }
      store.set(path, cur);
      return Response.json(cur);
    }
    if (method === "DELETE") {
      store.delete(path);
      return Response.json(null);
    }
    return new Response(null, { status: 405 });
  }
  return { store, f };
}

Deno.test("names: lowercase letters, digits, inner dashes", () => {
  assertEquals(normalizeName("Peach"), "peach");
  assertEquals(normalizeName(" test-1 "), "test-1");
  assertEquals(normalizeName("-x"), null);
  assertEquals(normalizeName("a_b"), null);
  assertEquals(normalizeName("a".repeat(41)), null);
  assertEquals(nameFromPath("/peach"), "peach");
  assertEquals(nameFromPath("/peach/"), "peach");
  assertEquals(nameFromPath("/games/peach"), null);
  assertEquals(nameFromPath("/"), null);
  assertEquals(nameFromPath("/peach.html"), null);
  assert(/^[a-z2-9]{5}$/.test(randomName()));
});

Deno.test("destinations: http(s) only, scheme optional", () => {
  assertEquals(
    normalizeDestination("https://photos.app.goo.gl/UsCjbLB95z4VFxCk8"),
    "https://photos.app.goo.gl/UsCjbLB95z4VFxCk8",
  );
  assertEquals(
    normalizeDestination("example.com/x?y=1"),
    "https://example.com/x?y=1",
  );
  assertEquals(normalizeDestination("javascript:alert(1)"), null);
  assertEquals(normalizeDestination("ftp://example.com"), null);
  assertEquals(normalizeDestination("nothost"), null);
  assertEquals(normalizeDestination(""), null);
});

Deno.test("the database never holds a name or a destination in the clear", async () => {
  const { store, f } = fakeDb();
  const url = "https://codemonkey.games/games/2028-ai?god=1";
  assertEquals(await createLink("peach", url, f, DB, 1), "created");
  const raw = JSON.stringify([...store]);
  assert(!raw.includes("peach"));
  assert(!raw.includes("codemonkey"));
  assert(raw.includes(await linkKey("peach")));
  const sealed = await sealDestination("peach", url);
  assertEquals(await openDestination("peach", sealed), url);
  assertEquals(await openDestination("pear", sealed), null);
});

Deno.test("a name is kept for good: a second create is refused", async () => {
  const { f } = fakeDb();
  assertEquals(
    await createLink("peach", "https://a.example/", f, DB),
    "created",
  );
  assertEquals(await createLink("peach", "https://b.example/", f, DB), "taken");
  assertEquals((await getLink("peach", f, DB))?.url, "https://a.example/");
});

Deno.test("/peach redirects and counts people, not previews or HEADs", async () => {
  const { f } = fakeDb();
  const dest = "https://photos.app.goo.gl/UsCjbLB95z4VFxCk8";
  await createLink("peach", dest, f, DB);
  const open = (method = "GET", ua = PHONE_UA) =>
    shortLinkResponse(
      new Request("https://codemonkey.games/peach", {
        method,
        headers: { "user-agent": ua },
      }),
      f,
      DB,
    );
  const res = await open();
  assertEquals(res?.status, 302);
  assertEquals(res?.headers.get("location"), dest);
  assertEquals(res?.headers.get("cache-control"), "no-store");
  await open();
  await open("HEAD");
  await open(
    "GET",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
  );
  await open("GET", "facebookexternalhit/1.1");
  assertEquals((await getLink("peach", f, DB))?.views, 2);
});

Deno.test("no link, a bad path or a POST leaves the 404 alone", async () => {
  const { f } = fakeDb();
  const req = (path: string, method = "GET") =>
    new Request(`https://codemonkey.games${path}`, { method });
  assertEquals(await shortLinkResponse(req("/nope"), f, DB), null);
  assertEquals(await shortLinkResponse(req("/a/b"), f, DB), null);
  await createLink("peach", "https://a.example/", f, DB);
  assertEquals(await shortLinkResponse(req("/peach", "POST"), f, DB), null);
});

Deno.test("a database that can't be reached is a 404, not a crash", async () => {
  const f = (() => Promise.reject(new Error("offline"))) as typeof fetch;
  assertEquals(
    await shortLinkResponse(
      new Request("https://codemonkey.games/peach"),
      f,
      DB,
    ),
    null,
  );
});

Deno.test("preview fetchers are bots", () => {
  assert(isBot(null));
  assert(isBot("Twitterbot/1.0"));
  assert(isBot("WhatsApp/2.23"));
  assert(isBot("Mozilla/5.0 (compatible; Discordbot/2.0)"));
  assert(!isBot(PHONE_UA));
});

Deno.test("every top-level folder of the site is a reserved name", () => {
  for (const dir of ["static", "routes"]) {
    const root = new URL(`../${dir}/`, import.meta.url);
    for (const entry of Deno.readDirSync(root)) {
      if (!entry.isDirectory) continue;
      const name = entry.name.toLowerCase();
      assert(
        RESERVED_NAMES.has(name),
        `${dir}/${entry.name} is missing from RESERVED_NAMES (lib/short-links.ts)`,
      );
    }
  }
});

Deno.test("a link to its own address is not followed", () => {
  const req = (u: string, host: string) =>
    new Request(u, { headers: { host } });
  assert(
    pointsAtItself(
      req("https://x.deno.net/c2-v2", "mv.codemonkey.games"),
      "https://mv.codemonkey.games/c2-v2",
    ),
  );
  assert(
    pointsAtItself(
      req("https://mv.codemonkey.games/c2-v2/", "mv.codemonkey.games"),
      "https://mv.codemonkey.games/c2-v2?text=hi",
    ),
  );
  assert(
    !pointsAtItself(
      req("https://codemonkey.games/c2-v2", "codemonkey.games"),
      "https://mv.codemonkey.games/c2-v2",
    ),
  );
  assert(
    !pointsAtItself(
      req("https://codemonkey.games/a", "codemonkey.games"),
      "not a url",
    ),
  );
});

Deno.test("a picture link shows the picture at the short address, sealed in the database", async () => {
  const { store, f } = fakeDb();
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]);
  assertEquals(
    await createImageLink("cheat-shot", png, "image/png", f, DB, 1),
    "created",
  );
  assertEquals(
    await createImageLink("cheat-shot", png, "image/png", f, DB, 2),
    "taken",
  );
  const link = await getLink("cheat-shot", f, DB);
  assertEquals(link?.url, `${IMAGE_PREFIX}image/png`);
  assertEquals(await getImage("cheat-shot", f, DB), png);
  // Nothing in the clear: not the name, not the picture's bytes.
  const raw = JSON.stringify([...store.entries()]);
  assert(!raw.includes("cheat-shot"));
  assert(!raw.includes(btoa(String.fromCharCode(...png))));

  const res = await shortLinkResponse(
    new Request("https://link.codemonkey.games/cheat-shot", {
      headers: { "user-agent": PHONE_UA },
    }),
    f,
    DB,
  );
  assertEquals(res?.status, 200);
  assertEquals(res?.headers.get("content-type"), "image/png");
  assertEquals(new Uint8Array(await res!.arrayBuffer()), png);
  const head = await shortLinkResponse(
    new Request("https://link.codemonkey.games/cheat-shot", { method: "HEAD" }),
    f,
    DB,
  );
  assertEquals(head?.status, 200);
  assertEquals((await getLink("cheat-shot", f, DB))?.views, 1);
});

Deno.test("a picture link is taken back when its picture can't be written", async () => {
  const { store, f: base } = fakeDb();
  const f =
    ((input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes("/linkImages/") && init?.method === "PUT"
        ? Promise.resolve(new Response(null, { status: 500 }))
        : base(input, init)) as typeof fetch;
  let threw = false;
  try {
    await createImageLink("lost", Uint8Array.from([1]), "image/webp", f, DB);
  } catch {
    threw = true;
  }
  assert(threw);
  assertEquals(store.size, 0);
  assertEquals(await getLink("lost", f, DB), null);
});

Deno.test("picture links refuse SVG and other types", async () => {
  const { f } = fakeDb();
  let threw = false;
  try {
    await createImageLink("x", Uint8Array.from([1]), "image/svg+xml", f, DB);
  } catch {
    threw = true;
  }
  assert(threw);
});
