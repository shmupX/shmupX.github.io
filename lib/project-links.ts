// Project links: friendly, public names for the projects whose real
// addresses are long or hard to say, and the two lists that publish them.
//
//   link.codemonkey.games/psyops  -> https://codemonkey.games/games/2028-ai?level=foo
//   codemonkey.games/psyops       -> the same (every path on a subdomain
//                                    serves as the apex does)
//
// These are the opposite of the short links made at /links/
// (lib/short-links.ts): those are tester links, sealed in the database and
// never listed anywhere; these are fixed here in code, meant to be shared,
// and listed in full at /directory.txt and (their pages) at /sitemap.xml.
// main.ts asks for a project link only once the rest of the app has answered
// 404, ahead of the database's links, so a project link never shadows a page,
// a route or an alias, and the /links/ page's "does the site answer this?"
// check refuses its name to a tester link. tests/project_links_test.ts fails
// when a name here collides with a folder, a page alias or another link,
// except a link whose destination is its own page (palettes -> /palettes/):
// on link.codemonkey.games that name 302s to the apex page, and on the apex
// the page itself answers.

import {
  BUILTIN_ALIASES,
  EDITOR_SUBDOMAINS,
  PAGE_SUBDOMAINS,
  subdomainOf,
} from "./level-subdomain.ts";
import { PATH_ALIASES, STATIC_INDEXES } from "./static-indexes.ts";
import { videoLinks } from "./videos-manifest.ts";

/** The canonical site. */
export const SITE = "https://codemonkey.games";
/** The host the project links are shared on. */
export const LINK_HOST = "link.codemonkey.games";

export interface ProjectLink {
  /** The path: lowercase letters, digits and inner hyphens. */
  name: string;
  /** Where it goes: a path on the site, or an absolute https URL. */
  to: string;
  /** What it is, for /directory.txt. */
  title: string;
  /** The heading it is listed under in /directory.txt. */
  group:
    | "Games"
    | "Tools"
    | "Stories & video"
    | "Videos"
    | "Contest"
    | "Elsewhere";
  /**
   * Extra formats of the same project, listed under this link in
   * /directory.txt as the download URL itself (not a new short-link name).
   */
  formats?: readonly { title: string; url: string }[];
}

/** Every project link, in the order /directory.txt lists them. */
export const PROJECT_LINKS: readonly ProjectLink[] = [
  // Games: the cloud games all run on /games/2028-ai with ?level=.
  {
    name: "psyops",
    to: "/games/2028-ai?level=foo",
    title: "PsyOps.ai (2028.ai), the game",
    group: "Games",
  },
  {
    name: "2028",
    to: "/games/2028-ai?level=foo",
    title: "2028.ai, the game (same as psyops)",
    group: "Games",
  },
  {
    name: "online",
    to: "/games/2028-ai?level=foo&online=1",
    title: "2028.ai with online two-player on",
    group: "Games",
  },
  {
    name: "evil-invaders-95",
    to: "/games/2028-ai?level=95-demo",
    title: "EVIL INVADERS '95",
    group: "Games",
  },
  {
    name: "95",
    to: "/games/2028-ai?level=95-demo",
    title: "EVIL INVADERS '95 (same as evil-invaders-95)",
    group: "Games",
  },
  // shmupX demo cartridge 2: Squirrel Nuts, created by Nora.Ai courtesy
  // of Nuance Labs, with its '90s TV spot (static/nora). The apex root's
  // ?demo=2 lands on the same page (lib/apex-root.ts).
  {
    name: "squirrel-nuts",
    to: "/nora/",
    title:
      "Squirrel Nuts, shmupX demo cartridge 2 (Nora.Ai, courtesy of Nuance Labs)",
    group: "Games",
  },
  {
    name: "demo-2",
    to: "/nora/",
    title: "shmupX demo cartridge 2 (same as squirrel-nuts)",
    group: "Games",
  },
  {
    name: "2019",
    to: "/games/2028-ai?level=2019-PS2",
    title: "2019, the base game",
    group: "Games",
  },
  {
    name: "kyle",
    to: "/games/2028-ai?level=kyle",
    title: "kyle · emoji shmup, 3 levels",
    group: "Games",
    formats: [
      {
        title: "Android APK",
        url: "https://easierbycode.com/kyle.apk",
      },
      {
        title: "Web build (zip)",
        url:
          "https://github.com/shmupX/shmupX.github.io/releases/download/kyle-builds/kyle-web.zip",
      },
    ],
  },
  // kyle.apk is not a project-link name (NAME_RE is letters, digits, hyphens).
  {
    name: "kyle-apk",
    to: "https://easierbycode.com/kyle.apk",
    title: "kyle · Android APK",
    group: "Games",
  },
  {
    name: "squad",
    to: "/games/squad/",
    title: "SQUAD, PlayStation 2",
    group: "Games",
  },
  // Tools.
  {
    name: "maker",
    to: "/editor/?game=2028-ai",
    title: "Sh'M↑ Maker, the level editor",
    group: "Tools",
  },
  {
    name: "music-maker",
    to: "/editor/?music=1",
    title: "MUSIC, the editor's music maker",
    group: "Tools",
  },
  {
    name: "pixel",
    to: "/pixel-editor/",
    title: "Pixel Editor, CG cells with live rooms",
    group: "Tools",
  },
  {
    name: "voxel",
    to: "/pixel-composer/",
    title: "Pixel Composer, the voxelizer",
    group: "Tools",
  },
  {
    name: "tilemap",
    to: "/tilemap-editor/",
    title: "SpriteX Tilemap Editor",
    group: "Tools",
  },
  {
    name: "controller",
    to: "/virtual-pad/",
    title: "shmupX Controller, the phone gamepad",
    group: "Tools",
  },
  {
    name: "sprite-picker",
    to: "/extension/",
    title: "shmupX Sprite Picker, the browser extension",
    group: "Tools",
  },
  {
    name: "mp4-to-gif",
    to: "/gif/",
    title: "MP4 to GIF",
    group: "Tools",
  },
  {
    name: "jukebox",
    to: "/music-player/",
    title: "Music Player",
    group: "Tools",
  },
  {
    name: "download",
    to: "/desktop/",
    title: "CMG Desktop, the desktop app",
    group: "Tools",
  },
  // The page lives at /palettes/; on the apex that page answers, and on
  // link.codemonkey.games this short link 302s to it (main.ts).
  {
    name: "palettes",
    to: "/palettes/",
    title: "Palettes · color legend",
    group: "Tools",
  },
  // Per-game palette pages. Other palettes-<game> names 302 the same way
  // through gamePaletteLinkTarget in projectLinkResponse.
  {
    name: "palettes-2028",
    to: "/palettes-2028",
    title: "Palettes · 2028.Ai colors",
    group: "Tools",
  },
  {
    name: "palettes-kyle",
    to: "/palettes-kyle",
    title: "Palettes · kyle colors",
    group: "Tools",
  },
  // MV Creator MCP / music video timeline tools.
  {
    name: "mv-mcp",
    to: "/mv/",
    title: "MV Creator MCP (music video timeline)",
    group: "Tools",
  },
  // Stories & video.
  // The page lives at /thrembo/; on the apex that page answers, and on
  // link.codemonkey.games this short link 302s to it (main.ts).
  {
    name: "thrembo",
    to: "/thrembo/",
    title: "State of the Thrembo, a SpriteX music visualizer",
    group: "Stories & video",
  },
  {
    name: "midas",
    to: "/mv/?demo=midas",
    title: "MV Creator with the Midas music video loaded",
    group: "Stories & video",
  },
  // The Midas demo, filmed (static/midas.mp4, served with byte ranges).
  {
    name: "midas-video",
    to: "/midas.mp4",
    title: "Midas (Track 12), the MV Creator demo filmed",
    group: "Stories & video",
  },
  {
    name: "baraka",
    to: "/mv/?demo=baraka",
    title: "MV Creator with the Baraka music video loaded",
    group: "Stories & video",
  },
  {
    name: "2002",
    to: "/mv/?demo=2002",
    title: "MV Creator with 2002's top 10 songs and games as a word cloud",
    group: "Stories & video",
  },
  // Pyramid Swarm (?demo=pyramid): the pyramid hero vs the swarm, track 6.
  {
    name: "pyramid",
    to: "/mv/?demo=pyramid",
    title: "Pyramid Swarm · MV demo",
    group: "Stories & video",
  },
  {
    name: "mv-ad",
    to: "/mv/magazine/",
    title: "MV Creator's '90s magazine ad",
    group: "Stories & video",
  },
  {
    name: "evil-invaders-ad",
    to: "/magazine/",
    title: "Evil Invaders' '90s magazine ad",
    group: "Stories & video",
  },
  {
    name: "alien",
    to: "/alien-story/",
    title: "Digi Daniel, Alien Story",
    group: "Stories & video",
  },
  // Code Wizard promo + B-roll (static/wizard).
  {
    name: "code-wizard",
    to: "/wizard/",
    title: "Never fear, the Code Wizard is here: promo and B-roll",
    group: "Stories & video",
  },
  // Daltonius's boss battle, filmed to boss.mp3 (static/daltonius).
  {
    name: "daltonius-video",
    to: "/daltonius/daltonius-boss-battle.mp4",
    title: "Daltonius boss battle, 1:27 video at 1080p (boss.mp3)",
    group: "Stories & video",
  },
  {
    name: "daltonius-short",
    to: "/daltonius/daltonius-boss-short.mp4",
    title: "Daltonius boss battle, 0:51 vertical Short",
    group: "Stories & video",
  },
  // Playlists (lib/playlists.ts): DJ Fox opened on the playlists page.
  {
    name: "dj-fox",
    to: "/playlists/?open=dj-fox",
    title: "DJ Fox, the playlist (open, change and play it)",
    group: "Tools",
  },
  // Shout It Into Existence, the ICQ tagline's music video (static/shout).
  {
    name: "shout-video",
    to: "/shout/shout-into-existence.mp4",
    title: "Shout It Into Existence, 1:24 music video at 1080p (spriteX words)",
    group: "Stories & video",
  },
  {
    name: "shout-short",
    to: "/shout/shout-into-existence-short.mp4",
    title: "Shout It Into Existence, 0:52 vertical Short",
    group: "Stories & video",
  },
  // Videos: the files at easierbycode.com/mv/ and the sprites album, from the
  // table /videos.json is built from (lib/videos-manifest.ts).
  {
    name: "videos",
    to: "/videos.json",
    title: "Every video below as JSON (CORS open)",
    group: "Videos",
  },
  ...videoLinks().map((l): ProjectLink => ({ ...l, group: "Videos" })),
  // Elsewhere.
  {
    name: "sprints",
    to: "https://gamemakers.codemonkey.games/sprints",
    title: "Game makers: the sprints",
    group: "Elsewhere",
  },
  {
    name: "squirrel-nuts-doc",
    to: "/squirrel-nuts-game-design-doc.txt",
    title: "Squirrel Nuts, the cartridge's design doc (Nora.Ai)",
    group: "Games",
  },
  {
    name: "easierbycode",
    to: "https://easierbycode.com/",
    title: "easierbycode.com",
    group: "Elsewhere",
  },
  {
    name: "resume-cadmium-2026",
    to: "https://easierbycode.com/resume-cadmium-2026/",
    title: "Daniel Johnson resume, Cadmium 2026 (Full Stack Developer)",
    group: "Elsewhere",
  },
  {
    name: "resume-2026",
    to: "https://easierbycode.com/resume-2026/",
    title: "Daniel Johnson resume, 2026 (Frontend Engineer)",
    group: "Elsewhere",
  },
  {
    name: "on-my-mind",
    to: "https://easierbycode.com/on-my-mind.html",
    title: "On My Mind – Edwin Robinson II",
    group: "Elsewhere",
  },
];

/**
 * Files meant to be shared as they are, served from static/ at the site's
 * root (so link.codemonkey.games/<file> is the same file, as every path on a
 * subdomain serves as the apex does). Listed in /directory.txt and
 * /sitemap.xml. main.ts serves both with byte ranges (RANGED_VIDEOS).
 */
export const DOWNLOADS: readonly { path: string; title: string }[] = [
  {
    path: "/shmupx-guide.mp4",
    title: "The shmupX guide, 28 s vertical video (its page is /guide/)",
  },
  {
    path: "/midas.mp4",
    title:
      "Midas (Track 12), the MV Creator demo filmed (short link: /midas-video)",
  },
  {
    path: "/pr.zip",
    title:
      "Press kit: the guide video, the 2028 commercial, stills, ads, a README",
  },
  {
    // A copy of easierbycode.com/squirrel_nuts_game_design_doc.txt, so the
    // design doc has a codemonkey.games address of its own.
    path: "/squirrel-nuts-game-design-doc.txt",
    title:
      "Squirrel Nuts, shmupX demo cartridge 2: the game design doc (Nora.Ai)",
  },
  {
    path: "/dj-fox.m3u",
    title: "DJ Fox, the playlist file (.m3u); change it at /playlists/",
  },
  {
    path: "/daltonius/daltonius-boss-battle.mp4",
    title:
      "Daltonius boss battle, 1:27 video at 1080p (its page is /daltonius/)",
  },
  {
    path: "/daltonius/daltonius-boss-short.mp4",
    title: "Daltonius boss battle, 0:51 vertical Short",
  },
  {
    path: "/daltonius/daltonius-boss-battle-script.txt",
    title: "Daltonius boss battle: the video's script, timed to boss.mp3",
  },
  {
    path: "/shout/shout-into-existence.mp4",
    title: "Shout It Into Existence, 1:24 music video at 1080p",
  },
  {
    path: "/shout/shout-into-existence-short.mp4",
    title: "Shout It Into Existence, 0:52 vertical Short",
  },
  {
    path: "/shout/shout-into-existence-script.txt",
    title:
      "Shout It Into Existence: the script, with the sprite each word spawns",
  },
  {
    path: "/videos.json",
    title: "Videos · music videos, backgrounds, ads and albums as JSON",
  },
  {
    path: "/palettes/shmupx-palette-legend.png",
    title: "Palettes · color legend (PNG of the house style and 2028 colors)",
  },
  {
    path: "/palettes/shmupx.json",
    title: "Palettes · house style tokens as JSON",
  },
  {
    path: "/palettes/2028.json",
    title: "Palettes · 2028.Ai colors as JSON",
  },
  {
    path: "/palettes/all.json",
    title: "Palettes · house style and 2028 colors as JSON",
  },
  {
    path: "/palettes/palettes.js",
    title: "Palettes · ES module of the house style and 2028 colors",
  },
  {
    path: "/palettes/palettes.d.ts",
    title: "Palettes · TypeScript types for palettes.js",
  },
  {
    path: "/palettes/palettes.css",
    title:
      "Palettes · CSS custom properties for the house style and 2028 colors",
  },
  {
    path: "/palettes-2028.json",
    title: "Palettes · 2028.Ai colors as JSON",
  },
  {
    path: "/palettes-kyle.json",
    title: "Palettes · kyle colors as JSON",
  },
];

const BY_NAME: ReadonlyMap<string, ProjectLink> = new Map(
  PROJECT_LINKS.map((l) => [l.name, l]),
);

/** The project link called `name`, or null. */
export function projectLink(name: string): ProjectLink | null {
  return BY_NAME.get(name) ?? null;
}

/** Any palettes-<game> short link, including ones not listed above. */
function palettesGameLink(name: string): ProjectLink | null {
  const m = /^palettes-([a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?)$/.exec(name);
  if (!m) return null;
  return {
    name,
    to: `/palettes-${m[1]}`,
    title: `Palettes · ${m[1]} colors`,
    group: "Tools",
  };
}

/** The absolute URL a link goes to, on the canonical site. */
export function absoluteTarget(link: ProjectLink): string {
  return new URL(link.to, SITE).href;
}

/**
 * Where a link sends this request: a path on the site stays on the host the
 * visitor typed when that is not one of codemonkey.games' subdomains (the
 * apex, localhost, a preview), and goes to the canonical site from a
 * subdomain, so link.codemonkey.games/mv-ad lands on codemonkey.games, whose
 * origin keeps the page's saved state. The visitor's own query rides along
 * and wins a parameter the link also sets.
 */
export function linkLocation(link: ProjectLink, req: Request): string {
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ??
    url.host;
  const external = /^https?:\/\//.test(link.to);
  const base = external || subdomainOf(host) !== null ? SITE : url.origin;
  const target = new URL(link.to, base);
  for (const [k, v] of url.searchParams) target.searchParams.set(k, v);
  if (!external && base === url.origin) {
    return target.pathname + target.search;
  }
  return target.href;
}

/**
 * The redirect for a GET or HEAD of /<name> that names a project link, or
 * null (the caller goes on to the database's links, then the 404).
 */
export function projectLinkResponse(req: Request): Response | null {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const m = /^\/([^/]+)\/?$/.exec(new URL(req.url).pathname);
  if (!m) return null;
  let name: string;
  try {
    name = decodeURIComponent(m[1]).toLowerCase();
  } catch {
    return null;
  }
  const link = projectLink(name) ?? palettesGameLink(name);
  if (!link) return null;
  return new Response(null, {
    status: 302,
    headers: {
      location: linkLocation(link, req),
      "cache-control": "public, max-age=300",
    },
  });
}

/**
 * Paths in STATIC_INDEXES never in the sitemap: one only redirects elsewhere,
 * Super Mario SP's page is build output git doesn't carry (.gitignore), and
 * one is a tool for the host, linked from nowhere on purpose: the tester link
 * maker (/links/, noindex).
 * /baylee/ is a birthday story for one family, shared by link only.
 * /wifi/ is a guest Wi-Fi QR page, shared by link only (noindex).
 */
const REDIRECT_ONLY = new Set([
  "/games/gs-ps2",
  "/games/super-mario-sp",
  "/links",
  "/baylee",
  "/wifi",
]);

/** Page subdomains left out of /directory.txt: they open those host tools. */
const UNLISTED_SUBDOMAINS = new Set(["link", "go"]);

/**
 * Every page of the site worth listing, as absolute URLs on the canonical
 * site, in a stable order: the root, the launcher and the game, every
 * directory page (lib/static-indexes.ts), then the pages the project links
 * open with their query. Each once.
 */
export function sitemapUrls(): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (path: string) => {
    const href = new URL(path, SITE).href;
    if (seen.has(href)) return;
    seen.add(href);
    out.push(href);
  };
  add("/");
  add("/launcher");
  add("/games/2028-ai");
  for (const p of STATIC_INDEXES) {
    if (!REDIRECT_ONLY.has(p)) add(`${p}/`);
  }
  for (const link of PROJECT_LINKS) {
    if (!/^https?:\/\//.test(link.to)) add(link.to);
  }
  for (const file of DOWNLOADS) add(file.path);
  return out;
}

function xmlEscape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/** /sitemap.xml: the sitemaps.org format, one <url> per page. */
export function sitemapXml(): string {
  const urls = sitemapUrls().map((u) =>
    `  <url><loc>${xmlEscape(u)}</loc></url>`
  ).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${urls}\n</urlset>\n`;
}

/** /robots.txt: everything open, and where the sitemap is. */
export function robotsTxt(): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`;
}

function pad(text: string, width: number): string {
  return text.length >= width ? `${text}  ` : text.padEnd(width);
}

/** The subdomains that open a page or tool, label -> where they go. */
export function friendlySubdomains(): [string, string][] {
  const out: [string, string][] = [];
  for (const [label, path] of Object.entries(PAGE_SUBDOMAINS)) {
    if (UNLISTED_SUBDOMAINS.has(label)) continue;
    out.push([label, new URL(path, SITE).href]);
  }
  for (const [label, query] of Object.entries(EDITOR_SUBDOMAINS)) {
    out.push([
      label,
      `${SITE}/editor/?${new URLSearchParams(query.map(([k, v]) => [k, v]))}`,
    ]);
  }
  for (const [label, level] of Object.entries(BUILTIN_ALIASES)) {
    out.push([label, `${SITE}/games/2028-ai?level=${level}`]);
  }
  out.push(["95", `${SITE}/games/2028-ai?level=95-demo`]);
  out.push(["gamemakers", "https://gamemakers.codemonkey.games/"]);
  return out;
}

/** The other names a page answers to by path, bare form only, path -> page. */
export function pathAliases(): [string, string][] {
  return Object.entries(PATH_ALIASES)
    .filter(([p]) => !p.endsWith("/") && !p.includes("%"))
    .map(([p, to]) => [p, to]);
}

/** /directory.txt: every friendly name on the site and where it goes. */
export function directoryTxt(): string {
  const lines: string[] = [
    "codemonkey.games directory",
    "==========================",
    "",
    `Every short link works on ${LINK_HOST}/<name> and codemonkey.games/<name>.`,
    `Sitemap: ${SITE}/sitemap.xml`,
    "",
    `SHORT LINKS  (${LINK_HOST}/<name>)`,
  ];
  const groups = [...new Set(PROJECT_LINKS.map((l) => l.group))];
  for (const group of groups) {
    lines.push("", `  ${group}`);
    for (const link of PROJECT_LINKS.filter((l) => l.group === group)) {
      lines.push(
        `    ${pad(`${LINK_HOST}/${link.name}`, 44)}${link.title}`,
        `    ${" ".repeat(44)}-> ${absoluteTarget(link)}`,
      );
      for (const format of link.formats ?? []) {
        lines.push(
          `    ${pad("", 44)}${format.title}`,
          `    ${" ".repeat(44)}-> ${format.url}`,
        );
      }
    }
  }
  lines.push("", `DOWNLOADS  (${LINK_HOST}/<file>)`, "");
  for (const file of DOWNLOADS) {
    lines.push(
      `    ${pad(`${LINK_HOST}${file.path}`, 44)}${file.title}`,
      `    ${" ".repeat(44)}-> ${SITE}${file.path}`,
    );
  }
  lines.push("", "SUBDOMAINS  (<name>.codemonkey.games)", "");
  for (const [label, to] of friendlySubdomains()) {
    lines.push(`    ${pad(`${label}.codemonkey.games`, 44)}-> ${to}`);
  }
  lines.push("", "OTHER NAMES FOR PAGES  (codemonkey.games/<name>)", "");
  for (const [path, to] of pathAliases()) {
    lines.push(`    ${pad(`codemonkey.games${path}`, 44)}-> ${SITE}${to}`);
  }
  lines.push("", "PAGES", "");
  for (const url of sitemapUrls()) lines.push(`    ${url}`);
  lines.push("");
  return lines.join("\n");
}

/** Answers for /directory.txt, /sitemap.xml and /robots.txt, or null. */
export function siteListResponse(req: Request): Response | null {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const path = new URL(req.url).pathname;
  let body: string;
  let type: string;
  if (path === "/directory.txt") {
    body = directoryTxt();
    type = "text/plain; charset=utf-8";
  } else if (path === "/sitemap.xml") {
    body = sitemapXml();
    type = "application/xml; charset=utf-8";
  } else if (path === "/robots.txt") {
    body = robotsTxt();
    type = "text/plain; charset=utf-8";
  } else {
    return null;
  }
  return new Response(req.method === "HEAD" ? null : body, {
    status: 200,
    headers: { "content-type": type, "cache-control": "public, max-age=300" },
  });
}
