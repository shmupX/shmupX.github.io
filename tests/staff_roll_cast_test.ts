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
    [".: SPECIAL THANKS :.", "AGENT ALBER"],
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

Deno.test("JC Bustillos's face is his sunglasses sprite, 1x, from the roll's own sheet", async () => {
  const { staff } = load();
  assertEquals(staff.people.find((p) => p.id === "bustillos")!.face, "jcShades");
  const sheet = JSON.parse(
    await Deno.readTextFile(
      new URL("../static/games/2028-ai/assets/staff/faces.json", import.meta.url),
    ),
  );
  assertEquals(sheet.frames.jcShades.frame, { x: 32, y: 0, w: 16, h: 29 });
});

Deno.test("Agent Alber is under SPECIAL THANKS, his face read from spriteX's shadow atlas", () => {
  const { staff } = load();
  const thanks = staff.roles.find((r) => r.id === "specialThanks")!;
  assertEquals([thanks.en, thanks.ja], ["SPECIAL THANKS", "スペシャルサンクス"]);
  assertEquals(staff.roles[staff.roles.length - 1].id, "specialThanks");
  const alber = staff.people.find((p) => p.id === "alber")!;
  assertEquals(alber.roles, ["specialThanks"]);
  assertEquals(alber.face, "shadowDash");
  // Read in place from Firebase atlases/shadow: a cut over one of its own
  // frames, never a copy of its pixels in this repo.
  assert(bundle.includes('rtdb: "atlases/shadow", cuts: { shadowDash: { of: "atlas_s7", x: 31 } }'));
  assert(bundle.includes("staffLoadRtdbSheet(self, sheet, settle)"));
});
