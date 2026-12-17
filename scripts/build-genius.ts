// Builds Genius Avenue (svelte-src/genius, Svelte 5) into static/genius/app.js:
// the CSS-3D street at codemonkey.games/genius (ga. and genius-avenue. too).
// Committed, like the other pages' app.js: Deploy serves only what git
// carries.
import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import sveltePluginImport from "esbuild-svelte";
const sveltePlugin = sveltePluginImport as unknown as (
  opts?: { compilerOptions?: Record<string, unknown> },
) => esbuild.Plugin;

const outfile = fileURLToPath(
  new URL("../static/genius/app.js", import.meta.url),
);
const entry = fileURLToPath(
  new URL("../svelte-src/genius/entry.js", import.meta.url),
);

const result = await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile,
  plugins: [sveltePlugin({ compilerOptions: { css: "injected" } })],
  logLevel: "info",
});

if (result.warnings.length) {
  console.warn(`${result.warnings.length} warning(s) during build.`);
}

await esbuild.stop();
