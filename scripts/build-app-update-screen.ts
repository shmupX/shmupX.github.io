// Builds the installed apps' update screen (svelte-src/app-update, Svelte 5)
// into packages/shmup-harbor/tools/build-level/lib/app-update-screen.js: one
// classic script, since the app's page loads it with a plain <script> tag
// when an update shows up. Committed, because tools/build-level runs under
// node from a checkout (and from the packaged launcher) with no Svelte
// compiler; tools/build-level stages it into every APK built with an update
// channel, and scripts/app-update/build-channel.ts serves it on the channel,
// so a change to the screen reaches installed apps without a new APK.
import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import sveltePluginImport from "esbuild-svelte";
const sveltePlugin = sveltePluginImport as unknown as (
  opts?: { compilerOptions?: Record<string, unknown> },
) => esbuild.Plugin;

const outfile = fileURLToPath(
  new URL(
    "../packages/shmup-harbor/tools/build-level/lib/app-update-screen.js",
    import.meta.url,
  ),
);
const entry = fileURLToPath(
  new URL("../svelte-src/app-update/entry.js", import.meta.url),
);

const result = await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  minify: true,
  format: "iife",
  // Android System WebView on the oldest phone the APK supports (API 24) is
  // updated through the Play Store, so this is a modern Chrome in practice.
  target: "es2020",
  outfile,
  legalComments: "none",
  banner: {
    js:
      "// Built by `deno task app-update:screen` from svelte-src/app-update. Do not edit.",
  },
  plugins: [
    sveltePlugin({ compilerOptions: { css: "injected" } }),
  ],
  logLevel: "info",
});

if (result.warnings.length) {
  console.warn(`${result.warnings.length} warning(s) during build.`);
}

await esbuild.stop();
