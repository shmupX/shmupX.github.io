// lib/static-indexes.ts carries a copy of which directories under static/ hold
// an index.html, because main.ts and vite.config.ts have to redirect the bare
// /tilemap-editor to /tilemap-editor/ before anything serves it, and Deploy can
// serve static/ but can't list it at runtime to work that out for itself.
//
// A directory index missing from that copy keeps the old failure: the page
// loads at the bare URL and every relative URL in it resolves one level too
// high, which reads as a page that renders but whose scripts 404. So the copy
// is checked against the tree rather than trusted.

import { assertEquals } from "@std/assert";
import { dirIndexRedirect, STATIC_INDEXES } from "../lib/static-indexes.ts";

const STATIC = new URL("../static/", import.meta.url);

async function isFile(url: URL): Promise<boolean> {
  try {
    return (await Deno.stat(url)).isFile;
  } catch {
    return false;
  }
}

/** Every directory under static/ holding an index.html, as a URL pathname. */
async function dirIndexes(dir: URL, prefix = ""): Promise<string[]> {
  const found: string[] = [];
  for await (const entry of Deno.readDir(dir)) {
    if (!entry.isDirectory) continue;
    const at = `${prefix}/${entry.name}`;
    const sub = new URL(`${entry.name}/`, dir);
    if (await isFile(new URL("index.html", sub))) found.push(at);
    found.push(...await dirIndexes(sub, at));
  }
  return found.sort();
}

Deno.test("STATIC_INDEXES matches the directory indexes under static/", async () => {
  const onDisk = await dirIndexes(STATIC);
  assertEquals(
    [...STATIC_INDEXES].sort(),
    onDisk,
    "lib/static-indexes.ts has drifted from static/. A path on disk but not in " +
      "the list serves its page at the bare URL with every relative URL in it " +
      "resolving one level too high; a path in the list but not on disk " +
      "redirects to a 404.",
  );
});

Deno.test("dirIndexRedirect canonicalises only the bare directory URL", () => {
  assertEquals(dirIndexRedirect("/tilemap-editor"), "/tilemap-editor/");
  assertEquals(
    dirIndexRedirect("/tilemap-editor?level=foo"),
    "/tilemap-editor/?level=foo",
  );

  // Already canonical, or not a directory index at all: left alone. The last
  // two matter most — a prefix match here would redirect a real asset and a
  // Fresh route into 404s.
  for (
    const url of [
      "/tilemap-editor/",
      "/tilemap-editor/tilemap-editor.js",
      "/tilemap-editor.js",
      "/tilemap-editor-nope",
      "/games/2028-ai",
      "/characters",
      "/",
    ]
  ) {
    assertEquals(dirIndexRedirect(url), null, url);
  }
});

Deno.test("/digi-daniel, /digi-dan, /dan-digi, /dj-digi and /digi-dj are the Digi Story by other names", () => {
  for (
    const name of [
      "digi-daniel",
      "digi-dan",
      "dan-digi",
      "dj-digi",
      "digi-dj",
      "daniel-digi",
    ]
  ) {
    assertEquals(dirIndexRedirect(`/${name}`), "/digi-story/");
    assertEquals(dirIndexRedirect(`/${name}/`), "/digi-story/");
  }
  assertEquals(dirIndexRedirect("/digi-daniel?card=3"), "/digi-story/?card=3");
  assertEquals(dirIndexRedirect("/digi-daniel/app.js"), null);
});

Deno.test("/mv is MV Creator's directory index", () => {
  assertEquals(dirIndexRedirect("/mv"), "/mv/");
  assertEquals(dirIndexRedirect("/mv?demo=1"), "/mv/?demo=1");
  assertEquals(dirIndexRedirect("/mv/"), null);
  assertEquals(dirIndexRedirect("/mv/app.js"), null);
});

Deno.test("/genius is Genius Avenue; /ga and /genius-avenue are the same page", () => {
  assertEquals(dirIndexRedirect("/genius"), "/genius/");
  assertEquals(
    dirIndexRedirect("/genius?view=codemonkey"),
    "/genius/?view=codemonkey",
  );
  assertEquals(dirIndexRedirect("/genius/"), null);
  for (const name of ["ga", "genius-avenue"]) {
    assertEquals(dirIndexRedirect(`/${name}`), "/genius/");
    assertEquals(dirIndexRedirect(`/${name}/`), "/genius/");
  }
  assertEquals(
    dirIndexRedirect("/ga?view=dreamweaver"),
    "/genius/?view=dreamweaver",
  );
  assertEquals(dirIndexRedirect("/ga/app.js"), null);
});

Deno.test("/license is the Third Party Notices; /third-party-licenses and /opensource are the same page", () => {
  assertEquals(dirIndexRedirect("/license"), "/license/");
  assertEquals(dirIndexRedirect("/license/"), null);
  for (const name of ["third-party-licenses", "opensource"]) {
    assertEquals(dirIndexRedirect(`/${name}`), "/license/");
    assertEquals(dirIndexRedirect(`/${name}/`), "/license/");
  }
  assertEquals(
    dirIndexRedirect("/opensource?x=1"),
    "/license/?x=1",
  );
});

Deno.test("/staffroll is 2028's STAFF ROLL; /staff-roll and /credits are the same page", () => {
  assertEquals(dirIndexRedirect("/staffroll"), "/staffroll/");
  assertEquals(dirIndexRedirect("/staffroll/"), null);
  for (const name of ["staff-roll", "credits"]) {
    assertEquals(dirIndexRedirect(`/${name}`), "/staffroll/");
    assertEquals(dirIndexRedirect(`/${name}/`), "/staffroll/");
  }
  assertEquals(dirIndexRedirect("/credits?x=1"), "/staffroll/?x=1");
  assertEquals(dirIndexRedirect("/staffroll/app.js"), null);
});

// The page reads the roll straight out of the game's bundle by these markers
// (svelte-src/staffroll/roll.js), so a rename there must show up here.
Deno.test("the staff roll page's cut markers are in 2028's bundle", async () => {
  const src = await Deno.readTextFile("static/games/2028-ai/game.bundle.js");
  for (
    const mark of [
      "  var SHMUPX_STAFF = {",
      "  var STAFF_LANGS",
      "  function decodeFirebaseKey(",
      'var FIREBASE_DB_URL = "',
    ]
  ) {
    assertEquals(src.includes(mark), true, mark);
  }
  assertEquals(
    src.indexOf("  var SHMUPX_STAFF = {") < src.indexOf("  var STAFF_LANGS"),
    true,
  );
});

Deno.test("/wiki is the PЯΣ$†ϪεИT Σv†Ɫ wiki directory index", () => {
  assertEquals(dirIndexRedirect("/wiki"), "/wiki/");
  assertEquals(dirIndexRedirect("/wiki?q=akuma"), "/wiki/?q=akuma");
  assertEquals(dirIndexRedirect("/wiki/"), null);
  assertEquals(dirIndexRedirect("/wiki/style.css"), null);
  assertEquals(dirIndexRedirect("/wiki/index.html"), null);
});

Deno.test("/suminpoint is the foo story directory index", () => {
  assertEquals(dirIndexRedirect("/suminpoint"), "/suminpoint/");
  assertEquals(dirIndexRedirect("/suminpoint?copy=1"), "/suminpoint/?copy=1");
  assertEquals(dirIndexRedirect("/suminpoint/"), null);
  assertEquals(dirIndexRedirect("/suminpoint/story.json"), null);
  assertEquals(dirIndexRedirect("/suminpoint/index.html"), null);
});

Deno.test("/start is the new-player flipbook; /welcome is the same page; /guide is its video", () => {
  assertEquals(dirIndexRedirect("/start"), "/start/");
  assertEquals(dirIndexRedirect("/start?lang=ja"), "/start/?lang=ja");
  assertEquals(dirIndexRedirect("/start/"), null);
  assertEquals(dirIndexRedirect("/welcome"), "/start/");
  assertEquals(dirIndexRedirect("/welcome/"), "/start/");
  assertEquals(dirIndexRedirect("/guide"), "/guide/");
  assertEquals(dirIndexRedirect("/guide/"), null);
  assertEquals(dirIndexRedirect("/start/app.js"), null);
});

Deno.test("/nye-2027 is Happy New Year 2027; /2026 and /nye are the same page", () => {
  assertEquals(dirIndexRedirect("/nye-2027"), "/nye-2027/");
  assertEquals(dirIndexRedirect("/nye-2027?from=card"), "/nye-2027/?from=card");
  assertEquals(dirIndexRedirect("/nye-2027/"), null);
  assertEquals(dirIndexRedirect("/nye-2027/nye2027.gif"), null);
  assertEquals(dirIndexRedirect("/nye-2027/nye2027.mp4"), null);
  for (const name of ["2026", "nye"]) {
    assertEquals(dirIndexRedirect(`/${name}`), "/nye-2027/");
    assertEquals(dirIndexRedirect(`/${name}/`), "/nye-2027/");
  }
  assertEquals(dirIndexRedirect("/nye?from=card"), "/nye-2027/?from=card");
});
