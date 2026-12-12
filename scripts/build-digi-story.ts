// Builds Digi Daniel's 32-bit recap (svelte-src/digi-story, Svelte 5) into
// static/digi-story/app.js. Committed, like every maker's app.js: Deploy
// serves only what git carries.
//
// Phaser is not bundled. The page loads /games/2028-ai/lib/phaser.min.js as a
// classic script and scene.js reads globalThis.Phaser, so the story runs on
// the same Phaser build as every game on the site.
import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import sveltePluginImport from "esbuild-svelte";
const sveltePlugin = sveltePluginImport as unknown as (
  opts?: { compilerOptions?: Record<string, unknown> },
) => esbuild.Plugin;

const outfile = fileURLToPath(
  new URL("../static/digi-story/app.js", import.meta.url),
);
const entry = fileURLToPath(
  new URL("../svelte-src/digi-story/entry.js", import.meta.url),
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
