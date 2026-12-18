// Builds the playlists page's Svelte 5 UI (svelte-src/playlists) into
// static/playlists/app.js, the page behind codemonkey.games/playlists.
// Committed: Deploy serves only what git carries.
import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import sveltePluginImport from "esbuild-svelte";
const sveltePlugin = sveltePluginImport as unknown as (
  opts?: { compilerOptions?: Record<string, unknown> },
) => esbuild.Plugin;

const outfile = fileURLToPath(
  new URL("../static/playlists/app.js", import.meta.url),
);
const entry = fileURLToPath(
  new URL("../svelte-src/playlists/entry.js", import.meta.url),
);

const result = await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile,
  plugins: [
    sveltePlugin({ compilerOptions: { css: "injected" } }),
  ],
  logLevel: "info",
});

if (result.warnings.length) {
  console.warn(`${result.warnings.length} warning(s) during build.`);
}

await esbuild.stop();
