// Run a QuickJS game under Deno, with no browser: does it boot, does it keep
// running, and how much of a frame does it take?
//
//   deno task quickjs:run static/games/squad/play
//   deno task quickjs:run static/quickjs/games/drift --press START@30 --log
//
//   --frames <n>          frames to run (default 600, ten seconds of play)
//   --press BUTTON@FRAME  press a button at a frame, for 6 frames; can repeat.
//                         BUTTON+BUTTON@FRAME presses them together
//   --log                 print the game's console.log lines
//   --json                print the report as JSON
//
// The game runs in the sandbox /quickjs/ plays it in
// (packages/shmup-harbor/lib/quickjs/sandbox.ts). Exits 1, with the game's own
// stack trace, when it throws, runs out of memory or never returns a frame.

import { parseArgs } from "@std/cli/parse-args";
import { BUTTONS, openGame } from "@shmupx/shmup-harbor/quickjs";

const PRESS_FRAMES = 6;

export interface Press {
  mask: number;
  frame: number;
}

/** `L1+R1@120` → the buttons' mask and the frame they go down on. */
export function parsePress(text: string): Press {
  const match = /^([a-z0-9+]+)@(\d+)$/i.exec(text);
  if (!match) throw new Error(`--press ${text}: expected BUTTON@FRAME`);
  let mask = 0;
  for (const name of match[1].toUpperCase().split("+")) {
    if (!Object.hasOwn(BUTTONS, name)) {
      throw new Error(
        `--press ${text}: no button "${name}" (${
          Object.keys(BUTTONS).join(", ")
        })`,
      );
    }
    mask |= BUTTONS[name];
  }
  return { mask, frame: Number(match[2]) };
}

/** The buttons down on `frame`. */
export function heldAt(presses: readonly Press[], frame: number): number {
  let mask = 0;
  for (const press of presses) {
    if (frame >= press.frame && frame < press.frame + PRESS_FRAMES) {
      mask |= press.mask;
    }
  }
  return mask;
}

async function main(): Promise<void> {
  const args = parseArgs(Deno.args, {
    string: ["frames", "press"],
    boolean: ["log", "json"],
    collect: ["press"],
    default: { frames: "600" },
  });
  const dir = args._[0];
  const frames = Number(args.frames);
  if (dir === undefined || !Number.isInteger(frames) || frames < 1) {
    console.error(
      "usage: deno task quickjs:run <game folder> [--frames <n>] " +
        "[--press BUTTON@FRAME] [--log] [--json]",
    );
    Deno.exit(2);
  }
  const presses = args.press.map((press) => parsePress(String(press)));

  const bootAt = performance.now();
  const game = await openGame(String(dir), {
    log: args.log ? (line) => console.error(line) : undefined,
  });
  const bootMs = performance.now() - bootAt;
  try {
    const times: number[] = [];
    let draws = 0;
    for (let i = 0; i < frames; i++) {
      const at = performance.now();
      game.step(1, heldAt(presses, i));
      times.push(performance.now() - at);
      draws = Math.max(draws, game.sandbox.draws);
    }
    times.sort((a, b) => a - b);
    const ms = (n: number) => Math.round(n * 100) / 100;
    const report = {
      frames: game.frames,
      bootMs: ms(bootMs),
      frameMs: {
        median: ms(times[Math.floor(times.length / 2)]),
        p99: ms(times[Math.floor(times.length * 0.99)]),
        worst: ms(times[times.length - 1]),
      },
      mostDraws: draws,
      heapMB: ms(game.sandbox.memoryUsed() / 1024 / 1024),
      sounds: game.sounds,
      text: game.screen.flatMap((d) => d.kind === "text" ? [d.text] : []),
    };
    if (args.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log(`${dir}: ran ${report.frames} frames in QuickJS`);
    console.log(`  boot    ${report.bootMs} ms`);
    console.log(
      `  frame   ${report.frameMs.median} ms median, ` +
        `${report.frameMs.p99} ms p99, ${report.frameMs.worst} ms worst ` +
        "(16.67 ms is 60 fps)",
    );
    console.log(`  draws   ${report.mostDraws} at most in a frame`);
    console.log(`  heap    ${report.heapMB} MB`);
    console.log(`  sounds  ${report.sounds.join(", ") || "none"}`);
    console.log(`  text    ${report.text.join(" | ") || "none"}`);
  } finally {
    game.close();
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.stack : error);
    Deno.exit(1);
  }
}
