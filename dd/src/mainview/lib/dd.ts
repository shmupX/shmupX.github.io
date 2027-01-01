// What the view knows about its host and the shared core.
import wasmUrl from "../../shared/dd-core.wasm?url";
import { type DdCore, loadCore } from "../../shared/core";

type Requests = {
  coreInfo(p: {}): Promise<{ version: number; bpmSelfTest: number; platform: string }>;
  openPage(p: { url: string; title: string }): Promise<{ ok: boolean }>;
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
