// GrkBot Termux actions page at /actions (static/actions/).
//
// Run with: deno test tests/actions_page_test.ts

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { sitemapUrls } from "../lib/project-links.ts";
import { RESERVED_NAMES } from "../lib/short-links.ts";
import { dirIndexRedirect, STATIC_INDEXES } from "../lib/static-indexes.ts";

const PAGE = new URL("../static/actions/index.html", import.meta.url);
const INSTALL = new URL("../static/actions/install.sh", import.meta.url);
const CONF = new URL("../static/actions/actions.conf.example", import.meta.url);

const html = (await Deno.readTextFile(PAGE)).replaceAll("\r\n", "\n");
const install = await Deno.readTextFile(INSTALL);
const conf = await Deno.readTextFile(CONF);

const SCRIPTS = [
  "lib.sh",
  "install.sh",
  "backup-screenshots.sh",
  "clip-to-gist.sh",
  "clip-qr.sh",
  "send-clip-to-legion.sh",
  "share-clip.sh",
  "open-nearby.sh",
  "send-latest-screenshot.sh",
  "phone-status.sh",
  "grkbot-menu.sh",
];

Deno.test("/actions is registered and canonicalises to the trailing slash", () => {
  assert(STATIC_INDEXES.includes("/actions"));
  assertEquals(dirIndexRedirect("/actions"), "/actions/");
  assertEquals(dirIndexRedirect("/actions/"), null);
  assertEquals(dirIndexRedirect("/actions/install.sh"), null);
  assert(RESERVED_NAMES.has("actions"));
});

Deno.test("the actions page lists the installer and every action", () => {
  assertStringIncludes(
    html,
    "<title>GrkBot actions · codemonkey.games</title>",
  );
  assertStringIncludes(html, 'name="viewport"');
  assertStringIncludes(
    html,
    "curl -fsSL https://codemonkey.games/actions/install.sh | bash",
  );
  assertStringIncludes(html, 'id="copy-install"');
  for (
    const name of [
      "Backup Screenshots",
      "Clip to Gist",
      "Clip QR",
      "Send Clip to Legion",
      "Share Clip",
      "Open Nearby",
      "Send Latest Screenshot",
      "Phone Status",
      "GrkBot Menu",
    ]
  ) {
    assertStringIncludes(html, name);
  }
  assertStringIncludes(html, "Termux:Widget");
  assertStringIncludes(html, "Termux:API");
  assertStringIncludes(html, "ssh-keygen");
  assertStringIncludes(html, "ssh-copy-id");
});

Deno.test("install.sh, config template, and action scripts are present", async () => {
  assertStringIncludes(
    install,
    "curl -fsSL https://codemonkey.games/actions/install.sh | bash",
  );
  assertStringIncludes(
    install,
    "pkg install -y rsync openssh termux-api gh jq qrencode curl",
  );
  assertStringIncludes(install, "never overwrites");
  assertStringIncludes(conf, "TARGETS=");
  assertStringIncludes(conf, "LEGION_URL=");
  assertStringIncludes(conf, "NEARBY_URL=");
  for (const name of SCRIPTS) {
    const stat = await Deno.stat(
      new URL(`../static/actions/${name}`, import.meta.url),
    );
    assert(stat.isFile, name);
  }
  const urls = sitemapUrls();
  assert(urls.includes("https://codemonkey.games/actions/"));
});
