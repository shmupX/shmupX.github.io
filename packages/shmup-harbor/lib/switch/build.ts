// deno task build:switch — package one level as Nintendo Switch homebrew: an
// .nro for the Homebrew Menu on a console running Atmosphère.
//
// There is no compiler from a Phaser web game to an NRO, and the Switch has no
// browser engine a homebrew app can lean on for one. What it does have is
// nx.js: a V8 runtime packaged as an NRO, with Canvas 2D (Skia), WebGL2, Web
// Audio and the Gamepad API, and no DOM. So this does not ship the Phaser
// game. It ships the same thing the PS2 export ships — 5velte-ps2's port of
// this shooter, which draws through eight AthenaEnv globals and nothing else
// — and rebuilds those globals over nx.js (./nx-athena.ts). One build of the
// game code, three hosts: AthenaEnv on a PS2, Phaser in the browser
// (lib/ps2/web-host.ts), nx.js on a Switch.
//
// The steps:
//
//   1. `buildPs2` exports the level, exactly as `deno task build:ps2` does,
//      with the IOP's 1MB sound budget lifted (the Switch has memory to spare).
//   2. Its tree becomes the app's RomFS under game/: PNGs, JSON, the font and
//      the music as they are, and every SPU2 ADPCM effect decoded back to PCM
//      WAV (lib/ps2/adpcm.ts, the hardware decoder) for Web Audio.
//   3. romfs/main.js is ./nx-entry.ts bundled, followed by the PS2 main.js
//      wrapped in a function the entry calls once everything is preloaded.
//   4. @nx.js/nro packs the RomFS onto the nx.js runtime: a self-contained
//      ("fat") NRO by default, or a slim one that needs the shared runtime on
//      the SD card.

import { dirname, join, relative, resolve } from "@std/path";
import { copy, ensureDir, walk } from "@std/fs";
import { buildPs2, type BuildPs2Options } from "../ps2/build.ts";
import { decodeAdp, encodeWav } from "../ps2/adpcm.ts";
import { harborRoot } from "../repo-root.ts";

/** The @nx.js/nro release the build packs with (it carries the runtime). */
export const NXJS_NRO = "npm:@nx.js/nro@1.0.0-beta.7";

/** What never goes into the RomFS: the PS2's own boot files. */
const PS2_ONLY = new Set(["athena.elf", "athena.ini", "SYSTEM.CNF", "main.js"]);

export interface BuildSwitchOptions extends
  Omit<
    BuildPs2Options,
    "outDir" | "iso" | "zip" | "freedvdboot" | "athenaElf"
  > {
  /** Where build/switch goes. Default: <root>/build/switch. */
  outDir?: string | null;
  /** Pack a slim NRO (needs sdmc:/nx.js/nxjs-v<version>.nro) instead of a fat one. */
  slim?: boolean;
  /** Stop after writing the nx.js project; do not pack the .nro. */
  noPack?: boolean;
  /** A ready AthenaEnv ELF, only so buildPs2 need not download one. */
  athenaElf?: string | null;
}

export interface BuildSwitchResult {
  name: string;
  /** The nx.js project: package.json, icon.jpg, romfs/. */
  projectDir: string;
  /** The packed .nro, unless noPack. */
  nroPath: string | null;
  notes: string[];
}

/** The NRO's file name and title: letters and digits, as hbmenu shows them. */
function nroName(name: string): string {
  const parts = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  return parts.length ? parts.join("-").slice(0, 48) : "shmupX";
}

/** Bundle the boot script for nx.js. */
export async function bundleEntry(): Promise<string> {
  const entry = join(harborRoot(), "lib", "switch", "nx-entry.ts");
  const out = await Deno.makeTempFile({ suffix: ".js" });
  try {
    const result = await new Deno.Command(Deno.execPath(), {
      args: [
        "bundle",
        "--quiet",
        "--platform=browser",
        "--format=esm",
        "--output",
        out,
        entry,
      ],
      stdout: "piped",
      stderr: "piped",
    }).output();
    if (result.code !== 0) {
      throw new Error(
        `deno bundle failed:\n${
          new TextDecoder().decode(result.stderr).trim()
        }`,
      );
    }
    const js = await Deno.readTextFile(out);
    if (/^\s*export\s/m.test(js)) {
      throw new Error(
        "the boot bundle exports something; nx-entry.ts must not",
      );
    }
    return js;
  } finally {
    await Deno.remove(out).catch(() => {});
  }
}

/**
 * The PS2 main.js as a function the boot script calls. It is a plain ESM
 * bundle with no imports or exports and no top-level await, so wrapping it
 * changes nothing but when it runs.
 */
export function wrapGame(mainJs: string): string {
  if (/^\s*(import|export)\s/m.test(mainJs)) {
    throw new Error(
      "the PS2 main.js has an import or export and cannot be wrapped",
    );
  }
  return `globalThis.__SHMUPX_GAME__ = function shmupXGame() {\n${mainJs}\n};\n`;
}

export async function buildSwitch(
  options: BuildSwitchOptions,
): Promise<BuildSwitchResult> {
  const log = options.log ?? ((message: string) => console.log(message));
  const root = resolve(options.root);
  const outRoot = options.outDir
    ? resolve(options.outDir)
    : join(root, "build", "switch");
  const notes: string[] = [];

  // 1. The PS2 export, into a staging folder beside the Switch build.
  const ps2 = await buildPs2({
    ...options,
    root,
    outDir: join(outRoot, ".ps2"),
    cacheDir: options.cacheDir ?? join(root, "build", "ps2", ".cache"),
    // 64MB rather than the IOP's 1MB: nothing is dropped for space.
    sfxBudgetBytes: options.sfxBudgetBytes ?? 64 * 1024 * 1024,
    log: (message) => log(message),
  });
  const appDir = ps2.appDir ?? ps2.dir;
  const name = nroName(ps2.name === "level" ? "shmupX" : ps2.name);
  const projectDir = join(outRoot, ps2.name);
  const romfs = join(projectDir, "romfs");
  const gameDir = join(romfs, "game");

  log(`Switch : ${projectDir}`);
  await Deno.remove(romfs, { recursive: true }).catch(() => {});
  await ensureDir(gameDir);

  // 2. The tree, with the effects decoded to WAV.
  const files: string[] = [];
  const sounds: Record<string, string> = {};
  let converted = 0;
  for await (const entry of walk(appDir, { includeDirs: false })) {
    const rel = relative(appDir, entry.path).replaceAll("\\", "/");
    if (PS2_ONLY.has(rel)) continue;
    files.push(rel);
    if (rel.endsWith(".adp")) {
      const decoded = decodeAdp(await Deno.readFile(entry.path));
      const wav = rel.replace(/\.adp$/, ".wav");
      await ensureDir(dirname(join(gameDir, wav)));
      await Deno.writeFile(
        join(gameDir, wav),
        encodeWav(decoded.pcm, Math.round(decoded.rate)),
      );
      sounds[rel] = wav;
      converted++;
      continue;
    }
    if (rel.endsWith(".wav")) sounds[rel] = rel;
    await ensureDir(dirname(join(gameDir, rel)));
    await copy(entry.path, join(gameDir, rel), { overwrite: true });
  }
  files.sort();
  await Deno.writeTextFile(
    join(gameDir, "files.json"),
    // `name` keeps each build's saves apart on the SD card.
    JSON.stringify({ name, files, sounds }),
  );
  log(
    `  romfs: ${files.length} files, ${converted} effect(s) decoded from ADPCM to WAV`,
  );

  // 3. The boot script and the game.
  const entryJs = await bundleEntry();
  const mainJs = await Deno.readTextFile(join(appDir, "main.js"));
  await Deno.writeTextFile(
    join(romfs, "main.js"),
    `${entryJs}\n${wrapGame(mainJs)}`,
  );
  log(
    `  main.js: boot ${(entryJs.length / 1024).toFixed(0)}KB + game ${
      (mainJs.length / 1024).toFixed(0)
    }KB`,
  );

  // The NRO's metadata. `nacp.userAccountSaveDataSize: 0` turns nx.js's
  // localStorage (and the profile picker it brings up) off: the high score
  // is a file under sdmc:/switch/shmupX/save/ instead.
  const version = await harborVersion();
  await Deno.writeTextFile(
    join(projectDir, "package.json"),
    JSON.stringify(
      {
        name,
        version,
        private: true,
        author: "codemonkey.games",
        nacp: {
          title: name === "shmupX" ? "shmupX" : `shmupX ${name}`,
          userAccountSaveDataSize: 0,
        },
      },
      null,
      2,
    ) + "\n",
  );
  await copy(
    join(harborRoot(), "lib", "switch", "icon.jpg"),
    join(projectDir, "icon.jpg"),
    {
      overwrite: true,
    },
  );

  // 4. The NRO.
  let nroPath: string | null = null;
  if (!options.noPack) {
    log(
      `  packing ${
        options.slim ? "a slim" : "a self-contained"
      } NRO with ${NXJS_NRO}`,
    );
    const args = [
      "run",
      "-A",
      "--no-lock",
      "--node-modules-dir=none",
      NXJS_NRO,
    ];
    if (!options.slim) args.push("--fat");
    const result = await new Deno.Command(Deno.execPath(), {
      args,
      cwd: projectDir,
      stdout: "piped",
      stderr: "piped",
    }).output();
    if (result.code !== 0) {
      throw new Error(
        `@nx.js/nro failed:\n${
          new TextDecoder().decode(result.stderr).trim()
        }\n` +
          `The project is ready in ${projectDir}: \`npx @nx.js/nro --fat\` there packs it too.`,
      );
    }
    nroPath = join(projectDir, `${name}.nro`);
    if (options.slim) {
      notes.push(
        "slim NRO: it needs the nx.js runtime on the SD card at sdmc:/nx.js/ " +
          "(nxjs-v<version>.nro) — build without --slim for one that carries its own",
      );
    }
  }

  return {
    name: ps2.name,
    projectDir,
    nroPath,
    notes: [...ps2.notes, ...notes],
  };
}

async function harborVersion(): Promise<string> {
  try {
    const json = JSON.parse(
      await Deno.readTextFile(join(harborRoot(), "deno.json")),
    );
    return String(json.version ?? "0.1.0");
  } catch {
    return "0.1.0";
  }
}
