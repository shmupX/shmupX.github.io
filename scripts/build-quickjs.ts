// Bundle the QuickJS launcher's player into static/quickjs/:
//
//   player.js     packages/shmup-harbor/lib/quickjs/player.ts with Phaser,
//                 svelte-ps2's browser runtime and the QuickJS bindings
//   player.html   the web build's page (lib/ps2/web-build.ts), on player.js
//   quickjs.wasm  the engine itself, copied from the pinned npm package
//
// Both are committed, as static/engine and static/netplay are: Deploy serves
// only what git carries. Run it after changing anything under lib/quickjs/ or
// lib/ps2/web-*.ts; tests/quickjs_launcher_test.ts checks the engine matches
// the package. `deno bundle` rather than esbuild because svelte-ps2 is a jsr:
// package, as in lib/ps2/web-build.ts. Needs `deno install`.

import { fromFileUrl } from "@std/path";
import { webIndexHtml } from "../packages/shmup-harbor/lib/ps2/web-build.ts";

const ROOT = new URL("../", import.meta.url);
export const ENGINE = new URL(
  "node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm",
  ROOT,
);
export const WASM = new URL("static/quickjs/quickjs.wasm", ROOT);
const ENTRY = new URL("packages/shmup-harbor/lib/quickjs/player.ts", ROOT);
const OUT = new URL("static/quickjs/player.js", ROOT);
export const PAGE = new URL("static/quickjs/player.html", ROOT);

/** player.html: which build it plays comes in ?build=. */
export const playerHtml = () =>
  webIndexHtml({ title: "QuickJS player", script: "player.js" });

if (import.meta.main) {
  const { code } = await new Deno.Command(Deno.execPath(), {
    args: [
      "bundle",
      "--quiet",
      "--platform=browser",
      "--format=esm",
      "--minify",
      "--output",
      fromFileUrl(OUT),
      fromFileUrl(ENTRY),
    ],
    cwd: fromFileUrl(ROOT),
  }).output();
  if (code !== 0) Deno.exit(code);
  await Deno.copyFile(ENGINE, WASM);
  await Deno.writeTextFile(PAGE, playerHtml());
  for (const file of [OUT, WASM]) {
    const { size } = await Deno.stat(file);
    console.log(`${fromFileUrl(file)}  ${Math.round(size / 1024)} KB`);
  }
}
