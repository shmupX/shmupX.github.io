// Builds a Digi Daniel story (svelte-src/<name>, Svelte 5) into
// static/<name>/app.js. The name is the first argument and defaults to
// digi-story (the 32-bit recap); `deno task alien-story:build` passes
// alien-story. Committed, like every maker's app.js: Deploy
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

const name = Deno.args[0] ?? "digi-story";
if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`Not a story name: ${name}`);
const outfile = fileURLToPath(
  new URL(`../static/${name}/app.js`, import.meta.url),
);
const entry = fileURLToPath(
  new URL(`../svelte-src/${name}/entry.js`, import.meta.url),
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
