// The directory indexes under static/, and the redirect that canonicalises
// them.
//
// Fresh's staticFiles() registers each static/<dir>/index.html under two
// pathnames — <dir>/index.html and the bare <dir> — and answers either without
// redirecting. The bare form serves the page but resolves every relative URL in
// it one level too high: /tilemap-editor asks for /tilemap-editor.js instead of
// /tilemap-editor/tilemap-editor.js, so the editor 404s its own module and
// never boots. The srcs are absolute now, but the trap is reset by the next
// relative URL anyone writes, so the URL is fixed rather than each page.
//
// A list rather than a probe because Deploy can serve static/ but can't list it
// at runtime — the same reason games.manifest.json is committed. The copy is
// checked instead of trusted: tests/static_index_test.ts walks static/ and
// fails if a directory index is missing here or listed without one.
// /games/super-mario-sp is the first nested entry, and the first one where the
// redirect is load-bearing rather than tidy: that page is served both from here
// and, after an eShop install, from Cache Storage at /eshop/super-mario-sp/, so
// every URL in it is relative. Served at the bare /games/super-mario-sp they
// would all resolve against /games/ and the emulator would fetch its core from
// one directory too high.
//
// /games/squad/play is a PS2 page's in-browser build (`deno task ps2:page`).
// It is build output but committed all the same: Deploy serves only what git
// carries, and `deno task build` does not make it.
export const STATIC_INDEXES = [
  // The alien story: Digi Daniel's tap-through story of 256x480 pixel frames.
  "/alien-story",
  // 2028 for Android: the public APK download (foo.apk on the foo-builds
  // release). /apk is the same page (PATH_ALIASES).
  "/android",
  // Happy Birthday Baylee: a two-step pixel story (svelte-src/baylee), a
  // wish on a floating cake, then the stars spell it. Unlisted (no sitemap).
  "/baylee",
  // Prize Claim Check: the host's half of a contest claim (the game's half is
  // PRIZE CLAIM in static/games/2028-ai/game.bundle.js).
  "/claim",
  // C2 by Team Sleep, the arcade music video, with ?text= drawn into it
  // (svelte-src/c2, lib/c2-page.ts). /C2 is the same page (PATH_ALIASES);
  // mv.codemonkey.games/c2 is it too, as every subdomain path is.
  "/c2",
  // 2028's commercial (svelte-src/commercial): the 27 s vertical spot, a
  // tap for sound, and the print ad under it.
  "/commercial",
  // The 2026 contest page, Daniel's own index.html (from his gist). Its
  // other names are PATH_ALIASES: /tournament, /2026-contest,
  // /2026-tournament, /$100, /100, /buck, /$ and /challenge.
  "/contest",
  // Daltonius's Computer Precinct: an attract-mode battle, and his death
  // scene. Its art and modules are relative, so the bare URL would 404 them.
  "/daltonius",
  "/desktop",
  // Digi Daniel's 32-bit recap: a tap-through story on Phaser 4.3.
  "/digi-story",
  "/editor",
  // every maker: the S0 music video and the timeline its productions run on.
  // Its art, productions and timeline.js are relative URLs.
  "/every-maker",
  "/extension",
  // Genius Avenue: the CSS-3D street (Dreamweaver Studio, Codemonkey Games).
  // /ga and /genius-avenue are the same page (PATH_ALIASES).
  "/genius",
  // The shmupX guide: the flipbook's eight pages as a 28 s video
  // (/shmupx-guide.mp4), with the flipbook, PLAY, MAKE and the press kit
  // (/pr.zip) under it. link.codemonkey.games/guide opens it.
  "/guide",
  // MP4 to GIF (svelte-src/gif): one button over /plugins/mp4togif.js, the
  // browser version of the mp4togif.sh Termux script.
  "/gif",
  // gs's PS2 page under its first name: a redirect to /games/squad/ now.
  "/games/gs-ps2",
  "/games/squad",
  "/games/squad/play",
  "/games/super-mario-sp",
  // Third Party Notices: the licences of the software shmupX ships
  // (scripts/build-license.ts). /third-party-licenses and /opensource are the
  // same page (PATH_ALIASES).
  "/license",
  // Short links: paste a URL, get codemonkey.games/<name> (lib/short-links.ts).
  "/links",
  // Picture to link: share a picture, get a short link that shows it
  // (link.codemonkey.games/pic/, lib/short-links.ts).
  "/pic",
  // Evil Invaders' full-page '90s magazine ad, with its print PDF. /ad is the
  // same page (PATH_ALIASES); its files sit under /magazine/ because ad
  // blockers drop requests to /ad/ paths.
  "/magazine",
  // 2028's STAFF ROLL on a page of its own (svelte-src/staffroll): it reads
  // the roll out of the game's bundle, so the two never differ. /staff-roll
  // and /credits are the same page (PATH_ALIASES).
  "/staffroll",
  // MORTAL MONDAY's attract mode: Agent Hazey's looping Digi Story
  // (svelte-src/mortal-monday), the screen of her cabinet on Genius Avenue.
  "/mortal-monday",
  // Mona Lisa's second-boss course: Shang Tsung's chair, mini guards, and
  // the Phaser 4.3.0 head-volleyball rally that lasts until the next course.
  "/mona-lisa",
  // The music player (AZLegendGolden's deck, vendored): every URL in it is
  // relative too, so the launcher's sidebar and a game's hidden frame both
  // load the one copy.
  "/music-player",
  // MV Creator: the music video timeline sequencer (mv.codemonkey.games).
  "/mv",
  // MV Creator's full-page '90s magazine ad: every feature, one printed page
  // (static/mv/magazine). Under /mv/magazine/ rather than an /ad/ path, since
  // ad blockers drop requests to /ad/ paths (as Evil Invaders' /magazine).
  "/mv/magazine",
  // shmupX demo cartridge 2, Squirrel Nuts (Nora.Ai, courtesy of Nuance
  // Labs): its page with the '90s TV spot and the Short. Beside /nora.txt,
  // the voice chat the cartridge came from, which stays a file.
  "/nora",
  "/pixel-composer",
  "/pixel-editor",
  // The 2028 contest prize: who wins, the CLAIM PRIZE steps and how the $100
  // Discord gift card is redeemed (no real code on it).
  "/redeem",
  // The QuickJS launcher: PS2 game scripts in QuickJS compiled to WebAssembly,
  // each in a frame (packages/shmup-harbor/lib/quickjs).
  "/quickjs",
  // Playlists (svelte-src/playlists): open, change, play and share the
  // site's .m3u playlists (lib/playlists.ts). link.codemonkey.games/dj-fox
  // opens DJ Fox in it.
  "/playlists",
  // Screenshot to Termux (svelte-src/share): an installable Android share
  // target for PNGs; sw.js keeps what is shared and the page posts each
  // Screenshot PNG to the Termux receiver on 127.0.0.1.
  "/share",
  // The new-player flipbook: shmupX in eight pictures (svelte-src/start).
  // /welcome is the same page (PATH_ALIASES); /guide is its video.
  "/start",
  // The foo game story as a readable page: five stages, two cutscenes
  // each, plus the story JSON (static/suminpoint/story.json).
  "/suminpoint",
  // The house style guide: a reference page for the launcher and editor tokens.
  "/style-guide",
  "/tilemap-editor",
  "/virtual-pad",
  // The PЯΣ$†ϪεИT Σv†Ɫ wiki: a static 36-page site whose CSS, fonts and
  // media are relative URLs, so the bare /wiki would resolve them one
  // level too high.
  "/wiki",
];

/**
 * Other paths that are one of those pages under another name: path -> the
 * page's canonical URL. /digi-daniel, /digi-dan, /dan-digi, /dj-digi,
 * /digi-dj and /daniel-digi are the Digi Story, /ga and /genius-avenue are Genius Avenue, and
 * /third-party-licenses and /opensource are the Third Party Notices (/license),
 * /staff-roll and /credits are 2028's STAFF ROLL (/staffroll), and /welcome
 * is the new-player flipbook (/start), /ad is Evil Invaders'
 * magazine ad (/magazine), /tournament, /2026-contest, /2026-tournament,
 * /$100, /100, /buck, /$ and /challenge are the 2026 contest (/contest), the
 * way their subdomains
 * are (lib/level-subdomain.ts PAGE_SUBDOMAINS).
 * Bare and trailing-slash forms both, and the query rides along.
 */
export const PATH_ALIASES: Readonly<Record<string, string>> = {
  "/C2": "/c2/",
  "/C2/": "/c2/",
  "/digi-daniel": "/digi-story/",
  "/digi-daniel/": "/digi-story/",
  "/digi-dan": "/digi-story/",
  "/digi-dan/": "/digi-story/",
  "/dan-digi": "/digi-story/",
  "/dan-digi/": "/digi-story/",
  "/dj-digi": "/digi-story/",
  "/dj-digi/": "/digi-story/",
  "/digi-dj": "/digi-story/",
  "/digi-dj/": "/digi-story/",
  "/daniel-digi": "/digi-story/",
  "/daniel-digi/": "/digi-story/",
  "/apk": "/android/",
  "/apk/": "/android/",
  "/ga": "/genius/",
  "/ga/": "/genius/",
  "/genius-avenue": "/genius/",
  "/genius-avenue/": "/genius/",
  "/third-party-licenses": "/license/",
  "/third-party-licenses/": "/license/",
  "/opensource": "/license/",
  "/opensource/": "/license/",
  "/staff-roll": "/staffroll/",
  "/staff-roll/": "/staffroll/",
  "/credits": "/staffroll/",
  "/credits/": "/staffroll/",
  "/welcome": "/start/",
  "/welcome/": "/start/",
  "/ad": "/magazine/",
  "/ad/": "/magazine/",
  // The 2026 contest (/contest) under its other names. A client that
  // percent-encodes the dollar sign sends /%24 and /%24100.
  "/tournament": "/contest/",
  "/tournament/": "/contest/",
  "/2026-contest": "/contest/",
  "/2026-contest/": "/contest/",
  "/2026-tournament": "/contest/",
  "/2026-tournament/": "/contest/",
  "/$100": "/contest/",
  "/$100/": "/contest/",
  "/100": "/contest/",
  "/100/": "/contest/",
  "/buck": "/contest/",
  "/buck/": "/contest/",
  "/$": "/contest/",
  "/$/": "/contest/",
  "/challenge": "/contest/",
  "/challenge/": "/contest/",
  "/%24100": "/contest/",
  "/%24100/": "/contest/",
  "/%24": "/contest/",
  "/%24/": "/contest/",
};

/**
 * Where `url` — a pathname with an optional query, as `req.url` gives it —
 * should be redirected to, or null if it is already canonical.
 */
export function dirIndexRedirect(url: string): string | null {
  const query = url.indexOf("?");
  const pathname = query === -1 ? url : url.slice(0, query);
  const search = query === -1 ? "" : url.slice(query);
  if (Object.hasOwn(PATH_ALIASES, pathname)) {
    return PATH_ALIASES[pathname] + search;
  }
  if (!STATIC_INDEXES.includes(pathname)) return null;
  return `${pathname}/${search}`;
}
