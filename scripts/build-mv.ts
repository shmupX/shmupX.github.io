// Builds MV Creator's Svelte 5 UI (svelte-src/mv) into static/mv/app.js, the
// page behind mv.codemonkey.games and codemonkey.games/mv. Committed, like
// every maker's app.js: Deploy serves only what git carries.
//
// The timeline is not bundled: the app imports "/every-maker/timeline.js" and
// it stays an import, so MV Creator plays through the same copy every maker
// and any other page load.
import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import sveltePluginImport from "esbuild-svelte";
const sveltePlugin = sveltePluginImport as unknown as (
  opts?: { compilerOptions?: Record<string, unknown> },
) => esbuild.Plugin;

const outfile = fileURLToPath(new URL("../static/mv/app.js", import.meta.url));
const entry = fileURLToPath(
  new URL("../svelte-src/mv/entry.js", import.meta.url),
);

const timelineExternal: esbuild.Plugin = {
  name: "mv-timeline",
  setup(build) {
    build.onResolve({ filter: /^\/every-maker\/timeline\.js$/ }, (args) => ({
      path: args.path,
      external: true,
    }));
  },
};

const result = await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile,
  plugins: [
    timelineExternal,
    sveltePlugin({ compilerOptions: { css: "injected" } }),
  ],
  logLevel: "info",
});

if (result.warnings.length) {
  console.warn(`${result.warnings.length} warning(s) during build.`);
}

await esbuild.stop();
