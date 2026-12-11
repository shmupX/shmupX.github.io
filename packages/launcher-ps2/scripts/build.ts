// scripts/build.ts — the codemonkey.games launcher, packaged for a PS2.
//
//   deno task build:ps2:launcher                 → build/ps2-launcher/CMG/
//   deno task build:ps2:launcher --zip           → and CMG.zip
//   deno task build:ps2:launcher --iso           → and CMG.iso, a PS2 disc
//   deno task build:ps2:launcher --freedvdboot 2.10
//                                                → and CMG-freedvdboot.iso
//   deno task build:ps2:launcher --game squad    → with squad built in
//
// Flags:
//   --game <slug|zip|dir>  put a game on it (repeatable): a slug under
//                          static/games/ with a <slug>-usb.zip, a zip from
//                          `deno task build:ps2:zip`, or a build:ps2 folder
//   --out <dir>            write somewhere other than build/ps2-launcher
//   --athena-elf <path>    use this AthenaEnv build instead of the latest
//   --refresh-athena       download the latest AthenaEnv again

import { parseArgs } from "@std/cli/parse-args";
import { fromFileUrl, resolve } from "@std/path";
import { buildLauncherPs2 } from "../lib/build.ts";

const args = parseArgs(Deno.args, {
  string: ["out", "athena-elf", "freedvdboot", "game", "root"],
  boolean: ["zip", "iso", "refresh-athena", "help"],
  collect: ["game"],
  alias: { h: "help" },
});

if (args.help) {
  console.log(
    "deno task build:ps2:launcher [--zip] [--iso] [--freedvdboot <ver|iso>] " +
      "[--game <slug|zip|dir>]... [--out <dir>] [--athena-elf <path>] [--refresh-athena]",
  );
  Deno.exit(0);
}

const root = args.root
  ? resolve(args.root)
  : resolve(fromFileUrl(new URL("../../../", import.meta.url)));

console.log("codemonkey.games launcher for PS2 (AthenaEnv)");
const result = await buildLauncherPs2({
  root,
  outDir: args.out ?? null,
  games: (args.game as string[] | undefined) ?? [],
  zip: args.zip,
  iso: args.iso,
  freedvdboot: args.freedvdboot ?? null,
  athenaElf: args["athena-elf"] ?? null,
  refreshAthena: args["refresh-athena"],
});

console.log("\nDone:");
for (const a of result.artifacts) console.log(`  ${a}`);
console.log(
  "\nUSB: copy the CMG folder to the root of a FAT32 stick, then start" +
    "\n     mass:/CMG/athena.elf from uLaunchELF. Games go in CMG/games/<name>/.",
);
if (result.isoPath) console.log("Disc: burn CMG.iso (PCSX2 boots it as is).");
if (result.freedvdbootPath) {
  console.log(
    "FreeDVDBoot: burn CMG-freedvdboot.iso as a DVD (ImgBurn, slowest speed).",
  );
}
