import { assert, assertEquals } from "@std/assert";
import {
  cleanPlaylist,
  clearPlaylistCache,
  GIT_PLAYLISTS,
  parseM3u,
  playlistResponse,
  slugify,
  toM3u,
} from "../lib/playlists.ts";
import { PROJECT_LINKS } from "../lib/project-links.ts";

const DB = "https://db.test";
const KEY = "correct horse battery staple";

/** A fake database holding `store` under shmupX/playlists. */
function fakeDb(store: Record<string, unknown>) {
  const calls: { method: string; url: string; body?: string }[] = [];
  const f = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: init?.body as string | undefined });
    const m = /\/shmupX\/playlists(?:\/([^/]+))?\.json$/.exec(url);
    if (!m) return Promise.resolve(new Response("no", { status: 404 }));
    if (method === "GET") {
      return Response.json(m[1] ? store[m[1]] ?? null : store);
    }
    if (method === "PUT") {
      store[m[1]!] = JSON.parse(String(init?.body));
      return Promise.resolve(Response.json(store[m[1]!]));
    }
    if (method === "DELETE") {
      delete store[m[1]!];
      return Promise.resolve(Response.json(null));
    }
    return Promise.resolve(new Response("no", { status: 405 }));
  }) as typeof fetch;
  return { f, calls, store };
}

const req = (path: string, init: RequestInit = {}) =>
  new Request(`https://codemonkey.games${path}`, init);

Deno.test("an empty file is an empty playlist", () => {
  assertEquals(parseM3u(""), { title: "", tracks: [] });
  assertEquals(parseM3u("#EXTM3U\n"), { title: "", tracks: [] });
});

Deno.test("M3U goes out and comes back the same", () => {
  const list = {
    title: "DJ Fox",
    tracks: [
      { url: "https://easierbycode.com/midas.mp3", title: "Midas" },
      {
        url: "https://easierbycode.com/C2.mp3",
        title: "C2, Team Sleep",
        seconds: 182,
      },
    ],
  };
  const text = toM3u(list);
  assert(text.startsWith("#EXTM3U\n#PLAYLIST:DJ Fox\n#EXTINF:-1,Midas\n"));
  assertEquals(parseM3u(text), list);
});

Deno.test("plain and relative M3U lines are read, other schemes dropped", () => {
  const list = parseM3u(
    "songs/a%20b.mp3\r\nhttps://x.test/c.mp3\njavascript:alert(1)\n",
    "https://codemonkey.games/",
  );
  assertEquals(list.tracks.map((t) => t.url), [
    "https://codemonkey.games/songs/a%20b.mp3",
    "https://x.test/c.mp3",
  ]);
  assertEquals(list.tracks[0].title, "a b");
});

Deno.test("cleanPlaylist keeps titles to one line and drops bad tracks", () => {
  const list = cleanPlaylist({
    title: "A\nB",
    tracks: [{ url: "ftp://x/y.mp3" }, {
      url: "https://x.test/y.mp3",
      title: "Y\r\n",
    }],
  });
  assertEquals(list, {
    title: "A B",
    tracks: [{ url: "https://x.test/y.mp3", title: "Y" }],
  });
  assertEquals(cleanPlaylist({ title: "no tracks" }), null);
});

Deno.test("slugify makes file names", () => {
  assertEquals(slugify("DJ Fox!"), "dj-fox");
  assertEquals(slugify("  Café   Mix "), "cafe-mix");
});

Deno.test("dj-fox.m3u is in git and has a project link", async () => {
  for (const p of GIT_PLAYLISTS) {
    await Deno.stat(new URL(`../static/${p.name}.m3u`, import.meta.url));
  }
  assert(PROJECT_LINKS.some((l) => l.name === "dj-fox"));
});

Deno.test("/<name>.m3u: git's copy until a saved one exists", async () => {
  clearPlaylistCache();
  const db = fakeDb({});
  assertEquals(
    await playlistResponse(req("/dj-fox.m3u"), { fetch: db.f, db: DB }),
    null,
  );

  clearPlaylistCache();
  db.store["dj-fox"] = {
    title: "DJ Fox",
    tracks: [{ url: "https://x.test/a.mp3", title: "A" }],
  };
  const res = await playlistResponse(req("/dj-fox.m3u"), {
    fetch: db.f,
    db: DB,
  });
  assertEquals(res?.status, 200);
  assertEquals(
    res?.headers.get("content-type"),
    "audio/x-mpegurl; charset=utf-8",
  );
  assertEquals(
    await res?.text(),
    "#EXTM3U\n#PLAYLIST:DJ Fox\n#EXTINF:-1,A\nhttps://x.test/a.mp3\n",
  );
});

Deno.test("/DJ-Fox.m3u goes to /dj-fox.m3u", async () => {
  const res = await playlistResponse(req("/DJ-Fox.M3U"), {
    fetch: fakeDb({}).f,
    db: DB,
  });
  assertEquals(res?.status, 301);
  assertEquals(res?.headers.get("location"), "/dj-fox.m3u");
});

Deno.test("other paths are left alone", async () => {
  const db = fakeDb({});
  assertEquals(
    await playlistResponse(req("/games/x.m3u"), { fetch: db.f, db: DB }),
    null,
  );
  assertEquals(
    await playlistResponse(req("/playlists/"), { fetch: db.f, db: DB }),
    null,
  );
  assertEquals(db.calls.length, 0);
});

Deno.test("/api/playlists lists git's and saved ones, and says who is admin", async () => {
  clearPlaylistCache();
  const db = fakeDb({
    "road-trip": { title: "Road trip", tracks: [], updated: 5 },
  });
  const res = await playlistResponse(
    req("/api/playlists", { headers: { "x-playlist-key": KEY } }),
    {
      fetch: db.f,
      db: DB,
      key: KEY,
    },
  );
  const body = await res!.json();
  assertEquals(body.playlists.map((p: { name: string }) => p.name), [
    "dj-fox",
    "road-trip",
  ]);
  assertEquals(body.playlists[0].count, null);
  assertEquals(body.playlists[1].count, 0);
  assertEquals(body.adminReady, true);
  assertEquals(body.admin, true);

  const anon = await playlistResponse(req("/api/playlists"), {
    fetch: db.f,
    db: DB,
    key: "",
  });
  const anonBody = await anon!.json();
  assertEquals([anonBody.adminReady, anonBody.admin], [false, false]);
});

Deno.test("saving needs the admin key, and a set one", async () => {
  const db = fakeDb({});
  const put = (key?: string) =>
    req("/api/playlists/dj-fox", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        ...(key ? { "x-playlist-key": key } : {}),
      },
      body: JSON.stringify({
        title: "DJ Fox",
        tracks: [{ url: "https://x.test/a.mp3" }],
      }),
    });
  assertEquals(
    (await playlistResponse(put(KEY), { fetch: db.f, db: DB, key: "" }))
      ?.status,
    503,
  );
  assertEquals(
    (await playlistResponse(put("wrong"), { fetch: db.f, db: DB, key: KEY }))
      ?.status,
    401,
  );
  assertEquals(
    (await playlistResponse(put(), { fetch: db.f, db: DB, key: KEY }))?.status,
    401,
  );
  assertEquals(db.calls.length, 0);

  const ok = await playlistResponse(put(KEY), {
    fetch: db.f,
    db: DB,
    key: KEY,
    now: () => 7,
  });
  assertEquals(ok?.status, 200);
  assertEquals(db.store["dj-fox"], {
    title: "DJ Fox",
    tracks: [{ url: "https://x.test/a.mp3", title: "a" }],
    updated: 7,
  });

  const cross = req("/api/playlists/dj-fox", {
    method: "DELETE",
    headers: { "x-playlist-key": KEY, "sec-fetch-site": "cross-site" },
  });
  assertEquals(
    (await playlistResponse(cross, { fetch: db.f, db: DB, key: KEY }))?.status,
    403,
  );

  const del = req("/api/playlists/dj-fox", {
    method: "DELETE",
    headers: { "x-playlist-key": KEY },
  });
  assertEquals(
    (await playlistResponse(del, { fetch: db.f, db: DB, key: KEY }))?.status,
    200,
  );
  assertEquals(db.store["dj-fox"], undefined);
});

Deno.test("a bad name can't be saved", async () => {
  const res = await playlistResponse(
    req("/api/playlists/..%2Fadmins", {
      method: "PUT",
      headers: { "x-playlist-key": KEY },
      body: "{}",
    }),
    { fetch: fakeDb({}).f, db: DB, key: KEY },
  );
  assertEquals(res?.status, 400);
});
