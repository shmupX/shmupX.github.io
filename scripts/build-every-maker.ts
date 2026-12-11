// Builds every maker's Svelte 5 UI (svelte-src/every-maker) into
// static/every-maker/app.js. Committed, like dashboard.bundle.js: Deploy
// serves only what git carries.
//
// timeline.js is not bundled. The app imports "./timeline.js" and it stays an
// import, so the page and any other page share the one copy in
// static/every-maker/timeline.js, which has no build step of its own.
import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import sveltePluginImport from "esbuild-svelte";
const sveltePlugin = sveltePluginImport as unknown as (
  opts?: { compilerOptions?: Record<string, unknown> },
) => esbuild.Plugin;

const outfile = fileURLToPath(
  new URL("../static/every-maker/app.js", import.meta.url),
);
const entry = fileURLToPath(
  new URL("../svelte-src/every-maker/entry.js", import.meta.url),
);

const timelineExternal: esbuild.Plugin = {
  name: "every-maker-timeline",
  setup(build) {
    build.onResolve({ filter: /^\.\/timeline\.js$/ }, () => ({
      path: "./timeline.js",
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
