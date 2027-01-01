// Guest Wi-Fi QR page at /wifi (static/wifi/): a phone-friendly page that
// shows the join QR and nothing else. The PNG is served as-is; this test
// never decodes it.
//
// Run with: deno test tests/wifi_page_test.ts

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { sitemapUrls } from "../lib/project-links.ts";
import { RESERVED_NAMES } from "../lib/short-links.ts";
import { dirIndexRedirect, STATIC_INDEXES } from "../lib/static-indexes.ts";

const PAGE = new URL("../static/wifi/index.html", import.meta.url);
const QR = new URL("../static/wifi/wifi-qr.png", import.meta.url);

const html = (await Deno.readTextFile(PAGE)).replaceAll("\r\n", "\n");

Deno.test("/wifi is registered and canonicalises to the trailing slash", () => {
  assert(STATIC_INDEXES.includes("/wifi"));
  assertEquals(dirIndexRedirect("/wifi"), "/wifi/");
  assertEquals(dirIndexRedirect("/wifi/"), null);
  assertEquals(dirIndexRedirect("/wifi/wifi-qr.png"), null);
  assert(RESERVED_NAMES.has("wifi"));
});

Deno.test("the Wi-Fi page is phone-friendly, noindex, and shows the QR", () => {
  assertStringIncludes(html, "<title>Wi-Fi: Fbi_Van</title>");
  assertStringIncludes(html, '<meta name="robots" content="noindex">');
  assertStringIncludes(html, 'name="viewport"');
  assertStringIncludes(html, 'href="wifi-qr.png"');
  assertStringIncludes(html, 'src="wifi-qr.png"');
  assertStringIncludes(html, "Scan to join Fbi_Van");
  assertEquals(html.includes("password"), false);
  assertEquals(html.includes("Password"), false);
});

Deno.test("the Wi-Fi QR PNG is present and unlisted from the sitemap", async () => {
  const stat = await Deno.stat(QR);
  assert(stat.isFile);
  assert(stat.size > 0);
  const urls = sitemapUrls();
  assertEquals(urls.includes("https://codemonkey.games/wifi/"), false);
});
