// shmupX's own STAFF ROLL as a cast (game.bundle.js, SHMUPX_STAFF): each
// credited person has a little sprite and a motion in the parade, and the
// ending's text roll is built from the same record.
//
// The record names characters by key and never by frame, atlas or pixel, so
// the roll owns no art and loads nothing a game did not already load — the
// rule that keeps it cheap on real hardware. These tests hold that line.

import { assert, assertEquals } from "@std/assert";

const bundle = await Deno.readTextFile(
  new URL("../static/games/2028-ai/game.bundle.js", import.meta.url),
);

function staffBlock(): string {
  const start = bundle.indexOf("  var SHMUPX_STAFF = {");
  const end = bundle.indexOf("  function staffCharacterFrames", start);
  assert(start >= 0 && end > start, "SHMUPX_STAFF is gone from the bundle");
  return bundle.slice(start, end);
}

type Staff = {
  roles: { id: string; en: string; ja: string }[];
  people: {
    id: string;
    name: string;
    roles: string[];
    made: string[];
    cameo?: string;
    face?: string;
    poke?: string;
    link?: string;
  }[];
  roll: {
    duration: number;
    loop: boolean;
    events: { at: number; type: string; who: string }[];
  };
};

function load(): { staff: Staff; roll: [string, string][] } {
  const run = new Function(
    staffBlock() + "\nreturn { staff: SHMUPX_STAFF, roll: SHMUPX_STAFF_ROLL };",
  );
  return run();
}

Deno.test("the ending's text roll is the cast's, role by role", () => {
  const { roll } = load();
  assertEquals(roll, [
    [".: ART :.", "AGENT DOM POM, AGENT PRESLAR"],
    [".: GAME TESTING :.", "SEAMUS MCNAMARA"],
    [".: MAKER TESTING :.", "AGENT BASS, AGENT SMITH"],
    [".: MARKETING :.", "JC BUSTILLOS"],
    [".: PROGRAM :.", "CODEMONKEY.GAMES"],
    [".: SOUND :.", "2-D, MYDIFFERENTBEATS, JERREN"],
    [".: STORY :.", "BRANDON, AGENT BENAQUISTA"],
    [".: SPECIAL THANKS :.", "AGENT ALBER, AGENT HAZEY"],
  ]);
});

Deno.test("a person names characters by key, never a frame or an atlas", () => {
  const { staff } = load();
  for (const p of staff.people) {
    for (const key of [...p.made, p.cameo ?? "", p.face ?? ""]) {
      assert(
        !/\.(gif|png|jpe?g|webp)$/i.test(key) && !key.includes("/"),
        `${p.id} points at art directly: ${key}`,
      );
    }
  }
  assert(!/atlasFrames|frame\s*:|data:image/.test(staffBlock()));
});

Deno.test("every role is known, every person walks, every walker is a person", () => {
  const { staff } = load();
  const roles = new Set(staff.roles.map((r) => r.id));
  const people = new Set(staff.people.map((p) => p.id));
  for (const p of staff.people) {
    assert(p.roles.length, `${p.id} has no role`);
    for (const r of p.roles) assert(roles.has(r), `${p.id}: unknown role ${r}`);
  }
  const walkers = new Set(staff.roll.events.map((e) => e.who));
  for (const id of people) {
    assert(walkers.has(id), `${id} never crosses the floor`);
  }
  for (const e of staff.roll.events) {
    assert(people.has(e.who), `roll event for nobody: ${e.who}`);
    assert(
      e.at >= 0 && e.at < staff.roll.duration,
      `${e.who} starts off the clock`,
    );
  }
});

Deno.test("the title's card builds the cast and the pad reaches it", () => {
  assert(bundle.includes("this._buildShmupxRoll();"));
  assert(
    bundle.includes(
      "if (this.staffRollPanel && this.staffRollPanel.active && this.staffRollPanel.padInput) this.staffRollPanel.padInput(gp);",
    ),
  );
  // ESC is the page's PAUSE; the roll must not claim it.
  const keys = bundle.slice(
    bundle.indexOf("_rollKeyDown(event) {"),
    bundle.indexOf("padInput(gp) {"),
  );
  assert(!keys.includes('"Escape"'));
});

Deno.test("a credit can carry a link, https only, as the 2019 roll's could", () => {
  const { staff } = load();
  const jerren = staff.people.find((p) => p.id === "jerren");
  assert(jerren, "Jerren is not in the roll");
  assertEquals(jerren.roles, ["sound"]);
  assertEquals(jerren.link, "https://linktr.ee/kerndeuce");
  const mdb = staff.people.find((p) => p.id === "mydifferentbeats");
  assertEquals(mdb?.link, "https://www.instagram.com/edwin_robinson_ii/");
  for (const p of staff.people) {
    if (p.link === undefined) continue;
    assert(/^https:\/\/\S+$/.test(p.link), `${p.id}: not an https link`);
  }
  assert(bundle.includes('"game_ui", "staffrollLinkBtn.gif"'));
});

Deno.test("Daniel made the cast's characters so far, Agent Dom Pom made Daltonius", () => {
  const { staff } = load();
  const by = (id: string) => staff.people.find((p) => p.id === id)!;
  assertEquals(by("dompom").made, ["Daltonius"]);
  const daniel = by("codemonkey").made;
  for (const key of ["trump", "elon", "flirtyGirl", "monkeyBrain"]) {
    assert(daniel.includes(key), `codemonkey.games should list ${key}`);
  }
  for (const p of staff.people) {
    if (p.id === "dompom" || p.id === "codemonkey") continue;
    assertEquals(p.made, [], `${p.id} made nothing yet`);
  }
  // A character another game flies draws nothing here, and the face falls
  // back to the cameo instead of going blank.
  assert(bundle.includes("function staffMadeHere(person, atlas)"));
});

Deno.test("Preslar's face is Clevin and codemonkey.games's is Akuma, read from sheets the site serves", async () => {
  const { staff } = load();
  const by = (id: string) => staff.people.find((p) => p.id === id)!;
  assertEquals(by("preslar").face, "clevin");
  assertEquals(by("codemonkey").face, "goki");
  // Clevin is not copied into foo: the roll reads gs's own sheet in place.
  const sheet = JSON.parse(
    await Deno.readTextFile(
      new URL("../static/games/squad/play/assets/level_atlas.json", import.meta.url),
    ),
  );
  assert(sheet.frames.clevin, "gs's sheet lost Clevin");
  assert(bundle.includes('path: "/games/squad/play/assets/level_atlas"'));
});

Deno.test("Agent Benaquista's face is the red crewmate, from the roll's own sheet", async () => {
  const { staff } = load();
  assertEquals(staff.people.find((p) => p.id === "benaquista")!.face, "crewmateRed");
  const sheet = JSON.parse(
    await Deno.readTextFile(
      new URL("../static/games/2028-ai/assets/staff/faces.json", import.meta.url),
    ),
  );
  assert(sheet.frames.crewmateRed, "the staff sheet lost the crewmate");
  assert(bundle.includes('path: "/games/2028-ai/assets/staff/faces"'));
});

Deno.test("Jerren's face is the sunglasses sprite, 1x, from the roll's own sheet", async () => {
  const { staff } = load();
  assertEquals(staff.people.find((p) => p.id === "jerren")!.face, "shades");
  const sheet = JSON.parse(
    await Deno.readTextFile(
      new URL("../static/games/2028-ai/assets/staff/faces.json", import.meta.url),
    ),
  );
  assertEquals(sheet.frames.shades.frame, { x: 32, y: 0, w: 16, h: 29 });
});

Deno.test("Agent Alber is under SPECIAL THANKS, his face read from spriteX's shadow atlas", () => {
  const { staff } = load();
  const thanks = staff.roles.find((r) => r.id === "specialThanks")!;
  assertEquals([thanks.en, thanks.ja], ["SPECIAL THANKS", "スペシャルサンクス"]);
  assertEquals(staff.roles[staff.roles.length - 1].id, "specialThanks");
  const alber = staff.people.find((p) => p.id === "alber")!;
  assertEquals(alber.roles, ["specialThanks"]);
  assertEquals(alber.face, "shadowDash");
  assertEquals(alber.nameJa, "エージェント・アルバー");
  // Read in place from Firebase atlases/shadow: a cut over one of its own
  // frames, never a copy of its pixels in this repo.
  assert(bundle.includes('rtdb: "atlases/shadow", cuts: { shadowDash: { of: "atlas_s7", x: 31 } }'));
  assert(bundle.includes("staffLoadRtdbSheet(self, sheet, settle)"));
});

// The parade as _drawRollStage places it: a walker's x, and the half width
// of the wider of it and its role tag (8 px a letter in EN, 10 in JA).
Deno.test("the parade's walkers and role tags never meet, at either card width", () => {
  const { staff } = load();
  const p0 = bundle.indexOf("  function staffMotionPose");
  const p1 = bundle.indexOf("  var STAFF_LANGS", p0);
  const m0 = bundle.indexOf("  var STAFF_MOTION_SECONDS");
  const m1 = bundle.indexOf("\n", m0);
  const { pose, sec } = new Function(
    bundle.slice(m0, m1) + "\n" + bundle.slice(p0, p1) +
      "\nreturn { pose: staffMotionPose, sec: STAFF_MOTION_SECONDS };",
  )();
  type Ev = { at: number; type: string; who: string; from?: string };
  const half = (who: string) => {
    const person = staff.people.find((p) => p.id === who)!;
    const role = staff.roles.find((r) => r.id === person.roles[0])!;
    return Math.max(16, Math.max(role.en.length * 8, (role.ja || "").length * 10) / 2);
  };
  const d = staff.roll.duration;
  const xAt = (e: Ev, t: number, gw: number) => {
    const local = ((t - e.at) % d + d) % d;
    const k = local / (sec[e.type] || 6);
    if (k >= 1) return null;
    const p = pose(e.type, k);
    const x = e.from === "right" ? gw - 26 - p.x * (gw - 52) : 26 + p.x * (gw - 52);
    const h = half(e.who);
    return Math.min(Math.max(x, 16 + h), gw - 16 - h);
  };
  const events = staff.roll.events as Ev[];
  for (const gw of [224, 320]) {
    for (let t = 0; t < d; t += 0.02) {
      for (let i = 0; i < events.length; i++) {
        for (let j = i + 1; j < events.length; j++) {
          const a = xAt(events[i], t, gw), b = xAt(events[j], t, gw);
          if (a === null || b === null) continue;
          assert(
            Math.abs(a - b) >= half(events[i].who) + half(events[j].who) + 4,
            `${events[i].who} meets ${events[j].who} at ${t.toFixed(2)}s on a ${gw} card`,
          );
        }
      }
    }
  }
});

Deno.test("the list stops short of the parade's tallest walker", () => {
  assert(bundle.includes("var STAFF_PARADE_HEADROOM = 24 + 14 + 2 + 12 + 2;"));
  assert(bundle.includes("var room = this.rollFloorY - STAFF_PARADE_HEADROOM - y;"));
});

Deno.test("JC Bustillos's face is the hype man, 4x pixels, from the roll's own sheet", async () => {
  const { staff } = load();
  assertEquals(staff.people.find((p) => p.id === "bustillos")!.face, "hypeMan");
  const sheet = JSON.parse(
    await Deno.readTextFile(
      new URL("../static/games/2028-ai/assets/staff/faces.json", import.meta.url),
    ),
  );
  // The straw hat fighter stays in the sheet, unused, so going back is one word.
  assertEquals(sheet.frames.strawHat.frame, { x: 48, y: 0, w: 115, h: 112 });
  assertEquals(sheet.frames.hypeMan.frame, { x: 163, y: 0, w: 112, h: 112 });
});

Deno.test("Agents Bass and Smith, with no character of their own, wear the badge Clevin shoots", async () => {
  const { staff } = load();
  for (const id of ["bass", "smith"]) {
    assertEquals(staff.people.find((p) => p.id === id)!.face, "geekBadge");
  }
  const sheet = JSON.parse(
    await Deno.readTextFile(new URL("../static/games/squad/play/assets/level_atlas.json", import.meta.url)),
  );
  assert(sheet.frames.geekBadge_0, "gs's sheet lost the badge");
  const level = await Deno.readTextFile(new URL("../static/games/squad/play/assets/level.json", import.meta.url));
  assert(level.includes('"texture":["geekBadge_0"]'), "Clevin no longer shoots the badge");
});

Deno.test("every AGENT carries the 🛡 after their name, from the device's emoji, not art", () => {
  assert(bundle.includes('var STAFF_AGENT_MARK = "\\u{1F6E1}\\uFE0F";'));
  assert(bundle.includes("return /^AGENT /.test(person.name);"));
  const { staff } = load();
  const agents = staff.people.filter((p) => /^AGENT /.test(p.name)).map((p) => p.id);
  assertEquals(agents, ["dompom", "preslar", "bass", "smith", "benaquista", "alber", "hazey"]);
});

Deno.test("Agent Dom Pom's face is Daltonius, the character he made, from gs's sheet", async () => {
  const { staff } = load();
  assertEquals(staff.people.find((p) => p.id === "dompom")!.face, "Daltonius");
  const sheet = JSON.parse(
    await Deno.readTextFile(new URL("../static/games/squad/play/assets/level_atlas.json", import.meta.url)),
  );
  assert(sheet.frames.Daltonius_idle0 && sheet.frames.Daltonius_idle1, "gs's sheet lost Daltonius");
});

Deno.test("Daltonius's walk takes turns: the laptop throw, a boss's death, then the dragon", async () => {
  const { staff } = load();
  const walk = staff.roll.events.find((e: { who: string }) => e.who === "dompom") as unknown as {
    turns: { attack?: { with: string; at: number[] }; dies?: number; becomes?: string; morph?: number[] }[];
  };
  assertEquals(walk.turns.length, 3);
  assertEquals(walk.turns[0].attack!.with, "laptop");
  assertEquals(walk.turns[1].dies, 0.78);
  assertEquals(walk.turns[2].becomes, "liuKangDragon");
  const sheet = JSON.parse(
    await Deno.readTextFile(new URL("../static/games/squad/play/assets/level_atlas.json", import.meta.url)),
  );
  for (let i = 0; i < 10; i++) assert(sheet.frames["liuKangDragon" + i], `gs's sheet lost liuKangDragon${i}`);
  assert(sheet.frames.laptop0 && sheet.frames.laptop1, "gs's sheet lost the laptop");
  const own = JSON.parse(
    await Deno.readTextFile(new URL("../static/games/2028-ai/assets/game_asset.json", import.meta.url)),
  );
  const ownFrames = Array.isArray(own.frames) ? Object.fromEntries(own.frames.map((f: { filename: string }) => [f.filename, f])) : own.frames;
  for (let i = 0; i < 7; i++) assert(ownFrames["explosion0" + i + ".gif"], "the game lost its explosion");
  // He dies far enough ahead that Preslar, hopping up behind, is still clear
  // of him while he can be seen (gone by 0.93 of his walk).
  const W = 320 - 52, x = (f: number) => 26 + f * W;
  for (let t = 0; t <= 0.93 * 6; t += 0.02) {
    const dal = x(Math.min(t / 6, 0.78));
    const pre = t >= 2.3 ? x((t - 2.3) / 5) : -999;
    assert(dal - pre >= 24 + 4, `Preslar meets the dying Daltonius at ${t.toFixed(2)} s`);
  }
});

Deno.test("every face, thrown thing and change the roll names is found on the sheet it lives on", async () => {
  const f0 = bundle.indexOf("  function staffCharacterFrames");
  const f1 = bundle.indexOf("\n  }\n", f0) + 4;
  const frames = new Function(bundle.slice(f0, f1) + "\nreturn staffCharacterFrames;")() as (
    atlas: { has: (k: string) => boolean },
    key: string,
  ) => string[];
  const sheet = (path: string) =>
    Deno.readTextFile(new URL(path, import.meta.url)).then((t) => {
      const f = JSON.parse(t).frames;
      const keys = new Set(Array.isArray(f) ? f.map((x: { filename: string }) => x.filename) : Object.keys(f));
      return { has: (k: string) => keys.has(k) };
    });
  const gs = await sheet("../static/games/squad/play/assets/level_atlas.json");
  const own = await sheet("../static/games/2028-ai/assets/game_asset.json");
  assertEquals(frames(gs, "Daltonius"), ["Daltonius_idle0", "Daltonius_idle1"]);
  assertEquals(frames(gs, "laptop"), ["laptop0", "laptop1"]);
  assertEquals(frames(gs, "liuKangDragon").length, 10);
  assertEquals(frames(gs, "geekBadge"), ["geekBadge_0"]);
  assertEquals(frames(gs, "clevin"), ["clevin"]);
  assertEquals(frames(own, "explosion").length, 7);
});

Deno.test("Agent Hazey is under SPECIAL THANKS after Alber, flapping as she does on hbh", () => {
  const { staff } = load();
  const ids = staff.people.filter((p) => p.roles.includes("specialThanks")).map((p) => p.id);
  assertEquals(ids, ["alber", "hazey"]);
  const hazey = staff.people.find((p) => p.id === "hazey")!;
  assertEquals(hazey.name, "AGENT HAZEY");
  assertEquals(hazey.nameJa, "エージェント・ヘイジー");
  assertEquals(hazey.face, "hazey");
  // Read in place from Firebase atlases/hazey, the atlas easierbycode.com/hbh
  // plays: its three whole frames under her name, at hbh's 5 fps.
  assert(bundle.includes('{ texture: "staffSheet_spritexHazey", rtdb: "atlases/hazey", cuts: {'));
  for (let i = 0; i < 3; i++) {
    assert(bundle.includes(`hazey_idle${i}: { of: "k_00610074006c00610073005f0073003${i}" }`));
  }
  assert(bundle.includes("}, fps: { hazey: 5 } }"));
  assert(bundle.includes("s.rollFps = staffFaceFps(key);"));
  assert(bundle.includes("Math.floor(this.rollAnimClock * (s.rollFps || 8))"));
});

Deno.test("Hazey's card hides an Easter egg: tap her face and she floats up and back", () => {
  const { staff } = load();
  assertEquals(staff.people.find((p) => p.id === "hazey")!.poke, "float");
  const pokes = staff.people.filter((p) => p.poke).map((p) => p.id);
  assertEquals(pokes, ["hazey"]);
  assert(bundle.includes('if (person.poke === "float") this._rollPokeFloat(face);'));
});
