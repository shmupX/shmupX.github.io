// DRIFT: fly through the rocks for as long as you can.
//
// A whole game in one file, and the example for writing another: everything it
// uses is AthenaEnv's (Screen, Draw, Color, Font, Pads, Timer, std), the same
// globals a PlayStation 2 build gets. /quickjs/ plays it in QuickJS compiled
// to WebAssembly; `deno task quickjs:run static/quickjs/games/drift` runs it
// with no browser.

const { width: W, height: H } = Screen.getMode();
// The column the launcher shows on a narrow window: 240 of the 640 pixels.
const LEFT = (W - 240) / 2;
const RIGHT = LEFT + 240;
const BEST_FILE = "drift_best.txt";

const INK = Color.new(120, 128, 112);
const DIM = Color.new(56, 72, 56);
const SHIP = Color.new(60, 128, 60);
const FLAME = Color.new(128, 88, 20);
const ROCK = Color.new(96, 76, 64);
const STAR = Color.new(48, 56, 72);

const font = new Font();
const pad = Pads.get(0);
const timer = Timer.new();

const stars = Array.from({ length: 40 }, () => ({
  x: LEFT + Math.random() * 240,
  y: Math.random() * H,
  speed: 30 + Math.random() * 90,
}));

let best = Number(std.loadFile(BEST_FILE)) || 0;
let state = "title";
let ship, rocks, time, nextRock;
let last = 0;

function start() {
  ship = { x: W / 2, y: H - 70 };
  rocks = [];
  time = 0;
  nextRock = 0;
  state = "play";
}

function crash() {
  state = "over";
  if (time <= best) return;
  best = time;
  const file = std.open(BEST_FILE, "w");
  file.puts(String(best));
  file.close();
}

function play(dt) {
  time += dt;
  const slow = pad.pressed(Pads.CROSS) ? 0.45 : 1;
  const step = 210 * slow * dt;
  const x = (pad.pressed(Pads.RIGHT) ? 1 : 0) - (pad.pressed(Pads.LEFT) ? 1 : 0);
  const y = (pad.pressed(Pads.DOWN) ? 1 : 0) - (pad.pressed(Pads.UP) ? 1 : 0);
  ship.x = Math.min(RIGHT - 10, Math.max(LEFT + 10, ship.x + (x || pad.lx / 128) * step));
  ship.y = Math.min(H - 14, Math.max(40, ship.y + (y || pad.ly / 128) * step));

  nextRock -= dt;
  if (nextRock <= 0) {
    const size = 12 + Math.random() * 26;
    rocks.push({
      x: LEFT + Math.random() * (240 - size),
      y: -size,
      size,
      speed: 90 + Math.random() * 60 + time * 4,
    });
    nextRock = Math.max(0.12, 0.6 - time * 0.012);
  }
  for (const rock of rocks) rock.y += rock.speed * dt;
  rocks = rocks.filter((rock) => rock.y < H);

  const hit = rocks.some((rock) =>
    ship.x + 5 > rock.x && ship.x - 5 < rock.x + rock.size &&
    ship.y + 7 > rock.y && ship.y - 7 < rock.y + rock.size
  );
  if (hit) crash();
}

function centred(text, y, color, scale = 1) {
  font.scale = scale;
  font.color = color;
  font.print((W - font.getTextSize(text).width) / 2, y, text);
}

const seconds = (t) => t.toFixed(1) + " s";

Screen.display(() => {
  const now = Timer.getTime(timer) / 1e6;
  // A tab that was away comes back with one long frame; play it as a short one.
  const dt = Math.min(0.05, now - last);
  last = now;
  pad.update();

  Screen.clear(Color.new(2, 4, 8));
  for (const star of stars) {
    star.y = (star.y + star.speed * dt) % H;
    Draw.rect(star.x, star.y, 1, 2, STAR);
  }

  if (state === "play") play(dt);
  else if (pad.justPressed(Pads.START) || pad.justPressed(Pads.CROSS)) start();

  if (state !== "title") {
    for (const r of rocks) Draw.rect(r.x, r.y, r.size, r.size, ROCK);
    Draw.rect(ship.x - 2, ship.y - 9, 4, 14, SHIP);
    Draw.rect(ship.x - 8, ship.y + 1, 16, 4, SHIP);
    if (state === "play") Draw.rect(ship.x - 1, ship.y + 6, 2, 5, FLAME);
  }

  if (state === "title") {
    centred("DRIFT", 150, SHIP, 4);
    centred("ARROWS OR STICK TO FLY", 230, INK);
    centred("HOLD Z TO SLOW DOWN", 248, INK);
    centred("PRESS START", 290, INK, 1.5);
  } else {
    centred(seconds(time), 14, INK, 1.5);
  }
  if (state === "over") {
    centred("CRASHED", 180, FLAME, 3);
    centred("PRESS START", 240, INK, 1.5);
  }
  if (best > 0) centred("BEST " + seconds(best), H - 18, DIM);
});
