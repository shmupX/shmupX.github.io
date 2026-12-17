// The Realtime Database rules (database.rules.json): the open database stays
// open for every tool that writes it today, but nobody can wipe it.
//
// The static half always runs: the rules parse, the root and every catalog
// node refuse a whole-node write, and every node lib/rtdb-root.ts and the
// export queue name has a rule. The emulator half runs the real rules engine
// against requests shaped like the ones the game, the editors and the tools
// send; it runs only when FIREBASE_DATABASE_EMULATOR_HOST is set:
//
//   npx firebase-tools emulators:exec --only database --project evil-invaders \
//     "deno test -A tests/database_rules_test.ts"

import { assert, assertEquals } from "@std/assert";
import { SCOPED_NODES } from "../lib/rtdb-root.ts";
import { EXPORT_PATHS } from "../packages/shmup-harbor/lib/export-worker.ts";

// deno-lint-ignore no-explicit-any
type Rules = Record<string, any>;

const RULES_URL = new URL("../database.rules.json", import.meta.url);
const rulesText = await Deno.readTextFile(RULES_URL);
const rules: Rules = JSON.parse(rulesText).rules;

const KEEP_PREFIX = "newData.exists() || (";

Deno.test("rules: the root is readable and nobody but an admin writes it whole", () => {
  assertEquals(rules[".read"], true);
  assertEquals(rules[".write"], undefined);
  assertEquals(rules.admins[".write"], false);
});

Deno.test("rules: catalogs take new and edited items but refuse a delete", () => {
  const catalogs = [
    ...[
      "levels",
      "levelAliases",
      "characters",
      "atlases",
      "sprites",
      "pixelSprites",
      "tilemaps",
    ]
      .map((k) => [k, rules[k]] as const),
    ...SCOPED_NODES.map((k) => [`shmupX/${k}`, rules.shmupX[k]] as const),
  ];
  for (const [name, node] of catalogs) {
    assert(node, `${name} has a rule`);
    assertEquals(node[".write"], undefined, `${name} is not writable whole`);
    assert(
      String(node.$item?.[".write"]).startsWith(KEEP_PREFIX),
      `${name}/$item keeps what is there`,
    );
  }
});

Deno.test("rules: every export-queue node has a rule of its own", () => {
  for (const node of Object.values(EXPORT_PATHS)) {
    assertEquals(rules[node]?.$item?.[".write"], true, node);
    assertEquals(rules[node][".write"], undefined, node);
  }
});

Deno.test("rules: an all-time board keeps the device that set it until a higher score", () => {
  const allTime = rules.leaderboards.$gameId.allTime;
  assert(String(allTime[".validate"]).includes("data.child('claim')"));
  assert(String(allTime.claim?.[".validate"]).includes("{43}"));
});

// ---------------------------------------------------------------- emulator

const EMU = Deno.env.get("FIREBASE_DATABASE_EMULATOR_HOST");
const NS = "evil-invaders-default-rtdb";
const ADMIN_UID = "admin-uid-for-tests";

function unsignedToken(uid: string): string {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(
      /\//g,
      "_",
    );
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: "none", typ: "JWT" })}.${
    b64({
      iss: "https://securetoken.google.com/evil-invaders",
      aud: "evil-invaders",
      iat: now,
      exp: now + 3600,
      sub: uid,
      user_id: uid,
      firebase: { sign_in_provider: "anonymous" },
    })
  }.`;
}

type Who = "anyone" | "owner" | "admin";

async function req(
  method: string,
  path: string,
  body?: unknown,
  who: Who = "anyone",
) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (who === "owner") headers.authorization = "Bearer owner";
  if (who === "admin") {
    headers.authorization = `Bearer ${unsignedToken(ADMIN_UID)}`;
  }
  const res = await fetch(`http://${EMU}/${path}.json?ns=${NS}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  await res.body?.cancel();
  return res.status;
}

const ok = (s: number) => s >= 200 && s < 300;
const TS = { ".sv": "timestamp" };

const emu = { ignore: !EMU, sanitizeOps: false, sanitizeResources: false };

async function seed() {
  assertEquals(
    await fetch(`http://${EMU}/.settings/rules.json?ns=${NS}`, {
      method: "PUT",
      headers: { authorization: "Bearer owner" },
      body: rulesText,
    }).then(async (r) => (await r.body?.cancel(), r.status)),
    200,
  );
  assert(ok(
    await req("PUT", "", {
      admins: { [ADMIN_UID]: true },
      shmupX: {
        levels: { foo: { name: "foo", stages: 5 } },
        champions: { subs: { h: { box: "x" } } },
      },
      levels: { cmgLevel: { name: "cmg" } },
      leaderboards: {
        "foo-a9f37ed7": { allTime: { value: 1000, updatedAt: 1 } },
      },
      exportQueue: { CODE2345: { job1: { level: "foo" } } },
      eshop: { index: { g1: { title: "g" } } },
      game: { state: 1, other: 2 },
    }, "owner"),
  ));
}

Deno.test(
  "emulator: nobody wipes the database, a catalog, or one game",
  emu,
  async () => {
    await seed();
    assert(!ok(await req("PUT", "", { hacked: true })), "PUT /");
    assert(!ok(await req("DELETE", "")), "DELETE /");
    assert(!ok(await req("DELETE", "shmupX")), "DELETE /shmupX");
    assert(!ok(await req("DELETE", "shmupX/levels")), "DELETE shmupX/levels");
    assert(
      !ok(await req("PUT", "shmupX/levels", { junk: 1 })),
      "PUT shmupX/levels",
    );
    assert(!ok(await req("DELETE", "shmupX/levels/foo")), "DELETE one level");
    assert(
      !ok(await req("DELETE", "levels/cmgLevel")),
      "DELETE one of cmg's levels",
    );
    assert(
      !ok(await req("PATCH", "", { "shmupX/levels/foo": null })),
      "multi-path delete",
    );
    assert(
      !ok(await req("DELETE", "leaderboards/foo-a9f37ed7/allTime")),
      "DELETE a board",
    );
    assert(!ok(await req("DELETE", "game")), "DELETE an unknown node whole");
    assert(!ok(await req("PUT", "admins/me", true)), "make yourself an admin");
  },
);

Deno.test(
  "emulator: the editors and tools still save the way they do today",
  emu,
  async () => {
    await seed();
    // level editor: SAVE GAME, a table save, a new game
    assert(ok(await req("PATCH", "shmupX/levels/foo", { name: "foo 2" })));
    assert(ok(await req("PUT", "shmupX/levels/foo/playerData", { hp: 3 })));
    assert(
      ok(
        await req("PATCH", "shmupX/levels/foo/bossData", { boss1: { hp: 9 } }),
      ),
    );
    assert(
      ok(await req("PUT", "shmupX/levels/brandNew", { name: "brandNew" })),
    );
    // removing one field inside a level is still an edit
    assert(ok(await req("DELETE", "shmupX/levels/foo/stages")));
    // tilemap editor SAVE TO LEVEL / pixel editor: one multi-path update at the root
    assert(ok(
      await req("PATCH", "", {
        "tilemaps/t1": { w: 1 },
        "shmupX/levels/foo/map": { w: 1 },
        "pixelSprites/s1": { w: 16 },
        "pixelRooms/R1/presence/c1": { x: 1 },
      }),
    ));
    // MCP server / publish: PUT a character and an atlas
    assert(ok(await req("PUT", "shmupX/characters/c1", { name: "c1" })));
    assert(
      ok(await req("PUT", "shmupX/atlases/a1", { frames: { f0: { x: 0 } } })),
    );
    assert(ok(await req("PUT", "shmupX/storeListings/foo", { title: "foo" })));
    // export queue: jobs, chunks and workers come and go
    assert(ok(await req("PUT", "exportQueue/CODE2345/job2", { level: "foo" })));
    assert(ok(await req("DELETE", "exportQueue/CODE2345/job1")));
    assert(
      ok(await req("DELETE", "exportQueue/CODE2345/job2")),
      "deleting the last job",
    );
    assert(ok(await req("PUT", "exportWorkers/CODE2345", { seen: 1 })));
    assert(ok(await req("DELETE", "exportWorkers/CODE2345")));
    // eShop unpublish, champion TURN OFF, a sent marker, the picker inbox
    assert(ok(await req("DELETE", "eshop/index/g1")));
    assert(ok(await req("DELETE", "shmupX/champions/subs/h")));
    assert(
      ok(
        await req("PUT", "shmupX/champions/sent/2026-12-12/foo-a9f37ed7", true),
      ),
    );
    assert(ok(await req("PUT", "spritePicker/inbox/ABCD", { s: 1 })));
    assert(ok(await req("DELETE", "spritePicker/inbox/ABCD")));
    // nodes the rules do not name (cmg's): any item, added or removed
    assert(ok(await req("PUT", "game/state", 3)));
    assert(ok(await req("DELETE", "game/other")));
    assert(ok(await req("PUT", "somethingNew/x", 1)));
  },
);

Deno.test(
  "emulator: a board only goes up, and only to a real score",
  emu,
  async () => {
    await seed();
    const allTime = "leaderboards/foo-a9f37ed7/allTime";
    assert(
      ok(await req("PUT", allTime, { value: 2000, updatedAt: TS })),
      "raise",
    );
    assert(
      ok(await req("PUT", allTime, { value: 2000, updatedAt: TS })),
      "equal",
    );
    assert(
      !ok(await req("PUT", allTime, { value: 10, updatedAt: TS })),
      "lower",
    );
    assert(
      !ok(await req("PUT", allTime, { value: "9999", updatedAt: TS })),
      "a string",
    );
    assert(
      !ok(await req("PUT", allTime, { value: -5, updatedAt: TS })),
      "negative",
    );
    assert(
      !ok(await req("PUT", allTime, { value: 5e9, updatedAt: TS })),
      "absurd",
    );
    // PRIZE CLAIM: the device on the board stays until a higher score.
    const mine = "m".repeat(43);
    const theirs = "t".repeat(43);
    assert(
      ok(await req("PUT", allTime, { value: 3000, updatedAt: TS, claim: mine })),
      "raise with a claim",
    );
    assert(
      !ok(
        await req("PUT", allTime, { value: 3000, updatedAt: TS, claim: theirs }),
      ),
      "same score, another device",
    );
    assert(
      !ok(await req("PUT", allTime, { value: 3000, updatedAt: TS })),
      "same score, claim dropped",
    );
    assert(
      !ok(await req("PUT", allTime, { value: 3001, updatedAt: TS, claim: "x" })),
      "bad claim",
    );
    assert(
      ok(await req("PUT", allTime, { value: 3001, updatedAt: TS })),
      "an older bundle's higher score, no claim",
    );
    assert(
      ok(await req("PUT", allTime, { value: 3001, updatedAt: TS, claim: theirs })),
      "a claim on a best that named none",
    );
    const daily = "leaderboards/foo-a9f37ed7/daily";
    const holder = "a".repeat(43);
    assert(
      ok(
        await req("PUT", `${daily}/2026-12-13`, {
          value: 500,
          updatedAt: TS,
          holder,
        }),
      ),
    );
    assert(
      !ok(
        await req("PUT", `${daily}/2026-12-13`, { value: 400, updatedAt: TS }),
      ),
      "lower",
    );
    assert(
      !ok(await req("PUT", `${daily}/not-a-date`, { value: 1, updatedAt: TS })),
      "bad date",
    );
    assert(
      !ok(await req("PUT", `${daily}/2026-12-14`, { value: 1, holder: "x" })),
      "bad holder",
    );
    assert(!ok(await req("DELETE", `${daily}/2026-12-13`)), "delete a day");
    assert(
      ok(
        await req("PATCH", "leaderboards/foo-a9f37ed7/meta", {
          name: "FOO",
          updatedAt: TS,
        }),
      ),
    );
    // older bundles' {value, updatedAt} on the board node itself
    assert(
      ok(
        await req("PUT", "leaderboards/globalHighScore", {
          value: 7,
          updatedAt: TS,
        }),
      ),
    );
    assert(
      !ok(
        await req("PUT", "leaderboards/globalHighScore", {
          value: 6,
          updatedAt: TS,
        }),
      ),
    );
    assert(!ok(await req("DELETE", "leaderboards/globalHighScore")));
  },
);

Deno.test("emulator: an admin can still clean up", emu, async () => {
  await seed();
  assert(ok(await req("DELETE", "shmupX/levels/foo", undefined, "admin")));
  assert(
    ok(
      await req(
        "DELETE",
        "leaderboards/foo-a9f37ed7/allTime",
        undefined,
        "admin",
      ),
    ),
  );
  assert(!ok(await req("DELETE", "shmupX/levels", undefined, "anyone")));
});
