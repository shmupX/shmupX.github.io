// Write the installed apps' update channel: static/app-updates/2028-ai/
// manifest.json, and beside it the one file the site does not already serve
// as the apps play it (game.bundle.js, patched for offline hosting).
//
// An app built with `--update-channel` (packages/shmup-harbor/tools/
// build-level/lib/app-update.js, the build half, says what moves and what
// does not) reads this manifest in the background and downloads only the
// files whose SHA-256 differs from what it has, for its next launch. Deno
// Deploy runs `deno task build`, which runs this, so every push to main is a
// new channel and every installed app picks it up on its own.
//
// The patch and the list of files are the build tool's own code, required
// here rather than written twice, so the channel's bundle is byte for byte
// what a fresh build would ship. tests/app_update_channel_test.ts pins that.
//
// Never fails the deploy: a channel that cannot be written is left out (the
// apps keep what they have) and the reason goes to the build log.

import { createRequire } from "node:module";
import { dirname, fromFileUrl, join, relative } from "@std/path";

const require = createRequire(import.meta.url);
const ROOT = join(dirname(fromFileUrl(import.meta.url)), "..", "..");
const TOOL = join(
  ROOT,
  "packages",
  "shmup-harbor",
  "tools",
  "build-level",
  "lib",
);
const STATIC = join(ROOT, "static");
const GAME = join(STATIC, "games", "2028-ai");
export const CHANNEL_DIR = join(STATIC, "app-updates", "2028-ai");

interface Entry {
  sha256: string;
  size: number;
  url: string;
}

export interface Channel {
  shell: number;
  version: string;
  builtAt: string;
  commit: string | null;
  files: Record<string, Entry>;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(d)).map((b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
}

async function walk(dir: string, out: string[] = []): Promise<string[]> {
  for await (const e of Deno.readDir(dir)) {
    const p = join(dir, e.name);
    if (e.isDirectory) await walk(p, out);
    else if (e.isFile) out.push(p);
  }
  return out;
}

export async function buildChannel(outDir = CHANNEL_DIR): Promise<Channel> {
  const { patchBundleForOffline } = require(join(TOOL, "stage.js"));
  const update = require(join(TOOL, "app-update.js"));

  const files: Record<string, Entry> = {};
  const add = async (path: string, bytes: Uint8Array, url: string) => {
    files[path] = { sha256: await sha256(bytes), size: bytes.length, url };
  };

  await Deno.mkdir(outDir, { recursive: true });
  const bundle = new TextEncoder().encode(
    patchBundleForOffline(join(GAME, "game.bundle.js")) as string,
  );
  await Deno.writeFile(join(outDir, "game.bundle.js"), bundle);
  await add("game.bundle.js", bundle, "game.bundle.js");

  for (
    const [path, site] of Object.entries(
      update.CHANNEL_FILES as Record<string, string | null>,
    )
  ) {
    if (!site) continue;
    const src = join(STATIC, site);
    try {
      await add(path, await Deno.readFile(src), site);
    } catch {
      console.warn(
        "  app-update: " + site + " is missing; the apps keep theirs.",
      );
    }
  }

  const assetsDir = join(GAME, "assets");
  for (const abs of (await walk(assetsDir)).sort()) {
    const path = "assets/" + relative(assetsDir, abs).split("\\").join("/");
    if (!update.isUpdatablePath(path)) continue;
    await add(path, await Deno.readFile(abs), update.sitePathFor(path));
  }

  const sorted: Record<string, Entry> = {};
  for (const k of Object.keys(files).sort()) sorted[k] = files[k];
  const channel: Channel = {
    shell: update.UPDATER_SHELL_VERSION,
    version: update.versionOf(sorted),
    builtAt: new Date().toISOString(),
    commit: Deno.env.get("DENO_DEPLOYMENT_ID") || Deno.env.get("GITHUB_SHA") ||
      null,
    files: sorted,
  };
  await Deno.writeTextFile(
    join(outDir, "manifest.json"),
    JSON.stringify(channel),
  );
  return channel;
}

if (import.meta.main) {
  try {
    const c = await buildChannel();
    const bytes = Object.values(c.files).reduce((n, f) => n + f.size, 0);
    console.log(
      "app-update: channel " + c.version + ", " + Object.keys(c.files).length +
        " files, " +
        (bytes / 1048576).toFixed(1) +
        " MB → static/app-updates/2028-ai/manifest.json",
    );
  } catch (err) {
    console.error(
      "app-update: no channel this deploy: " +
        (err instanceof Error ? err.message : err),
    );
    try {
      await Deno.remove(join(CHANNEL_DIR, "manifest.json"));
    } catch { /* nothing stale to clear */ }
  }
}
