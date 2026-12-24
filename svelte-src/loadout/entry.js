// The editor's LOADOUT panel, built into static/editor/loadout.js
// (`deno task loadout:build`). The level editor is not a Svelte app, so this
// exports a mount the editor calls with the game's current loadout and a
// callback for every change (static/editor/index.html, showLoadoutEditor).
import { mount, unmount } from "svelte";
import App from "./App.svelte";

export function mountLoadoutEditor(target, { initial = null, onchange } = {}) {
  return mount(App, { target, props: { initial, onchange } });
}

export function unmountLoadoutEditor(app) {
  if (app) unmount(app);
}
