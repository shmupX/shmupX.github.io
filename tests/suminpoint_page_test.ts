// The foo story page at /suminpoint (static/suminpoint/): five stages, two
// cutscenes each, plus a copyable JSON block and story.json. The words are
// the compact form of shmupX/levels/foo storyData.
//
// Run with: deno test tests/suminpoint_page_test.ts

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { sitemapUrls } from "../lib/project-links.ts";
import { dirIndexRedirect, STATIC_INDEXES } from "../lib/static-indexes.ts";

const PAGE = new URL("../static/suminpoint/index.html", import.meta.url);
const STORY = new URL("../static/suminpoint/story.json", import.meta.url);

const html = (await Deno.readTextFile(PAGE)).replaceAll("\r\n", "\n");
const storyText = (await Deno.readTextFile(STORY)).replaceAll("\r\n", "\n");
const story = JSON.parse(storyText) as string[][];

function wordsOnPage(source: string): string[] {
  return [...source.matchAll(/<p class="words">([\s\S]*?)<\/p>/g)].map((m) =>
    m[1]
  );
}

function jsonBlock(source: string): string {
  const m = source.match(/<pre id="story-json">([\s\S]*?)<\/pre>/);
  if (!m) throw new Error("story JSON block missing from the page");
  return m[1].replace(/^\n/, "").replace(/\n$/, "") + "\n";
}

Deno.test("/suminpoint is registered and canonicalises to the trailing slash", () => {
  assert(STATIC_INDEXES.includes("/suminpoint"));
  assertEquals(dirIndexRedirect("/suminpoint"), "/suminpoint/");
  assertEquals(dirIndexRedirect("/suminpoint/"), null);
  assertEquals(dirIndexRedirect("/suminpoint/story.json"), null);
});

Deno.test("story.json is five stages of two cutscene lines", () => {
  assertEquals(story.length, 5);
  for (const [i, stage] of story.entries()) {
    assertEquals(stage.length, 2, `stage ${i + 1}`);
    for (const line of stage) assertEquals(typeof line, "string");
  }
});

Deno.test("the page shows every story line verbatim", () => {
  const shown = wordsOnPage(html);
  assertEquals(shown, story.flat());
});

Deno.test("the copyable JSON block matches story.json", () => {
  assertEquals(jsonBlock(html), storyText);
  assertStringIncludes(html, 'id="copy-json"');
  assertStringIncludes(html, "/suminpoint/story.json");
});

Deno.test("the sitemap lists /suminpoint/", () => {
  assert(sitemapUrls().includes("https://codemonkey.games/suminpoint/"));
});
