// Mona Lisa's second-boss course (static/mona-lisa): Shang Tsung's chair,
// mini guards, Phaser 4.3.0 head-volleyball physics, and the pacing that
// lasts until the next course.

import { assert, assertEquals } from "@std/assert";
import {
  applyHit,
  BPM,
  COURSE_SECONDS,
  courseDone,
  GUARD_SPOTS,
  HUD,
  monaTurn,
  ONI_SPOTS,
  phaseAt,
  PHASER_BUILD,
  PHASER_VERSION,
  PHASES,
  PHYSICS,
  rallySpeed,
  stepHead,
} from "../static/mona-lisa/course.js";

const PAGE = new URL("../static/mona-lisa/", import.meta.url);
const ART = new URL("art/", PAGE);

Deno.test("the course page loads the site's Phaser 4.3.0 build", async () => {
  const html = await Deno.readTextFile(new URL("index.html", PAGE));
  assert(html.includes(PHASER_BUILD), "index.html must load " + PHASER_BUILD);
  const phaser = await Deno.readTextFile(
    new URL("../games/2028-ai/lib/phaser.min.js", PAGE),
  );
  assert(
    phaser.includes('VERSION:"4.3.0"'),
    "the shared build is Phaser 4.3.0",
  );
  assertEquals(PHASER_VERSION, "4.3.0");
});

Deno.test("the throne, minis, Oni heads and HUD art are on disk", async () => {
  for (
    const name of [
      "mona.png",
      "mona-mini.png",
      "throne.png",
      "head.png",
      "oni.png",
      "oni-floor-l.png",
      "oni-floor-r.png",
      "face.png",
      "ninja.png",
      "fighter.png",
      "announcer.png",
      "babality.png",
    ]
  ) {
    const stat = await Deno.stat(new URL(name, ART));
    assert(stat.isFile, name + " missing");
    assert(stat.size > 80, name + " is empty");
  }
  const audio = await Deno.stat(new URL("audio/ur-ref.mp3", PAGE));
  assert(audio.isFile);
});

Deno.test("pacing lasts until the next course and escalates by phase", () => {
  assertEquals(BPM, 144);
  assertEquals(COURSE_SECONDS, 96);
  assertEquals(phaseAt(0).id, "entrance");
  assertEquals(phaseAt(12).id, "rally");
  assertEquals(phaseAt(36).id, "twist");
  assertEquals(phaseAt(60).id, "final");
  assertEquals(phaseAt(84).id, "bridge");
  assert(!courseDone(95.9));
  assert(courseDone(96));
  assertEquals(PHASES.at(-1)?.until, COURSE_SECONDS);
  assertEquals(HUD.lyric, "BUT NOW WE YOUNG");
  assertEquals(HUD.babality, "BABALITY!");
  assertEquals(GUARD_SPOTS.length, 2);
  assertEquals(ONI_SPOTS.length, 6);
});

Deno.test("Mona Lisa helps, hurts, and volleys as the rally escalates", () => {
  assertEquals(monaTurn(4, 0), "watch");
  assertEquals(monaTurn(20, 0), "help");
  assertEquals(monaTurn(20, 2), "volley");
  assertEquals(monaTurn(40, 0), "help");
  assertEquals(monaTurn(40, 2), "hurt");
  assertEquals(monaTurn(70, 0), "hurt");
  assertEquals(monaTurn(70, 1), "volley");
  assert(rallySpeed(8, "final") > rallySpeed(0, "rally"));
});

Deno.test("head volleyball uses gravity, bounce, walls and hit spin", () => {
  let body = { x: 100, y: 40, vx: 40, vy: 0, spin: 0, r: 14 };
  for (let i = 0; i < 30; i++) body = stepHead(body, 1 / 60);
  assert(body.y > 40, "gravity pulls the head down");
  assert(body.vy > 0 || body.y >= 348 - 14 - 1, "the head falls or has landed");

  body = { x: 100, y: 330, vx: 10, vy: 200, spin: 0, r: 14 };
  body = stepHead(body, 1 / 30);
  assert(body.vy < 0, "the floor bounce sends the head back up");
  assert(Math.abs(body.vy) < 200 * PHYSICS.headBounce + 30);

  body = { x: 16, y: 80, vx: -180, vy: 0, spin: 0, r: 14 };
  body = stepHead(body, 1 / 30);
  assert(body.vx > 0, "the wall bounce turns the head around");
  assert(body.x >= 14, "the wall keeps the head in bounds");

  const hit = applyHit({ x: 0, y: 0, vx: 0, vy: 0, spin: 0 }, 120, -200);
  assertEquals(hit.vx, 120);
  assertEquals(hit.vy, -200);
  assert(hit.spin !== 0, "a hit imparts spin");
});

Deno.test("the live scene is wired to Arcade physics and the course bridge", async () => {
  const js = await Deno.readTextFile(new URL("mona-lisa.js", PAGE));
  for (
    const needle of [
      "physics.add.sprite",
      "physics.add.overlap",
      "setBounce",
      "setCollideWorldBounds",
      "setAngularVelocity",
      "gravity: { y: PHYSICS.gravityY }",
      "mona-lisa-complete",
      "Phaser.VERSION",
    ]
  ) {
    assert(js.includes(needle), "mona-lisa.js missing " + needle);
  }
  const hook = await Deno.readTextFile(
    new URL("../phaser-plugins/mona-lisa-boss.js", PAGE),
  );
  assert(hook.includes("/mona-lisa/?bridge=1"));
  assert(hook.includes("stageCleared"));
});
