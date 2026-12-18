// MORTAL MONDAY's attract mode, told as a Digi Story: one entry per card,
// each with the `scene` routine in scene.js that plays behind it and the
// words App.svelte letters over it. `ms` is how long the card holds; after
// the last card the loop starts again, the way a cabinet runs its attract
// mode all day.
//
// No new pixels: Agent Hazey is spriteX's atlases/hazey, read in place from
// Firebase (the atlas easierbycode.com/hbh and the staff roll play), and her
// opponent is the Digi Story's own Digi Daniel sheet. Every pose is a tween
// of those frames.

export const W = 320;
export const H = 240;

export const TITLE = ["MORTAL", "MONDAY"];
export const TAGLINE = "DESPAIR SIDE-SCROLLING!";

// Daniel's two moves, from his cabinet mockup's move card.
export const MOVES = [
  { name: "DOPPELGANGER DASH", input: "B, DF, F + P" },
  { name: "DESPAIR'S EMBRACE", input: "D, DB, B, F + HK" },
];

export const FIGHTERS = {
  hazey: { name: "AGENT HAZEY", ja: "エージェント・ヘイジー" },
  dan: { name: "DIGI DANIEL", ja: "デジ・ダニエル" },
};

export const SCORES = [
  ["HZY", "2,028,000"],
  ["DAN", "1,994,000"],
  ["CMG", "1,211,260"],
  ["MON", "900,900"],
  ["DAY", "500,000"],
];

export const STORY = [
  { scene: "title", ms: 6500 },
  { scene: "select", ms: 6500, head: "CHOOSE YOUR FIGHTER" },
  { scene: "versus", ms: 3500 },
  { scene: "fight", ms: 13000 },
  { scene: "moves", ms: 5500, head: "MOVE LIST" },
  { scene: "scores", ms: 5500, head: "MONDAY MASTERS" },
];
