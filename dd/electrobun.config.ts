// DD's Electrobun config (Electrobun 2.x, built by Hutch).
//
// Two kinds of view code end up under views://:
//   * views://bridge/index.js (loaded by that absolute address) — bundled by Hutch from src/bridge/index.ts. It is
//     the only file that imports `electrobun/view`, so the Svelte 5 app never
//     needs Electrobun's SDK aliases and also runs in a plain browser.
//   * views://mainview/ — the Svelte 5 app, built by Vite into dist/mainview
//     (`bun run view`) and copied in whole.
// The WebAssembly core reaches both sides without a second copy in git: Hutch
// bundles it beside the Bun entry, and Vite emits it into the view's assets.
// The game list is read from shmupX's own static/games.manifest.json.
import type { ElectrobunConfig } from "electrobun";

export default {
  app: {
    name: "DD",
    identifier: "games.codemonkey.dd",
    version: "0.1.0",
  },
  build: {
    mainProcess: "bun",
    bun: {
      entrypoint: "src/bun/index.ts",
    },
    views: {
      bridge: {
        entrypoint: "src/bridge/index.ts",
      },
    },
    copy: {
      "dist/mainview": "views/mainview",
    },
    mac: {
      // Dev builds skip signing. Turn both on once the Developer ID
      // certificate from the Apple developer account is on the build Mac.
      codesign: false,
      notarize: false,
      entitlements: {
        // The camera-feed shmup (see the DD plan) reads the webcam in the view.
        "com.apple.security.device.camera": true,
        "com.apple.security.device.microphone": true,
      },
    },
  },
} satisfies ElectrobunConfig;
