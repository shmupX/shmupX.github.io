// Level subdomains (lib/level-subdomain.ts, wired in main.ts): the root of
// `<name>.codemonkey.games` goes to the game with that level, or to the
// Dezaemon shelf game of that slug (the editor's ?play= hand-off), or to the
// editor's NEW GAME named for the label when neither has the name.

import { assertEquals, assertStrictEquals } from "@std/assert";
import {
  cloudLevelAliases,
  cloudLevelKeys,
  cloudShelfSlugs,
  hostnameOf,
  isAliasName,
  levelSlug,
  matchLevelKey,
  matchShelfSlug,
  planAliases,
  resetLevelKeysCache,
  subdomainOf,
  subdomainRedirect,
  subdomainTarget,
  withBuiltinAliases,
} from "../lib/level-subdomain.ts";
import { createLevelLoaderPlugin } from "../static/phaser-plugins/level-loader.js";

const KEYS = [
  "2019-PS2",
  "2028",
  "Ramsie",
  "ramsie",
  "Choh Parody Spirit Twin Ex_Sound ver",
  "Master Arena Mod",
];

Deno.test("the label is read off the Host, without port, case or a www", () => {
  assertEquals(
    hostnameOf("2019-PS2.codemonkey.games:443"),
    "2019-ps2.codemonkey.games",
  );
  assertEquals(hostnameOf("[::1]:5173"), "::1");
  assertEquals(hostnameOf("a.codemonkey.games, proxy"), "a.codemonkey.games");
  assertEquals(subdomainOf("2019-ps2.codemonkey.games"), "2019-ps2");
  assertEquals(subdomainOf("2019-PS2.codemonkey.games:443"), "2019-ps2");
  assertEquals(subdomainOf("daioh.localhost:5173"), "daioh");
  assertStrictEquals(subdomainOf("codemonkey.games"), null);
  assertStrictEquals(subdomainOf("www.codemonkey.games"), null);
  assertStrictEquals(subdomainOf("a.b.codemonkey.games"), null);
  assertStrictEquals(subdomainOf("shmupx.easierbycode.deno.net"), null);
  assertStrictEquals(subdomainOf("192.168.1.20:8000"), null);
  assertStrictEquals(subdomainOf("-bad.codemonkey.games"), null);
  assertStrictEquals(subdomainOf(null), null);
  assertEquals(subdomainOf("x.example.test", ["example.test"]), "x");
});

Deno.test("a label finds its level exactly, then by case, ties resolved the same way every time", () => {
  assertEquals(matchLevelKey("2028", KEYS), "2028");
  assertEquals(matchLevelKey("2019-ps2", KEYS), "2019-PS2");
  assertEquals(matchLevelKey("ramsie", KEYS), "ramsie");
  assertEquals(matchLevelKey("RAMSIE", KEYS), "Ramsie");
  assertStrictEquals(matchLevelKey("nobody", KEYS), null);
});

Deno.test("a key a hostname cannot spell is reached by its slug: master-arena-mod is `Master Arena Mod`", () => {
  assertEquals(levelSlug("Master Arena Mod"), "master-arena-mod");
  assertEquals(
    levelSlug("Choh Parody Spirit Twin Ex_Sound ver"),
    "choh-parody-spirit-twin-ex-sound-ver",
  );
  assertEquals(levelSlug("  --a.b__c--  "), "a-b-c");
  assertEquals(levelSlug("___"), "");
  assertEquals(matchLevelKey("master-arena-mod", KEYS), "Master Arena Mod");
  assertEquals(
    matchLevelKey("choh-parody-spirit-twin-ex-sound-ver", KEYS),
    "Choh Parody Spirit Twin Ex_Sound ver",
  );
  // The empty slug is no label: a key of only punctuation answers to nothing.
  assertStrictEquals(matchLevelKey("", ["___"]), null);
  // A level's own name beats an alias spelled like another level's slug.
  assertEquals(
    matchLevelKey("master-arena-mod", KEYS, { "master-arena-mod": "2028" }),
    "Master Arena Mod",
  );
  // Two keys that slug alike resolve the same way every time.
  assertEquals(
    matchLevelKey("a-b", ["a_b", "A B", "a b"]),
    "A B",
  );
  // The game gets the stored key, spaces and all, never the slug.
  assertEquals(
    subdomainTarget("master-arena-mod", KEYS),
    "/games/2028-ai?level=Master+Arena+Mod",
  );
  assertEquals(
    subdomainRedirect(
      new Request("http://x/?god=1", {
        headers: { host: "master-arena-mod.codemonkey.games" },
      }),
      KEYS,
    )!.headers.get("location"),
    "/games/2028-ai?level=Master+Arena+Mod&god=1",
  );
  // Still a NEW GAME when no level has the name, slug or not.
  assertEquals(
    subdomainTarget("master-arena", KEYS),
    "/editor/?new=master-arena",
  );
});

Deno.test("an alias cannot shadow a level's slug", () => {
  const plan = planAliases("2028", ["master-arena-mod"], KEYS, {});
  assertEquals(plan.set, {});
  assertEquals(plan.errors.length, 1);
});

Deno.test("a known level goes to the game, an unknown one to NEW GAME under its name, no listing to the game", () => {
  assertEquals(
    subdomainTarget("2019-ps2", KEYS),
    "/games/2028-ai?level=2019-PS2",
  );
  assertEquals(
    subdomainTarget("my-first-level", KEYS),
    "/editor/?new=my-first-level",
  );
  assertEquals(
    subdomainTarget("2019-ps2", null),
    "/games/2028-ai?level=2019-ps2",
  );
});

Deno.test("the visitor's own query rides along — all of it but the level the label decides", () => {
  assertEquals(
    subdomainTarget("2019-ps2", KEYS, {}, "?god=1&stage=1"),
    "/games/2028-ai?level=2019-PS2&god=1&stage=1",
  );
  assertEquals(
    subdomainTarget("2019-ps2", KEYS, {}, "?level=other&god=1"),
    "/games/2028-ai?level=2019-PS2&god=1",
  );
  assertEquals(
    subdomainTarget("my-first-level", KEYS, {}, "?new=x&theme=dark"),
    "/editor/?new=my-first-level&theme=dark",
  );
  assertEquals(
    subdomainTarget("2019-ps2", null, {}, "?god=1"),
    "/games/2028-ai?level=2019-ps2&god=1",
  );
  const r = subdomainRedirect(
    new Request("http://x/?god=1", {
      headers: { host: "2019-ps2.codemonkey.games" },
    }),
    KEYS,
  )!;
  assertEquals(
    r.headers.get("location"),
    "/games/2028-ai?level=2019-PS2&god=1",
  );
});

Deno.test("only a subdomain's root is redirected, on GET and HEAD, honouring X-Forwarded-Host", () => {
  const req = (
    url: string,
    host: string,
    extra: Record<string, string> = {},
    method = "GET",
  ) => new Request(url, { method, headers: { host, ...extra } });
  const r = subdomainRedirect(
    req("http://x/", "2019-ps2.codemonkey.games"),
    KEYS,
  )!;
  assertEquals(r.status, 302);
  assertEquals(r.headers.get("location"), "/games/2028-ai?level=2019-PS2");
  assertEquals(r.headers.get("cache-control"), "no-store");
  assertEquals(
    subdomainRedirect(
      req("http://x/index.html", "new-one.codemonkey.games"),
      KEYS,
    )!.headers.get("location"),
    "/editor/?new=new-one",
  );
  assertEquals(
    subdomainRedirect(req("http://x/", "x.codemonkey.games", {}, "HEAD"), KEYS)!
      .status,
    302,
  );
  assertStrictEquals(
    subdomainRedirect(req("http://x/", "x.codemonkey.games", {}, "POST"), KEYS),
    null,
  );
  assertStrictEquals(
    subdomainRedirect(req("http://x/editor/", "x.codemonkey.games"), KEYS),
    null,
  );
  assertStrictEquals(
    subdomainRedirect(
      req("http://x/games/2028-ai", "x.codemonkey.games"),
      KEYS,
    ),
    null,
  );
  assertStrictEquals(
    subdomainRedirect(req("http://x/", "codemonkey.games"), KEYS),
    null,
  );
  assertStrictEquals(
    subdomainRedirect(req("http://x/", "www.codemonkey.games"), KEYS),
    null,
  );
  // The dev tunnel rewrites Host and keeps the browser's in X-Forwarded-Host.
  assertEquals(
    subdomainRedirect(
      req("http://x/", "127.0.0.1:5173", {
        "x-forwarded-host": "2028.codemonkey.games",
      }),
      KEYS,
    )!
      .headers.get("location"),
    "/games/2028-ai?level=2028",
  );
});

Deno.test("the level listing is one shallow read, cached for a minute, and survives an outage once warm", async () => {
  resetLevelKeysCache();
  const calls: string[] = [];
  let clock = 1_000;
  let fail = false;
  const fetcher = ((input: string | URL | Request) => {
    calls.push(String(input));
    if (fail) return Promise.resolve(new Response("boom", { status: 500 }));
    return Promise.resolve(
      new Response(JSON.stringify({ "2019-PS2": true, Daioh: true })),
    );
  }) as typeof fetch;
  const now = () => clock;
  assertEquals(await cloudLevelKeys("https://db.test", fetcher, now), [
    "2019-PS2",
    "Daioh",
  ]);
  // The db is the database's base; shmupX's levels are a subtree of it.
  assertEquals(calls, ["https://db.test/shmupX/levels.json?shallow=true"]);
  clock += 30_000;
  await cloudLevelKeys("https://db.test", fetcher, now);
  assertEquals(calls.length, 1, "served from the cache inside a minute");
  clock += 31_000;
  fail = true;
  assertEquals(await cloudLevelKeys("https://db.test", fetcher, now), [
    "2019-PS2",
    "Daioh",
  ]);
  assertEquals(
    calls.length,
    2,
    "re-read after a minute, stale copy kept on failure",
  );
  resetLevelKeysCache();
  assertStrictEquals(
    await cloudLevelKeys("https://db.test", fetcher, now),
    null,
  );
});

// ---- aliases ------------------------------------------------------------------

const ALIASES = { "2019": "2019-PS2", streetfighter: "2019-PS2", gone: "Nope" };

const req = (url: string, host: string) =>
  new Request(url, { headers: { host } });

Deno.test("an alias names its level after every key has had its chance", () => {
  assertEquals(matchLevelKey("2019", KEYS, ALIASES), "2019-PS2");
  assertEquals(matchLevelKey("StreetFighter", KEYS, ALIASES), "2019-PS2");
  // A level's own name always wins over an alias spelled the same.
  assertEquals(matchLevelKey("2028", KEYS, { "2028": "2019-PS2" }), "2028");
  // An alias whose level is gone names nothing.
  assertStrictEquals(matchLevelKey("gone", KEYS, ALIASES), null);
  assertStrictEquals(matchLevelKey("toString", KEYS, ALIASES), null);
});

Deno.test("an alias subdomain opens its level, even with the listing down", () => {
  assertEquals(
    subdomainTarget("streetfighter", KEYS, ALIASES),
    "/games/2028-ai?level=2019-PS2",
  );
  assertEquals(
    subdomainTarget("2019", null, ALIASES),
    "/games/2028-ai?level=2019-PS2",
  );
  assertEquals(
    subdomainRedirect(req("http://x/", "2019.codemonkey.games"), KEYS, ALIASES)!
      .headers.get("location"),
    "/games/2028-ai?level=2019-PS2",
  );
});

Deno.test("the alias index is one read, cached, and keeps only well-formed names", async () => {
  resetLevelKeysCache();
  const calls: string[] = [];
  let clock = 0;
  const fetcher = ((input: string | URL | Request) => {
    calls.push(String(input));
    return Promise.resolve(
      new Response(
        JSON.stringify({
          "2019": "2019-PS2",
          "Bad Name": "2019-PS2",
          numeric: 7,
          streetfighter: "2019-PS2",
        }),
      ),
    );
  }) as typeof fetch;
  const now = () => clock;
  assertEquals(await cloudLevelAliases("https://db.test", fetcher, now), {
    "2019": "2019-PS2",
    streetfighter: "2019-PS2",
  });
  assertEquals(calls, ["https://db.test/shmupX/levelAliases.json"]);
  clock += 30_000;
  await cloudLevelAliases("https://db.test", fetcher, now);
  assertEquals(calls.length, 1, "served from the cache inside a minute");
  resetLevelKeysCache();
});

// ---- the Dezaemon shelf ----------------------------------------------------------

const SHELF = ["elfin", "2028", "excel-beat", "a28"];

Deno.test("a shelf game's subdomain runs the cart, the way the launcher's coverflow does", () => {
  assertEquals(matchShelfSlug("elfin", SHELF), "elfin");
  assertStrictEquals(matchShelfSlug("Elfin", SHELF), null);
  assertStrictEquals(matchShelfSlug("nobody", SHELF), null);
  assertStrictEquals(matchShelfSlug("elfin", []), null);
  assertEquals(
    subdomainTarget("elfin", KEYS, {}, "", SHELF),
    "/editor/?game=2028-ai&play=elfin",
  );
  // No shelf handed over (or an unreadable one): still NEW GAME, as before.
  assertEquals(subdomainTarget("elfin", KEYS), "/editor/?new=elfin");
  assertEquals(
    subdomainTarget("excel-beat", KEYS, {}, "", SHELF),
    "/editor/?game=2028-ai&play=excel-beat",
  );
  assertEquals(
    subdomainTarget("my-first-level", KEYS, {}, "", SHELF),
    "/editor/?new=my-first-level",
  );
});

Deno.test("a level, or an alias, keeps a name the shelf also has; no listing ignores the shelf", () => {
  // "2028" is both a level key and a shelf slug: the level wins.
  assertEquals(
    subdomainTarget("2028", KEYS, {}, "", SHELF),
    "/games/2028-ai?level=2028",
  );
  assertEquals(
    subdomainTarget("elfin", KEYS, { elfin: "2019-PS2" }, "", SHELF),
    "/games/2028-ai?level=2019-PS2",
  );
  assertEquals(
    subdomainTarget("elfin", null, {}, "", SHELF),
    "/games/2028-ai?level=elfin",
  );
});

Deno.test("a shelf subdomain carries the visitor's query but not the game or cart they typed", () => {
  // elfin.codemonkey.games/?turbo=1 — the report that found the bug.
  assertEquals(
    subdomainTarget("elfin", KEYS, {}, "?turbo=1", SHELF),
    "/editor/?game=2028-ai&play=elfin&turbo=1",
  );
  assertEquals(
    subdomainTarget("elfin", KEYS, {}, "?play=other&game=x&bfg=1", SHELF),
    "/editor/?game=2028-ai&play=elfin&bfg=1",
  );
  const r = subdomainRedirect(
    new Request("http://x/?turbo=1", {
      headers: { host: "elfin.codemonkey.games" },
    }),
    KEYS,
    {},
    undefined,
    SHELF,
  )!;
  assertEquals(r.status, 302);
  assertEquals(
    r.headers.get("location"),
    "/editor/?game=2028-ai&play=elfin&turbo=1",
  );
  // Without the shelf it was NEW GAME — the bug.
  assertEquals(
    subdomainRedirect(
      new Request("http://x/?turbo=1", {
        headers: { host: "elfin.codemonkey.games" },
      }),
      KEYS,
    )!.headers.get("location"),
    "/editor/?new=elfin&turbo=1",
  );
});

Deno.test("the shelf listing is one shallow read of the library index, cached, and survives an outage once warm", async () => {
  resetLevelKeysCache();
  const calls: string[] = [];
  let clock = 1_000;
  let fail = false;
  const fetcher = ((input: string | URL | Request) => {
    calls.push(String(input));
    if (fail) return Promise.resolve(new Response("boom", { status: 500 }));
    return Promise.resolve(
      new Response(JSON.stringify({ elfin: true, "excel-beat": true })),
    );
  }) as typeof fetch;
  const now = () => clock;
  assertEquals(await cloudShelfSlugs("https://db.test", fetcher, now), [
    "elfin",
    "excel-beat",
  ]);
  // The library is a shared store at the database root, not under shmupX/.
  assertEquals(calls, ["https://db.test/dezaemon/index.json?shallow=true"]);
  clock += 30_000;
  await cloudShelfSlugs("https://db.test", fetcher, now);
  assertEquals(calls.length, 1, "served from the cache inside a minute");
  clock += 31_000;
  fail = true;
  assertEquals(await cloudShelfSlugs("https://db.test", fetcher, now), [
    "elfin",
    "excel-beat",
  ]);
  assertEquals(
    calls.length,
    2,
    "re-read after a minute, stale copy kept on failure",
  );
  resetLevelKeysCache();
  assertStrictEquals(
    await cloudShelfSlugs("https://db.test", fetcher, now),
    null,
  );
  // An empty library is an empty list, not a failure.
  resetLevelKeysCache();
  assertEquals(
    await cloudShelfSlugs(
      "https://db.test",
      (() => Promise.resolve(new Response("null"))) as typeof fetch,
      now,
    ),
    [],
  );
  resetLevelKeysCache();
});

Deno.test("planAliases adds labels no level owns and refuses the rest", () => {
  assertEquals(isAliasName("2019"), true);
  assertEquals(isAliasName("www"), false);
  assertEquals(isAliasName("street fighter"), false);
  const ok = planAliases("2019-ps2", ["2019", "StreetFighter"], KEYS, {});
  assertEquals(ok, {
    key: "2019-PS2",
    set: { "2019": "2019-PS2", streetfighter: "2019-PS2" },
    errors: [],
  });
  // Already its own: nothing to write, nothing wrong.
  assertEquals(planAliases("2019-PS2", ["2019"], KEYS, ALIASES).set, {});
  const bad = planAliases("2019-PS2", ["2028", "gone", "a_b"], KEYS, ALIASES);
  assertEquals(bad.set, {});
  assertEquals(bad.errors.length, 3);
  assertEquals(planAliases("nobody", ["x"], KEYS, {}).errors, [
    'no level is called "nobody"',
  ]);
});

// The browser SDK cannot take a databaseURL with a path in it, so the
// loader spells the shmupX root into its ref() paths: shmupX/levels and
// shmupX/levelAliases, never the root-level copies cmg keeps.
Deno.test("?level=<alias> loads the level the alias names, by its key", async () => {
  const records: Record<string, unknown> = {
    "shmupX/levels/2019-PS2": { name: "2019", enemylist: [["00"]] },
    "shmupX/levelAliases/streetfighter": "2019-PS2",
    // cmg's root copies: a loader that read these would be reading cmg's game.
    "levels/StreetFighter": { name: "cmg's", enemylist: [["00"]] },
    "levelAliases/nobody": "2019-PS2",
  };
  const reads: string[] = [];
  const firebase = {
    apps: [{}],
    database: () => ({
      ref: (path: string) => ({
        once: () => {
          reads.push(path);
          return Promise.resolve({ val: () => records[path] ?? null });
        },
      }),
    }),
  };
  const Plugin = createLevelLoaderPlugin({
    Plugins: { ScenePlugin: class {} },
  });
  const plugin = new Plugin({}, null, "levelLoader");
  const data = await plugin.fetchLevel("StreetFighter", {
    firebase,
    offlineLevel: null,
  });
  assertEquals(data.name, "2019");
  assertEquals(plugin.resolvedLevelName, "2019-PS2");
  assertEquals(reads, [
    "shmupX/levels/StreetFighter",
    "shmupX/levelAliases/streetfighter",
    "shmupX/levels/2019-PS2",
  ]);
  // A name that is neither a key nor an alias is still "not found".
  let missing = "";
  await plugin.fetchLevel("nobody", { firebase, offlineLevel: null })
    .catch((err: Error) => (missing = err.message));
  assertEquals(missing, 'Level "nobody" not found');
});

Deno.test("the bundle's inlined loader looks aliases up the way the plugin does", async () => {
  const read = (p: string) =>
    Deno.readTextFile(new URL(`../${p}`, import.meta.url));
  const plugin = await read("static/phaser-plugins/level-loader.js");
  const bundle = await read("static/games/2028-ai/game.bundle.js");
  const fetchLevel = (js: string) => {
    // From the lookup on: esbuild respells the lines above it (void 0).
    const start = js.indexOf(
      "const levelsPath = o.levelsPath || DEFAULTS.levelsPath;",
    );
    const end = js.indexOf("// ---- Atlas merge", start);
    assertEquals(start > 0 && end > start, true, "no fetchLevel");
    return js.slice(start, end).replace(/\s+/g, " ").trim();
  };
  assertEquals(fetchLevel(bundle), fetchLevel(plugin));
  for (
    const line of [
      'levelsPath: "shmupX/levels",',
      'aliasesPath: "shmupX/levelAliases",',
      "const levelKey = this.resolvedLevelName || levelName;",
      "levelName: levelKey,",
    ]
  ) {
    assertEquals(plugin.includes(line), true, "the plugin lacks: " + line);
    assertEquals(bundle.includes(line), true, "the bundle lacks: " + line);
  }
});

Deno.test("an arcade subdomain boots its board in cmg's arcade player, before any level, alias or shelf game", () => {
  const sfex2 =
    "https://cmg.easierbycode.deno.net/arcade/play.html?rom=sfex2&bios=coh3002c%2Cqsound_hle";
  assertEquals(subdomainTarget("sfex2", KEYS), sfex2);
  assertEquals(subdomainTarget("sfex2", null), sfex2);
  assertEquals(
    subdomainTarget("sfex2", [...KEYS, "sfex2"], { sfex2: "2019-PS2" }, "", [
      "sfex2",
    ]),
    sfex2,
  );
  assertEquals(
    subdomainTarget("sfex2", KEYS, {}, "?rom=other&bios=none&args=-nosound"),
    sfex2 + "&args=-nosound",
  );
  assertEquals(
    subdomainRedirect(
      new Request("http://x/", { headers: { host: "sfex2.codemonkey.games" } }),
      KEYS,
    )!.headers.get("location"),
    sfex2,
  );
  assertEquals(
    planAliases("2019-PS2", ["sfex2"], KEYS, {}).errors,
    ['"sfex2" opens an arcade board (ARCADE_SUBDOMAINS)'],
  );
});

Deno.test("music.codemonkey.games opens the editor straight into MUSIC, before any level, alias or shelf game", () => {
  assertEquals(subdomainTarget("music", KEYS), "/editor/?music=1");
  assertEquals(subdomainTarget("music", null), "/editor/?music=1");
  assertEquals(
    subdomainTarget("music", [...KEYS, "music"], { music: "2019-PS2" }, "", [
      "music",
    ]),
    "/editor/?music=1",
  );
  // The visitor's own query rides along: MUSIC on another level's soundtrack.
  assertEquals(
    subdomainTarget("music", KEYS, {}, "?level=foo&music=0"),
    "/editor/?music=1&level=foo",
  );
  assertEquals(
    subdomainRedirect(
      new Request("http://x/", { headers: { host: "music.codemonkey.games" } }),
      KEYS,
    )!.headers.get("location"),
    "/editor/?music=1",
  );
  assertEquals(
    planAliases("2019-PS2", ["music"], KEYS, {}).errors,
    ['"music" opens an editor tool (EDITOR_SUBDOMAINS)'],
  );
});

Deno.test("pixel and painter.codemonkey.games open the Pixel Editor, before any level, alias or shelf game", () => {
  for (const label of ["pixel", "painter"]) {
    assertEquals(subdomainTarget(label, KEYS), "/pixel-editor/");
    assertEquals(subdomainTarget(label, null), "/pixel-editor/");
    assertEquals(
      subdomainTarget(label, [...KEYS, label], { [label]: "2019-PS2" }, "", [
        label,
      ]),
      "/pixel-editor/",
    );
    // The visitor's own query rides along: a room or a cloud sprite.
    assertEquals(
      subdomainTarget(label, KEYS, {}, "?room=ABCD"),
      "/pixel-editor/?room=ABCD",
    );
    assertEquals(
      subdomainRedirect(
        new Request("http://x/", {
          headers: { host: label + ".codemonkey.games" },
        }),
        KEYS,
      )!.headers.get("location"),
      "/pixel-editor/",
    );
    assertEquals(
      planAliases("2019-PS2", [label], KEYS, {}).errors,
      [`"${label}" opens a tool page (PAGE_SUBDOMAINS)`],
    );
  }
});

Deno.test("digi-daniel, digi-dan, dan-digi, dj-digi and digi-dj.codemonkey.games open the Digi Story", () => {
  for (
    const label of [
      "digi-daniel",
      "digi-dan",
      "dan-digi",
      "dj-digi",
      "digi-dj",
      "daniel-digi",
    ]
  ) {
    assertEquals(subdomainTarget(label, KEYS), "/digi-story/");
    assertEquals(subdomainTarget(label, null), "/digi-story/");
    assertEquals(
      subdomainRedirect(
        new Request("http://x/", {
          headers: { host: label + ".codemonkey.games" },
        }),
        KEYS,
      )!.headers.get("location"),
      "/digi-story/",
    );
    assertEquals(
      planAliases("2019-PS2", [label], KEYS, {}).errors,
      [`"${label}" opens a tool page (PAGE_SUBDOMAINS)`],
    );
  }
});

Deno.test("mv.codemonkey.games opens MV Creator", () => {
  assertEquals(subdomainTarget("mv", KEYS), "/mv/");
  assertEquals(subdomainTarget("mv", null), "/mv/");
  assertEquals(subdomainTarget("mv", KEYS, {}, "?demo=1"), "/mv/?demo=1");
  assertEquals(
    subdomainTarget("mv", KEYS, {}, "?demo=on%20my%20mind"),
    "/mv/?demo=on+my+mind",
  );
  assertEquals(
    subdomainTarget("mv", KEYS, {}, "?demo=on+my+mind"),
    "/mv/?demo=on+my+mind",
  );
  assertEquals(
    new URLSearchParams(
      subdomainTarget("mv", KEYS, {}, "?demo=on%20my%20mind").split("?")[1],
    ).get("demo"),
    "on my mind",
  );
  assertEquals(
    subdomainRedirect(
      new Request("http://x/", { headers: { host: "mv.codemonkey.games" } }),
      KEYS,
    )!.headers.get("location"),
    "/mv/",
  );
  assertEquals(
    planAliases("2019-PS2", ["mv"], KEYS, {}).errors,
    [`"mv" opens a tool page (PAGE_SUBDOMAINS)`],
  );
});

Deno.test("ga.codemonkey.games and genius-avenue.codemonkey.games open Genius Avenue", () => {
  for (const label of ["ga", "genius-avenue"]) {
    assertEquals(subdomainTarget(label, KEYS), "/genius/");
    assertEquals(subdomainTarget(label, null), "/genius/");
    assertEquals(
      subdomainTarget(label, KEYS, {}, "?view=codemonkey"),
      "/genius/?view=codemonkey",
    );
    assertEquals(
      subdomainRedirect(
        new Request("http://x/", {
          headers: { host: `${label}.codemonkey.games` },
        }),
        KEYS,
      )!.headers.get("location"),
      "/genius/",
    );
  }
});

Deno.test("third-party-licenses.codemonkey.games and opensource.codemonkey.games open the Third Party Notices", () => {
  for (const label of ["third-party-licenses", "opensource"]) {
    assertEquals(subdomainTarget(label, KEYS), "/license/");
    assertEquals(subdomainTarget(label, null), "/license/");
    assertEquals(
      subdomainRedirect(
        new Request("http://x/", {
          headers: { host: `${label}.codemonkey.games` },
        }),
        KEYS,
      )!.headers.get("location"),
      "/license/",
    );
  }
});

Deno.test("start and welcome.codemonkey.games open the new-player flipbook", () => {
  for (const label of ["start", "welcome"]) {
    assertEquals(subdomainTarget(label, KEYS), "/start/");
    assertEquals(subdomainTarget(label, null), "/start/");
    assertEquals(
      subdomainTarget(label, KEYS, {}, "?lang=ja"),
      "/start/?lang=ja",
    );
    assertEquals(
      subdomainRedirect(
        new Request("http://x/", {
          headers: { host: `${label}.codemonkey.games` },
        }),
        KEYS,
      )!.headers.get("location"),
      "/start/",
    );
  }
});

Deno.test("guide.codemonkey.games opens the guide video's page", () => {
  assertEquals(subdomainTarget("guide", KEYS), "/guide/");
  assertEquals(subdomainTarget("guide", null), "/guide/");
  assertEquals(
    subdomainRedirect(
      new Request("http://x/", {
        headers: { host: "guide.codemonkey.games" },
      }),
      KEYS,
    )!.headers.get("location"),
    "/guide/",
  );
});

Deno.test("link.codemonkey.games opens Share to link; go opens Short links", () => {
  assertEquals(subdomainTarget("link", KEYS), "/send/");
  assertEquals(subdomainTarget("link", null), "/send/");
  assertEquals(subdomainTarget("go", KEYS), "/links/");
  assertEquals(subdomainTarget("go", null), "/links/");
  assertEquals(
    subdomainRedirect(
      new Request("http://x/", { headers: { host: "link.codemonkey.games" } }),
      KEYS,
    )!.headers.get("location"),
    "/send/",
  );
  assertEquals(
    subdomainRedirect(
      new Request("http://x/", { headers: { host: "go.codemonkey.games" } }),
      KEYS,
    )!.headers.get("location"),
    "/links/",
  );
  // go.codemonkey.games/peach is left to the short link (main.ts).
  assertEquals(
    subdomainRedirect(
      new Request("http://x/peach", {
        headers: { host: "go.codemonkey.games" },
      }),
      KEYS,
    ),
    null,
  );
});

Deno.test("psiop and 2028 are built-in aliases of foo, the 2028.Ai game; the cloud index wins a name", () => {
  // KEYS has a level called 2028 of its own; the live site has none.
  const keys = [...KEYS.filter((k) => k !== "2028"), "foo"];
  const foo = "/games/2028-ai?level=foo";
  for (const label of ["psiop", "2028"]) {
    assertEquals(subdomainTarget(label, keys, withBuiltinAliases({})), foo);
    assertEquals(subdomainTarget(label, null, withBuiltinAliases(null)), foo);
    assertEquals(
      subdomainRedirect(
        new Request("http://x/", {
          headers: { host: `${label}.codemonkey.games` },
        }),
        keys,
        withBuiltinAliases({}),
      )!.headers.get("location"),
      foo,
    );
  }
  assertEquals(
    subdomainTarget("psiop", keys, withBuiltinAliases({ psiop: "2019-PS2" })),
    "/games/2028-ai?level=2019-PS2",
  );
  assertEquals(
    subdomainTarget("2028", [...keys, "2028"], withBuiltinAliases({})),
    "/games/2028-ai?level=2028",
  );
  assertEquals(
    withBuiltinAliases({ "2019": "2019-PS2" })["2019"],
    "2019-PS2",
  );
});

Deno.test("live.codemonkey.games opens 2028.Ai with online play on", () => {
  const live = "/games/2028-ai?level=foo&online=1";
  assertEquals(subdomainTarget("live", KEYS), live);
  assertEquals(subdomainTarget("live", null), live);
  // A level or alias called live never takes the name.
  assertEquals(
    subdomainTarget("live", [...KEYS, "live"], { live: "2019-PS2" }),
    live,
  );
  // The visitor's query rides along, and wins a name the page also sets.
  assertEquals(
    subdomainTarget("live", KEYS, {}, "?stage=2"),
    "/games/2028-ai?level=foo&online=1&stage=2",
  );
  assertEquals(
    subdomainTarget("live", KEYS, {}, "?level=2019-PS2"),
    "/games/2028-ai?online=1&level=2019-PS2",
  );
  assertEquals(
    subdomainTarget("live", KEYS, {}, "?online=0"),
    "/games/2028-ai?level=foo&online=0",
  );
  assertEquals(
    subdomainRedirect(
      new Request("http://x/", { headers: { host: "live.codemonkey.games" } }),
      KEYS,
    )!.headers.get("location"),
    live,
  );
  assertEquals(
    planAliases("2019-PS2", ["live"], KEYS, {}).errors,
    [`"live" opens a tool page (PAGE_SUBDOMAINS)`],
  );
});

Deno.test("staffroll, staff-roll and credits.codemonkey.games open 2028's STAFF ROLL", () => {
  for (const label of ["staffroll", "staff-roll", "credits"]) {
    assertEquals(subdomainTarget(label, KEYS), "/staffroll/");
    assertEquals(subdomainTarget(label, null), "/staffroll/");
    assertEquals(
      subdomainRedirect(
        new Request("http://x/", {
          headers: { host: `${label}.codemonkey.games` },
        }),
        KEYS,
      )!.headers.get("location"),
      "/staffroll/",
    );
  }
});
