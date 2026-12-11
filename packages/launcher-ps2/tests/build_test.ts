import { assert, assertEquals } from "@std/assert";
import { fromFileUrl, join } from "@std/path";
import { readIsoFiles } from "@shmupx/shmup-harbor/iso9660";
import { buildLauncherPs2, DISC_BOOT } from "../lib/build.ts";
import { consoleText, safeSlug } from "../lib/catalog.ts";
import { unzip } from "../lib/unzip.ts";

const ROOT = fromFileUrl(new URL("../../../", import.meta.url));
const FAKE_ELF = new TextEncoder().encode("\x7fELF athena");
const quiet = () => {};

Deno.test("text the console's fonts can draw", () => {
  assertEquals(consoleText("SH'M↑ PARTY"), "SH'M^ PARTY");
  assertEquals(consoleText("1-4 players · attract"), "1-4 players - attract");
  assertEquals(consoleText("Pokémon"), "Pokemon");
  assertEquals(safeSlug("95-demo"), "95_demo");
  assertEquals(safeSlug("SQUAD"), "squad");
});

Deno.test("builds the USB folder, the zip and the disc, with squad on them", async () => {
  const out = await Deno.makeTempDir({ prefix: "cmg-ps2-" });
  try {
    const result = await buildLauncherPs2({
      root: ROOT,
      outDir: out,
      games: ["squad"],
      zip: true,
      iso: true,
      athenaBytes: FAKE_ELF,
      log: quiet,
    });
    const paths = result.files.map((f) => f.path);
    for (
      const want of [
        "SYSTEM.CNF",
        "athena.elf",
        "athena.ini",
        "main.js",
        "catalog.json",
        "fonts/orbitron.ttf",
        "fonts/sharetechmono.ttf",
        "games/squad/athena.elf",
        "games/squad/main.js",
        "games/squad/cmg.json",
        "games/squad/assets/game.json",
      ]
    ) assert(paths.includes(want), `missing ${want}`);
    assert(
      !paths.includes("games/squad/SYSTEM.CNF"),
      "a game's SYSTEM.CNF is dropped",
    );

    const read = (p: string) =>
      Deno.readTextFile(join(out, "CMG", ...p.split("/")));
    assert((await read("athena.ini")).includes('default_script = "main.js"'));
    assert((await read("main.js")).includes("function cmgFrame()"));
    assert((await read("games/squad/main.js")).startsWith("if (typeof IOP"));
    const catalog = JSON.parse(await read("catalog.json"));
    assert(catalog.eshop.length > 0);
    for (const e of catalog.eshop) {
      assert(
        /^[\x20-\x7e]*$/.test(e.title + e.sub),
        `${e.id} has text the console cannot draw`,
      );
      if (e.icon) assert(paths.includes(e.icon), `${e.id}'s icon is staged`);
    }

    const zipped = await unzip(await Deno.readFile(result.zipPath!));
    assertEquals(zipped.length, result.files.length);
    assert(zipped.every((e) => e.path.startsWith("CMG/")));

    const disc = readIsoFiles(await Deno.readFile(result.isoPath!)).map((f) =>
      f.path
    );
    assert(disc.includes("ATHENA.INI"));
    assert(disc.includes(DISC_BOOT));
    assert(disc.includes("main.js"));
    assert(disc.includes("games/squad/athena.elf"));
  } finally {
    await Deno.remove(out, { recursive: true });
  }
});
