// The installed apps' update screen (packages/shmup-harbor/tools/build-level/
// lib/app-update-screen.js once built). Loaded on demand by app-updater.js,
// which drives it through window.__appUpdateScreen: show(model), set(patch),
// hide(). Nothing here talks to the network or the phone; the updater does
// that and tells the screen what to say.
import { mount, unmount } from "svelte";
import UpdateScreen from "./UpdateScreen.svelte";

let host = null;
let api = null;

function ensure() {
  if (api) return api;
  host = document.createElement("div");
  host.id = "app-update-screen";
  document.body.appendChild(host);
  api = mount(UpdateScreen, { target: host });
  return api;
}

window.__appUpdateScreen = {
  show(model) {
    ensure().show(model);
  },
  set(patch) {
    if (api) api.set(patch);
  },
  hide() {
    if (!api) return;
    api.hide();
    const h = host;
    const a = api;
    api = null;
    host = null;
    // Let the slide-out finish before the node goes.
    setTimeout(() => {
      try {
        unmount(a);
      } catch (_e) { /* already gone */ }
      h.remove();
    }, 260);
  },
  isOpen() {
    return !!api;
  },
};
