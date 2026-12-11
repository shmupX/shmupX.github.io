// Package the launcher's PS2 skin as something a PS2 can start.
//
// The result is one folder, CMG/, to copy to the root of a USB stick (it is
// then mass0:/CMG, and uLaunchELF starts mass0:/CMG/athena.elf), plus the
// single-file forms asked for: CMG.zip of that folder, CMG.iso (a PS2 disc
// that boots the launcher) and CMG-freedvdboot.iso (the same, laid over a
// FreeDVDBoot image for a console that only boots DVD Video).
//
//   CMG/
//     SYSTEM.CNF        read by the boot ROM on a disc only
//     athena.elf        AthenaEnv, the latest release
//     athena.ini        boots main.js, starts USB and sound
//     main.js           the skin (skin/*.js joined)
//     catalog.json      the eShop, from static/games.manifest.json
//     fonts/            Orbitron and Share Tech Mono, with their licences
//     icons/            eShop art, shrunk for the detail panel
//     games/<slug>/     any games built in with --game, each a whole
//                       `deno task build:ps2` folder plus a cmg.json

import { dirname, join, resolve } from "@std/path";
import { ensureDir } from "@std/fs";
import { resolveAthenaElf } from "@shmupx/shmup-harbor/ps2/athena";
import { buildZip, type ZipEntry } from "@shmupx/shmup-harbor/zip";
import { buildIso, readIsoFiles } from "@shmupx/shmup-harbor/iso9660";
import {
  FREEDVDBOOT_AUDSRV_PREAMBLE,
  resolveFreeDvdBootBase,
} from "@shmupx/shmup-harbor/ps2/freedvdboot";
import {
  buildCatalog,
  consoleText,
  type GamesManifest,
  iconPng,
  safeSlug,
} from "./catalog.ts";
import { buildSkinScript } from "./skin.ts";
import { unzip } from "./unzip.ts";

/** The folder name on the stick, and the zip's top folder. */
export const LAUNCHER_DIR = "CMG";

/** Fixed, so the same inputs build the same bytes (as the game export). */
const BUILD_DATE = new Date("2000-03-04T00:00:00Z");

/** The boot ELF's name on the disc: it has to match ????_???.?? */
export const DISC_BOOT = "CMGL_000.01";

const SYSTEM_CNF = [
  `BOOT2 = cdrom0:\\${DISC_BOOT};1`,
  "VER = 1.00",
  "VMODE = NTSC",
  "",
].join("\r\n");

/**
 * The launcher's settings. usbmass_bd asks AthenaEnv to start USB at boot
 * (the skin asks again, for a FreeDVDBoot disc that never reads this). On a
 * disc this file is also what every game on it gets, since AthenaEnv started
 * from cdfs reads cdrom0:ATHENA.INI;1 whatever folder it is in: so sound is
 * on here, for the games.
 */
export function launcherIni(): string {
  return [
    "boot_logo = false",
    "dark_mode = true",
    'default_script = "main.js"',
    "audsrv = true",
    "usbmass_bd = true",
    "",
  ].join("\n");
}

export interface LauncherGame {
  /** A slug under static/games/ (its <slug>-usb.zip), a .zip, or a folder. */
  source: string;
}

export interface BuildLauncherOptions {
  /** The repo root: static/ and build/ are found from here. */
  root: string;
  /** Defaults to <root>/build/ps2-launcher. */
  outDir?: string | null;
  games?: string[];
  zip?: boolean;
  iso?: boolean;
  /** A DVD player version (2.10, 3.11...) or a FreeDVDBoot image path. */
  freedvdboot?: string | null;
  athenaElf?: string | null;
  refreshAthena?: boolean;
  /** For tests: skip the download and use these bytes as athena.elf. */
  athenaBytes?: Uint8Array | null;
  log?: (line: string) => void;
}

export interface BuildLauncherResult {
  dir: string;
  files: ZipEntry[];
  games: { slug: string; title: string; files: number }[];
  zipPath: string | null;
  isoPath: string | null;
  freedvdbootPath: string | null;
  artifacts: string[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function readIfPresent(path: string): Promise<Uint8Array | null> {
  try {
    return await Deno.readFile(path);
  } catch {
    return null;
  }
}

async function isDir(path: string): Promise<boolean> {
  try {
    return (await Deno.stat(path)).isDirectory;
  } catch {
    return false;
  }
}

async function walk(
  dir: string,
  base = dir,
): Promise<{ path: string; data: Uint8Array }[]> {
  const out: { path: string; data: Uint8Array }[] = [];
  for await (const entry of Deno.readDir(dir)) {
    if (entry.name.startsWith("._")) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory) out.push(...(await walk(path, base)));
    else if (entry.isFile) {
      out.push({
        path: path.slice(base.length + 1).replaceAll("\\", "/"),
        data: await Deno.readFile(path),
      });
    }
  }
  return out;
}

// A game's files with the folder they were packed in taken off, so athena.elf
// is at the top: build:ps2's zips hold one folder (SQUAD/athena.elf...).
function rootAtElf(files: { path: string; data: Uint8Array }[]) {
  const elf = files.find((f) => /(^|\/)athena\.elf$/i.test(f.path));
  if (!elf) return null;
  const prefix = elf.path.slice(0, elf.path.length - "athena.elf".length);
  return files
    .filter((f) => f.path.startsWith(prefix))
    .map((f) => ({ path: f.path.slice(prefix.length), data: f.data }));
}

async function loadGame(root: string, source: string) {
  let files: { path: string; data: Uint8Array }[] | null = null;
  let id = source;
  const asPath = resolve(root, source);
  if (/\.zip$/i.test(source)) {
    const bytes = await readIfPresent(asPath);
    if (!bytes) throw new Error(`--game: no zip at ${asPath}`);
    files = await unzip(bytes);
    id = asPath.replace(/^.*[\\/]/, "").replace(/(-usb)?\.zip$/i, "");
  } else if (await isDir(asPath)) {
    files = await walk(asPath);
    id = asPath.replace(/[\\/]+$/, "").replace(/^.*[\\/]/, "");
  } else {
    const zip = join(root, "static", "games", source, `${source}-usb.zip`);
    const bytes = await readIfPresent(zip);
    if (!bytes) {
      throw new Error(
        `--game ${source}: not a folder, a .zip, or a game with ${zip}. ` +
          `Build one with \`deno task build:ps2:zip\` and pass its zip.`,
      );
    }
    files = await unzip(bytes);
  }
  const rooted = rootAtElf(files);
  if (!rooted) throw new Error(`--game ${source}: no athena.elf in it`);
  return { id, files: rooted };
}

/** Build the launcher. */
export async function buildLauncherPs2(
  options: BuildLauncherOptions,
): Promise<BuildLauncherResult> {
  const log = options.log ?? console.log;
  const root = resolve(options.root);
  const outRoot = options.outDir
    ? resolve(options.outDir)
    : join(root, "build", "ps2-launcher");
  const cacheDir = join(root, "build", "ps2", ".cache");
  const staticPath = (p: string) => join(root, "static", p.replace(/^\/+/, ""));

  // The eShop catalog and its icons.
  const manifestBytes = await readIfPresent(staticPath("games.manifest.json"));
  const manifest: GamesManifest = manifestBytes
    ? JSON.parse(decoder.decode(manifestBytes))
    : {};
  const { catalog, icons } = await buildCatalog(
    manifest,
    (p) => readIfPresent(staticPath(p)),
  );
  log(`  catalog: ${catalog.eshop.length} eShop titles, ${icons.length} icons`);

  const version = [catalog.version, "athenaenv latest"].filter(Boolean).join(
    " / ",
  );

  // AthenaEnv itself.
  let athena: Uint8Array;
  if (options.athenaBytes) athena = options.athenaBytes;
  else {
    const got = await resolveAthenaElf({
      cacheDir,
      elfPath: options.athenaElf ?? null,
      refresh: options.refreshAthena ?? false,
    });
    log(`  athena.elf: ${got.source}`);
    athena = got.bytes;
  }

  // Fonts: the launcher's own two faces.
  const orbitron = await readIfPresent(
    staticPath("games/2028-ai/assets/fonts/Orbitron-Variable.ttf"),
  );
  const orbitronOfl = await readIfPresent(staticPath("fonts/OFL-Orbitron.txt"));
  const skinFonts = new URL("../skin/fonts/", import.meta.url);
  const mono = await Deno.readFile(
    new URL("ShareTechMono-Regular.ttf", skinFonts),
  );
  const monoOfl = await Deno.readFile(
    new URL("OFL-ShareTechMono.txt", skinFonts),
  );

  const files: ZipEntry[] = [
    { path: "SYSTEM.CNF", data: encoder.encode(SYSTEM_CNF) },
    { path: "athena.elf", data: athena },
    { path: "athena.ini", data: encoder.encode(launcherIni()) },
    {
      path: "main.js",
      data: encoder.encode(await buildSkinScript({ version })),
    },
    {
      path: "catalog.json",
      data: encoder.encode(JSON.stringify(catalog, null, 1) + "\n"),
    },
    { path: "fonts/sharetechmono.ttf", data: mono },
    { path: "fonts/OFL-ShareTechMono.txt", data: monoOfl },
  ];
  if (orbitron) files.push({ path: "fonts/orbitron.ttf", data: orbitron });
  else log("  font: Orbitron not found, titles fall back to Share Tech Mono");
  if (orbitronOfl) {
    files.push({ path: "fonts/OFL-Orbitron.txt", data: orbitronOfl });
  }
  for (const icon of icons) files.push(icon);

  // Games built in.
  const games: BuildLauncherResult["games"] = [];
  const byId = new Map(
    [...(manifest.eshop ?? []), ...(manifest.games ?? [])].map((
      e,
    ) => [e.id, e]),
  );
  for (const source of options.games ?? []) {
    const game = await loadGame(root, source);
    const slug = safeSlug(game.id);
    if (games.some((g) => g.slug === slug)) continue;
    const known = byId.get(game.id) ?? byId.get(slug);
    const meta: Record<string, unknown> = {
      id: game.id,
      title: (known?.title ?? game.id).toUpperCase(),
      sub: known?.sub ?? "AthenaEnv build",
      players: known?.players ?? 1,
    };
    let count = 0;
    for (const f of game.files) {
      if (f.path === "SYSTEM.CNF" || f.path === "cmg.json") continue;
      let data = f.data;
      // A game started from a FreeDVDBoot disc never reads an ini, so it
      // starts its own sound module, as the game export's disc does.
      if (f.path === "main.js") {
        const js = decoder.decode(data);
        if (!js.includes('IOP.loadModule("audsrv")')) {
          data = encoder.encode(FREEDVDBOOT_AUDSRV_PREAMBLE + "\n" + js);
        }
      }
      files.push({ path: `games/${slug}/${f.path}`, data });
      count++;
    }
    if (known?.icon) {
      const raw = await readIfPresent(staticPath(known.icon));
      const png = raw ? await iconPng(raw) : null;
      if (png) {
        files.push({ path: `games/${slug}/icon.png`, data: png });
        meta.icon = "icon.png";
      }
    }
    // cmg.json is what the Games screen shows for the folder.
    meta.title = consoleText(String(meta.title));
    meta.sub = consoleText(String(meta.sub));
    files.push({
      path: `games/${slug}/cmg.json`,
      data: encoder.encode(JSON.stringify(meta, null, 1) + "\n"),
    });
    games.push({ slug, title: String(meta.title), files: count });
    log(`  game: ${meta.title} -> games/${slug} (${count} files)`);
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  // The folder.
  const dir = join(outRoot, LAUNCHER_DIR);
  await Deno.remove(dir, { recursive: true }).catch(() => {});
  for (const f of files) {
    const path = join(dir, ...f.path.split("/"));
    await ensureDir(dirname(path));
    await Deno.writeFile(path, f.data);
  }
  const artifacts = [dir];
  log(`  folder: ${dir} (${files.length} files)`);

  let zipPath: string | null = null;
  if (options.zip) {
    const zip = await buildZip(
      files.map((f) => ({ path: `${LAUNCHER_DIR}/${f.path}`, data: f.data })),
      BUILD_DATE,
    );
    zipPath = join(outRoot, `${LAUNCHER_DIR}.zip`);
    await Deno.writeFile(zipPath, zip);
    artifacts.push(zipPath);
    log(`  zip: ${(zip.length / 1048576).toFixed(1)}MB`);
  }

  let isoPath: string | null = null;
  if (options.iso) {
    // AthenaEnv looks for cdrom0:ATHENA.INI;1, and the boot ROM will only
    // start an ELF named like a disc serial.
    const iso = buildIso({
      volumeId: "CODEMONKEY_GAMES",
      files: files.map((f) => {
        if (f.path === "athena.ini") return { ...f, path: "ATHENA.INI" };
        if (f.path === "athena.elf") return { ...f, path: DISC_BOOT };
        return f;
      }),
      date: BUILD_DATE,
    });
    isoPath = join(outRoot, `${LAUNCHER_DIR}.iso`);
    await Deno.writeFile(isoPath, iso);
    artifacts.push(isoPath);
    log(`  iso: ${(iso.length / 1048576).toFixed(1)}MB`);
  }

  let freedvdbootPath: string | null = null;
  if (options.freedvdboot) {
    const base = await resolveFreeDvdBootBase(
      options.freedvdboot,
      cacheDir,
      log,
    );
    log(`  FreeDVDBoot image: ${base.source}`);
    const disc = buildIso({
      volumeId: "CODEMONKEY_GAMES",
      base: base.bytes,
      placed: readIsoFiles(base.bytes),
      // At the root, as the game export's FreeDVDBoot disc: uLaunchELF on the
      // disc starts cdfs:/ATHENA.ELF, and no SYSTEM.CNF (the boot ROM never
      // reads this disc as a PS2 disc).
      files: files.flatMap((f) => {
        if (f.path === "SYSTEM.CNF") return [];
        if (f.path === "athena.ini") return [{ ...f, path: "ATHENA.INI" }];
        if (f.path === "athena.elf") return [{ ...f, path: "ATHENA.ELF" }];
        if (f.path === "main.js") {
          return [{
            ...f,
            data: encoder.encode(
              FREEDVDBOOT_AUDSRV_PREAMBLE + "\n" + decoder.decode(f.data),
            ),
          }];
        }
        return [f];
      }),
      date: BUILD_DATE,
    });
    freedvdbootPath = join(outRoot, `${LAUNCHER_DIR}-freedvdboot.iso`);
    await Deno.writeFile(freedvdbootPath, disc);
    artifacts.push(freedvdbootPath);
    log(
      `  FreeDVDBoot disc: ${
        (disc.length / 1048576).toFixed(1)
      }MB, for ${base.consoles}`,
    );
  }

  return { dir, files, games, zipPath, isoPath, freedvdbootPath, artifacts };
}
