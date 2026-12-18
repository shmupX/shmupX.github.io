// Builds the MP4 to GIF page's Svelte 5 UI (svelte-src/gif) into
// static/gif/app.js, the page behind codemonkey.games/gif. The converter
// itself, /plugins/mp4togif.js, stays its own file: the page imports it at
// run time, the same URL anyone else imports. Committed: Deploy
// serves only what git carries.
import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import sveltePluginImport from "esbuild-svelte";
const sveltePlugin = sveltePluginImport as unknown as (
  opts?: { compilerOptions?: Record<string, unknown> },
) => esbuild.Plugin;

const outfile = fileURLToPath(
  new URL("../static/gif/app.js", import.meta.url),
);
const entry = fileURLToPath(
  new URL("../svelte-src/gif/entry.js", import.meta.url),
);

const result = await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile,
  // The page uses the published module, not a copy bundled into app.js.
  external: ["/plugins/*"],
  plugins: [
    sveltePlugin({ compilerOptions: { css: "injected" } }),
  ],
  logLevel: "info",
});

if (result.warnings.length) {
  console.warn(`${result.warnings.length} warning(s) during build.`);
}

await esbuild.stop();
