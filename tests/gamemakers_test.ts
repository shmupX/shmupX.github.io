// The Friday meeting flyers (lib/gamemakers.ts, wired in main.ts).

import { assertEquals } from "@std/assert";
import {
  GAMEMAKERS_FLYERS,
  gamemakersRoute,
  latestFlyer,
  serveGamemakers,
} from "../lib/gamemakers.ts";

const SUB = "gamemakers.codemonkey.games";
const APEX = "codemonkey.games";

Deno.test("gamemakers: the subdomain root goes to the newest flyer", () => {
  assertEquals(gamemakersRoute(SUB, "/"), {
    kind: "redirect",
    location: `/${latestFlyer()}.md`,
  });
});

Deno.test("gamemakers: a flyer is served on the subdomain and the apex", () => {
  assertEquals(gamemakersRoute(SUB, "/121126.md"), {
    kind: "flyer",
    id: "121126",
  });
  assertEquals(gamemakersRoute(APEX, "/gamemakers/121126.md"), {
    kind: "flyer",
    id: "121126",
  });
  assertEquals(gamemakersRoute(SUB, "/gamemakers/121126.md"), {
    kind: "flyer",
    id: "121126",
  });
});

Deno.test("gamemakers: other paths and hosts pass through", () => {
  assertEquals(gamemakersRoute(APEX, "/"), null);
  assertEquals(gamemakersRoute(APEX, "/121126.md"), null);
  assertEquals(gamemakersRoute("2028.codemonkey.games", "/121126.md"), null);
  assertEquals(gamemakersRoute(SUB, "/999999.md"), null);
  assertEquals(gamemakersRoute(SUB, "/../main.md"), null);
  assertEquals(gamemakersRoute(SUB, "/editor/"), null);
});

Deno.test("gamemakers: /gamemakers/ goes to the newest flyer", () => {
  assertEquals(gamemakersRoute(APEX, "/gamemakers/"), {
    kind: "redirect",
    location: `/gamemakers/${latestFlyer()}.md`,
  });
});

Deno.test("gamemakers: the list matches static/gamemakers/", async () => {
  const onDisk: string[] = [];
  for await (
    const entry of Deno.readDir(
      new URL("../static/gamemakers/", import.meta.url),
    )
  ) {
    if (entry.isFile && entry.name.endsWith(".md")) {
      onDisk.push(entry.name.slice(0, -3));
    }
  }
  assertEquals(onDisk.sort(), [...GAMEMAKERS_FLYERS].sort());
});

Deno.test("gamemakers: a flyer is served as UTF-8 plain text", async () => {
  const res = await serveGamemakers({ kind: "flyer", id: "121126" }, "GET");
  assertEquals(res?.status, 200);
  assertEquals(res?.headers.get("content-type"), "text/plain; charset=utf-8");
  const text = await res!.text();
  assertEquals(text.includes("FRI 12.11.26"), true);
});
