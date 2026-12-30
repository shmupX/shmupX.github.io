// The QuickJS sandbox (lib/quickjs/): what a game gets, what it cannot reach,
// and that a bad one stops instead of taking the page with it.

import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertRejects,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";
import { join } from "@std/path";
import {
  BUTTONS,
  GuestError,
  type HeadlessGame,
  type HeadlessOptions,
  openGame,
} from "../lib/quickjs/headless.ts";

/** Open a game that is just this main.js, plus `files`, and `run` with it. */
async function withGame(
  source: string,
  run: (game: HeadlessGame, log: string[]) => unknown,
  options: HeadlessOptions & { files?: Record<string, string> } = {},
): Promise<void> {
  const dir = await Deno.makeTempDir({ prefix: "shmupx-quickjs-" });
  const log: string[] = [];
  try {
    await Deno.writeTextFile(join(dir, "main.js"), source);
    for (const [name, text] of Object.entries(options.files ?? {})) {
      await Deno.writeTextFile(join(dir, name), text);
    }
    const game = await openGame(dir, {
      log: (line) => log.push(line),
      ...options,
    });
    try {
      await run(game, log);
    } finally {
      game.close();
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

const texts = (game: HeadlessGame) =>
  game.screen.flatMap((d) => d.kind === "text" ? [d.text] : []);

Deno.test("a frame's draws reach the host in order, placed as the game placed them", async () => {
  await withGame(
    `const font = new Font();
     Screen.display(() => {
       Screen.clear();
       Draw.rect(1.5, 2, 3, 4, Color.new(255, 0, 0));
       font.print(10, 20, "héllo");
       Draw.rect(5, 6, 7, 8, Color.new(0, 0, 0, 64));
     });`,
    (game) => {
      game.step();
      assertEquals(game.screen, [
        { kind: "rect", x: 0, y: 0, w: 640, h: 448 },
        { kind: "rect", x: 1.5, y: 2, w: 3, h: 4 },
        { kind: "text", text: "héllo", x: 10, y: 20 },
        { kind: "rect", x: 5, y: 6, w: 7, h: 8 },
      ]);
    },
  );
});

Deno.test("a frame past the first 512 draws keeps every one of them", async () => {
  await withGame(
    `Screen.display(() => {
       for (let i = 0; i < 3000; i++) Draw.rect(i, 0, 1, 1, 0);
     });`,
    (game) => {
      game.step(2);
      assertEquals(game.screen.length, 3000);
      assert(game.screen.every((d, i) => d.kind === "rect" && d.x === i));
    },
  );
});

Deno.test("pads: held, an edge on its first frame only, and nothing on port 2", async () => {
  await withGame(
    `const font = new Font();
     const one = Pads.get(0), two = Pads.get(1);
     Screen.display(() => {
       one.update();
       font.print(0, 0, [one.pressed(Pads.CROSS), one.justPressed(Pads.CROSS),
         two.pressed(Pads.CROSS), one.btns].join());
     });`,
    (game) => {
      const seen: string[] = [];
      for (const held of [0, BUTTONS.CROSS, BUTTONS.CROSS, 0]) {
        game.step(1, held);
        seen.push(...texts(game));
      }
      assertEquals(seen, [
        "false,false,false,0",
        `true,true,false,${BUTTONS.CROSS}`,
        `true,false,false,${BUTTONS.CROSS}`,
        "false,false,false,0",
      ]);
    },
  );
});

Deno.test("the timer reads the caller's clock, in microseconds", async () => {
  await withGame(
    `const t = Timer.new(), font = new Font();
     Screen.display(() => font.print(0, 0, String(Timer.getTime(t))));`,
    (game) => {
      game.step(61);
      assertAlmostEquals(Number(texts(game)[0]), 1e6, 1);
    },
  );
});

Deno.test("std reads the game's files and keeps what it writes", async () => {
  await withGame(
    `const level = JSON.parse(std.loadFile("cdfs:/level.json"));
     console.log(level.name, std.loadFile("nope.json"), std.open("nope.json", "rb"));
     const file = std.open("best.txt", "w");
     file.puts("12"); file.puts("00"); file.close();
     console.log(std.loadFile("best.txt"));
     Screen.display(() => {});`,
    (game, log) => {
      assertEquals(log, ["one null null", "1200"]);
      assertEquals([...game.saved], [["best.txt", "1200"]]);
    },
    { files: { "level.json": '{"name":"one"}' } },
  );
});

Deno.test("sounds are asked of the host by name; a freed one is silent", async () => {
  await withGame(
    `const sfx = Sound.Sfx("assets/sounds/se_shoot.adp");
     sfx.volume = 40;
     sfx.play(Sound.findChannel());
     const track = Sound.Stream("assets/sounds/bgm.wav");
     track.volume = 70; track.loop = true;
     console.log(track.volume, track.loop, track.playing());
     track.play(); track.free(); track.play();
     Screen.display(() => {});`,
    (game, log) => {
      assertEquals(log, ["70 true false"]);
      assertEquals(game.sounds, ["se_shoot", "bgm"]);
    },
  );
});

Deno.test("the guest sees none of the host's globals, nor the bridge", async () => {
  await withGame(
    `console.log(["Deno", "window", "document", "fetch", "localStorage",
       "process", "require", "WebAssembly", "__host", "setTimeout"]
       .filter((name) => name in globalThis).join() || "none");
     const reach = Screen.getMode.constructor("return typeof Deno")();
     console.log(reach);
     Screen.display(() => {});`,
    (_game, log) => assertEquals(log, ["none", "undefined"]),
  );
});

Deno.test("a frame that never returns is stopped, and says so", async () => {
  await withGame(
    `Screen.display(() => { for (;;) { try { for (;;); } catch {} } });`,
    (game) => {
      const error = assertThrows(() => game.step(), GuestError);
      assertStringIncludes(error.message, "a frame took longer than 0.1 s");
    },
    { limits: { frame: 100 } },
  );
  // A main.js from before __PS2_HOST_LOOP__, which spins as on a console.
  await assertRejects(
    () => withGame(`for (;;);`, () => {}, { limits: { boot: 100 } }),
    GuestError,
    "main.js took longer",
  );
});

Deno.test("a game cannot take more memory, or draw or write more, than its limits", async () => {
  await withGame(
    `const hoard = [];
     Screen.display(() => { for (;;) hoard.push(new Uint8Array(1 << 20)); });`,
    (game) => {
      const error = assertThrows(() => game.step(), GuestError);
      assertStringIncludes(error.message, "out of memory");
    },
    { limits: { memory: 8 << 20 } },
  );
  await withGame(
    `Screen.display(() => { for (let i = 0; i < 101; i++) Draw.rect(0, 0, 1, 1, 0); });`,
    (game) => assertThrows(() => game.step(), GuestError, "the limit is 100"),
    { limits: { draws: 100 } },
  );
  await assertRejects(
    () =>
      withGame(
        `const f = std.open("a", "w"); f.puts("x".repeat(11)); f.close();`,
        () => {},
        { limits: { write: 10 } },
      ),
    GuestError,
    "limited to 10",
  );
});

Deno.test("what a game throws comes back with its own stack", async () => {
  const error = await assertRejects(
    () => withGame(`\nfunction boot() { missing(); }\nboot();`, () => {}),
    GuestError,
    "missing",
  );
  assertStringIncludes(error.stack ?? "", "main.js:2");
  await assertRejects(
    () => withGame(`new Image("nope.png");`, () => {}),
    GuestError,
    "nope.png",
  );
  await assertRejects(
    () => withGame(`await Promise.reject(new Error("late"));`, () => {}),
    GuestError,
    "late",
  );
  await withGame(
    `let x = 1;`,
    (game) => assertThrows(() => game.step(), GuestError, "Screen.display"),
  );
});
