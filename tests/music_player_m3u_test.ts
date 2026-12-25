// The music player loads an M3U playlist named on its URL (?m3u=), and a
// game / editor / launcher visit that carries the same query docks the
// player on it. Parsing, URL checks and ?m3u= extraction are unit-tested
// off static/music-player/m3u-params.js; the last test is a real headless
// Chrome session against a local server with a fixture playlist.
//
// Run with: deno test -A tests/music_player_m3u_test.ts

import { assert, assertEquals } from "@std/assert";
import {
  GAME_URL,
  NEW_GAME_URL,
  subdomainTarget,
} from "../lib/level-subdomain.ts";
import { standaloneGamePageHtml } from "../lib/game-page.ts";

const read = async (p: string) =>
  (await Deno.readTextFile(new URL(`../${p}`, import.meta.url)))
    .replaceAll("\r\n", "\n");

type M3uParams = {
  MAX_TRACKS: number;
  m3uUrlAllowed: (raw: unknown, base?: string) => string | null;
  playlistUrlFromParams: (
    params: URLSearchParams,
    base?: string,
  ) => string | null;
  parseM3u: (
    body: string,
    playlistUrl?: string,
  ) => { title: string; tracks: { id: string; title: string; url: string }[] };
  albumFromPlaylist: (
    parsed: {
      title: string;
      tracks: { id: string; title: string; url: string }[];
    },
    playlistUrl: string,
    autoplay?: boolean,
  ) => {
    id: string;
    title: string;
    autoplay: boolean;
    tracks: { id: string; title: string; url: string }[];
  } | null;
};

async function m3uParams(): Promise<M3uParams> {
  await import("../static/music-player/m3u-params.js");
  return (globalThis as unknown as { MusicPlayerM3uParams: M3uParams })
    .MusicPlayerM3uParams;
}

const PAGE = "https://codemonkey.games/music-player/";
const PLAYLIST = "https://cdn.example/lists/instrumentals.m3u";

Deno.test("?m3u= names a playlist: absolute kept, relative resolved, junk dropped", async () => {
  const { playlistUrlFromParams, m3uUrlAllowed } = await m3uParams();
  assertEquals(
    playlistUrlFromParams(
      new URLSearchParams("m3u=https://cdn.example/instrumentals.m3u"),
      PAGE,
    ),
    "https://cdn.example/instrumentals.m3u",
  );
  assertEquals(
    playlistUrlFromParams(new URLSearchParams("m3u=/dj-fox.m3u"), PAGE),
    "https://codemonkey.games/dj-fox.m3u",
  );
  assertEquals(
    playlistUrlFromParams(
      new URLSearchParams("m3u=lists/local.m3u"),
      PAGE,
    ),
    "https://codemonkey.games/music-player/lists/local.m3u",
  );
  assertEquals(playlistUrlFromParams(new URLSearchParams(""), PAGE), null);
  assertEquals(
    playlistUrlFromParams(new URLSearchParams("m3u=javascript:alert(1)"), PAGE),
    null,
  );
  assertEquals(
    playlistUrlFromParams(
      new URLSearchParams("m3u=data:audio/mpeg;base64,AAAA"),
      PAGE,
    ),
    null,
  );
  assertEquals(m3uUrlAllowed("ftp://x/a.m3u", PAGE), null);
  assertEquals(m3uUrlAllowed("blob:https://codemonkey.games/1", PAGE), null);
});

Deno.test("plain and Extended M3U are read, relative tracks resolve against the playlist", async () => {
  const { parseM3u } = await m3uParams();
  const extended = parseM3u(
    [
      "#EXTM3U",
      "#PLAYLIST:Instrumentals",
      "# a comment",
      "",
      "#EXTINF:182,Night Drive",
      "night-drive.mp3",
      "#EXTINF:-1,Boss Theme",
      "https://cdn.example/boss.mp3",
      "javascript:alert(1)",
      "data:audio/mpeg;base64,AAAA",
      "subdir/stage_1.mp3",
    ].join("\n"),
    PLAYLIST,
  );
  assertEquals(extended.title, "Instrumentals");
  assertEquals(extended.tracks.map((t) => t.url), [
    "https://cdn.example/lists/night-drive.mp3",
    "https://cdn.example/boss.mp3",
    "https://cdn.example/lists/subdir/stage_1.mp3",
  ]);
  assertEquals(extended.tracks.map((t) => t.title), [
    "Night Drive",
    "Boss Theme",
    "stage 1",
  ]);

  const plain = parseM3u(
    "https://x.test/a.mp3\r\nsongs/b%20c.mp3\n",
    "https://cdn.example/lists/plain.m3u",
  );
  assertEquals(plain.tracks.map((t) => t.url), [
    "https://x.test/a.mp3",
    "https://cdn.example/lists/songs/b%20c.mp3",
  ]);
  assertEquals(plain.tracks[1].title, "b c");
});

Deno.test("an empty playlist is no album, and a long one is cut", async () => {
  const { parseM3u, albumFromPlaylist, MAX_TRACKS } = await m3uParams();
  assertEquals(parseM3u(""), { title: "", tracks: [] });
  assertEquals(parseM3u("#EXTM3U\n"), { title: "", tracks: [] });
  assertEquals(albumFromPlaylist({ title: "", tracks: [] }, PLAYLIST), null);

  const many = Array.from(
    { length: MAX_TRACKS + 10 },
    (_, i) => `https://cdn.example/${i}.mp3`,
  ).join("\n");
  const parsed = parseM3u(many, PLAYLIST);
  assertEquals(parsed.tracks.length, MAX_TRACKS);
  const album = albumFromPlaylist(parsed, PLAYLIST, true);
  assert(album);
  assertEquals(album.id, "url:m3u");
  assertEquals(album.autoplay, true);
  assertEquals(album.title, "instrumentals");
});

Deno.test("a subdomain keeps ?m3u= on the game or editor it opens", () => {
  const q = "?m3u=https://cdn.example/instrumentals.m3u";
  assertEquals(
    subdomainTarget("foo", ["foo"], {}, q),
    `${GAME_URL}?level=foo&m3u=https%3A%2F%2Fcdn.example%2Finstrumentals.m3u`,
  );
  assertEquals(
    subdomainTarget("nobody", [], {}, q),
    `${NEW_GAME_URL}?new=nobody&m3u=https%3A%2F%2Fcdn.example%2Finstrumentals.m3u`,
  );
});

Deno.test("the game page, the editor and the launcher dock the player on ?m3u=", async () => {
  const route = await read("routes/games/2028-ai.tsx");
  const editor = await read("static/editor/index.html");
  const host = await read("static/music-player/m3u-host.js");
  const svelte = await read("svelte-src/Dashboard.svelte");
  const html = standaloneGamePageHtml({
    title: "t",
    bundleSrc: "game.bundle.js",
  });
  assert(route.includes('src="/music-player/m3u-host.js"'));
  assert(html.includes('src="/music-player/m3u-host.js"'));
  assert(editor.includes('src="/music-player/m3u-host.js"'));
  assert(host.includes('params.get("m3u")'));
  assert(host.includes("/music-player/"));
  assert(svelte.includes("function musicPlayerSrc()"));
  const bundle = await read("static/dashboard.bundle.js");
  assert(
    bundle.includes("musicPlayerSrc") || bundle.includes("m3u"),
    "stale bundle: run `deno task dashboard:build`",
  );
});

// ── End to end: a real browser, a real playlist, real audio ────────────────

const CHROME_CANDIDATES = [
  "google-chrome",
  "google-chrome-stable",
  "chromium",
  "chromium-browser",
];

async function findChrome(): Promise<string | null> {
  for (const name of CHROME_CANDIDATES) {
    try {
      const cmd = new Deno.Command("which", { args: [name], stdout: "piped" });
      const out = await cmd.output();
      if (out.success) {
        return new TextDecoder().decode(out.stdout).trim();
      }
    } catch {
      /* not on PATH */
    }
  }
  return null;
}

function mime(path: string): string {
  if (path.endsWith(".html")) return "text/html; charset=utf-8";
  if (path.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (path.endsWith(".css")) return "text/css; charset=utf-8";
  if (path.endsWith(".json")) return "application/json";
  if (path.endsWith(".m3u")) return "audio/x-mpegurl";
  if (path.endsWith(".mp3")) return "audio/mpeg";
  if (path.endsWith(".svg")) return "image/svg+xml";
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".woff2")) return "font/woff2";
  if (path.endsWith(".woff")) return "font/woff";
  return "application/octet-stream";
}

async function writeTone(path: string, freq: number) {
  const cmd = new Deno.Command("ffmpeg", {
    args: [
      "-y",
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=${freq}:duration=2`,
      "-q:a",
      "9",
      path,
    ],
    stdout: "null",
    stderr: "null",
  });
  const out = await cmd.output();
  if (!out.success) throw new Error(`ffmpeg failed for ${path}`);
}

class Cdp {
  ws: WebSocket;
  next = 1;
  pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  events: { method: string; params: unknown }[] = [];

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      } else if (msg.method) {
        this.events.push({ method: msg.method, params: msg.params });
      }
    });
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval<T>(expression: string): Promise<T> {
    const result = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    }) as { result: { value: T }; exceptionDetails?: unknown };
    if (result.exceptionDetails) {
      throw new Error(
        `eval failed: ${JSON.stringify(result.exceptionDetails)}`,
      );
    }
    return result.result.value;
  }
}

async function waitFor(
  cdp: Cdp,
  expression: string,
  timeoutMs = 10000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await cdp.eval<boolean>(expression)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${expression}`);
}

Deno.test("E2E: ?m3u= loads a fixture playlist, shows titles, plays and skips", async () => {
  const chrome = await findChrome();
  if (!chrome) {
    console.warn("skipping E2E: no Chrome/Chromium on PATH");
    return;
  }

  const repo = new URL("..", import.meta.url);
  const tmp = await Deno.makeTempDir({ prefix: "shmupx-m3u-" });
  const fixtures = `${tmp}/fixtures`;
  await Deno.mkdir(fixtures);
  await writeTone(`${fixtures}/night-drive.mp3`, 440);
  await writeTone(`${fixtures}/boss-theme.mp3`, 660);

  const ac = new AbortController();
  const server = Deno.serve({
    port: 0,
    signal: ac.signal,
    onListen() {},
    handler: async (req) => {
      const url = new URL(req.url);
      if (url.pathname === "/fixtures/instrumentals.m3u") {
        const origin = url.origin;
        const body = [
          "#EXTM3U",
          "#PLAYLIST:Instrumentals",
          "#EXTINF:2,Night Drive",
          `${origin}/fixtures/night-drive.mp3`,
          "#EXTINF:2,Boss Theme",
          "boss-theme.mp3",
          "",
        ].join("\n");
        return new Response(body, {
          headers: { "content-type": "audio/x-mpegurl" },
        });
      }
      if (url.pathname === "/fixtures/missing.m3u") {
        return new Response("no", { status: 404 });
      }
      if (url.pathname.startsWith("/fixtures/")) {
        const file = `${fixtures}${url.pathname.slice("/fixtures".length)}`;
        try {
          const data = await Deno.readFile(file);
          return new Response(data, {
            headers: { "content-type": mime(file) },
          });
        } catch {
          return new Response("no", { status: 404 });
        }
      }
      if (url.pathname === "/host") {
        const html = `<!doctype html><html><body>
          <p id="game">game</p>
          <script src="/music-player/m3u-host.js"></script>
        </body></html>`;
        return new Response(html, {
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      let path = url.pathname;
      if (path === "/music-player" || path === "/music-player/") {
        path = "/music-player/index.html";
      }
      const fileUrl = new URL(`.${path}`, new URL("static/", repo));
      try {
        const data = await Deno.readFile(fileUrl);
        return new Response(data, {
          headers: { "content-type": mime(path) },
        });
      } catch {
        return new Response("no", { status: 404 });
      }
    },
  });

  const port = (server.addr as Deno.NetAddr).port;
  const origin = `http://127.0.0.1:${port}`;
  const debugPort = 9222 + Math.floor(Math.random() * 500);
  const profile = `${tmp}/chrome`;
  await Deno.mkdir(profile);
  const chromeProc = new Deno.Command(chrome, {
    args: [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--autoplay-policy=no-user-gesture-required",
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    stdout: "null",
    stderr: "null",
  }).spawn();

  const cleanup = async () => {
    try {
      chromeProc.kill("SIGTERM");
    } catch { /* already gone */ }
    ac.abort();
    try {
      await server.finished;
    } catch { /* aborted */ }
    await Deno.remove(tmp, { recursive: true }).catch(() => {});
  };

  try {
    let version: { webSocketDebuggerUrl?: string } | null = null;
    for (let i = 0; i < 50; i++) {
      try {
        version = await fetch(`http://127.0.0.1:${debugPort}/json/version`)
          .then((r) => r.json());
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    assert(version?.webSocketDebuggerUrl, "Chrome DevTools did not start");

    const pages = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((
      r,
    ) => r.json()) as { webSocketDebuggerUrl: string; type: string }[];
    const page = pages.find((p) => p.type === "page") ?? pages[0];
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => resolve());
      ws.addEventListener(
        "error",
        () => reject(new Error("CDP socket failed")),
      );
    });
    const cdp = new Cdp(ws);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Console.enable").catch(() => {});

    const playlist = `${origin}/fixtures/instrumentals.m3u`;
    await cdp.send("Page.navigate", {
      url: `${origin}/music-player/?m3u=${encodeURIComponent(playlist)}`,
    });
    await waitFor(
      cdp,
      `[...document.querySelectorAll("#trackList .track-title")].some((n) => n.textContent === "Night Drive")`,
    );

    const titles = await cdp.eval<string[]>(
      `[...document.querySelectorAll("#trackList .track-title")].map((n) => n.textContent)`,
    );
    assertEquals(titles, ["Night Drive", "Boss Theme"]);
    const album = await cdp.eval<string>(
      `document.getElementById("albumTitle").textContent`,
    );
    assertEquals(album, "Instrumentals");

    await cdp.eval(`document.getElementById("playButton").click()`);
    await waitFor(
      cdp,
      `(() => { const a = document.getElementById("audioPlayer"); return a && !a.paused && a.currentTime > 0.05; })()`,
    );
    const playingTitle = await cdp.eval<string>(
      `document.getElementById("trackTitle").textContent`,
    );
    assertEquals(playingTitle, "Night Drive");

    await cdp.eval(`document.getElementById("playButton").click()`);
    await waitFor(
      cdp,
      `document.getElementById("audioPlayer").paused === true`,
    );

    await cdp.eval(`document.getElementById("nextButton").click()`);
    await waitFor(
      cdp,
      `document.getElementById("trackTitle").textContent === "Boss Theme"`,
    );
    await waitFor(
      cdp,
      `(() => { const a = document.getElementById("audioPlayer"); return a && !a.paused && (a.currentSrc || a.src).includes("boss-theme.mp3"); })()`,
    );

    const errors = cdp.events.filter((e) =>
      e.method === "Runtime.exceptionThrown"
    );
    assertEquals(errors, [], `runtime errors: ${JSON.stringify(errors)}`);

    const shot = await cdp.send("Page.captureScreenshot", {
      format: "png",
    }) as {
      data: string;
    };
    await Deno.mkdir("/opt/cursor/artifacts", { recursive: true }).catch(
      () => {},
    );
    await Deno.writeFile(
      "/opt/cursor/artifacts/m3u_player_playing_second_track.png",
      Uint8Array.from(atob(shot.data), (c) => c.charCodeAt(0)),
    );

    // A missing playlist must not break the page or wipe the catalog.
    await cdp.send("Page.navigate", {
      url: `${origin}/music-player/?m3u=${
        encodeURIComponent(`${origin}/fixtures/missing.m3u`)
      }`,
    });
    await waitFor(
      cdp,
      `document.getElementById("playerStatus").textContent === "Could not load playlist"`,
    );
    const catalogStillThere = await cdp.eval<boolean>(
      `document.querySelectorAll("#trackList .track-title").length > 0`,
    );
    assert(catalogStillThere, "catalog vanished after a missing playlist");

    // A host page with ?m3u= docks the player (the subdomain / game path).
    await cdp.send("Page.navigate", {
      url: `${origin}/host?m3u=${encodeURIComponent(playlist)}`,
    });
    await waitFor(
      cdp,
      `!!document.getElementById("shmupx-m3u-player")`,
    );
    await waitFor(
      cdp,
      `(() => {
        const f = document.querySelector("#shmupx-m3u-player iframe");
        try {
          const doc = f && f.contentDocument;
          return !!(doc && [...doc.querySelectorAll("#trackList .track-title")].some((n) => n.textContent === "Night Drive"));
        } catch (_) { return false; }
      })()`,
    );
    const hostTitles = await cdp.eval<string[]>(
      `[...document.querySelector("#shmupx-m3u-player iframe").contentDocument.querySelectorAll("#trackList .track-title")].map((n) => n.textContent)`,
    );
    assertEquals(hostTitles, ["Night Drive", "Boss Theme"]);

    ws.close();
  } finally {
    await cleanup();
  }
});
