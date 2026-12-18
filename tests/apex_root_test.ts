import { assertEquals } from "@std/assert";
import { apexRoot, LAUNCHER_PATH } from "../lib/apex-root.ts";
import { gamemakersRoute } from "../lib/gamemakers.ts";
import { dirIndexRedirect } from "../lib/static-indexes.ts";

const get = (url: string, host?: string, method = "GET") =>
  new Request(url, { method, headers: host ? { host } : {} });

Deno.test("codemonkey.games/ and www. are the staff roll", () => {
  for (const host of ["codemonkey.games", "www.codemonkey.games", "CodeMonkey.Games:443"]) {
    assertEquals(apexRoot(get("https://x/", host)), { kind: "staffroll" });
    assertEquals(apexRoot(get("https://x/index.html", host)), { kind: "staffroll" });
    assertEquals(apexRoot(get("https://x/", host, "HEAD")), { kind: "staffroll" });
  }
});

Deno.test("a root URL with a query is the launcher's, so it goes to /launcher", () => {
  assertEquals(LAUNCHER_PATH, "/launcher");
  assertEquals(apexRoot(get("https://codemonkey.games/?debug=1&builder=AB12")), {
    kind: "redirect",
    location: "/launcher?debug=1&builder=AB12",
  });
});

Deno.test("?demo=2 on the root is demo cartridge 2, Squirrel Nuts, at /nora/", () => {
  for (const host of ["codemonkey.games", "www.codemonkey.games"]) {
    assertEquals(apexRoot(get("https://x/?demo=2", host)), {
      kind: "redirect",
      location: "/nora/",
    });
  }
  assertEquals(apexRoot(get("https://codemonkey.games/?demo=2&debug=1")), {
    kind: "redirect",
    location: "/nora/",
  });
  // A cartridge without a page of its own, and the inherited names on a
  // plain object, still go on to the launcher.
  for (const q of ["?demo=9", "?demo=toString", "?demo=", "?demo=__proto__"]) {
    assertEquals(apexRoot(get(`https://codemonkey.games/${q}`)), {
      kind: "redirect",
      location: LAUNCHER_PATH + q,
    });
  }
});

Deno.test("every other root keeps the launcher", () => {
  // Packaged apps and dev, a LAN address, subdomains (answered first anyway).
  for (const host of ["localhost:8000", "127.0.0.1:8000", "192.168.1.5:8000", "foo.codemonkey.games", "gamemakers.codemonkey.games", "staffroll.codemonkey.games"]) {
    assertEquals(apexRoot(get("http://x/", host)), null, host);
  }
  // Only the root, only GET and HEAD.
  assertEquals(apexRoot(get("https://codemonkey.games/editor/")), null);
  assertEquals(apexRoot(get("https://codemonkey.games/launcher")), null);
  assertEquals(apexRoot(get("https://codemonkey.games/", undefined, "POST")), null);
});

Deno.test("gamemakers.codemonkey.games passes the staff roll's names on to the apex page", () => {
  for (const path of ["/staffroll", "/staffroll/", "/staff-roll", "/credits"]) {
    assertEquals(gamemakersRoute("gamemakers.codemonkey.games", path), null, path);
  }
  assertEquals(dirIndexRedirect("/credits"), "/staffroll/");
  assertEquals(dirIndexRedirect("/staff-roll"), "/staffroll/");
  assertEquals(dirIndexRedirect("/staffroll"), "/staffroll/");
  // Its own root stays the meetings list.
  assertEquals(gamemakersRoute("gamemakers.codemonkey.games", "/")?.kind, "index");
});

Deno.test("the installed app starts on the launcher", async () => {
  const m = JSON.parse(await Deno.readTextFile(new URL("../static/app-icons/manifest.webmanifest", import.meta.url)));
  assertEquals(m.start_url, "/launcher");
  assertEquals(m.id, "/");
});
