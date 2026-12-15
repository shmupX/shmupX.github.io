// scripts/rtdb-restore.ts — put a backup from rtdb:backup back.
//
//   deno task rtdb:restore <backup dir> --path shmupX/levels/rando   # dry run: what would change
//   deno task rtdb:restore <backup dir> --path shmupX/levels/rando --write
//   deno task rtdb:restore <backup dir> --all --write                # every node in the backup
//
// A dry run by default. --write needs FIREBASE_SERVICE_ACCOUNT (the service
// account key's JSON) or FIREBASE_SERVICE_ACCOUNT_FILE: restores are admin
// writes, which the rules cannot refuse. It PUTs the saved value over the
// path, so anything added there since the backup is replaced; nodes the
// backup does not hold are never touched. One-click from GitHub:
// .github/workflows/rtdb-restore.yml.

import { parseArgs } from "@std/cli/parse-args";
import { readManifest, restore } from "./lib/rtdb-backup.ts";
import {
  accessToken,
  serviceAccountFromEnv,
} from "./lib/google-access-token.ts";

const args = parseArgs(Deno.args, {
  string: ["path", "db"],
  boolean: ["write", "all"],
});
const dir = String(args._[0] ?? "");
if (!dir) {
  console.error(
    "usage: deno task rtdb:restore <backup dir> (--path <a/b/c> | --all) [--write]",
  );
  Deno.exit(2);
}
const path = (args.path ?? "").replace(/^\/+|\/+$/g, "");
if (!path && !args.all) {
  console.error(
    "say what to restore: --path <a/b/c>, or --all for every node in the backup",
  );
  Deno.exit(2);
}
const manifest = await readManifest(dir);
const db = args.db ?? manifest.db;
const sa = await serviceAccountFromEnv();
if (args.write && !sa) {
  console.error(
    "--write needs FIREBASE_SERVICE_ACCOUNT or FIREBASE_SERVICE_ACCOUNT_FILE",
  );
  Deno.exit(2);
}
const token = sa ? await accessToken(sa) : null;
console.log(
  `${args.write ? "restoring" : "dry run of restoring"} /${
    path || "(everything)"
  } ` +
    `from the backup taken ${manifest.takenAt} into ${db}`,
);
try {
  await restore({ db, token }, dir, {
    path,
    write: args.write,
    log: (l) => console.log("  " + l),
  });
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  Deno.exit(1);
}
if (!args.write) console.log("nothing written; add --write to do it");
