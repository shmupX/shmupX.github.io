// @shmupx/launcher-ps2 — the codemonkey.games launcher as a PS2 skin, run by
// AthenaEnv. See README.md.

export {
  type BuildLauncherOptions,
  buildLauncherPs2,
  type BuildLauncherResult,
  DISC_BOOT,
  LAUNCHER_DIR,
  launcherIni,
} from "./lib/build.ts";
export {
  buildCatalog,
  type Catalog,
  consoleText,
  safeSlug,
} from "./lib/catalog.ts";
export { buildSkinScript, SKIN_DIR, skinFiles } from "./lib/skin.ts";
export { unzip } from "./lib/unzip.ts";
