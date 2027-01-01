// The public videos: music videos, their silent backgrounds and the ads, all
// hosted at easierbycode.com/mv/, plus the shared 2028.Sprites album.
//
// This table is the one source for two lists: /videos.json (JSON with CORS,
// so any page or tool can read it) and the "Videos" short links in
// lib/project-links.ts, which /directory.txt prints.

const SITE = "https://codemonkey.games";
const LINK_HOST = "link.codemonkey.games";
const MV = "https://easierbycode.com/mv";

export interface Video {
  /** Short-link names that open it; the first is the main one. */
  links: readonly [string, ...string[]];
  title: string;
  url: string;
  kind: "background" | "music-video" | "short" | "ad" | "clip";
  poster?: string;
  width: number;
  height: number;
  durationSeconds: number;
  audio: boolean;
}

export interface VideoFamily {
  id: string;
  title: string;
  videos: readonly Video[];
  /** The launch script or other text that goes with the family. */
  scriptUrl?: string;
}

export interface VideoAlbum {
  links: readonly [string, ...string[]];
  title: string;
  albumUrl: string;
}

export const VIDEO_FAMILIES: readonly VideoFamily[] = [
  {
    id: "2002-word-cloud",
    title: "2002's top 10 songs and games, the word cloud",
    videos: [
      {
        links: ["2002-word-cloud"],
        title: "2002 Top 10 word cloud, 3:03 music video at 1080p",
        url: `${MV}/2002-top10-word-cloud.mp4`,
        kind: "music-video",
        width: 1920,
        height: 1080,
        durationSeconds: 182.6,
        audio: true,
      },
      // Named midas-bg, but the picture is the 2002 word cloud.
      {
        links: ["midas-bg"],
        title: "2002 Top 10 word cloud, silent background (midas-bg)",
        url: `${MV}/midas-bg.mp4`,
        kind: "background",
        poster: `${MV}/midas-bg.jpg`,
        width: 960,
        height: 540,
        durationSeconds: 182.5,
        audio: false,
      },
      {
        links: ["midas-bg-portrait"],
        title: "2002 Top 10 word cloud, silent vertical background (midas-bg)",
        url: `${MV}/midas-bg-portrait.mp4`,
        kind: "background",
        poster: `${MV}/midas-bg-portrait.jpg`,
        width: 540,
        height: 960,
        durationSeconds: 182.5,
        audio: false,
      },
    ],
  },
  {
    id: "c2",
    title: "C2",
    videos: [
      {
        links: ["c2-music-video"],
        title: "C2, 3:13 music video at 1080p",
        url: `${MV}/c2-music-video.mp4`,
        kind: "music-video",
        width: 1920,
        height: 1080,
        durationSeconds: 192.8,
        audio: true,
      },
      {
        links: ["c2-mv-short"],
        title: "C2, 0:57 vertical Short",
        url: `${MV}/c2-short.mp4`,
        kind: "short",
        width: 1080,
        height: 1920,
        durationSeconds: 57,
        audio: true,
      },
      {
        links: ["c2-full-360"],
        title: "C2, the full 3:13 vertical, small (360x640)",
        url: `${MV}/c2-full-360x640.mp4`,
        kind: "music-video",
        width: 360,
        height: 640,
        durationSeconds: 192.8,
        audio: true,
      },
      {
        links: ["c2-short-360"],
        title: "C2, the 0:57 Short, small (360x640)",
        url: `${MV}/c2-short-360x640.mp4`,
        kind: "short",
        width: 360,
        height: 640,
        durationSeconds: 57,
        audio: true,
      },
      {
        links: ["c2-bg"],
        title: "C2, silent background",
        url: `${MV}/c2-bg.mp4`,
        kind: "background",
        poster: `${MV}/c2-bg.jpg`,
        width: 960,
        height: 540,
        durationSeconds: 192.8,
        audio: false,
      },
      {
        links: ["c2-bg-portrait"],
        title: "C2, silent vertical background, 0:57",
        url: `${MV}/c2-bg-portrait.mp4`,
        kind: "background",
        poster: `${MV}/c2-bg-portrait.jpg`,
        width: 540,
        height: 960,
        durationSeconds: 57,
        audio: false,
      },
    ],
  },
  {
    id: "squirrel-nuts",
    title: "Squirrel Nuts",
    scriptUrl: `${MV}/squirrel-nuts-launch-script.txt`,
    videos: [
      {
        links: ["squirrel-nuts-ad"],
        title: "Squirrel Nuts, 1:12 launch ad at 1080p",
        url: `${MV}/squirrel-nuts-ad.mp4`,
        kind: "ad",
        width: 1920,
        height: 1080,
        durationSeconds: 72,
        audio: true,
      },
      {
        links: ["squirrel-nuts-short"],
        title: "Squirrel Nuts, 0:50 vertical Short",
        url: `${MV}/squirrel-nuts-short.mp4`,
        kind: "short",
        width: 1080,
        height: 1920,
        durationSeconds: 50,
        audio: true,
      },
    ],
  },
  {
    id: "mk-movie",
    title: "MK movie ad",
    videos: [
      {
        links: ["mkmv", "mk-movie-ad"],
        title: "MK movie ad, the full 0:24 vertical cut",
        url: `${MV}/mk-movie-ad.mp4`,
        kind: "ad",
        poster: `${MV}/mk-movie-ad.jpg`,
        width: 1080,
        height: 1920,
        durationSeconds: 24,
        audio: true,
      },
      {
        links: ["mk-movie-ad-7s"],
        title: "MK movie ad, the 0:07 vertical cut",
        url: `${MV}/mk-movie-ad-7s.mp4`,
        kind: "ad",
        poster: `${MV}/mk-movie-ad-7s.jpg`,
        width: 1080,
        height: 1920,
        durationSeconds: 7,
        audio: true,
      },
    ],
  },
  {
    id: "baraka-vs-liu-kang",
    title: "Baraka vs Liu Kang",
    videos: [
      {
        links: ["baraka-fight"],
        title: "Baraka vs Liu Kang, 0:08 clip",
        url: `${MV}/baraka-vs-liu-kang/mk2-baraka-liu-kang.mp4`,
        kind: "clip",
        width: 800,
        height: 508,
        durationSeconds: 8,
        audio: true,
      },
      {
        links: ["baraka-remix"],
        title: "Baraka vs Liu Kang, the 0:24 remix",
        url: `${MV}/baraka-vs-liu-kang-remix/mk2-remix.mp4`,
        kind: "clip",
        width: 800,
        height: 508,
        durationSeconds: 24,
        audio: true,
      },
    ],
  },
];

// Only the share link: Google documents no lasting address for an album's
// media files.
export const VIDEO_ALBUMS: readonly VideoAlbum[] = [
  {
    links: ["sprites-2028"],
    title: "2028.Sprites, the shared Google Photos album",
    albumUrl: "https://photos.app.goo.gl/xnyG7hAr8wHEz5ow6",
  },
];

/** Every short link the tables above name, in order: name, target, title. */
export function videoLinks(): { name: string; to: string; title: string }[] {
  const entries = [
    ...VIDEO_FAMILIES.flatMap((f) => f.videos),
    ...VIDEO_ALBUMS.map((a) => ({ ...a, url: a.albumUrl })),
  ];
  return entries.flatMap(({ links: [main, ...others], title, url }) => [
    { name: main, to: url, title },
    ...others.map((name) => ({
      name,
      to: url,
      title: `${title} (same as ${main})`,
    })),
  ]);
}

const shortLinks = (names: readonly string[]) =>
  names.map((name) => `https://${LINK_HOST}/${name}`);

/** The body of /videos.json. */
export function videosManifestJson(): string {
  const manifest = {
    name: "codemonkey.games videos",
    url: `${SITE}/videos.json`,
    directory: `${SITE}/directory.txt`,
    families: VIDEO_FAMILIES.map(({ videos, ...family }) => ({
      ...family,
      videos: videos.map(({ links, ...video }) => ({
        id: links[0],
        ...video,
        shortLinks: shortLinks(links),
      })),
    })),
    albums: VIDEO_ALBUMS.map(({ links, ...album }) => ({
      id: links[0],
      ...album,
      shortLinks: shortLinks(links),
    })),
  };
  return JSON.stringify(manifest, null, 2) + "\n";
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "cache-control": "public, max-age=300",
};

/** Answers /videos.json, with CORS, or null. */
export function videosManifestResponse(req: Request): Response | null {
  if (
    req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS"
  ) {
    return null;
  }
  if (new URL(req.url).pathname !== "/videos.json") return null;
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  return new Response(req.method === "HEAD" ? null : videosManifestJson(), {
    status: 200,
    headers: { ...CORS, "content-type": "application/json; charset=utf-8" },
  });
}
