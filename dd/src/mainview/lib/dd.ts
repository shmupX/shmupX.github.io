// What the view knows about its host and the shared core.
import wasmUrl from "../../shared/dd-core.wasm?url";
import { type DdCore, loadCore } from "../../shared/core";

type Requests = {
  coreInfo(p: {}): Promise<{ version: number; bpmSelfTest: number; platform: string }>;
  openPage(p: { url: string; title: string }): Promise<{ ok: boolean }>;
  listGames(p: {}): Promise<{ installed: string[] }>;
  installGame(p: { id: string }): Promise<{ ok: boolean; error?: string }>;
  removeGame(p: { id: string }): Promise<{ ok: boolean }>;
  playGame(p: { id: string }): Promise<{ ok: boolean; error?: string }>;
  getSettings(p: {}): Promise<{ favorites: string[] }>;
  setFavorites(p: { favorites: string[] }): Promise<{ favorites: string[] }>;
};

type Sends = {
  viewReady(p: { core: number; tools: number; games: number; shelf: number }): void;
};

/** The Bun process, when DD runs as the desktop app. */
export const host: { request: Requests; send: Sends } | undefined =
  (globalThis as unknown as { dd?: { request: Requests; send: Sends } }).dd;

let corePromise: Promise<DdCore> | undefined;
export function core(): Promise<DdCore> {
  corePromise ??= fetch(wasmUrl)
    .then((r) => r.arrayBuffer())
    .then((b) => loadCore(b));
  return corePromise;
}

export const SITE = "https://codemonkey.games";

/** Open a codemonkey.games page: its own DD window, or a browser tab. */
export async function openPage(url: string, title: string) {
  const full = new URL(url, SITE).href;
  if (host) {
    const { ok } = await host.request.openPage({ url: full, title });
    if (ok) return;
  }
  window.open(full, "_blank", "noopener");
}

const FAV_KEY = "dd-favorites";

/** Starred card names: DD's settings file on desktop, localStorage in a browser. */
export async function loadFavorites(): Promise<string[]> {
  if (host) return (await host.request.getSettings({})).favorites;
  try {
    return JSON.parse(localStorage.getItem(FAV_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export async function saveFavorites(favorites: string[]): Promise<string[]> {
  if (host) return (await host.request.setFavorites({ favorites })).favorites;
  localStorage.setItem(FAV_KEY, JSON.stringify(favorites));
  return favorites;
}
