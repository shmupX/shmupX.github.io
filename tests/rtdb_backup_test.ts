// rtdb:backup and rtdb:restore (scripts/lib/rtdb-backup.ts) against an
// in-memory database that answers the REST API the way RTDB does, including
// the "too big for one request" refusal that makes a node save child by child.

import { assert, assertEquals, assertRejects } from "@std/assert";
import {
  backup,
  readManifest,
  readPath,
  restore,
} from "../scripts/lib/rtdb-backup.ts";
import {
  parseServiceAccount,
  signAssertion,
} from "../scripts/lib/google-access-token.ts";

// deno-lint-ignore no-explicit-any
type Tree = any;

function fakeDb(initial: Tree, { tooBig = [] as string[] } = {}) {
  const state = {
    root: structuredClone(initial) as Tree,
    puts: [] as string[],
    auth: [] as string[],
  };
  const at = (parts: string[]) =>
    parts.reduce(
      (n: Tree, p) => (n && typeof n === "object" ? n[p] : undefined),
      state.root,
    );
  const fetchImpl =
    ((input: URL | string, init?: RequestInit) =>
      Promise.resolve(answer(input, init))) as typeof fetch;
  function answer(input: URL | string, init?: RequestInit): Response {
    const url = new URL(String(input));
    const parts = url.pathname.replace(/\.json$/, "").split("/").filter(Boolean)
      .map(decodeURIComponent);
    state.auth.push(new Headers(init?.headers).get("authorization") ?? "");
    if ((init?.method ?? "GET") === "PUT") {
      state.puts.push(parts.join("/"));
      const value = JSON.parse(String(init!.body));
      if (!parts.length) state.root = value;
      else {
        let node = state.root;
        for (const p of parts.slice(0, -1)) node = node[p] ??= {};
        node[parts.at(-1)!] = value;
      }
      return new Response(String(init!.body));
    }
    if (
      url.searchParams.get("shallow") !== "true" &&
      tooBig.includes(parts.join("/"))
    ) {
      return new Response(
        '{"error":"Data requested exceeds the maximum size that can be accessed with a single request."}',
        { status: 400 },
      );
    }
    const value = at(parts) ?? null;
    if (
      url.searchParams.get("shallow") === "true" && value &&
      typeof value === "object"
    ) {
      return new Response(
        JSON.stringify(
          Object.fromEntries(Object.keys(value).map((k) => [k, true])),
        ),
      );
    }
    return new Response(JSON.stringify(value));
  }
  return { state, fetchImpl };
}

const DB = {
  shmupX: {
    levels: { rando: { name: "rando", stages: 5 }, foo: { name: "foo" } },
  },
  leaderboards: { "rando-b90175cc": { allTime: { value: 100, updatedAt: 1 } } },
  sprites: { "a b": { png: "x" }, c: { png: "y" } },
  exportBlobs: { big: "zzz" },
};

Deno.test("rtdb:backup saves every node, splits one too big for a GET, skips export chunks", async () => {
  const dir = await Deno.makeTempDir();
  const { fetchImpl } = fakeDb(DB, { tooBig: ["sprites"] });
  const m = await backup({ db: "https://db.example", fetch: fetchImpl }, dir);
  assertEquals(Object.keys(m.nodes).sort(), [
    "leaderboards",
    "shmupX",
    "sprites",
  ]);
  assertEquals(m.skipped, ["exportBlobs"]);
  assertEquals(m.nodes.sprites.children, ["a b", "c"]);
  assertEquals(await readPath(dir, await readManifest(dir), "sprites/a b"), {
    png: "x",
  });
  assertEquals(await readPath(dir, m, "shmupX/levels/rando/stages"), 5);
});

Deno.test("rtdb:restore puts one wiped game back, and only that", async () => {
  const dir = await Deno.makeTempDir();
  const { fetchImpl } = fakeDb(DB, { tooBig: ["sprites"] });
  await backup({ db: "https://db.example", fetch: fetchImpl }, dir);

  const vandalised: Tree = structuredClone(DB);
  delete vandalised.shmupX.levels.rando;
  vandalised.shmupX.levels.foo.name = "pwned";
  const live = fakeDb(vandalised);

  const plan = await restore(
    { db: "https://db.example", fetch: live.fetchImpl },
    dir,
    { path: "shmupX/levels/rando" },
  );
  assertEquals(plan.map((s) => s.path), ["shmupX/levels/rando"]);
  assertEquals(live.state.puts, [], "a dry run writes nothing");

  await restore(
    { db: "https://db.example", token: "T", fetch: live.fetchImpl },
    dir,
    { path: "shmupX/levels/rando", write: true },
  );
  assertEquals(live.state.puts, ["shmupX/levels/rando"]);
  assertEquals(live.state.root.shmupX.levels.rando, DB.shmupX.levels.rando);
  assertEquals(
    live.state.root.shmupX.levels.foo.name,
    "pwned",
    "outside the path is left alone",
  );
  assert(live.state.auth.includes("Bearer T"));
});

Deno.test("rtdb:restore of everything writes split nodes child by child and never the root", async () => {
  const dir = await Deno.makeTempDir();
  const { fetchImpl } = fakeDb(DB, { tooBig: ["sprites"] });
  await backup({ db: "https://db.example", fetch: fetchImpl }, dir);
  const live = fakeDb({ shmupX: {}, netplay: { keep: 1 } });
  await restore({ db: "https://db.example", fetch: live.fetchImpl }, dir, {
    write: true,
  });
  assertEquals(live.state.puts.sort(), [
    "leaderboards",
    "shmupX",
    "sprites/a b",
    "sprites/c",
  ]);
  assertEquals(
    live.state.root.netplay,
    { keep: 1 },
    "a node the backup lacks is untouched",
  );
  assertEquals(live.state.root.shmupX, DB.shmupX);
});

Deno.test("rtdb:restore refuses a path the backup does not have", async () => {
  const dir = await Deno.makeTempDir();
  const { fetchImpl } = fakeDb(DB);
  await backup({ db: "https://db.example", fetch: fetchImpl }, dir);
  await assertRejects(() =>
    restore({ db: "https://db.example", fetch: fetchImpl }, dir, {
      path: "shmupX/levels/nope",
    })
  );
});

Deno.test("the service-account assertion is an RS256 JWT for the database scopes", async () => {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const der = new Uint8Array(
    await crypto.subtle.exportKey("pkcs8", pair.privateKey),
  );
  const pem = `-----BEGIN PRIVATE KEY-----\n${
    btoa(String.fromCharCode(...der))
  }\n-----END PRIVATE KEY-----\n`;
  const sa = parseServiceAccount(
    JSON.stringify({
      client_email: "x@y.iam.gserviceaccount.com",
      private_key: pem,
    }),
  );
  const jwt = await signAssertion(sa, 1000);
  const [h, c, s] = jwt.split(".");
  const dec = (x: string) =>
    JSON.parse(atob(x.replace(/-/g, "+").replace(/_/g, "/")));
  assertEquals(dec(h).alg, "RS256");
  assertEquals(dec(c).exp, 4600);
  assert(dec(c).scope.includes("firebase.database"));
  const sig = Uint8Array.from(
    atob(s.replace(/-/g, "+").replace(/_/g, "/")),
    (ch) => ch.charCodeAt(0),
  );
  assert(
    await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      pair.publicKey,
      sig,
      new TextEncoder().encode(`${h}.${c}`),
    ),
  );
});
