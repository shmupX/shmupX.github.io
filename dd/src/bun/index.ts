// DD's main process (Bun). M1: one window holding the Svelte 5 home, the
// WebAssembly core loaded here as well as in the view, and codemonkey.games
// pages opened in windows of their own.
import { ApplicationMenu, BrowserView, BrowserWindow } from "electrobun/main";
import { clickTrack, loadCore } from "../shared/core";
import type { DdRPC } from "../shared/rpc";

const SITE = "https://codemonkey.games";

// The same dd-core.wasm the views fetch, read from beside this file.
const core = await loadCore(
  await Bun.file(new URL("../shared/dd-core.wasm", import.meta.url)).arrayBuffer(),
);

/** Only codemonkey.games and its subdomains open from a view. */
export function sitePage(url: string): URL | null {
  let u: URL;
  try {
    u = new URL(url, SITE);
  } catch {
    return null;
  }
  const host = u.hostname;
  const ours = host === "codemonkey.games" || host.endsWith(".codemonkey.games");
  return u.protocol === "https:" && ours ? u : null;
}

const rpc = BrowserView.defineRPC<DdRPC>({
  maxRequestTime: 10_000,
  handlers: {
    requests: {
      coreInfo: () => {
        const rate = 44100;
        const hits = core.onsets(clickTrack(120, 8, rate), rate);
        return {
          version: core.version,
          bpmSelfTest: core.tempo(hits, rate),
          platform: `${process.platform}-${process.arch}`,
        };
      },
      openPage: ({ url, title }) => {
        const page = sitePage(url);
        if (!page) return { ok: false };
        new BrowserWindow({
          title: `DD · ${title}`,
          url: page.href,
          frame: { x: 80, y: 80, width: 540, height: 960 },
        });
        return { ok: true };
      },
    },
    messages: {},
  },
});

ApplicationMenu.setApplicationMenu([
  { label: "DD", submenu: [{ role: "quit" }] },
  {
    label: "Edit",
    submenu: [
      { role: "undo" },
      { role: "redo" },
      { type: "separator" },
      { role: "cut" },
      { role: "copy" },
      { role: "paste" },
      { role: "selectAll" },
    ],
  },
]);

new BrowserWindow({
  title: "DD",
  url: "views://mainview/index.html",
  frame: { x: 40, y: 40, width: 1100, height: 760 },
  rpc,
});
