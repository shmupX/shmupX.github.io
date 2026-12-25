// Mona Lisa second-boss course: pacing, physics numbers, and the help/hurt
// turn table. The Phaser scene (mona-lisa.js) reads this; tests import it
// without booting a canvas.

export const PHASER_BUILD = "/games/2028-ai/lib/phaser.min.js";
export const PHASER_VERSION = "4.3.0";
export const BPM = 144;
export const BEAT_MS = 60000 / BPM;
export const WIDTH = 736;
export const HEIGHT = 384;
export const COURSE_SECONDS = 96;

export const PHYSICS = Object.freeze({
  gravityY: 640,
  headBounce: 0.86,
  headDrag: 12,
  headMaxSpeed: 520,
  wallBounce: 0.92,
  miniBump: 280,
  monaBump: 340,
  playerBump: 300,
  spinFromHit: 4.2,
  hitStopMs: 80,
});

export const PHASES = Object.freeze([
  { id: "entrance", until: 12, label: "BABALITY!", mood: "watch" },
  { id: "rally", until: 36, label: "BUT NOW WE YOUNG", mood: "help" },
  { id: "twist", until: 60, label: "HELP / HURT", mood: "twist" },
  { id: "final", until: 84, label: "FINAL LAP", mood: "hurt" },
  { id: "bridge", until: COURSE_SECONDS, label: "NEXT COURSE", mood: "watch" },
]);

export const HUD = Object.freeze({
  bpm: "BPM 144",
  finalLap: "FINAL LAP",
  premiere: "MTV WORLD PREMIERE",
  remix: "spriteX REMIX",
  marketing: "JC BUSTILLOS MARKETING",
  lyric: "BUT NOW WE YOUNG",
  babality: "BABALITY!",
  track: "U R  ·  EDWIN ROBINSON II",
});

export const GUARD_SPOTS = Object.freeze([
  { x: 248, y: 228, side: "left" },
  { x: 488, y: 228, side: "right" },
]);

export const ONI_SPOTS = Object.freeze([
  { x: 92, y: 52 },
  { x: 48, y: 112 },
  { x: 108, y: 172 },
  { x: 644, y: 52 },
  { x: 688, y: 112 },
  { x: 628, y: 172 },
]);

export function phaseAt(seconds) {
  const t = Math.max(0, Number(seconds) || 0);
  for (const phase of PHASES) {
    if (t < phase.until) return phase;
  }
  return PHASES[PHASES.length - 1];
}

export function courseDone(seconds) {
  return (Number(seconds) || 0) >= COURSE_SECONDS;
}

/** Mona Lisa's turn: help, hurt, or a volleyball pass. Escalates by phase. */
export function monaTurn(seconds, rally) {
  const phase = phaseAt(seconds);
  const n = Math.max(0, rally | 0);
  if (phase.id === "entrance") return "watch";
  if (phase.id === "bridge") return "watch";
  if (phase.mood === "help") return n % 3 === 2 ? "volley" : "help";
  if (phase.mood === "hurt") return n % 2 === 0 ? "hurt" : "volley";
  // twist: unpredictable, still readable
  const cycle = ["help", "volley", "hurt", "volley"];
  return cycle[n % cycle.length];
}

export function rallySpeed(rally, phaseId) {
  const base = phaseId === "final" ? 1.35 : phaseId === "twist" ? 1.18 : 1;
  return Math.min(2.1, base + Math.max(0, rally) * 0.035);
}

/**
 * One arcade-style step of the head, used by tests to prove gravity, bounce
 * and a wall hit without a browser. The live scene uses Phaser 4.3.0 Arcade
 * with the same constants.
 */
export function stepHead(body, dt, world = { w: WIDTH, h: HEIGHT, floor: 348 }) {
  const next = {
    x: body.x,
    y: body.y,
    vx: body.vx,
    vy: body.vy + PHYSICS.gravityY * dt,
    spin: body.spin || 0,
    r: body.r ?? 14,
  };
  next.x += next.vx * dt;
  next.y += next.vy * dt;
  const r = body.r ?? 14;
  if (next.x < r) {
    next.x = r;
    next.vx = Math.abs(next.vx) * PHYSICS.wallBounce;
    next.spin = -next.spin - next.vx * 0.02;
  } else if (next.x > world.w - r) {
    next.x = world.w - r;
    next.vx = -Math.abs(next.vx) * PHYSICS.wallBounce;
    next.spin = -next.spin + next.vx * 0.02;
  }
  if (next.y > world.floor - r) {
    next.y = world.floor - r;
    next.vy = -Math.abs(next.vy) * PHYSICS.headBounce;
    next.vx *= 0.98;
  }
  if (next.y < r) {
    next.y = r;
    next.vy = Math.abs(next.vy) * PHYSICS.wallBounce;
  }
  const speed = Math.hypot(next.vx, next.vy);
  if (speed > PHYSICS.headMaxSpeed) {
    next.vx *= PHYSICS.headMaxSpeed / speed;
    next.vy *= PHYSICS.headMaxSpeed / speed;
  }
  next.spin += next.vx * dt * 0.08;
  return next;
}

export function applyHit(body, impulseX, impulseY) {
  return {
    ...body,
    vx: body.vx + impulseX,
    vy: body.vy + impulseY,
    spin: (body.spin || 0) + impulseX * 0.02 * PHYSICS.spinFromHit,
  };
}
