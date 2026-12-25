// The music player at static/music-player/ (AZLegendGolden's deck, vendored)
// and the ways a game's music reaches it: the album named on its URL
// (bgm-params.js), the album the 2028-ai runtime hands the launcher
// (cmgBroadcastMusicAlbum in game.bundle.js, a vendored artifact patched by
// hand, so it is pinned here by source), and game-bgm.js, the module a game
// routes its own BGM through.
//
// Run with: deno test tests/music_player_test.ts

import { assert, assertEquals, assertMatch } from "@std/assert";
import { STATIC_INDEXES } from "../lib/static-indexes.ts";
import { bgmAlbum, configureSound } from "../static/music-player/game-bgm.js";

const read = async (p: string) =>
  (await Deno.readTextFile(new URL(`../${p}`, import.meta.url)))
    .replaceAll("\r\n", "\n");

// ── The page ────────────────────────────────────────────────────────────────

Deno.test("every URL in the player is relative, and the bare path redirects", async () => {
  // Served from the launcher's sidebar and from a game's hidden frame alike,
  // and the one copy must work wherever the directory is mounted — which is
  // also why /music-player is a directory index (lib/static-indexes.ts).
  const html = await read("static/music-player/index.html");
  assert(!/(href|src)="\//.test(html), "index.html has a root-absolute URL");
  assert(!/azlegend\.easierbycode|easierbycode\.com/.test(html));
  for (
    const script of [
      "app.js",
      "audio-visualizer.js",
      "bgm-params.js",
      "m3u-params.js",
      "media-kind.js",
      "artists.js",
      "youtube-deck.js",
    ]
  ) {
    const js = await read(`static/music-player/${script}`);
    assert(!js.includes('"/public/'), `${script} still points at /public/`);
  }
  const css = await read("static/music-player/styles/styles.css");
  assert(
    !css.includes("libraries/"),
    "styles.css still points at the old font directory",
  );
  assert(STATIC_INDEXES.includes("/music-player"));
  // The three files the page loads, in the order the deck needs them: the
  // visualizer and the URL helper before the player that uses both.
  const order = [
    "audio-visualizer.js",
    "bgm-params.js",
    "m3u-params.js",
    "media-kind.js",
    "artists.js",
    "youtube-deck.js",
    "app.js",
  ].map((f) => html.indexOf(`src="./${f}"`));
  assert(
    order.every((i) => i >= 0) &&
      order.every((i, n) => n === 0 || order[n - 1] < i),
    "scripts out of order",
  );
  // No artist bio and no PWA button rode along.
  assert(!html.includes("bio-panel") && !html.includes("offlineButton"));
});

Deno.test("the player speaks the whole music-player: protocol and loads the artist catalog", async () => {
  const js = await read("static/music-player/app.js");
  const html = await read("static/music-player/index.html");
  for (
    const command of [
      '"add-albums"',
      '"select-album"',
      '"play"',
      '"pause"',
      '"resume"',
      '"stop"',
      '"next"',
      '"prev"',
      '"get-state"',
    ]
  ) assert(js.includes(`case ${command}:`), `no ${command} command`);
  for (const event of ["ready", "event", "state", "frequency"]) {
    assert(js.includes(`MESSAGE_PREFIX + "${event}"`), `no ${event} message`);
  }
  // albums.json stays optional; a missing index is not a failure. The
  // default player reads artists.json unless ?albums=none (game-bgm.js).
  assertEquals(js.includes("Could not load albums"), false);
  assert(js.includes('"./albums.json"'));
  assert(js.includes("MusicPlayerBgmParams"), "the URL album is never read");
  assert(js.includes("MusicPlayerM3uParams"), "the URL playlist is never read");
  assert(js.includes("loadArtists"), "the artist catalog is never loaded");
  assert(js.includes('pageParams.get("albums") !== "none"'));
  assert(html.includes('id="artistSelect"'), "no artist selector");
  assert(html.includes('id="audioPlayer"'), "no media element");
  assert(html.includes("playsinline"), "video is not playsinline");
  assert(html.includes("<video"), "the deck still uses an audio-only element");
});

// ── The album on the URL ────────────────────────────────────────────────────

type BgmParams = {
  MAX_TRACKS: number;
  bgmUrlAllowed: (raw: unknown, base?: string) => string | null;
  albumFromParams: (
    params: URLSearchParams,
    base?: string,
  ) => {
    id: string;
    title: string;
    autoplay: boolean;
    tracks: { id: string; title: string; url: string }[];
  } | null;
};

async function bgmParams(): Promise<BgmParams> {
  await import("../static/music-player/bgm-params.js");
  return (globalThis as unknown as { MusicPlayerBgmParams: BgmParams })
    .MusicPlayerBgmParams;
}

const PAGE = "https://codemonkey.games/music-player/";

Deno.test("?bgm= names an album: http(s) kept, titles beside, the rest dropped", async () => {
  const { albumFromParams } = await bgmParams();
  const params = new URLSearchParams(
    "bgm=https://cdn.example/stage_1.mp3&title=Stage%20One" +
      "&bgm=javascript:alert(1)&title=Evil" +
      "&bgmURL=/games/2028-ai/assets/sounds/boss_goki_bgm.mp3" +
      "&bgm=data:audio/mpeg;base64,AAAA" +
      "&album=My%20Game",
  );
  const album = albumFromParams(params, PAGE);
  assert(album);
  assertEquals(album.title, "My Game");
  assertEquals(album.id, "url:my-game");
  assertEquals(album.autoplay, false);
  // The javascript: and data: URLs are gone; `bgmURL` counts as `bgm`, and a
  // relative path resolved against the page. Titles pair with `bgm` entries
  // in order, so the Evil title (second `bgm`) is never used — the third
  // track, from bgmURL, is read off its file name.
  assertEquals(album.tracks.map((t) => t.url), [
    "https://cdn.example/stage_1.mp3",
    "https://codemonkey.games/games/2028-ai/assets/sounds/boss_goki_bgm.mp3",
  ]);
  assertEquals(album.tracks[0].title, "Stage One");
  assertEquals(album.tracks[1].title, "boss goki bgm");
  assertEquals(album.tracks.map((t) => t.id), ["stage_1", "boss_goki_bgm"]);
});

Deno.test("an album with no playable track is no album, and a long one is cut", async () => {
  const { albumFromParams, MAX_TRACKS } = await bgmParams();
  assertEquals(albumFromParams(new URLSearchParams(""), PAGE), null);
  assertEquals(
    albumFromParams(
      new URLSearchParams("bgm=ftp://x/a.mp3&bgm=javascript:alert(1)"),
      PAGE,
    ),
    null,
  );
  const many = new URLSearchParams();
  for (let i = 0; i < MAX_TRACKS + 10; i++) {
    many.append("bgm", `https://cdn.example/${i}.mp3`);
  }
  many.set("autoplay", "1");
  const album = albumFromParams(many, PAGE);
  assert(album);
  assertEquals(album.tracks.length, MAX_TRACKS);
  assertEquals(album.autoplay, true);
  assertEquals(album.title, "Game BGM");
  // Two tracks with the same file name stay distinguishable to the watch.
  const twins = albumFromParams(
    new URLSearchParams(
      "bgm=https://a.example/x/loop.mp3&bgm=https://b.example/y/loop.mp3",
    ),
    PAGE,
  );
  assertEquals(twins?.tracks.map((t) => t.id), ["loop", "loop-2"]);
});

// ── game-bgm.js ─────────────────────────────────────────────────────────────

Deno.test("game-bgm.js turns a game's BGM table into the player's album, loops in seconds", () => {
  configureSound({
    albumId: "my-game",
    albumTitle: "My Game",
    bgm: {
      stage1: {
        url: "https://cdn.example/stage1.mp3",
        start: 914888,
        end: 6111881,
        volume: 0.5,
      },
      boss: { url: "https://cdn.example/boss.mp3", title: "The Boss" },
    },
  });
  const album = bgmAlbum();
  assertEquals(album.id, "my-game");
  assertEquals(album.tracks.length, 2);
  assertEquals(album.tracks[0].id, "stage1");
  assertEquals(album.tracks[0].loopStart, 0.914888);
  assertEquals(album.tracks[0].loopEnd, 6.111881);
  assertEquals(album.tracks[0].volume, 0.5);
  assertEquals(album.tracks[1].title, "The Boss");
  assertEquals(album.tracks[1].loopEnd, undefined);
});

// ── The runtime's hand-off ──────────────────────────────────────────────────

const BUNDLE = "static/games/2028-ai/game.bundle.js";

/** One top-level function of the bundle's IIFE, by name, as source text. */
function functionSource(js: string, name: string): string {
  const start = js.indexOf(`\n  function ${name}(`);
  assert(start >= 0, `no ${name} in ${BUNDLE}`);
  const end = js.indexOf("\n  }\n", start);
  assert(end > start, `${name} does not close`);
  return js.slice(start, end + 4);
}

type Album = {
  id: string;
  title: string;
  tracks: { id: string; title: string; url: string }[];
};

/**
 * cmgBroadcastMusicAlbum as a callable over a stub window and the two names
 * it reaches for, returning what it posted to the parent.
 */
async function broadcaster() {
  const js = await read(BUNDLE);
  assert(
    js.includes("cmgBroadcastMusicAlbum(result, result.bgmSourceURLs);"),
    "the album is not sent when the level resolves",
  );
  const src = functionSource(js, "cmgBroadcastMusicAlbum") +
    functionSource(js, "cmgMusicTitle") +
    functionSource(js, "gameForLevelResult") +
    // A loop-2 track is left out until the loop is unlocked.
    'var LOOP2_BGM_SUFFIX = "_loop2";' +
    functionSource(js, "isLoop2BgmKey") +
    functionSource(js, "onLoop2");
  const make = new Function(
    "window",
    "RESOURCE_PATHS",
    "ASSET_BASE",
    "gameState",
    src + "\nreturn cmgBroadcastMusicAlbum;",
  );
  return (
    result: unknown,
    sourceURLs: unknown,
    embedded = true,
    loop2 = false,
  ) => {
    const posted: { type: string; album: Album }[] = [];
    const parent = {
      postMessage: (m: { type: string; album: Album }) => posted.push(m),
    };
    const win = {
      parent: embedded ? parent : null as unknown,
      location: { href: "https://codemonkey.games/games/2028-ai?level=foo" },
    };
    if (!embedded) win.parent = win;
    make(
      win,
      {
        boss_bison_bgm: "assets/sounds/boss_bison_bgm.mp3",
        boss_goki_bgm: "assets/sounds/boss_goki_bgm.mp3",
        bgm_continue: "assets/sounds/scene_continue/bgm_continue.mp3",
        se_decision: "assets/sounds/se_decision.mp3",
      },
      "/games/2028-ai/",
      { loop2 },
    )(result, sourceURLs);
    return posted;
  };
}

Deno.test("the runtime hands the launcher its BGM: stock tracks, the level's overrides over them", async () => {
  const post = await broadcaster();
  const posted = post({ levelName: "foo", source: "firebase" }, {
    boss_bison_bgm: "https://cdn.example/shared.mp3",
    boss_goki_bgm: "https://cdn.example/shared.mp3",
    bgm7apIEBrXWAzw2TQggIQGK6FMLbRyaH: "https://cdn.example/custom.mp3",
    // A level can override a voice line too; that is a sound, not a track.
    boss_goki_voice_ko: "https://cdn.example/voice.mp3",
    bogus: "javascript:alert(1)",
    blob: "blob:https://codemonkey.games/abc",
  });
  assertEquals(posted.length, 1);
  assertEquals(posted[0].type, "cmg-music-album");
  const album = posted[0].album;
  assertEquals(album.id, "game-bgm:foo");
  assertEquals(album.title, "foo BGM");
  // The two bosses' stock rows were replaced by their shared custom file —
  // one row for it — the continue tune stayed stock under the asset base, the
  // voice (no bgm in its key) was never music, and the two non-http URLs
  // went nowhere.
  assertEquals(album.tracks.map((t) => t.url), [
    "https://cdn.example/shared.mp3",
    "https://codemonkey.games/games/2028-ai/assets/sounds/scene_continue/bgm_continue.mp3",
    "https://cdn.example/custom.mp3",
  ]);
  assertEquals(album.tracks[0].title, "Custom BGM (2 slots)");
  assertEquals(album.tracks[1].title, "Continue");
  assertEquals(album.tracks[2].title, "Custom BGM 7apIEB");
  assertEquals(album.tracks[2].id, "bgm7apIEBrXWAzw2TQggIQGK6FMLbRyaH");
});

Deno.test("a loop-2 track joins the album only once the loop is unlocked", async () => {
  const js = await read(BUNDLE);
  assert(
    js.indexOf("syncLoop2(game);") <
      js.indexOf("cmgBroadcastMusicAlbum(result, result.bgmSourceURLs);"),
    "the album is sent before the boot knows the loop",
  );
  const post = await broadcaster();
  const urls = {
    stage_bgm: "https://easierbycode.com/1.mp3",
    stage_bgm_loop2: "https://easierbycode.com/bgm.mp3",
  };
  const hrefs = (loop2: boolean) =>
    post({ levelName: "foo" }, urls, true, loop2)[0].album.tracks
      .map((t) => t.url)
      .filter((u) => u.includes("easierbycode.com"));
  assertEquals(hrefs(false), ["https://easierbycode.com/1.mp3"]);
  assertEquals(hrefs(true), [
    "https://easierbycode.com/1.mp3",
    "https://easierbycode.com/bgm.mp3",
  ]);
});

Deno.test("with no overrides the album is the stock BGM, named for the stock game", async () => {
  const post = await broadcaster();
  const posted = post({ source: "fallback" }, null);
  assertEquals(posted.length, 1);
  assertEquals(posted[0].album.id, "game-bgm:2028.Ai");
  assertEquals(posted[0].album.tracks.map((t) => t.title), [
    "Boss Bison",
    "Boss Goki",
    "Continue",
  ]);
  for (const t of posted[0].album.tracks) {
    assertMatch(
      t.url,
      /^https:\/\/codemonkey\.games\/games\/2028-ai\/assets\/sounds\//,
    );
  }
});

Deno.test("an editor PLAY of a shelf game names the album after that game", async () => {
  const post = await broadcaster();
  const posted = post({
    source: "editor",
    gameId: "dezafoo",
    recipe: { meta: { editorGameKey: "dezafoo", editorLevelName: "typed" } },
  }, null);
  assertEquals(posted[0].album.id, "game-bgm:dezafoo");
  assertEquals(posted[0].album.title, "dezafoo BGM");
});

Deno.test("standalone — no parent frame — nothing is sent", async () => {
  const post = await broadcaster();
  assertEquals(
    post({ levelName: "foo" }, { bgm: "https://cdn.example/a.mp3" }, false)
      .length,
    0,
  );
});

// ── The launcher ────────────────────────────────────────────────────────────

Deno.test("the launcher checks the album, docks the deck and ducks the game", async () => {
  // Pinned by text: the dashboard is a Svelte component bundled at build
  // time, and the guard is what makes an author-typed URL safe to forward.
  const svelte = await read("svelte-src/Dashboard.svelte");
  assert(svelte.includes("d.type === 'cmg-music-album'"));
  assert(svelte.includes("function sanitizeMusicAlbum("));
  assert(
    svelte.includes("url.protocol !== 'http:' && url.protocol !== 'https:'"),
  );
  assert(svelte.includes("const MUSIC_PLAYER_URL = '/music-player/';"));
  assert(svelte.includes("function musicPlayerSrc()"));
  assert(svelte.includes("page.get('m3u')"));
  // The Guide's own BGM pick holds the game's music the same way
  // (tests/osd_bgm_test.ts).
  assert(
    svelte.includes("bgm: (musicDucked || bgmHolding ? 0 : volBgm) / 100"),
  );
  assert(svelte.includes("from '../static/watch-music.js'"));
});

// ── Mixed MP3 / MP4 / YouTube, and the artist catalog ────────────────────────

type MediaApi = {
  youtubeId: (raw: unknown) => string | null;
  trackKind: (track: unknown) => "audio" | "video" | "youtube";
  trackBadge: (track: unknown) => string;
  isVideoSurface: (track: unknown) => boolean;
};

type ArtistsApi = {
  parseCatalog: (raw: unknown) => {
    id: string;
    name: string;
    albums: {
      id: string;
      title: string;
      tracks: { title?: string; url: string }[];
    }[];
  }[];
  artistById: (
    artists: { id: string; name: string }[],
    ref: unknown,
  ) => { id: string; name: string } | null;
  albumsForArtist: (artist: { albums: unknown[] }) => unknown[];
  catalogAlbumIds: (artists: unknown[]) => Record<string, boolean>;
};

async function mediaApi(): Promise<MediaApi> {
  await import("../static/music-player/media-kind.js");
  return (globalThis as unknown as { MusicPlayerMedia: MediaApi })
    .MusicPlayerMedia;
}

async function artistsApi(): Promise<ArtistsApi> {
  await import("../static/music-player/artists.js");
  return (globalThis as unknown as { MusicPlayerArtists: ArtistsApi })
    .MusicPlayerArtists;
}

Deno.test("a mixed playlist tells MP3, MP4 and YouTube entries apart", async () => {
  const media = await mediaApi();
  assertEquals(media.trackKind("https://easierbycode.com/midas.mp3"), "audio");
  assertEquals(media.trackKind({ url: "/midas.mp4" }), "video");
  assertEquals(
    media.trackKind({ url: "https://cdn.example/clip.webm?token=1" }),
    "video",
  );
  assertEquals(
    media.trackKind("https://www.youtube.com/watch?v=W9Pl9Pjxqd0"),
    "youtube",
  );
  assertEquals(
    media.trackKind("https://music.youtube.com/watch?v=usagK3lK8N8"),
    "youtube",
  );
  assertEquals(
    media.trackKind({ url: "https://cdn.example/a.mp3", kind: "mp4" }),
    "video",
  );
  assertEquals(
    media.trackBadge({ url: "https://easierbycode.com/1.mp3" }),
    "MP3",
  );
  assertEquals(media.trackBadge({ url: "/midas.mp4" }), "MP4");
  assertEquals(
    media.trackBadge({ url: "https://youtu.be/4afDSVapYIs" }),
    "YT",
  );
  assertEquals(media.isVideoSurface({ url: "/midas.mp4" }), true);
  assertEquals(
    media.isVideoSurface({ url: "https://easierbycode.com/midas.mp3" }),
    false,
  );
  assertEquals(media.youtubeId("https://youtu.be/4afDSVapYIs"), "4afDSVapYIs");
});

Deno.test("the artist catalog is data: swap an artist without touching player code", async () => {
  const artists = await artistsApi();
  const parsed = artists.parseCatalog({
    artists: [
      {
        id: "edwin-robinson-ii",
        name: "Edwin Robinson II",
        tracks: [
          {
            title: "Potential",
            url: "https://www.youtube.com/watch?v=kOmpWT4Fl64",
          },
          { title: "Midas", url: "https://easierbycode.com/midas.mp3" },
          { title: "Midas video", url: "/midas.mp4" },
        ],
      },
      {
        name: "Mr Mixx",
        tracks: [{
          title: "Chop it Mixx",
          url: "https://www.youtube.com/watch?v=W9Pl9Pjxqd0",
        }],
      },
      { name: "Empty", tracks: [] },
    ],
  });
  assertEquals(parsed.map((a) => a.id), ["edwin-robinson-ii", "mr-mixx"]);
  assertEquals(artists.artistById(parsed, "mr-mixx")?.name, "Mr Mixx");
  assertEquals(artists.albumsForArtist(parsed[0]).length, 1);
  const ids = artists.catalogAlbumIds(parsed);
  assertEquals(ids["edwin-robinson-ii"], true);
  assertEquals(ids["mr-mixx"], true);

  const shipped = artists.parseCatalog(
    JSON.parse(await read("static/music-player/artists.json")),
  );
  const names = shipped.map((a) => a.name);
  for (
    const name of [
      "Edwin Robinson II",
      "Mr Mixx",
      "Chuck Thirst",
      "Michael Jackson",
      "Toni Braxton",
      "The Cure",
      "Singgeek",
      "Million Dollaz Worth of Game",
      "Rum Nitty vs Cortez",
      "shmupX",
    ]
  ) {
    assert(names.includes(name), `catalog missing ${name}`);
  }
  const edwin = shipped.find((a) => a.id === "edwin-robinson-ii");
  assert(edwin);
  const titles = edwin.albums.flatMap((album) =>
    album.tracks.map((t) => t.title)
  );
  for (
    const title of [
      "Potential",
      "AZ Legend Golden",
      'Moods "Mood 4"',
      "Got You",
    ]
  ) {
    assert(titles.includes(title), `Edwin Robinson II missing ${title}`);
  }
  const library = shipped.find((a) => a.id === "shmupx");
  assert(library);
  const urls = library.albums.flatMap((album) =>
    album.tracks.map((t) => t.url)
  );
  assert(urls.includes("https://easierbycode.com/midas.mp3"));
  assert(urls.includes("/midas.mp4"));
  const media = await mediaApi();
  assertEquals(media.trackKind({ url: "/midas.mp4" }), "video");
  assertEquals(
    media.trackKind({ url: "https://easierbycode.com/midas.mp3" }),
    "audio",
  );
});

Deno.test("?bgm= keeps an MP4 URL the same way it keeps an MP3", async () => {
  const { albumFromParams } = await bgmParams();
  const album = albumFromParams(
    new URLSearchParams(
      "bgm=https://easierbycode.com/midas.mp3&title=Midas" +
        "&bgm=https://codemonkey.games/midas.mp4&title=Midas%20video",
    ),
    PAGE,
  );
  assert(album);
  assertEquals(album.tracks.map((t) => t.url), [
    "https://easierbycode.com/midas.mp3",
    "https://codemonkey.games/midas.mp4",
  ]);
});
