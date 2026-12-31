// Per-game palettes: /palettes-<game> and /palettes-<game>.json.

import { assert, assertEquals } from "@std/assert";
import {
  gamePaletteResponse,
  generateGamePalette,
  playPathFor,
} from "../lib/game-palettes.ts";
import { palette2028 } from "../lib/palettes.ts";
import { directoryTxt, projectLinkResponse } from "../lib/project-links.ts";

const get = (path: string, host?: string, method = "GET") =>
  new Request(`https://${host ?? "codemonkey.games"}${path}`, {
    method,
    headers: host ? { host } : {},
  });

Deno.test("2028 per-game palette is the curated lib/palettes.ts set", async () => {
  const palette = await generateGamePalette("2028");
  assert(palette);
  assertEquals(palette.source, "curated");
  assertEquals(palette.colors.map((c) => c.hex), palette2028.map((c) => c.hex));
  assertEquals(playPathFor("2028"), "/games/2028-ai?level=foo");
  assertEquals(playPathFor("kyle"), "/games/2028-ai?level=kyle");

  const page = await gamePaletteResponse(get("/palettes-2028"));
  assertEquals(page?.status, 200);
  const html = await page!.text();
  assert(html.includes("#ffd24a"));
  assert(html.includes("/games/2028-ai?level=foo"));
  assert(html.includes("Play 2028.Ai"));

  const json = await gamePaletteResponse(get("/palettes-2028.json"));
  assertEquals(json?.status, 200);
  assertEquals(
    json?.headers.get("content-type"),
    "application/json; charset=utf-8",
  );
  assertEquals(json?.headers.get("access-control-allow-origin"), "*");
  const body = await json!.json();
  assertEquals(body.game, "2028");
  assertEquals(body.colors[0].hex, "#ffd24a");
});

Deno.test("kyle palette is generated from the committed game files", async () => {
  const palette = await generateGamePalette("kyle", true);
  assert(palette);
  assertEquals(palette.source, "generated");
  assert(palette.colors.length > 0);
  assertEquals(
    palette.play,
    "https://codemonkey.games/games/2028-ai?level=kyle",
  );

  const page = await gamePaletteResponse(get("/palettes-kyle"));
  assertEquals(page?.status, 200);
  const html = await page!.text();
  assert(html.includes("Generate palette"));
  assert(html.includes("/games/2028-ai?level=kyle"));
  assert(html.includes('class="swatch"'));

  const json = await gamePaletteResponse(get("/palettes-kyle.json"));
  assertEquals(json?.status, 200);
  assertEquals(json?.headers.get("access-control-allow-origin"), "*");
  const body = await json!.json();
  assertEquals(body.game, "kyle");
  assert(body.colors.length > 0);
});

Deno.test("existing /palettes JSON routes are not captured as game slugs", async () => {
  assertEquals(await gamePaletteResponse(get("/palettes/2028.json")), null);
  assertEquals(await gamePaletteResponse(get("/palettes/")), null);
});

Deno.test("palettes-2028 short link redirects, and directory lists it", async () => {
  const pageRedirect = await gamePaletteResponse(
    get("/palettes-2028", "link.codemonkey.games"),
  );
  assertEquals(pageRedirect?.status, 302);
  assertEquals(
    pageRedirect?.headers.get("location"),
    "https://codemonkey.games/palettes-2028",
  );
  const redirected = projectLinkResponse(
    get("/palettes-2028", "link.codemonkey.games"),
  );
  assertEquals(redirected?.status, 302);
  assertEquals(
    redirected?.headers.get("location"),
    "https://codemonkey.games/palettes-2028",
  );
  const txt = directoryTxt();
  assert(txt.includes("link.codemonkey.games/palettes-2028 "));
  assert(txt.includes("https://codemonkey.games/palettes-2028"));
  assert(txt.includes("/palettes-2028.json"));
});
