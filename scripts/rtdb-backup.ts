// scripts/rtdb-backup.ts — save the whole shared Realtime Database to disk.
//
//   deno task rtdb:backup                          # into ./rtdb-backup-<UTC date>/
//   deno task rtdb:backup --out /tmp/bk            # somewhere else
//   deno task rtdb:backup --skip exportBlobs,netplay
//   deno task rtdb:backup --db https://x.firebaseio.com
//
// Reads only. Runs nightly in .github/workflows/rtdb-backup.yml, which keeps
// each night's copy as a workflow artifact. With FIREBASE_SERVICE_ACCOUNT (or
// FIREBASE_SERVICE_ACCOUNT_FILE) set it reads as an admin, so it keeps working
// if reads are ever locked down. See README-Technical.md, Locking down the
// shared database.

import { parseArgs } from "@std/cli/parse-args";
import { backup, DEFAULT_SKIP } from "./lib/rtdb-backup.ts";
import {
  accessToken,
  serviceAccountFromEnv,
} from "./lib/google-access-token.ts";

const DEFAULT_DB = "https://evil-invaders-default-rtdb.firebaseio.com";

const args = parseArgs(Deno.args, { string: ["out", "skip", "db"] });
const db = args.db ?? Deno.env.get("SHMUPX_DB") ?? DEFAULT_DB;
const out = args.out ?? `rtdb-backup-${new Date().toISOString().slice(0, 10)}`;
const skip = args.skip !== undefined
  ? args.skip.split(",").filter(Boolean)
  : DEFAULT_SKIP;

const sa = await serviceAccountFromEnv();
const token = sa ? await accessToken(sa) : null;
console.log(
  `backing up ${db} into ${out}${token ? " (as the service account)" : ""}`,
);
const manifest = await backup({ db, token }, out, {
  skip,
  log: (l) => console.log("  " + l),
});
const total = Object.values(manifest.nodes).reduce((n, e) => n + e.bytes, 0);
console.log(
  `done: ${Object.keys(manifest.nodes).length} nodes, ${total} bytes`,
);
