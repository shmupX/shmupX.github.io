// DD's main process (Bun). M1: one window holding the Svelte 5 home, the
// WebAssembly core loaded here as well as in the view, and codemonkey.games
// pages opened in windows of their own.
import { ApplicationMenu, BrowserView, BrowserWindow, Utils } from "electrobun/main";
import { clickTrack, loadCore } from "../shared/core";
import { DD_CORE_WASM } from "../shared/dd-core-bytes";
import type { DdRPC } from "../shared/rpc";
import { homedir } from "node:os";
import { join } from "node:path";
import { installable } from "../shared/installable";
import { Games } from "./games";
import { SettingsFile } from "./settings";

const SITE = "https://codemonkey.games";

// The same dd-core.wasm the views fetch, carried inside this bundle.
const core = await loadCore(DD_CORE_WASM);
const SMOKE = process.env.DD_SMOKE === "1";

// DD's data folder: installed games and settings live here, never in the app.
const paths = (Utils as unknown as { paths?: { userData?: string } }).paths;
const DATA = paths?.userData ?? join(homedir(), ".codemonkey-dd");
const games = new Games(join(DATA, "games"));
const settings = new SettingsFile(join(DATA, "settings.json"));
const gameServer = games.serve();
const gameBase = `http://127.0.0.1:${gameServer.port}`;
console.log(`DD data: ${DATA}; installed games served at ${gameBase}`);
{
  const hits = core.onsets(clickTrack(120, 8, 44100), 44100);
  console.log(`DD core v${core.version} (Bun) self-test: ${core.tempo(hits, 44100)} BPM`);
}
if (SMOKE) {
  // A CI run: pass once the view reports in, fail if it never does.
  setTimeout(() => {
    console.log("DD_SMOKE timeout: the view never reported in");
    Utils.quit(1);
  }, 90_000);
}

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
      listGames: async () => ({ installed: (await games.list()).map((r) => r.id) }),
      installGame: async ({ id }) => {
        try {
          await games.install(id);
          return { ok: true };
        } catch (e) {
          return { ok: false, error: (e as Error).message };
        }
      },
      removeGame: async ({ id }) => {
        await games.remove(id);
        return { ok: true };
      },
      playGame: async ({ id }) => {
        const rec = (await games.list()).find((r) => r.id === id);
        if (!rec) return { ok: false, error: "not installed" };
        const name = installable.find((g) => g.id === id)?.name ?? id;
        new BrowserWindow({
          title: `DD · ${name}`,
          url: `${gameBase}/${id}/${rec.entry}`,
          frame: { x: 100, y: 60, width: 540, height: 960 },
        });
        return { ok: true };
      },
      getSettings: async () => ({ favorites: (await settings.read()).favorites }),
      setFavorites: async ({ favorites }) => ({
        favorites: (await settings.write({ favorites: favorites.slice(0, 64) })).favorites,
      }),
    },
    messages: {
      viewReady: ({ core: v, tools, games, shelf }) => {
        console.log(`DD_SMOKE view-ready core=v${v} tools=${tools} games=${games} shelf=${shelf}`);
        if (SMOKE) smokeInstall();
      },
    },
  },
});

/** CI only: install the smallest eShop game, fetch its page from the local
 *  server, and quit 0 if it all worked. */
async function smokeInstall() {
  try {
    const rec = await games.install("95-demo");
    const res = await fetch(`${gameBase}/95-demo/${rec.entry}`);
    if (!res.ok) throw new Error(`local server answered ${res.status}`);
    console.log(`DD_SMOKE install-ok 95-demo files=${rec.files} bytes=${rec.bytes}`);
    await games.remove("95-demo");
    setTimeout(() => Utils.quit(0), 500);
  } catch (e) {
    console.log(`DD_SMOKE install-failed: ${(e as Error).message}`);
    Utils.quit(1);
  }
}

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
