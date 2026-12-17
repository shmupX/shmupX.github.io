// Where codemonkey.games lives, as seen from the page. The codemonkey.games
// build sets it to "" (same origin); the copy hosted at easierbycode.com/genius
// sets it to "https://codemonkey.games", so the sprite sheet, the launcher's
// icon, the game cabinets and the "Enter codemonkey.games" link still point
// at codemonkey.games. scripts/build-genius.ts defines __GENIUS_SITE__.
// deno-lint-ignore no-undef
export const SITE = typeof __GENIUS_SITE__ === "string" ? __GENIUS_SITE__ : "";

// A root path on codemonkey.games ("/games/...") as a link from this page.
export const site = (path) => SITE + path;
