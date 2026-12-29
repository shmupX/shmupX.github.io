// /quickjs/player.js: the page inside the QuickJS launcher's iframe.
//
// ../ps2/web-boot.ts is the page (the screen, the pads, the sound, the files);
// this is how it runs main.js: in QuickJS compiled to WebAssembly
// (./sandbox.ts), so the game never touches the page. `deno task
// quickjs:bundle` bundles it and puts the engine, quickjs.wasm, beside it.
//
//   /quickjs/player.html?build=/games/squad/play/
//
// The launcher's frame speaks the messages the dashboard's game frame does:
//
//   in   { type: "cmg-pause", paused }        stop or go on
//   out  { type: "tg16-toggle-controls" }     Escape or ` was pressed
//   out  { type: "quickjs-status", … }        QuickJsStatus, twice a second

import { newVariant } from "quickjs-emscripten-core";
import { bootWebHost } from "../ps2/web-boot.ts";
import {
  createSandbox,
  loadQuickJS,
  RELEASE_SYNC,
  type Sandbox,
} from "./sandbox.ts";

/** What the player tells the page that frames it. */
export interface QuickJsStatus {
  type: "quickjs-status";
  state: "loading" | "running" | "paused" | "error";
  /** Frames run since the last report, per second. */
  fps: number;
  /** Milliseconds QuickJS took for a frame, on average since then. */
  frameMs: number;
  /** Bytes in the game's own heap. */
  heap: number;
  error: string | null;
}

const REPORT_MS = 500;

let sandbox: Sandbox | null = null;
let spent = 0;

const player = bootWebHost({
  // ?build= can come in a link: play this site's builds, nobody else's.
  sameOrigin: true,

  async start(main) {
    const wasm = new URL("quickjs.wasm", import.meta.url).href;
    sandbox = await createSandbox({
      source: main.source,
      filename: main.script,
      globals: main.globals,
      now: main.now,
      log: (line) => console.log(`[game] ${line}`),
      quickjs: await loadQuickJS(
        newVariant(RELEASE_SYNC, { wasmLocation: wasm }),
      ),
    });
    const running = sandbox;
    return () => {
      const at = performance.now();
      running.frame();
      spent += performance.now() - at;
    };
  },
});

if (globalThis.parent !== globalThis.self) {
  let frames = 0;
  let reported = performance.now();
  setInterval(() => {
    const { ready, error, frames: total } = player.state;
    const now = performance.now();
    const ran = total - frames;
    const status: QuickJsStatus = {
      type: "quickjs-status",
      state: error
        ? "error"
        : !ready
        ? "loading"
        : player.paused
        ? "paused"
        : "running",
      fps: Math.round((ran * 1000) / (now - reported)),
      frameMs: ran ? spent / ran : 0,
      heap: sandbox && !error ? sandbox.memoryUsed() : 0,
      error,
    };
    frames = total;
    reported = now;
    spent = 0;
    parent.postMessage(status, location.origin);
  }, REPORT_MS);

  addEventListener("message", (event) => {
    if (event.source !== parent || event.origin !== location.origin) return;
    if (event.data?.type === "cmg-pause") {
      player.setPaused(event.data.paused === true);
    }
  });

  // Once the game has the keyboard the launcher stops hearing it. Capture
  // phase, so the game does not act on the key as well.
  addEventListener("keydown", (event) => {
    if (event.key !== "Escape" && event.code !== "Backquote") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    parent.postMessage({ type: "tg16-toggle-controls" }, location.origin);
  }, true);
}
