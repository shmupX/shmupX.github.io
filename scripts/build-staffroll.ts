// Builds the STAFF ROLL page (svelte-src/staffroll, Svelte 5):
//
//   deno task staffroll:build
//     -> static/staffroll/app.js, served at codemonkey.games/staffroll
//        (/staff-roll, /credits and the staffroll. and credits. subdomains
//        too). Committed, like the other pages' app.js: Deploy serves only
//        what git carries.
//
// The roll's data is not built in. The page reads SHMUPX_STAFF out of
// static/games/2028-ai/game.bundle.js when it opens, so a change to the roll
// needs no rebuild here.
import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import sveltePluginImport from "esbuild-svelte";
const sveltePlugin = sveltePluginImport as unknown as (
  opts?: { compilerOptions?: Record<string, unknown> },
) => esbuild.Plugin;

const root = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));

const result = await esbuild.build({
  entryPoints: [root("svelte-src/staffroll/entry.js")],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile: root("static/staffroll/app.js"),
  plugins: [sveltePlugin({ compilerOptions: { css: "injected" } })],
  logLevel: "info",
});
if (result.warnings.length) console.warn(`${result.warnings.length} warning(s) during build.`);
await esbuild.stop();
