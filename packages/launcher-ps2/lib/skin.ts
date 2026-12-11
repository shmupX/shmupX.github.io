// The console side of the launcher is plain JavaScript in skin/, one file per
// concern, numbered in the order AthenaEnv has to see them: QuickJS runs one
// script (main.js), so the files are joined into it, in file-name order.

import { join } from "@std/path";

/** The skin folder that ships in this package. */
export const SKIN_DIR = new URL("../skin/", import.meta.url);

/** The skin's .js files, in the order they are joined. */
export async function skinFiles(
  dir: string | URL = SKIN_DIR,
): Promise<string[]> {
  const names: string[] = [];
  for await (const entry of Deno.readDir(dir)) {
    if (entry.isFile && entry.name.endsWith(".js")) names.push(entry.name);
  }
  return names.sort();
}

export interface SkinOptions {
  /** Shown on the Settings screen's About row. */
  version?: string;
  /** Code run before the skin, such as FreeDVDBoot's audsrv line. */
  preamble?: string;
  dir?: string | URL;
}

/** main.js for the console: the skin's files joined, with a version line. */
export async function buildSkinScript(
  options: SkinOptions = {},
): Promise<string> {
  const dir = options.dir ?? SKIN_DIR;
  const base = dir instanceof URL
    ? dir
    : new URL(`file://${join(Deno.cwd(), dir)}/`);
  const parts: string[] = [
    "// codemonkey.games launcher, PS2 skin. Built by @shmupx/launcher-ps2;",
    "// edit packages/launcher-ps2/skin/, not this file.",
  ];
  if (options.preamble) parts.push(options.preamble);
  parts.push(
    `globalThis.__CMG_LAUNCHER_VERSION__ = ${
      JSON.stringify(options.version ?? "dev")
    };`,
  );
  for (const name of await skinFiles(base)) {
    parts.push(`\n// ── ${name} ──\n`);
    parts.push(await Deno.readTextFile(new URL(name, base)));
  }
  return parts.join("\n");
}
