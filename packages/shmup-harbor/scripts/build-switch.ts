// scripts/build-switch.ts — package a level as Nintendo Switch homebrew.
//
//   deno task build:switch                          → the base game in the repo
//   deno task build:switch "Master Arena Mod"       → that Firebase level
//   deno task build:switch --sav "Dez 2 - Foo.sav"  → that Dezaemon 2 cart
//
// The result is build/switch/<level name>/<Name>.nro: copy it to
// sd:/switch/ and open it from the Homebrew Menu on a console running
// Atmosphère. lib/switch/build.ts does the work (and explains how — in short,
// the PS2 export's game code on the nx.js runtime); this is argument parsing
// and the summary.
//
// Level flags are build:ps2's (see scripts/build-ps2.ts): --level-file, --sav,
// --slot, --stage, --boss-rush[=<n>], --atlas-max, --sndpac, --no-audio,
// --no-music, --game-fps, --cover, --athena-elf, --refresh-athena, --uncapped.
//
// Switch flags:
//   --out <dir>   write somewhere other than build/switch
//   --slim        a small NRO that uses the shared nx.js runtime installed at
//                 sdmc:/nx.js/ instead of carrying its own (~55MB smaller)
//   --no-pack     write the nx.js project (package.json, icon.jpg, romfs/)
//                 and stop; `npx @nx.js/nro --fat` in it packs it later

import { relative } from "@std/path";
import { buildSwitch } from "../lib/switch/build.ts";
import { parseBossRushFlag } from "../lib/boss-rush.ts";
import { repoRoot } from "../lib/repo-root.ts";

const ROOT = repoRoot();

const VALUE_FLAGS = new Set([
  "--cover",
  "--game-fps",
  "--out",
  "--level-file",
  "--sav",
  "--slot",
  "--stage",
  "--athena-elf",
  "--atlas-max",
  "--sndpac",
]);

const BOOL_FLAGS = new Set([
  "--refresh-athena",
  "--no-audio",
  "--no-music",
  "--uncapped",
  "--slim",
  "--no-pack",
]);

function fail(message: string): never {
  console.error(`error: ${message}`);
  Deno.exit(2);
}

function parse(argv: string[]) {
  const flags: Record<string, string | true> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    const name = eq < 0 ? arg : arg.slice(0, eq);
    if (name === "--boss-rush") {
      try {
        flags[name] = String(parseBossRushFlag(arg));
      } catch (error) {
        fail((error as Error).message);
      }
    } else if (VALUE_FLAGS.has(name)) {
      const value = eq < 0 ? argv[++i] : arg.slice(eq + 1);
      if (value === undefined) fail(`${name} needs a value`);
      flags[name] = value;
    } else if (BOOL_FLAGS.has(name)) {
      if (eq >= 0) fail(`${name} takes no value`);
      flags[name] = true;
    } else {
      fail(`unknown flag ${name}`);
    }
  }
  if (positional.length > 1) {
    fail(
      `expected at most one level name, got ${positional.length}. ` +
        `Quote names that contain spaces: deno task build:switch "My Game"`,
    );
  }
  return { level: positional[0] ?? null, flags };
}

const { level, flags } = parse(Deno.args);
const str = (name: string) =>
  typeof flags[name] === "string" ? flags[name] as string : null;

const atlasMax = flags["--atlas-max"];
if (atlasMax !== undefined && !/^\d+$/.test(String(atlasMax))) {
  fail(`--atlas-max must be a number of pixels, got "${atlasMax}"`);
}
const savFile = str("--sav");
const slot = flags["--slot"];
if (slot !== undefined && !/^\d+$/.test(String(slot))) {
  fail(`--slot must be a save number, got "${slot}"`);
}
if (!savFile) {
  for (const flag of ["--slot", "--stage"]) {
    if (flags[flag] !== undefined) fail(`${flag} only applies with --sav`);
  }
}
if (savFile && flags["--level-file"] !== undefined) {
  fail("--sav and --level-file both name a level — pass one of them");
}

try {
  const result = await buildSwitch({
    root: ROOT,
    levelName: level,
    levelFile: str("--level-file"),
    savFile,
    savSlot: slot === undefined ? null : Number(slot),
    stage: str("--stage"),
    bossRush: str("--boss-rush") === null ? null : Number(str("--boss-rush")),
    outDir: str("--out"),
    athenaElf: str("--athena-elf"),
    refreshAthena: flags["--refresh-athena"] === true,
    maxSheet: atlasMax === undefined ? undefined : Number(atlasMax),
    sndpac: str("--sndpac"),
    skipAudio: flags["--no-audio"] === true,
    skipMusic: flags["--no-music"] === true,
    uncapped: flags["--uncapped"] === true,
    cover: str("--cover"),
    gameFps: str("--game-fps") === null ? undefined : Number(str("--game-fps")),
    slim: flags["--slim"] === true,
    noPack: flags["--no-pack"] === true,
  });

  const here = (path: string) => relative(ROOT, path) || path;
  console.log("\nDone.");
  console.log(`  project: ${here(result.projectDir)}/`);
  if (result.nroPath) {
    console.log(`  nro    : ${here(result.nroPath)}`);
    console.log(
      "\nCopy the .nro to sd:/switch/ and open it from the Homebrew Menu.",
    );
    console.log(
      "Open hbmenu by holding R while starting a game, for the full memory.",
    );
  }
  for (const note of result.notes.filter((n) => n.startsWith("slim"))) {
    console.log(`  ${note}`);
  }
} catch (error) {
  fail((error as Error).message);
}
