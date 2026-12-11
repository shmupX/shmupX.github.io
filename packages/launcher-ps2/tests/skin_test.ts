import { assert, assertEquals } from "@std/assert";
import { buildSkinScript } from "../lib/skin.ts";
import { fakeConsole, loadSkin, press } from "./fake_athena.ts";

const CATALOG = JSON.stringify({
  version: "test",
  eshop: [
    {
      id: "squad",
      kind: "web",
      shelf: "ps2",
      title: "SQUAD",
      sub: "",
      players: 2,
      size: "1 MB",
      icon: null,
    },
    {
      id: "2019",
      kind: "web",
      shelf: "ps2",
      title: "2019",
      sub: "PS2 build",
      players: 1,
      size: "2 MB",
      icon: "icons/2019.png",
    },
    {
      id: "zunkyou",
      kind: "arcade",
      shelf: null,
      title: "ZUNZUNKYOU",
      sub: "",
      players: 2,
      size: null,
      icon: null,
    },
  ],
  games: [],
});

function usbConsole() {
  return fakeConsole("mass0:/CMG", {
    "mass0:/CMG/athena.elf": "",
    "mass0:/CMG/main.js": "",
    "mass0:/CMG/fonts/orbitron.ttf": "",
    "mass0:/CMG/fonts/sharetechmono.ttf": "",
    "mass0:/CMG/catalog.json": CATALOG,
    "mass0:/CMG/icons/2019.png": "",
    "mass0:/CMG/games/squad/athena.elf": "",
    "mass0:/CMG/games/squad/main.js": "",
    "mass0:/CMG/games/squad/cmg.json": JSON.stringify({
      id: "squad",
      title: "SQUAD",
      players: 2,
    }),
    "mass0:/CMG/games/notagame/readme.txt": "",
    "mass0:/APPS/ULE.ELF": "",
    "mass0:/APPS/OPL/OPNPS2LD.ELF": "",
  });
}

async function boot() {
  const ps2 = usbConsole();
  const skin = loadSkin(await buildSkinScript({ version: "test" }), ps2);
  skin.boot();
  skin.frame();
  return { ps2, skin };
}

Deno.test("the skin finds the games and apps on the stick", async () => {
  const { ps2, skin } = await boot();
  assert(ps2.draws > 50, "the dashboard drew");
  assert(
    ps2.printed.includes("GAMES") && ps2.printed.includes("codemonkey.games"),
  );
  assertEquals(skin.state.games.map((g) => g.elf), [
    "mass0:/CMG/games/squad/athena.elf",
  ]);
  assertEquals(skin.state.games[0].title, "SQUAD");
  const apps = skin.state.apps.map((a) => a.title).sort();
  assertEquals(apps, ["Open PS2 Loader", "uLaunchELF"]);
});

Deno.test("Games > SQUAD starts that game's athena.elf", async () => {
  const { ps2, skin } = await boot();
  assertEquals(skin.state.screen, "dashboard");
  press(skin, ps2, "CROSS");
  assertEquals(skin.state.screen, "games");
  press(skin, ps2, "CROSS");
  for (let i = 0; i < 4; i++) skin.frame();
  assertEquals(ps2.launched, ["mass0:/CMG/games/squad/athena.elf"]);
});

Deno.test("the eShop marks what is on the console and launches it", async () => {
  const { ps2, skin } = await boot();
  press(skin, ps2, "DOWN");
  press(skin, ps2, "CROSS");
  assertEquals(skin.state.screen, "eshop");
  assert(ps2.printed.includes("PLAY"), "squad is marked as installed");
  // 2019 is a PS2 build that is not on the stick: a toast, no launch.
  press(skin, ps2, "DOWN");
  press(skin, ps2, "CROSS");
  assertEquals(ps2.launched, []);
  assert(String(skin.state.toast).includes("CMG/games"));
  press(skin, ps2, "UP");
  press(skin, ps2, "CROSS");
  for (let i = 0; i < 4; i++) skin.frame();
  assertEquals(ps2.launched, ["mass0:/CMG/games/squad/athena.elf"]);
});

Deno.test("Settings change the theme and are saved beside the launcher", async () => {
  const { ps2, skin } = await boot();
  press(skin, ps2, "DOWN");
  press(skin, ps2, "DOWN");
  press(skin, ps2, "CROSS");
  assertEquals(skin.state.screen, "settings");
  press(skin, ps2, "RIGHT");
  assertEquals(skin.state.settings.theme, "xbox360");
  press(skin, ps2, "RIGHT");
  assertEquals(skin.state.settings.theme, "nintendo");
  const saved = JSON.parse(
    ps2.files.get("mass0:/CMG/cmg-settings.json") ?? "{}",
  );
  assertEquals(saved.theme, "nintendo");
  // Every screen draws in every theme.
  for (const theme of ["xbox", "xbox360", "nintendo"]) {
    skin.state.settings.theme = theme;
    press(skin, ps2, "RIGHT");
    for (let i = 0; i < 4; i++) press(skin, ps2, "R2");
  }
  press(skin, ps2, "CIRCLE");
  assertEquals(skin.state.screen, "dashboard");
});

Deno.test("System lists homebrew and leaves to the browser", async () => {
  const { ps2, skin } = await boot();
  for (let i = 0; i < 3; i++) press(skin, ps2, "DOWN");
  press(skin, ps2, "CROSS");
  assertEquals(skin.state.screen, "system");
  press(skin, ps2, "CROSS");
  for (let i = 0; i < 4; i++) skin.frame();
  assertEquals(ps2.launched.length, 1);
  assert(ps2.launched[0].toUpperCase().endsWith(".ELF"));
  press(skin, ps2, "UP");
  press(skin, ps2, "CROSS");
  assert(ps2.exited);
});

Deno.test("a disc with nothing else still draws, and saves to the memory card", async () => {
  const ps2 = fakeConsole("cdfs:/", {
    "cdfs:/main.js": "",
    "cdfs:/catalog.json": CATALOG,
  });
  const skin = loadSkin(await buildSkinScript(), ps2);
  skin.boot();
  for (let i = 0; i < 3; i++) skin.frame();
  assertEquals(skin.state.games.length, 0);
  press(skin, ps2, "CROSS");
  assert(ps2.printed.some((t) => t.startsWith("No games yet")));
  press(skin, ps2, "CIRCLE");
  press(skin, ps2, "DOWN");
  press(skin, ps2, "DOWN");
  press(skin, ps2, "CROSS");
  press(skin, ps2, "DOWN");
  press(skin, ps2, "CROSS");
  assertEquals(
    JSON.parse(ps2.files.get("mc0:/CMG/cmg-settings.json") ?? "{}").hue,
    140,
  );
});
