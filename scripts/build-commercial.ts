// Builds the 2028 commercial page's Svelte 5 UI (svelte-src/commercial) into
// static/commercial/app.js, the page behind codemonkey.games/commercial (and
// commercial.codemonkey.games). Committed, like the flipbook's app.js: Deploy
// serves only what git carries.
import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import sveltePluginImport from "esbuild-svelte";
const sveltePlugin = sveltePluginImport as unknown as (
  opts?: { compilerOptions?: Record<string, unknown> },
) => esbuild.Plugin;

const outfile = fileURLToPath(
  new URL("../static/commercial/app.js", import.meta.url),
);
const entry = fileURLToPath(
  new URL("../svelte-src/commercial/entry.js", import.meta.url),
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
