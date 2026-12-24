// The shmupX guide page (static/guide/index.html): eight slides in the 28 s
// video, jumped by the overlay ◀ ▶ / dots, swipe and the arrow keys, plus
// the Web Audio OSD that follows the BGM once sound is on.
//
// Run with: deno test tests/guide_page_test.ts

import { assert, assertEquals, assertStringIncludes } from "@std/assert";

const html = (await Deno.readTextFile(
  new URL("../static/guide/index.html", import.meta.url),
)).replaceAll("\r\n", "\n");

Deno.test("guide page seeks the eight fully-visible slide starts", () => {
  assertStringIncludes(
    html,
    "const SLIDE_AT = [0, 4.1, 7.6, 11.1, 14.6, 18.1, 21.6, 25.1]",
  );
  assertStringIncludes(html, 'id="prev"');
  assertStringIncludes(html, 'id="next"');
  assertStringIncludes(html, 'id="dots"');
  assertStringIncludes(html, "ArrowRight");
  assertStringIncludes(html, "ArrowLeft");
  assertStringIncludes(html, 'gesture.swipe = dx < 0 ? "next" : "prev"');
  assertStringIncludes(html, "touch-action: pan-y");
});

Deno.test("guide page keeps a tap for sound and does not toggle on a swipe or the pager", () => {
  assertStringIncludes(html, 'e.target.closest(".pager, .sound")');
  assertStringIncludes(html, "if (!g.moved) tap()");
  assertStringIncludes(html, 'sound.addEventListener("click"');
  assert(!html.includes('video.addEventListener("click", tap)'));
});

Deno.test("guide page drives OSD custom properties from the video analyser", () => {
  assertStringIncludes(html, "createMediaElementSource");
  assertStringIncludes(html, "createAnalyser");
  assertStringIncludes(html, "analyser.connect(gain)");
  assertStringIncludes(html, "gain.connect(actx.destination)");
  assertStringIncludes(html, "--bass");
  assertStringIncludes(html, "--beat");
  assertStringIncludes(html, "prefers-reduced-motion");
  assertEquals(html.includes("createMediaElementSource(video)"), true);
});
