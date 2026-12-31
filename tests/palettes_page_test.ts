// static/palettes/ is the color legend at /palettes/: house-style tokens,
// 2028.Ai paint colors, the downloadable PNG, and the Dezaemon 2 palette.
// JSON, the ES module and CSS come from lib/palettes.ts.

import { assert, assertEquals } from "@std/assert";
import { decodePng } from "@shmupx/shmup-harbor/png";
import {
  palette2028,
  paletteDataResponse,
  palettes,
  shmupx,
} from "../lib/palettes.ts";
import { directoryTxt, sitemapUrls } from "../lib/project-links.ts";
import { STATIC_INDEXES } from "../lib/static-indexes.ts";

const PAGE = new URL("../static/palettes/index.html", import.meta.url);
const LEGEND = new URL(
  "../static/palettes/shmupx-palette-legend.png",
  import.meta.url,
);

const get = (path: string, method = "GET") =>
  new Request(`https://codemonkey.games${path}`, { method });

Deno.test("the palettes page is a directory index and documents the data endpoints", async () => {
  assert(STATIC_INDEXES.includes("/palettes"));
  assert(sitemapUrls().includes("https://codemonkey.games/palettes/"));
  const html = await Deno.readTextFile(PAGE);
  assert(html.includes('href="/fonts/launcher.css"'));
  assert(html.includes('href="/house-style.css"'));
  assert(html.includes('from "/palettes/palettes.js"'));
  assert(html.includes("/palettes/shmupx.json"));
  assert(html.includes("/palettes/2028.json"));
  assert(html.includes("/palettes/all.json"));
  assert(html.includes("/palettes/palettes.js"));
  assert(html.includes("/palettes/palettes.css"));
  assert(html.includes("import { shmupx, palette2028, palettes }"));
  assert(
    html.includes('from "https://codemonkey.games/palettes/palettes.js"'),
  );
  assert(html.includes("/palettes/shmupx-palette-legend.png"));
  assert(html.includes("/palette.png"));
  assert(html.includes("/palette-sheet.png"));
  assert(html.includes("Dezaemon 2"));
  assert(html.includes("/games/2028-ai?level=foo"));
  assert(html.includes("/palettes-2028"));
  assert(html.includes("/palettes-kyle"));
  assert(html.includes("Generate palette"));
  const main = await Deno.readTextFile(new URL("../main.ts", import.meta.url));
  assert(main.includes('subdomainOf(host) !== "link"'));
  assert(main.includes("paletteDataResponse"));
});

Deno.test("the legend PNG is a dark infographic on disk", async () => {
  const png = await decodePng(await Deno.readFile(LEGEND));
  assertEquals(png.width, 1800);
  assertEquals(png.height, 1480);
  // Top-left pixel is the #0a0a0a ground.
  assertEquals([png.data[0], png.data[1], png.data[2]], [10, 10, 10]);
});

Deno.test("palette JSON, module and CSS answer with CORS from one source", async () => {
  const shmupxRes = paletteDataResponse(get("/palettes/shmupx.json"));
  assertEquals(shmupxRes?.status, 200);
  assertEquals(
    shmupxRes?.headers.get("content-type"),
    "application/json; charset=utf-8",
  );
  assertEquals(shmupxRes?.headers.get("access-control-allow-origin"), "*");
  const shmupxBody = await shmupxRes!.json();
  assertEquals(shmupxBody, shmupx);
  assertEquals(shmupxBody.xbox.accent.hex, "#9cff6b");
  assertEquals(shmupxBody.xbox.line.rgba, "rgba(140,255,110,.28)");
  assertEquals(shmupxBody.nintendo.cabinet.hex, "#d5d5d8");
  assertEquals(shmupxBody.xbox.cabinet, undefined);

  const y2028Res = paletteDataResponse(get("/palettes/2028.json"));
  assertEquals(y2028Res?.status, 200);
  assertEquals(
    y2028Res?.headers.get("content-type"),
    "application/json; charset=utf-8",
  );
  assertEquals(y2028Res?.headers.get("access-control-allow-origin"), "*");
  const y2028Body = await y2028Res!.json();
  assertEquals(y2028Body, palette2028);
  assertEquals(y2028Body[0], {
    name: "2028 gold",
    hex: "#ffd24a",
    usage: "HUD, title contest line, claim panel; also kyle level 3",
  });

  const allRes = paletteDataResponse(get("/palettes/all.json"));
  assertEquals(allRes?.status, 200);
  assertEquals(
    allRes?.headers.get("content-type"),
    "application/json; charset=utf-8",
  );
  assertEquals(allRes?.headers.get("access-control-allow-origin"), "*");
  const allText = await allRes!.text();
  assert(allText.indexOf('"shmupx"') < allText.indexOf('"2028"'));
  assertEquals(JSON.parse(allText), palettes);

  const jsRes = paletteDataResponse(get("/palettes/palettes.js"));
  assertEquals(jsRes?.status, 200);
  assertEquals(
    jsRes?.headers.get("content-type"),
    "text/javascript; charset=utf-8",
  );
  assertEquals(jsRes?.headers.get("access-control-allow-origin"), "*");
  const js = await jsRes!.text();
  assert(js.includes("export const shmupx"));
  assert(js.includes("export const palette2028"));
  assert(js.includes("export const palettes"));
  assert(js.includes("export default palettes"));

  const dtsRes = paletteDataResponse(get("/palettes/palettes.d.ts"));
  assertEquals(dtsRes?.status, 200);
  assertEquals(dtsRes?.headers.get("access-control-allow-origin"), "*");
  const dts = await dtsRes!.text();
  assert(dts.includes("export declare const shmupx"));
  assert(dts.includes("export default palettes"));

  const cssRes = paletteDataResponse(get("/palettes/palettes.css"));
  assertEquals(cssRes?.status, 200);
  assertEquals(cssRes?.headers.get("content-type"), "text/css; charset=utf-8");
  assertEquals(cssRes?.headers.get("access-control-allow-origin"), "*");
  const css = await cssRes!.text();
  assert(css.includes("--shmupx-xbox-accent: #9cff6b;"));
  assert(css.includes("--palette-2028-2028-gold: #ffd24a;"));

  const options = paletteDataResponse(get("/palettes/all.json", "OPTIONS"));
  assertEquals(options?.status, 204);
  assertEquals(options?.headers.get("access-control-allow-origin"), "*");

  assertEquals(paletteDataResponse(get("/palettes/")), null);
  assertEquals(paletteDataResponse(get("/palettes/missing.json")), null);

  const dir = directoryTxt();
  for (
    const path of [
      "/palettes/shmupx.json",
      "/palettes/2028.json",
      "/palettes/all.json",
      "/palettes/palettes.js",
      "/palettes/palettes.d.ts",
      "/palettes/palettes.css",
    ]
  ) {
    assert(dir.includes(path), path);
    assert(sitemapUrls().includes(`https://codemonkey.games${path}`), path);
  }
});
