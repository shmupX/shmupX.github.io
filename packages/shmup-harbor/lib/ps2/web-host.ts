// host.js: the page beside a PS2 web build, on the browser's own engine.
//
// `deno bundle` turns this file into the self-contained host.js that
// lib/ps2/web-build.ts writes beside a build's tree (`writeWebBuild`).
// ./web-boot.ts is the page; this is how it runs main.js: AthenaEnv's globals
// go on the page's global object, and main.js is imported over them.

import { bootWebHost } from "./web-boot.ts";
import { installNativeGlobals } from "./web-native.ts";

bootWebHost({
  // An older main.js ends in a loop that never yields to the page; importing
  // it would hang the tab for good.
  refuse: (source, script) =>
    source.includes("__PS2_HOST_LOOP__")
      ? null
      : `${script} predates the browser host (it never yields its frame). ` +
        "Rebuild it with `deno task build:ps2`.",

  async start(main) {
    let frame: (() => void) | null = null;
    installNativeGlobals({
      ...main.globals,
      __PS2_HOST_LOOP__: (next: () => void) => void (frame = next),
    });
    await import(main.url);
    if (!frame) {
      throw new Error("main.js finished without handing over its frame");
    }
    return frame;
  },
});
