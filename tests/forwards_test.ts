// lib/forwards.ts: the short links main.ts answers with a 302 ahead of
// staticFiles() and the routes, so a forward named like a real page would
// quietly hide that page. Checked against static/ and routes/ here.

import { assert, assertEquals } from "@std/assert";
import { forwardFor, FORWARDS } from "../lib/forwards.ts";

Deno.test("forwardFor answers each short link, with or without a trailing slash", () => {
  assertEquals(forwardFor("/dp"), "https://easierbycode.com/dp.png");
  assertEquals(forwardFor("/dp/"), "https://easierbycode.com/dp.png");
  assertEquals(forwardFor("/switch2"), "https://easierbycode.com/switch2");
  assertEquals(forwardFor("/switch2/"), "https://easierbycode.com/switch2");
});

Deno.test("forwardFor leaves every other path alone", () => {
  for (
    const path of ["/", "/switch", "/switch/", "/dpx", "/dp/x", "/editor/"]
  ) {
    assertEquals(forwardFor(path), null, path);
  }
  assertEquals(forwardFor("/toString"), null);
  assertEquals(forwardFor("/constructor"), null);
});

Deno.test("every forward is a single segment pointing at an absolute https URL", () => {
  for (const [path, to] of Object.entries(FORWARDS)) {
    assert(/^\/[^/]+$/.test(path), `${path} is one path segment`);
    assertEquals(new URL(to).protocol, "https:", `${path} → ${to}`);
  }
});

Deno.test("no forward shadows a page under static/ or routes/", async () => {
  for (const dir of ["../static/", "../routes/"]) {
    const names = new Set<string>();
    for await (const entry of Deno.readDir(new URL(dir, import.meta.url))) {
      names.add(entry.name.replace(/\.[^.]+$/, ""));
    }
    for (const path of Object.keys(FORWARDS)) {
      assert(
        !names.has(path.slice(1)),
        `${path} is also ${dir}${path.slice(1)}`,
      );
    }
  }
});
