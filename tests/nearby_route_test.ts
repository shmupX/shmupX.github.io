// /api/nearby is the My devices channel for /nearby/. The room code is the
// only secret, items expire after a day, and a send from one client has to
// show up on another. These tests drive lib/nearby.ts against a memory
// store so they do not need Deno KV.

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  generateRoomCode,
  ITEM_TTL_MS,
  MemoryNearbyStore,
  nearbyPrefillLocation,
  nearbyResponse,
  normalizeRoom,
  ROOM_LEN,
  ROOM_MIN,
  SENDS_PER_HOUR,
  shareFields,
} from "../lib/nearby.ts";
import { handler as receive } from "../routes/nearby/receive.ts";
import { sitemapUrls } from "../lib/project-links.ts";
import { RESERVED_NAMES } from "../lib/short-links.ts";
import { dirIndexRedirect, STATIC_INDEXES } from "../lib/static-indexes.ts";

const store = () => new MemoryNearbyStore();

const post = (
  body: unknown,
  s = store(),
  headers: Record<string, string> = {},
) =>
  nearbyResponse(
    new Request("http://127.0.0.1:8787/api/nearby", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
    s,
  );

const get = (query: string, s = store()) =>
  nearbyResponse(
    new Request(`http://127.0.0.1:8787/api/nearby${query}`),
    s,
  );

Deno.test("a room code is crypto-long and uses the Nearby alphabet", () => {
  const code = generateRoomCode();
  assertEquals(code.length, ROOM_LEN);
  assert(ROOM_LEN >= ROOM_MIN);
  assertEquals(normalizeRoom(code), code);
  assertEquals(normalizeRoom("short"), null);
  assertEquals(normalizeRoom("!!!!!!!!!!"), null);
  assertEquals(normalizeRoom(code.toLowerCase()), code);
});

Deno.test("join without a room mints a code; join with one keeps it", async () => {
  const minted = await (await post({ op: "join" })).json();
  assert(minted.ok);
  assertEquals(minted.room.length, ROOM_LEN);
  assertEquals(minted.items, []);

  const kept = await (await post({ op: "join", room: minted.room })).json();
  assertEquals(kept.room, minted.room);
});

Deno.test("a send from one client is listed for another in the same room", async () => {
  const s = store();
  const joined = await (await post({ op: "join" }, s)).json();
  const sent = await post({
    op: "send",
    room: joined.room,
    title: "Note",
    text: "hello from phone",
    url: "https://codemonkey.games/nearby/",
  }, s);
  assertEquals(sent.status, 201);
  const body = await sent.json();
  assert(body.ok);
  assertEquals(body.item.text, "hello from phone");

  const listed = await (await get(`?room=${joined.room}`, s)).json();
  assertEquals(listed.items.length, 1);
  assertEquals(listed.items[0].url, "https://codemonkey.games/nearby/");
  assertEquals(listed.items[0].text, "hello from phone");

  const other = await (await get(`?room=${generateRoomCode()}`, s)).json();
  assertEquals(other.items.length, 0);
});

Deno.test("empty, oversized, and unknown rooms are refused", async () => {
  const s = store();
  const room = generateRoomCode();
  assertEquals((await post({ op: "send", room }, s)).status, 400);
  assertEquals(
    (await post({
      op: "send",
      room,
      text: "x".repeat(9000),
    }, s)).status,
    400,
  );
  assertEquals(
    (await post({ op: "send", room: "nope", text: "hi" }, s)).status,
    400,
  );
  assertEquals((await get("?room=nope", s)).status, 400);
});

Deno.test("a room that sends too fast is rate-limited", async () => {
  const s = store();
  const room = generateRoomCode();
  for (let i = 0; i < SENDS_PER_HOUR; i++) {
    const res = await post({ op: "send", room, text: `n${i}` }, s);
    assertEquals(res.status, 201);
    await res.body?.cancel();
  }
  const blocked = await post({ op: "send", room, text: "one more" }, s);
  assertEquals(blocked.status, 429);
});

Deno.test("items older than a day drop out of the inbox", async () => {
  const s = store();
  const room = generateRoomCode();
  await s.put(room, {
    id: "old",
    title: "",
    text: "stale",
    url: "",
    at: Date.now() - ITEM_TTL_MS - 1000,
  });
  await s.put(room, {
    id: "new",
    title: "",
    text: "fresh",
    url: "",
    at: Date.now(),
  });
  const items = await s.list(room);
  assertEquals(items.map((i) => i.id), ["new"]);
});

Deno.test("a cross-site POST cannot send", async () => {
  const res = await post(
    { op: "send", room: generateRoomCode(), text: "hi" },
    store(),
    { "sec-fetch-site": "cross-site" },
  );
  assertEquals(res.status, 403);
  await res.body?.cancel();
});

Deno.test("share target fields prefill /nearby/", () => {
  const fields = shareFields(
    new URLSearchParams({
      title: "A page",
      text: "look",
      url: "https://example.com/",
    }),
  );
  assertEquals(fields.url, "https://example.com/");
  const loc = nearbyPrefillLocation(fields);
  assertStringIncludes(loc, "/nearby/?");
  assertStringIncludes(loc, "url=https");
});

Deno.test("POST /nearby/receive redirects onto the page with the share", async () => {
  const form = new FormData();
  form.set("title", "Hello");
  form.set("text", "world");
  form.set("url", "https://codemonkey.games/");
  const handler = receive as unknown as {
    POST(ctx: { req: Request }): Response | Promise<Response>;
  };
  const res = await handler.POST({
    req: new Request("http://127.0.0.1:8787/nearby/receive", {
      method: "POST",
      body: form,
    }),
  });
  assertEquals(res.status, 303);
  const location = res.headers.get("location") ?? "";
  assertStringIncludes(location, "/nearby/?");
  assertStringIncludes(location, "title=Hello");
  assertStringIncludes(location, "url=https");
});

Deno.test("/nearby is a directory index, reserved, and listed", () => {
  assert(STATIC_INDEXES.includes("/nearby"));
  assertEquals(dirIndexRedirect("/nearby"), "/nearby/");
  assert(RESERVED_NAMES.has("nearby"));
  assert(sitemapUrls().includes("https://codemonkey.games/nearby/"));
});

Deno.test("the Nearby manifest is a share target named Nearby", async () => {
  const raw = await Deno.readTextFile(
    new URL("../static/nearby/manifest.webmanifest", import.meta.url),
  );
  const man = JSON.parse(raw);
  assertEquals(man.short_name, "Nearby");
  assertEquals(man.share_target.params.url, "url");
  assertEquals(man.share_target.params.text, "text");
  assertEquals(man.share_target.params.title, "title");
  const html = await Deno.readTextFile(
    new URL("../static/nearby/index.html", import.meta.url),
  );
  assertStringIncludes(html, "only secret");
  const js = await Deno.readTextFile(
    new URL("../static/nearby/app.js", import.meta.url),
  );
  assertStringIncludes(js, "sms:?body=");
  const qr = await Deno.stat(
    new URL("../static/nearby/qr.js", import.meta.url),
  );
  assert(qr.isFile);
});
