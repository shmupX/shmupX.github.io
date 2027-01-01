// SpriteX visualizer Happy New Year mode: name parsing + /visualizer/<name>
// routing helpers (lib/visualizer-page.ts), plus the static page markers the
// lower-third needs.
//
// Run with: deno test tests/visualizer_page_test.ts

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { RESERVED_NAMES } from "../lib/short-links.ts";
import { STATIC_INDEXES } from "../lib/static-indexes.ts";
import {
  escapeHtml,
  isVisualizerNamePath,
  NYE_NAME_MAX,
  parseVisualizerName,
  visualizerNameFromUrl,
} from "../lib/visualizer-page.ts";

const PAGE = new URL("../static/visualizer/index.html", import.meta.url);
const CSS = new URL("../static/visualizer/style.css", import.meta.url);
const JS = new URL("../static/visualizer/visualizer.js", import.meta.url);

const html = (await Deno.readTextFile(PAGE)).replaceAll("\r\n", "\n");
const css = (await Deno.readTextFile(CSS)).replaceAll("\r\n", "\n");
const js = (await Deno.readTextFile(JS)).replaceAll("\r\n", "\n");

Deno.test("/visualizer is a directory index and a reserved short-link name", () => {
  assert(STATIC_INDEXES.includes("/visualizer"));
  assert(RESERVED_NAMES.has("visualizer"));
});

Deno.test("isVisualizerNamePath accepts only personalisation segments", () => {
  assertEquals(isVisualizerNamePath("/visualizer/dinglehead"), true);
  assertEquals(isVisualizerNamePath("/visualizer/dinglehead/"), true);
  assertEquals(isVisualizerNamePath("/visualizer/happy-new-year"), true);
  assertEquals(isVisualizerNamePath("/visualizer/"), false);
  assertEquals(isVisualizerNamePath("/visualizer"), false);
  assertEquals(isVisualizerNamePath("/visualizer/style.css"), false);
  assertEquals(isVisualizerNamePath("/visualizer/visualizer.js"), false);
  assertEquals(isVisualizerNamePath("/visualizer/index.html"), false);
  assertEquals(isVisualizerNamePath("/visualizer/sprites"), false);
  assertEquals(isVisualizerNamePath("/visualizer/sprites/pack.json"), false);
  assertEquals(isVisualizerNamePath("/other/dinglehead"), false);
});

Deno.test("parseVisualizerName decodes, spaces, caps, and cleans", () => {
  assertEquals(parseVisualizerName("dinglehead"), "dinglehead");
  assertEquals(parseVisualizerName("dingo-head"), "dingo head");
  assertEquals(parseVisualizerName("dingo_head"), "dingo head");
  assertEquals(parseVisualizerName("hello%20world"), "hello world");
  assertEquals(parseVisualizerName("  spaced  name  "), "spaced name");
  assertEquals(
    parseVisualizerName("a".repeat(NYE_NAME_MAX + 8)).length,
    NYE_NAME_MAX,
  );
  assertEquals(
    parseVisualizerName("super-long-celebration-name"),
    "super long celebration",
  );
  assertEquals(parseVisualizerName(""), "");
});

Deno.test("escapeHtml escapes markup characters", () => {
  assertEquals(
    escapeHtml(`<"&'>`),
    "&lt;&quot;&amp;&#39;&gt;",
  );
});

Deno.test("visualizerNameFromUrl prefers path, then ?name=", () => {
  assertEquals(
    visualizerNameFromUrl("/visualizer/dinglehead", ""),
    "dinglehead",
  );
  assertEquals(
    visualizerNameFromUrl("/visualizer/dingo-head/", ""),
    "dingo head",
  );
  assertEquals(
    visualizerNameFromUrl("/visualizer/", "?name=from-query"),
    "from query",
  );
  assertEquals(
    visualizerNameFromUrl("/visualizer/path-name", "?name=query-name"),
    "path name",
  );
  assertEquals(visualizerNameFromUrl("/visualizer/", ""), "");
  assertEquals(visualizerNameFromUrl("/visualizer/style.css", ""), "");
});

Deno.test("the visualizer page ships the NYE lower-third and absolute assets", () => {
  assertStringIncludes(html, 'id="nye"');
  assertStringIncludes(html, 'id="nye-name"');
  assertStringIncludes(html, 'id="nye-fx"');
  assertStringIncludes(html, 'class="nye-badge"');
  assertStringIncludes(html, "2027");
  assertStringIncludes(html, "HAPPY NEW YEAR");
  assertStringIncludes(html, '<base href="/visualizer/">');
  assertStringIncludes(html, 'href="/visualizer/style.css"');
  assertStringIncludes(html, 'src="/visualizer/visualizer.js"');
  assertStringIncludes(css, "#nye");
  assertStringIncludes(css, ".nye-bar");
  assertStringIncludes(js, "initNyeBanner");
  assertStringIncludes(js, "updateNye");
  assertStringIncludes(js, "visualizerNameFromLocation");
  assertStringIncludes(js, "burstNye");
});
