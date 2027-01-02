import { assert, assertEquals } from "@std/assert";
import {
  directoryTxt,
  DOWNLOADS,
  PROJECT_LINKS,
  projectLinkResponse,
  siteListResponse,
  sitemapUrls,
  sitemapXml,
} from "../lib/project-links.ts";
import {
  VIDEO_ALBUMS,
  VIDEO_FAMILIES,
  videosManifestResponse,
} from "../lib/videos-manifest.ts";
import { NAME_RE, RESERVED_NAMES } from "../lib/short-links.ts";
import {
  dirIndexRedirect,
  PATH_ALIASES,
  STATIC_INDEXES,
} from "../lib/static-indexes.ts";

const get = (url: string, host?: string, method = "GET") =>
  new Request(url, { method, headers: host ? { host } : {} });

Deno.test("project link names are short-link names, each once", () => {
  const seen = new Set<string>();
  for (const link of PROJECT_LINKS) {
    assert(NAME_RE.test(link.name), `${link.name} is not a link name`);
    assert(!seen.has(link.name), `${link.name} is listed twice`);
    seen.add(link.name);
  }
});

Deno.test("no project link takes a folder, a page or a page's other name", () => {
  const taken = new Set<string>([
    ...RESERVED_NAMES,
    ...STATIC_INDEXES.map((p) => p.slice(1).split("/")[0]),
    ...Object.keys(PATH_ALIASES).map((p) => p.slice(1).replace(/\/$/, "")),
    "launcher",
    "directory.txt",
    "sitemap.xml",
    "robots.txt",
  ]);
  for (const dir of ["static", "routes"]) {
    const root = new URL(`../${dir}/`, import.meta.url);
    for (const e of Deno.readDirSync(root)) taken.add(e.name.toLowerCase());
  }
  for (const link of PROJECT_LINKS) {
    const ownPage = link.to === `/${link.name}` ||
      link.to === `/${link.name}/`;
    assert(
      ownPage || !taken.has(link.name),
      `${link.name} shadows the site`,
    );
  }
});

Deno.test("project links point at the site or an https page", () => {
  for (const link of PROJECT_LINKS) {
    assert(
      link.to.startsWith("/") || link.to.startsWith("https://"),
      `${link.name} -> ${link.to}`,
    );
    assert(link.title.length > 0);
  }
});

Deno.test("on the apex a link stays on the host; on link. it goes to the site", () => {
  const apex = projectLinkResponse(
    get("https://codemonkey.games/psyops", "codemonkey.games"),
  );
  assertEquals(apex?.status, 302);
  assertEquals(apex?.headers.get("location"), "/games/2028-ai?level=foo");

  const sub = projectLinkResponse(
    get("https://link.codemonkey.games/psyops/", "link.codemonkey.games"),
  );
  assertEquals(
    sub?.headers.get("location"),
    "https://codemonkey.games/games/2028-ai?level=foo",
  );

  const local = projectLinkResponse(get("http://localhost:8000/mv-ad"));
  assertEquals(local?.headers.get("location"), "/mv/magazine/");
});

Deno.test("the visitor's query rides along and wins", () => {
  const res = projectLinkResponse(
    get("https://codemonkey.games/psyops?god=1&level=bar", "codemonkey.games"),
  );
  assertEquals(
    res?.headers.get("location"),
    "/games/2028-ai?level=bar&god=1",
  );
});

Deno.test("an outside link goes there whatever the host", () => {
  const res = projectLinkResponse(
    get("https://link.codemonkey.games/easierbycode", "link.codemonkey.games"),
  );
  assertEquals(res?.headers.get("location"), "https://easierbycode.com/");
  // The Squirrel Nuts design doc has a codemonkey.games copy of its own.
  const doc = projectLinkResponse(
    get("https://codemonkey.games/squirrel-nuts-doc", "codemonkey.games"),
  );
  assertEquals(
    doc?.headers.get("location"),
    "/squirrel-nuts-game-design-doc.txt",
  );
});

Deno.test("on-my-mind redirects to the easierbycode.com track page", () => {
  const target = "https://easierbycode.com/on-my-mind.html";
  const res = projectLinkResponse(
    get(
      "https://link.codemonkey.games/on-my-mind",
      "link.codemonkey.games",
    ),
  );
  assertEquals(res?.status, 302);
  assertEquals(res?.headers.get("location"), target);

  const slash = projectLinkResponse(
    get(
      "https://link.codemonkey.games/on-my-mind/",
      "link.codemonkey.games",
    ),
  );
  assertEquals(slash?.headers.get("location"), target);

  const mixed = projectLinkResponse(
    get(
      "https://link.codemonkey.games/On-My-Mind",
      "link.codemonkey.games",
    ),
  );
  assertEquals(mixed?.headers.get("location"), target);
});

Deno.test("mv-mcp redirects to MV Creator", () => {
  const res = projectLinkResponse(
    get("https://link.codemonkey.games/mv-mcp", "link.codemonkey.games"),
  );
  assertEquals(res?.status, 302);
  assertEquals(res?.headers.get("location"), "https://codemonkey.games/mv/");

  const apex = projectLinkResponse(
    get("https://codemonkey.games/mv-mcp", "codemonkey.games"),
  );
  assertEquals(apex?.headers.get("location"), "/mv/");
});

Deno.test("resume-cadmium-2026 redirects to the Cadmium resume page", () => {
  const target = "https://easierbycode.com/resume-cadmium-2026/";
  const res = projectLinkResponse(
    get(
      "https://link.codemonkey.games/resume-cadmium-2026",
      "link.codemonkey.games",
    ),
  );
  assertEquals(res?.status, 302);
  assertEquals(res?.headers.get("location"), target);

  const slash = projectLinkResponse(
    get(
      "https://link.codemonkey.games/resume-cadmium-2026/",
      "link.codemonkey.games",
    ),
  );
  assertEquals(slash?.headers.get("location"), target);

  const mixed = projectLinkResponse(
    get(
      "https://link.codemonkey.games/Resume-Cadmium-2026",
      "link.codemonkey.games",
    ),
  );
  assertEquals(mixed?.headers.get("location"), target);
});

Deno.test("resume-2026 redirects to the 2026 Frontend Engineer resume", () => {
  const target = "https://easierbycode.com/resume-2026/";
  const res = projectLinkResponse(
    get("https://link.codemonkey.games/resume-2026", "link.codemonkey.games"),
  );
  assertEquals(res?.status, 302);
  assertEquals(res?.headers.get("location"), target);

  const slash = projectLinkResponse(
    get("https://link.codemonkey.games/resume-2026/", "link.codemonkey.games"),
  );
  assertEquals(slash?.headers.get("location"), target);
});

Deno.test("midas-video and 2002 open the filmed Midas video and the 2002 demo", () => {
  const video = projectLinkResponse(
    get("https://link.codemonkey.games/midas-video", "link.codemonkey.games"),
  );
  assertEquals(
    video?.headers.get("location"),
    "https://codemonkey.games/midas.mp4",
  );

  const cloud = projectLinkResponse(
    get("https://link.codemonkey.games/2002", "link.codemonkey.games"),
  );
  assertEquals(
    cloud?.headers.get("location"),
    "https://codemonkey.games/mv/?demo=2002",
  );
});

Deno.test("pyramid redirects to the Pyramid Swarm MV demo", () => {
  const target = "https://codemonkey.games/mv/?demo=pyramid";
  const res = projectLinkResponse(
    get("https://link.codemonkey.games/pyramid", "link.codemonkey.games"),
  );
  assertEquals(res?.status, 302);
  assertEquals(res?.headers.get("location"), target);

  const slash = projectLinkResponse(
    get("https://link.codemonkey.games/pyramid/", "link.codemonkey.games"),
  );
  assertEquals(slash?.headers.get("location"), target);

  const mixed = projectLinkResponse(
    get("https://link.codemonkey.games/Pyramid", "link.codemonkey.games"),
  );
  assertEquals(mixed?.headers.get("location"), target);

  const apex = projectLinkResponse(
    get("https://codemonkey.games/pyramid", "codemonkey.games"),
  );
  assertEquals(apex?.headers.get("location"), "/mv/?demo=pyramid");
});

Deno.test("names are case-blind; anything else is not a project link", () => {
  assert(projectLinkResponse(get("https://codemonkey.games/PsyOps")));
  assertEquals(projectLinkResponse(get("https://codemonkey.games/nope")), null);
  assertEquals(
    projectLinkResponse(get("https://codemonkey.games/psyops/x")),
    null,
  );
  assertEquals(
    projectLinkResponse(get("https://codemonkey.games/psyops", "", "POST")),
    null,
  );
});

Deno.test("directory.txt lists every link and where it goes", () => {
  const txt = directoryTxt();
  for (const link of PROJECT_LINKS) {
    assert(txt.includes(`link.codemonkey.games/${link.name} `), link.name);
  }
  assert(txt.includes("mv.codemonkey.games"));
  assert(txt.includes("codemonkey.games/ga "));
  assert(txt.includes("https://codemonkey.games/sitemap.xml"));
  assert(txt.includes("link.codemonkey.games/pr.zip "));
  assert(
    txt.includes("link.codemonkey.games/squirrel-nuts-game-design-doc.txt "),
  );
  assert(txt.includes("link.codemonkey.games/shmupx-guide.mp4 "));
  assert(txt.includes("link.codemonkey.games/daltonius-video "));
  assert(
    txt.includes("link.codemonkey.games/daltonius/daltonius-boss-short.mp4 "),
  );
  assert(txt.includes("link.codemonkey.games/shout-video "));
  assert(
    txt.includes("link.codemonkey.games/shout/shout-into-existence-short.mp4 "),
  );
  assert(txt.includes("https://codemonkey.games/c2/"));
  assert(txt.includes("link.codemonkey.games/on-my-mind "));
  assert(txt.includes("https://easierbycode.com/on-my-mind.html"));
  assert(txt.includes("link.codemonkey.games/mv-mcp "));
  assert(txt.includes("https://codemonkey.games/mv/"));
  assert(txt.includes("link.codemonkey.games/resume-cadmium-2026 "));
  assert(txt.includes("https://easierbycode.com/resume-cadmium-2026/"));
  assert(txt.includes("link.codemonkey.games/resume-2026 "));
  assert(txt.includes("https://easierbycode.com/resume-2026/"));
  assert(txt.includes("link.codemonkey.games/midas-video "));
  assert(txt.includes("link.codemonkey.games/midas.mp4 "));
  assert(txt.includes("link.codemonkey.games/2002 "));
  assert(txt.includes("link.codemonkey.games/pyramid "));
  assert(txt.includes("Pyramid Swarm · MV demo"));
  assert(txt.includes("https://codemonkey.games/mv/?demo=pyramid"));
  assert(txt.includes("link.codemonkey.games/palettes "));
  assert(txt.includes("Palettes · color legend"));
  assert(txt.includes("https://codemonkey.games/palettes/"));
  assert(txt.includes("link.codemonkey.games/palettes-2028 "));
  assert(txt.includes("https://codemonkey.games/palettes-2028"));
  assert(txt.includes("link.codemonkey.games/kyle "));
  assert(txt.includes("kyle · emoji shmup, 3 levels"));
  assert(txt.includes("https://codemonkey.games/games/2028-ai?level=kyle"));
  assert(txt.includes("link.codemonkey.games/kyle-apk "));
  assert(txt.includes("kyle · Android APK"));
  assert(txt.includes("https://easierbycode.com/kyle.apk"));
  assert(
    txt.includes(
      "https://github.com/shmupX/shmupX.github.io/releases/download/kyle-builds/kyle-web.zip",
    ),
  );
  assert(txt.includes("link.codemonkey.games/brooke.png "));
  assert(txt.includes("Brooke, 16x32 transparent PNG sprite"));
  assert(txt.includes("https://codemonkey.games/brooke.png"));
  assert(DOWNLOADS.some((f) => f.path === "/midas.mp4"));
  assert(DOWNLOADS.some((f) => f.path === "/brooke.png"));
});

Deno.test("palettes, kyle and kyle-apk redirect from the link host", () => {
  const palettes2028 = projectLinkResponse(
    get("https://link.codemonkey.games/palettes-2028", "link.codemonkey.games"),
  );
  assertEquals(palettes2028?.status, 302);
  assertEquals(
    palettes2028?.headers.get("location"),
    "https://codemonkey.games/palettes-2028",
  );

  const palettes = projectLinkResponse(
    get("https://link.codemonkey.games/palettes", "link.codemonkey.games"),
  );
  assertEquals(palettes?.status, 302);
  assertEquals(
    palettes?.headers.get("location"),
    "https://codemonkey.games/palettes/",
  );

  const kyle = projectLinkResponse(
    get("https://link.codemonkey.games/kyle", "link.codemonkey.games"),
  );
  assertEquals(kyle?.status, 302);
  assertEquals(
    kyle?.headers.get("location"),
    "https://codemonkey.games/games/2028-ai?level=kyle",
  );

  const apk = projectLinkResponse(
    get("https://link.codemonkey.games/kyle-apk", "link.codemonkey.games"),
  );
  assertEquals(apk?.status, 302);
  assertEquals(
    apk?.headers.get("location"),
    "https://easierbycode.com/kyle.apk",
  );

  assertEquals(
    projectLinkResponse(
      get("https://link.codemonkey.games/kyle.apk", "link.codemonkey.games"),
    ),
    null,
  );
});

Deno.test("codemonkey.games/c2 and /C2 open the C2 page, query kept", () => {
  assertEquals(dirIndexRedirect("/c2?text=hi"), "/c2/?text=hi");
  assertEquals(dirIndexRedirect("/C2?text=hi"), "/c2/?text=hi");
  assertEquals(dirIndexRedirect("/C2/"), "/c2/");
  assertEquals(
    projectLinkResponse(
      new Request("https://codemonkey.games/c2", {
        headers: { host: "codemonkey.games" },
      }),
    ),
    null,
  );
});

Deno.test("the guide page, its video and the press kit are in the sitemap", () => {
  const urls = sitemapUrls();
  assert(urls.includes("https://codemonkey.games/guide/"));
  assert(urls.includes("https://codemonkey.games/shmupx-guide.mp4"));
  assert(urls.includes("https://codemonkey.games/midas.mp4"));
  assert(urls.includes("https://codemonkey.games/pr.zip"));
  assert(
    urls.includes("https://codemonkey.games/squirrel-nuts-game-design-doc.txt"),
  );
  assert(
    urls.includes(
      "https://codemonkey.games/daltonius/daltonius-boss-battle.mp4",
    ),
  );
  assert(
    urls.includes(
      "https://codemonkey.games/daltonius/daltonius-boss-short.mp4",
    ),
  );
  assert(
    urls.includes("https://codemonkey.games/shout/shout-into-existence.mp4"),
  );
  assert(
    urls.includes(
      "https://codemonkey.games/shout/shout-into-existence-short.mp4",
    ),
  );
  assert(urls.includes("https://codemonkey.games/brooke.png"));
});

Deno.test("sitemap.xml lists each page once, on the canonical site", () => {
  const urls = sitemapUrls();
  assertEquals(new Set(urls).size, urls.length);
  for (const u of urls) assert(u.startsWith("https://codemonkey.games/"), u);
  assert(urls.includes("https://codemonkey.games/mv/"));
  assert(!urls.includes("https://codemonkey.games/games/gs-ps2/"));
  assert(!urls.includes("https://codemonkey.games/links/"));
  assert(!urls.includes("https://codemonkey.games/wifi/"));
  assert(!urls.includes("https://codemonkey.games/claim/"));
  assert(!directoryTxt().includes("/links/"));
  const xml = sitemapXml();
  assert(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert(xml.includes("level=foo&amp;online=1"));
  assert(!xml.includes("level=foo&online=1"));
});

Deno.test("brooke.png is the 16x32 sprite committed under static/", async () => {
  const bytes = await Deno.readFile(
    new URL("../static/brooke.png", import.meta.url),
  );
  assertEquals(bytes[0], 0x89);
  assertEquals(String.fromCharCode(...bytes.slice(1, 4)), "PNG");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assertEquals(view.getUint32(16), 16);
  assertEquals(view.getUint32(20), 32);
  // IHDR colour type 6 is RGBA, so the sprite can keep a transparent ground.
  assertEquals(bytes[25], 6);
});

Deno.test("the three lists answer GET and HEAD with the right types", async () => {
  const d = siteListResponse(get("https://codemonkey.games/directory.txt"));
  assertEquals(d?.headers.get("content-type"), "text/plain; charset=utf-8");
  assert((await d!.text()).startsWith("codemonkey.games directory"));
  const s = siteListResponse(get("https://codemonkey.games/sitemap.xml"));
  assertEquals(
    s?.headers.get("content-type"),
    "application/xml; charset=utf-8",
  );
  const r = siteListResponse(get("https://codemonkey.games/robots.txt"));
  assert(
    (await r!.text()).includes("Sitemap: https://codemonkey.games/sitemap.xml"),
  );
  const h = siteListResponse(
    get("https://codemonkey.games/sitemap.xml", undefined, "HEAD"),
  );
  assertEquals(h?.body, null);
  assertEquals(siteListResponse(get("https://codemonkey.games/x.txt")), null);
});

Deno.test("the Videos short links open the files, and mkmv the full MK ad", () => {
  const mv = "https://easierbycode.com/mv";
  const expected: Record<string, string> = {
    "midas-bg": `${mv}/midas-bg.mp4`,
    "midas-bg-portrait": `${mv}/midas-bg-portrait.mp4`,
    "2002-word-cloud": `${mv}/2002-top10-word-cloud.mp4`,
    "c2-bg": `${mv}/c2-bg.mp4`,
    "c2-bg-portrait": `${mv}/c2-bg-portrait.mp4`,
    "c2-music-video": `${mv}/c2-music-video.mp4`,
    "c2-mv-short": `${mv}/c2-short.mp4`,
    "c2-short-360": `${mv}/c2-short-360x640.mp4`,
    "c2-full-360": `${mv}/c2-full-360x640.mp4`,
    "squirrel-nuts-ad": `${mv}/squirrel-nuts-ad.mp4`,
    "squirrel-nuts-short": `${mv}/squirrel-nuts-short.mp4`,
    "baraka-fight": `${mv}/baraka-vs-liu-kang/mk2-baraka-liu-kang.mp4`,
    "baraka-remix": `${mv}/baraka-vs-liu-kang-remix/mk2-remix.mp4`,
    "mkmv": `${mv}/mk-movie-ad.mp4`,
    "mk-movie-ad": `${mv}/mk-movie-ad.mp4`,
    "mk-movie-ad-7s": `${mv}/mk-movie-ad-7s.mp4`,
    "sprites-2028": "https://photos.app.goo.gl/xnyG7hAr8wHEz5ow6",
    "videos": "https://codemonkey.games/videos.json",
  };
  const txt = directoryTxt();
  const section = txt.slice(
    txt.indexOf("\n  Videos\n"),
    txt.indexOf("\n  Elsewhere\n"),
  );
  for (const [name, to] of Object.entries(expected)) {
    const res = projectLinkResponse(
      get(`https://link.codemonkey.games/${name}`, "link.codemonkey.games"),
    );
    assertEquals(res?.status, 302, name);
    assertEquals(res?.headers.get("location"), to);
    assert(section.includes(`link.codemonkey.games/${name} `), name);
  }
  assertEquals(
    PROJECT_LINKS.filter((l) => l.group === "Videos").map((l) => l.name).sort(),
    Object.keys(expected).sort(),
  );
});

Deno.test("videos.json lists every video and album, with CORS", async () => {
  const url = "https://codemonkey.games/videos.json";
  const res = videosManifestResponse(get(url));
  assertEquals(res?.status, 200);
  assertEquals(
    res?.headers.get("content-type"),
    "application/json; charset=utf-8",
  );
  assertEquals(res?.headers.get("access-control-allow-origin"), "*");
  assertEquals(res?.headers.get("cache-control"), "public, max-age=300");
  const data = await res!.json();
  assertEquals(data.families.length, VIDEO_FAMILIES.length);
  assertEquals(data.albums.length, VIDEO_ALBUMS.length);
  assertEquals(
    data.albums[0].albumUrl,
    "https://photos.app.goo.gl/xnyG7hAr8wHEz5ow6",
  );
  const mk = data.families.find((f: { id: string }) => f.id === "mk-movie");
  assertEquals(mk.videos[0].shortLinks, [
    "https://link.codemonkey.games/mkmv",
    "https://link.codemonkey.games/mk-movie-ad",
  ]);

  const options = videosManifestResponse(get(url, undefined, "OPTIONS"));
  assertEquals(options?.status, 204);
  assertEquals(options?.headers.get("access-control-allow-origin"), "*");
  assertEquals(
    videosManifestResponse(get(url, undefined, "HEAD"))?.body,
    null,
  );
  assertEquals(videosManifestResponse(get(url, undefined, "POST")), null);
  assertEquals(
    videosManifestResponse(get("https://codemonkey.games/videos")),
    null,
  );
  assert(directoryTxt().includes("link.codemonkey.games/videos.json "));
  assert(sitemapUrls().includes(url));
});
