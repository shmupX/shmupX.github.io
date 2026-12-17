import { mount } from "svelte";
import App from "./App.svelte";

// The build's version (scripts/build-genius.ts): the same on codemonkey.games
// and easierbycode.com when both copies come from the same source. It is in
// version.json beside this file too.
// deno-lint-ignore no-undef
const version = typeof __GENIUS_VERSION__ === "string" ? __GENIUS_VERSION__ : "dev";
document.documentElement.dataset.geniusVersion = version;
console.info(`Genius Avenue ${version}`);

const target = document.getElementById("app");
if (target) mount(App, { target });
