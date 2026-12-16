// The Friday meeting flyers (lib/gamemakers.ts, wired in main.ts).

import { assertEquals, assertStringIncludes } from "@std/assert";
import {
  flyerLabel,
  gamemakersRoute,
  handleGamemakers,
  renderMarkdown,
} from "../lib/gamemakers.ts";
import { FLYERS, SPRINTS } from "../lib/gamemakers-flyers.ts";
import {
  moduleSource,
  readFlyers,
  readSprints,
} from "../scripts/build-gamemakers.ts";

const SUB = "gamemakers.codemonkey.games";
const APEX = "codemonkey.games";

function get(url: string, host?: string): Response | null {
  const headers = host ? { host } : undefined;
  return handleGamemakers(new Request(url, { headers }));
}

Deno.test("gamemakers: routes on the subdomain and under /gamemakers/", () => {
  assertEquals(gamemakersRoute(SUB, "/"), { kind: "index", base: "" });
  assertEquals(gamemakersRoute(SUB, "/121126"), {
    kind: "page",
    base: "",
    id: "121126",
  });
  assertEquals(gamemakersRoute(SUB, "/121126/"), {
    kind: "page",
    base: "",
    id: "121126",
  });
  assertEquals(gamemakersRoute(SUB, "/121126.md"), {
    kind: "raw",
    id: "121126",
  });
  assertEquals(gamemakersRoute(APEX, "/gamemakers/"), {
    kind: "index",
    base: "/gamemakers",
  });
  assertEquals(gamemakersRoute(APEX, "/gamemakers/121126"), {
    kind: "page",
    base: "/gamemakers",
    id: "121126",
  });
  assertEquals(gamemakersRoute(APEX, "/gamemakers/121126/README.md"), {
    kind: "raw",
    id: "121126",
  });
});

Deno.test("gamemakers: other paths and hosts pass through", () => {
  assertEquals(gamemakersRoute(APEX, "/"), null);
  assertEquals(gamemakersRoute(APEX, "/121126"), null);
  assertEquals(gamemakersRoute("2028.codemonkey.games", "/121126"), null);
  assertEquals(gamemakersRoute(SUB, "/999999"), null);
  assertEquals(gamemakersRoute(SUB, "/style-guide/"), null);
});

Deno.test("gamemakers: the host comes from the URL when no header names it", async () => {
  const res = get("https://gamemakers.codemonkey.games/121126");
  assertEquals(res?.status, 200);
  assertEquals(res?.headers.get("content-type"), "text/html; charset=utf-8");
  const html = await res!.text();
  assertStringIncludes(html, "<title>FRI 12.11.26 · Game Makers</title>");
  assertStringIncludes(html, "/house-style.css");
  assertStringIncludes(html, 'href="#shipped"');
});

Deno.test("gamemakers: the index lists each week with a # link", async () => {
  const html = await get("https://x/", SUB)!.text();
  assertStringIncludes(html, '<li id="121126">');
  assertStringIncludes(html, 'href="#121126"');
  assertStringIncludes(html, 'href="/121126"');
});

Deno.test("gamemakers: the raw README is plain text", async () => {
  const res = get("https://codemonkey.games/gamemakers/121126.md");
  assertEquals(res?.headers.get("content-type"), "text/plain; charset=utf-8");
  assertEquals(await res!.text(), FLYERS["121126"]);
});

Deno.test("gamemakers: flyerLabel names the weekday", () => {
  assertEquals(flyerLabel("121126"), "FRI 12.11.26");
  assertEquals(flyerLabel("121826"), "FRI 12.18.26");
});

Deno.test("gamemakers: markdown escapes and keeps only safe links", () => {
  const html = renderMarkdown(
    "### Hi <b>\n- [ok](https://a.b/c) [bad](javascript:x) `c<d`",
  );
  assertStringIncludes(html, 'id="hi-b"');
  assertStringIncludes(html, "&lt;b&gt;");
  assertStringIncludes(html, '<a href="https://a.b/c">ok</a>');
  assertStringIncludes(html, "[bad](javascript:x)");
  assertStringIncludes(html, "<code>c&lt;d</code>");
});

Deno.test("gamemakers: the embedded flyers match static/gamemakers/", async () => {
  const onDisk = moduleSource(await readFlyers(), await readSprints());
  const committed = await Deno.readTextFile(
    new URL("../lib/gamemakers-flyers.ts", import.meta.url),
  );
  assertEquals(committed, onDisk);
});

Deno.test("gamemakers: every sprint's notes on one page, linked from the index", async () => {
  assertEquals(gamemakersRoute(SUB, "/sprints"), { kind: "sprints", base: "" });
  assertEquals(gamemakersRoute(APEX, "/gamemakers/sprints/"), {
    kind: "sprints",
    base: "/gamemakers",
  });
  assertEquals(gamemakersRoute(SUB, "/sprints.md"), { kind: "sprints-raw" });
  const page = await get("https://gamemakers.codemonkey.games/sprints")!.text();
  for (const n of [0, 1, 2, 3]) {
    assertStringIncludes(page, `id="sprint-${n}"`);
  }
  const raw = get("https://gamemakers.codemonkey.games/sprints.md")!;
  assertEquals(await raw.text(), SPRINTS);
  const index = await get("https://gamemakers.codemonkey.games/")!.text();
  assertStringIncludes(index, `href="/sprints"`);
});
