// The Phaser 4 half of the story: one scene that redraws itself for each card.
// It uses the Phaser that the page loads as a classic script
// (/games/2028-ai/lib/phaser.min.js, the build every game on the site runs),
// so this page doubles as a smoke test of that build.
//
// Words never go on the canvas: the canvas is 180x320 and upscaled with
// nearest-neighbour, so text would blur. The scene reports pops, rows and
// percentages through onEvent and App.svelte draws them in HTML.

import { STORY } from "./story.js";
import { sfx } from "./sfx.js";
import { adById, FEATURE, LAUNCH, shuffleAd } from "./ads.js";

export const W = 180;
export const H = 320;
const A = (k) => `digidaniel_${k}`;

// ── the house ads, all through the city ─────────────────────────────────
// A trifecta puts the shmupX trailer kit's videos into the world:
//   movie theater screen  the NOW SHOWING card (App.svelte plays the C2 Short)
//   digital signage       a city bus with the shmupX launch date on its LED
//                         strip and the card's ad playing on its side screen
//   subliminal            a two-frame flash of the card's ad, on nearly every
//                         card
// Every card shuffles in one of the known games and music videos (ads.js);
// its screens play that one, and App.svelte's ad chip names it with PLAY,
// SHARE and 2P. The bus counts as words on the canvas only because its LED
// strip is drawn in pixels, like the sign it is.

// How often the trailer turns up where nobody put it: crazy high.
const COINCIDENCE = 0.97;

// The rule, by its name: once the player has looked at the house game on the
// bus, the next shuffle loads that game into the arcade cabinet closest to
// the player and within the camera, on the next card that has a cabinet. One
// load per sighting. It lasts through WATCH AGAIN and a reload in the same
// tab (sessionStorage), so a bus seen in Chapter 6 lights the JAN cabinet on
// the next run.
export const WHEN_PLAYER_LOOKS_AT_HOUSE_GAME_NEXT_SHUFFLE_LOADS_IT_IN_THE_ARCADE_CLOSEST_AND_WITHIN_CAMERA = true;
const SIGHTING_KEY = "digi-story:house-game-seen";
const sighting = {
  get() {
    try {
      return sessionStorage.getItem(SIGHTING_KEY);
    } catch {
      return null;
    }
  },
  set(id) {
    try {
      if (id) sessionStorage.setItem(SIGHTING_KEY, id);
      else sessionStorage.removeItem(SIGHTING_KEY);
    } catch {
      /* private mode: the rule still holds until the page closes */
    }
    memo = id;
  },
};
let memo = null;
const seenId = () => sighting.get() ?? memo;

// The cards with an arcade cabinet on camera.
const hasCabinet = (card) =>
  card.scene === "steamLadder" || (card.scene === "eraVideos" && (card.theme ?? "arcade") === "arcade");

// The cabinet closest to the player among those inside the camera.
function closestInCamera(xs, playerX) {
  let best = -1;
  xs.forEach((x, i) => {
    if (x < 0 || x > W) return;
    if (best < 0 || Math.abs(x - playerX) < Math.abs(xs[best] - playerX)) best = i;
  });
  return best;
}

// No flashes for anyone who asked the system for less motion.
const CALM = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

// One <video> per ad, muted and looping, kept off screen; the scene copies
// its frames onto canvas textures. Same-origin files only, so the canvas is
// never tainted for WebGL.
const videos = new Map();
function videoFor(src) {
  let v = videos.get(src);
  if (!v) {
    v = document.createElement("video");
    v.muted = true;
    v.defaultMuted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = "auto";
    v.setAttribute("playsinline", "");
    v.setAttribute("muted", "");
    v.setAttribute("aria-hidden", "true");
    v.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
    v.src = src;
    document.body.append(v);
    videos.set(src, v);
  }
  return v;
}
function pauseVideos() {
  for (const v of videos.values()) v.pause();
}
// A phone that blocked muted autoplay gets another go on the next tap.
const wanted = new Set();
export function wakeVideos() {
  for (const v of wanted) if (v.paused) v.play().catch(() => {});
}

// A 3x5 pixel font for the bus's LED strip and screens with no video.
const GLYPHS = {
  A: "010101111101101", B: "110101110101110", C: "011100100100011", D: "110101101101110",
  E: "111100110100111", F: "111100110100100", G: "011100101101011", H: "101101111101101",
  I: "111010010010111", J: "001001001101010", K: "101101110101101", L: "100100100100111",
  M: "101111111101101", N: "110101101101101", O: "010101101101010", P: "110101110100100",
  Q: "010101101110011", R: "110101110101101", S: "011100010001110", T: "111010010010010",
  U: "101101101101111", V: "101101101101010", W: "101101111111101", X: "101101010101101",
  Y: "101101010010010", Z: "111001010100111", 0: "111101101101111", 1: "010110010010111",
  2: "110001010100111", 3: "110001010001110", 4: "101101111001001", 5: "111100110001110",
  6: "011100111101111", 7: "111001010010010", 8: "111101111101111", 9: "111101111001110",
  ".": "000000000000010", "'": "010010000000000", " ": "000000000000000",
};
const textWidth = (text) => text.length * 4 - 1;
// plot(x, y) fills one pixel.
function pixelText(text, x, y, plot) {
  [...text.toUpperCase()].forEach((ch, i) => {
    const bits = GLYPHS[ch] ?? GLYPHS[" "];
    for (let b = 0; b < 15; b++) if (bits[b] === "1") plot(x + i * 4 + (b % 3), y + Math.floor(b / 3));
  });
}
let tvSeq = 0;

const BG = {
  sky: [0x9fd3ff, 0x9fd3ff, 0xe8f6ff, 0xe8f6ff],
  dusk: [0xff8a5c, 0xff8a5c, 0x3b1c5a, 0x3b1c5a],
  mint: [0xa9f0dc, 0xa9f0dc, 0xf3fff9, 0xf3fff9],
  violet: [0x8f6bff, 0x8f6bff, 0x1a1033, 0x1a1033],
  night: [0x0d1b3d, 0x0d1b3d, 0x02040c, 0x02040c],
  lilac: [0xd8c4ff, 0xd8c4ff, 0xfbf8ff, 0xfbf8ff],
  blush: [0xff9ea6, 0xff9ea6, 0xfff1f2, 0xfff1f2],
  teal: [0x12606a, 0x12606a, 0x02090c, 0x02090c],
  // Chapter 6 (Lime): bike-lane green fading into postcard paper.
  lime: [0x1fd13a, 0x1fd13a, 0xf4f0e6, 0xf4f0e6],
};

const LIME = 0x1fd13a;
const LIME_DARK = 0x0e7a22;

// Where his head sits in each frame of the sprite: [x of the top outline's
// first pixel, its row]. The Discord headband (Chapter 5) is drawn from this
// at run time, so the sprite sheet stays the one sheet. The block frame is the
// red guard outline and gets no headband.
const HEADS = {
  idle0: [7, 2], idle1: [7, 2], idle2: [7, 2], idle3: [7, 3],
  walk0: [7, 2], walk1: [7, 3], walk2: [7, 2], walk3: [7, 3],
  punch0: [7, 2], punch1: [8, 2], punch2: [7, 2],
  uppercut0: [7, 3], uppercut1: [8, 1], uppercut2: [7, 2],
  kick0: [6, 2], kick1: [5, 3], kick2: [7, 2],
  hurt0: [5, 2], hurt1: [6, 2],
  ko0: [4, 3], ko1: [6, 8], ko2: [8, 13],
  win0: [7, 2], win1: [7, 3],
};

// Floor line for the YouTube era cards: the words and video tiles sit above
// it, Digi Daniel and his prop act along the strip below it.
const ERA_FLOOR = 300;

export function startStory(parent, { onReady, onEvent, onError }) {
  const P = globalThis.Phaser;
  if (!P) {
    onError?.("Phaser did not load.");
    return null;
  }
  let scene = null;
  let pending = 0;

  class StoryScene extends P.Scene {
    constructor() {
      super("story");
      this.gen = 0;
      this.layer = null;
      this.followers = [];
      this.screens = [];
      this.ad = FEATURE;
      this.house = false;
    }

    update() {
      for (const f of this.followers) f();
      for (const s of this.screens) this.paint(s);
    }

    preload() {
      this.load.atlas("digidaniel", "/digi-story/art/digidaniel.png", "/digi-story/art/digidaniel.json");
      this.load.animation("digidanielAnims", "/digi-story/art/digidaniel_anims.json");
      this.load.on("loaderror", (file) => onError?.(`Could not load ${file.key}.`));
    }

    create() {
      const g = this.add.graphics();
      g.fillStyle(0xffffff, 1).fillRect(0, 0, 2, 2);
      g.generateTexture("px", 2, 2);
      g.destroy();
      scene = this;
      onReady?.(P.VERSION);
      // onReady usually shows the first card itself; only show it here if not,
      // because a second showCard would wipe the first one's screens.
      if (this.gen === 0) this.showCard(pending);
    }

    // ── helpers ──────────────────────────────────────────────────────────
    wait(ms) {
      return new Promise((res) => this.time.delayedCall(ms, res));
    }

    alive(gen) {
      return gen === this.gen && this.layer;
    }

    act(dan, key, then = "idle") {
      return new Promise((res) => {
        dan.play(A(key));
        dan.once("animationcomplete", () => {
          if (then) dan.play(A(then));
          res();
        });
      });
    }

    tweenTo(target, props) {
      return new Promise((res) => this.tweens.add({ targets: target, ...props, onComplete: res }));
    }

    // A pop that is a picture from 2028's art (App.svelte's `art`), not a word.
    popArt(art, x, y) {
      onEvent?.({ type: "pop", art, x: x / W, y: y / H });
    }

    pop(text, x, y, color = "#fff") {
      onEvent?.({ type: "pop", text, x: x / W, y: y / H, color });
    }

    shake(obj, amount = 3) {
      const x0 = obj.x;
      this.tweens.add({ targets: obj, x: x0 + amount, duration: 40, yoyo: true, repeat: 3, onComplete: () => (obj.x = x0) });
    }

    background(kind, floorY) {
      const g = this.add.graphics();
      const c = BG[kind] ?? BG.sky;
      // Banded by hand rather than fillGradientStyle, which the Canvas
      // renderer (no-WebGL phones, headless browsers) leaves blank.
      const top = P.Display.Color.IntegerToColor(c[0]);
      const bottom = P.Display.Color.IntegerToColor(c[2]);
      const bands = 40;
      for (let b = 0; b < bands; b++) {
        const k = b / (bands - 1);
        const col = P.Display.Color.GetColor(
          Math.round(top.red + (bottom.red - top.red) * k),
          Math.round(top.green + (bottom.green - top.green) * k),
          Math.round(top.blue + (bottom.blue - top.blue) * k),
        );
        g.fillStyle(col, 1).fillRect(0, Math.floor((b * H) / bands), W, Math.ceil(H / bands) + 1);
      }
      // A faint checker in the top corner, like a pinned sticker sheet.
      g.fillStyle(0xffffff, 0.12);
      for (let y = 0; y < 6; y++) {
        for (let x = 0; x < 9; x++) if ((x + y) % 2 === 0) g.fillRect(x * 10, y * 10, 10, 10);
      }
      if (floorY) {
        g.fillStyle(0x000000, 0.35).fillRect(0, floorY, W, H - floorY);
        g.fillStyle(0xffffff, 0.25).fillRect(0, floorY, W, 1);
      }
      this.layer.add(g);
    }

    fighter(x, floorY, scale = 3) {
      const dan = this.add.sprite(x, floorY, "digidaniel").setOrigin(0.5, 1).setScale(scale);
      dan.play(A("idle"));
      this.layer.add(dan);
      return dan;
    }

    // ── house ads ────────────────────────────────────────────────────────
    // A w x h screen at (x, y) in `parent` that plays `ad`'s video (copied
    // onto a canvas texture every frame), or shows its tag when it has none.
    tv(parent, x, y, w, h, ad = this.ad) {
      const key = `tv-${++tvSeq}`;
      const tex = this.textures.createCanvas(key, w, h);
      const img = this.add.image(x, y, key);
      (parent ?? this.layer).add(img);
      const video = ad.video ? videoFor(ad.video) : null;
      if (video) {
        wanted.add(video);
        video.play().catch(() => {});
      }
      const s = { key, tex, img, w, h, ad, video, t: -1 };
      this.screens.push(s);
      this.paint(s, true);
      return img;
    }

    paint(s, first = false) {
      const { tex, w, h, video } = s;
      const ctx = tex.context;
      if (video && video.readyState >= 2) {
        if (video.currentTime === s.t) return;
        s.t = video.currentTime;
        // Cover: crop the video to the screen's shape, centered.
        const vw = video.videoWidth || 9;
        const vh = video.videoHeight || 16;
        const scale = Math.max(w / vw, h / vh);
        const sw = w / scale;
        const sh = h / scale;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, w, h);
        tex.refresh();
        return;
      }
      if (!first) return;
      // No frame yet (or no video at all): the ad's tag on a dark screen.
      ctx.fillStyle = "#0a0a12";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = s.ad.kind === "game" ? "#4fffd2" : "#ff4fd8";
      const tag = s.ad.tag;
      const k = Math.max(1, Math.floor(Math.min((w - 2) / textWidth(tag), (h - 2) / 5)));
      const x0 = Math.floor((w - textWidth(tag) * k) / 2);
      const y0 = Math.floor((h - 5 * k) / 2);
      pixelText(tag, 0, 0, (x, y) => ctx.fillRect(x0 + x * k, y0 + y * k, k, k));
      tex.refresh();
    }

    dropTv(img) {
      const i = this.screens.findIndex((s) => s.img === img);
      if (i < 0) return;
      const [s] = this.screens.splice(i, 1);
      img.destroy();
      this.textures.remove(s.key);
    }

    // Subliminal: two frames of the card's ad over the whole card.
    subliminal(gen) {
      this.time.delayedCall(1500 + Math.random() * 3000, () => {
        if (!this.alive(gen)) return;
        const img = this.tv(this.layer, W / 2, H / 2, W, H).setAlpha(0.3);
        this.layer.bringToTop(img);
        this.time.delayedCall(70, () => this.alive(gen) && this.dropTv(img));
      });
    }

    // Digital signage: a city bus, its LED strip carrying the shmupX launch
    // date and its side screen the card's ad. Make it before Digi Daniel so
    // it passes behind him, then drive() it.
    bus(floor) {
      const bus = this.add.container(-60, floor);
      const g = this.add.graphics();
      g.fillStyle(0x000000, 0.25).fillRect(-46, -3, 92, 3);
      g.fillStyle(0xffc83d).fillRoundedRect(-48, -42, 96, 36, 4);
      g.fillStyle(0xe0a020).fillRect(-48, -14, 96, 4);
      g.fillStyle(0x223344);
      for (let i = 0; i < 7; i++) g.fillRect(-44 + i * 12, -38, 9, 8);
      g.fillStyle(0x9fd3ff).fillRect(41, -38, 6, 16);
      g.fillStyle(0xfff27a).fillRect(45, -16, 3, 3);
      g.fillStyle(0xff3355).fillRect(-48, -16, 2, 3);
      g.fillStyle(0x0a0a12).fillRect(-45, -28, 64, 10).fillRect(21, -28, 20, 15);
      for (const wx of [-30, 28]) {
        g.fillStyle(0x111111).fillCircle(wx, -6, 6);
        g.fillStyle(0x777777).fillCircle(wx, -6, 2);
      }
      const led = this.add.graphics();
      pixelText(`SHMUPX ${LAUNCH}`, -43, -26, (x, y) => led.fillStyle(0xff4fd8).fillRect(x, y, 1, 1));
      this.tweens.add({ targets: led, alpha: 0.55, duration: 380, yoyo: true, repeat: -1, ease: "Stepped" });
      bus.add([g, led]);
      this.tv(bus, 31, -20.5, 18, 13);
      this.layer.add(bus);
      return bus;
    }

    // Drives the bus across. Once it is well inside the camera the player has
    // looked at the house game, and the sighting is kept for the next cabinet.
    drive(bus, gen, ms = 3600, from = -60, to = W + 60) {
      bus.x = from;
      onEvent?.({ type: "ad", id: this.ad.id, where: "ON THE BUS" });
      let looked = false;
      return this.tweenTo(bus, {
        x: to,
        duration: ms,
        onUpdate: () => {
          if (looked || !this.alive(gen) || bus.x < W * 0.3 || bus.x > W * 0.7) return;
          looked = true;
          sighting.set(this.ad.id);
        },
      });
    }

    // The rule's other half: on a card with cabinets, if the player has seen
    // the house game, load it into the cabinet closest to the player within
    // the camera. `cabs` are [container, screenX, screenY, w, h, worldX].
    loadHouseGame(cabs, playerX) {
      if (!this.house) return -1;
      const i = closestInCamera(cabs.map((c) => c[5]), playerX);
      if (i < 0) return -1;
      const [cab, x, y, w, h, wx] = cabs[i];
      // The sighting is used up once a cabinet actually takes the game.
      sighting.set(null);
      this.tv(cab, x, y, w, h);
      onEvent?.({ type: "ad", id: this.ad.id, where: "LOADED IN THE ARCADE" });
      this.time.delayedCall(900, () => this.pop("LOADED!", wx, cab.y - 80, "#4fffd2"));
      return i;
    }

    // A purple headband with a pink badge, tied at the back, redrawn every
    // frame over whichever pose he is in. Hidden until `band.visible = true`.
    headband(dan) {
      const g = this.add.graphics().setVisible(false);
      this.layer.add(g);
      this.followers.push(() => {
        g.clear();
        const head = HEADS[dan.frame.name.replace("digidaniel_", "")];
        if (!g.visible || !head) return;
        const [hx, ht] = head;
        const sc = dan.scaleX;
        const flip = dan.flipX;
        const px = (x, y, w, h, color) => {
          const wx = dan.x + (flip ? 8 - x - w : x - 8) * sc;
          g.fillStyle(color, dan.alpha).fillRect(wx, dan.y + (y - 32) * sc, w * sc, h * sc);
        };
        px(hx - 1, ht + 1, 6, 1, 0x6e34aa);
        px(hx - 2, ht + 2, 8, 1, 0x6e34aa);
        px(hx + 3, ht + 1, 1, 2, 0xf064d2);
        px(hx - 3, ht + 2, 1, 2, 0x6e34aa);
        px(hx - 4, ht + 3, 1, 1, 0x6e34aa);
      });
      return g;
    }

    // A green kick scooter (Chapter 6) with Digi Daniel standing on its deck.
    // Move `ride` to ride; play kick on `dan` to push off; spin(true) turns
    // the wheels. Face left with ride.scaleX = -1.
    scooter(x, floor) {
      const ride = this.add.container(x, floor);
      const g = this.add.graphics();
      g.lineStyle(3, LIME, 1).lineBetween(17, -6, 13, -52);
      g.fillStyle(0x111111).fillRect(6, -54, 13, 3);
      g.fillStyle(LIME).fillRect(4, -54, 3, 3).fillRect(18, -54, 3, 3);
      g.fillStyle(0xfff27a).fillRect(14, -38, 3, 3);
      g.fillStyle(LIME_DARK).fillRect(-21, -12, 38, 4);
      g.fillStyle(LIME).fillRect(-21, -12, 38, 1);
      g.fillStyle(0x111111).fillRect(-23, -11, 3, 2);
      ride.add(g);
      const wheels = [-16, 17].map((wx) => {
        const w = this.add.graphics({ x: wx, y: -5 });
        w.fillStyle(0x111111).fillCircle(0, 0, 5);
        w.fillStyle(0xd8d8d8).fillCircle(0, 0, 2);
        w.fillStyle(0x555555).fillRect(-4, -0.5, 8, 1).fillRect(-0.5, -4, 1, 8);
        ride.add(w);
        return w;
      });
      const dan = this.add.sprite(-3, -12, "digidaniel").setOrigin(0.5, 1).setScale(2.5);
      dan.play(A("idle"));
      ride.add(dan);
      this.layer.add(ride);
      const spins = wheels.map((w) =>
        this.tweens.add({ targets: w, angle: 360, duration: 420, repeat: -1, paused: true })
      );
      const spin = (on) => spins.forEach((t) => (on ? t.resume() : t.pause()));
      return { ride, dan, spin };
    }

    // Push off once: a kick, then back to standing on the deck.
    push(dan) {
      dan.play(A("kick"));
      dan.once("animationcomplete", () => dan.play(A("idle")));
      sfx.whiff();
    }

    // A saguaro, drawn into graphics `g` standing on y = floor.
    saguaro(g, x, floor, h, color = 0x1d4a2a) {
      g.fillStyle(color).fillRect(x - 2, floor - h, 5, h);
      g.fillRect(x - 8, floor - h * 0.62, 3, h * 0.3).fillRect(x - 8, floor - h * 0.36, 8, 3);
      g.fillRect(x + 6, floor - h * 0.75, 3, h * 0.28).fillRect(x + 1, floor - h * 0.5, 8, 3);
    }

    // A ring that grows out of (x, y) and fades, like sound on a mic.
    ring(x, y, color = 0x3ee6f0) {
      const r = this.add.circle(x, y, 6).setStrokeStyle(1, color, 1);
      this.layer.add(r);
      this.tweens.add({ targets: r, scale: 7, alpha: 0, duration: 1300, ease: "Quad.easeOut", onComplete: () => r.destroy() });
    }

    // ── card switching ───────────────────────────────────────────────────
    showCard(i) {
      this.gen++;
      this.tweens.killAll();
      this.time.removeAllEvents();
      if (this.layer) this.layer.destroy();
      for (const s of this.screens) this.textures.remove(s.key);
      this.screens = [];
      wanted.clear();
      pauseVideos();
      this.followers = [];
      this.layer = this.add.container(0, 0);
      const card = STORY[i];
      // The next shuffle: the theater always runs the feature, a cabinet
      // card after a sighting loads the house game that was seen, and every
      // other card draws a new ad.
      const seen = seenId();
      this.house = false;
      if (card.scene === "nowShowing") this.ad = FEATURE;
      else if (seen && hasCabinet(card)) {
        this.ad = adById(seen);
        this.house = true;
      } else this.ad = shuffleAd(this.ad?.id);
      const run = ROUTINES[card.scene];
      run.call(this, card, this.gen).catch((e) => console.warn("[digi-story]", e));
      if (!CALM && card.scene !== "nowShowing" && Math.random() < COINCIDENCE) this.subliminal(this.gen);
    }
  }


  // ── props for the YouTube era cards ─────────────────────────────────
  // build(floor) draws the prop into this.layer and returns what beat needs;
  // beat(dan, state, row, gen) is one go at it while tile `row` is lit.
  const ERA_PROPS = {
    // JAN: an arcade cabinet that wakes up when it gets hit.
    arcade: {
      standX: 100,
      build(floor) {
        const cab = this.add.container(150, floor).setScale(1.5);
        const c = this.add.graphics();
        c.fillStyle(0x1d1d2b).fillRect(-16, -62, 32, 62);
        c.fillStyle(0xff3355).fillRect(-16, -62, 32, 9);
        c.fillStyle(0xffe14d).fillRect(-12, -59, 24, 3);
        c.fillStyle(0x0a0a12).fillRect(-12, -49, 24, 19);
        c.fillStyle(0x3a3a55).fillRect(-18, -28, 36, 6);
        c.fillStyle(0xff3355).fillRect(-12, -27, 3, 3);
        c.fillStyle(0x4fffd2).fillRect(-2, -27, 3, 3).fillRect(4, -27, 3, 3);
        c.fillStyle(0xffe14d).fillRect(-4, -14, 8, 4);
        cab.add(c);
        const screen = this.add.rectangle(0, -40, 22, 17, 0x223355).setOrigin(0.5);
        cab.add(screen);
        this.layer.add(cab);
        // He stands at 100; the cabinet is the one in camera.
        this.loadHouseGame([[cab, 0, -40, 22, 17, 150]], 100);
        return { cab, screen };
      },
      async beat(dan, { cab, screen }, row, gen) {
        // Round 2 is 2028's gold ROUND 2 card (App.svelte reads it from the
        // game's UI atlas); COIN IN! stays a word.
        dan.play(A(row ? "kick" : "punch"));
        await this.wait(100);
        if (!this.alive(gen)) return;
        sfx.hit();
        this.shake(cab, 2);
        screen.setFillStyle(row ? 0xff7a4f : 0x4fffd2);
        this.tweens.add({ targets: screen, alpha: 0.4, duration: 120, yoyo: true, repeat: 3 });
        if (row) this.popArt("round2", 126, ERA_FLOOR - 112);
        else this.pop("COIN IN!", 140, ERA_FLOOR - 112, "#4fffd2");
        await new Promise((r) => dan.once("animationcomplete", r));
        dan.play(A("idle"));
        await this.wait(1100);
        if (this.alive(gen)) screen.setFillStyle(0x223355);
      },
    },

    // MAR: the training stage. A dummy with a green hurtbox, and a red hitbox
    // that shows for the active frames of each move.
    framedata: {
      standX: 92,
      build(floor) {
        const grid = this.add.graphics();
        grid.lineStyle(1, 0x7a2ee6, 0.25);
        for (let x = 0; x <= W; x += 12) grid.lineBetween(x, floor - 110, x, floor);
        for (let y = floor - 108; y <= floor; y += 12) grid.lineBetween(0, y, W, y);
        this.layer.add(grid);
        const dummy = this.add.container(146, floor).setScale(1.5);
        const d = this.add.graphics();
        d.fillStyle(0x6b4a2b).fillRect(-2, -10, 4, 10);
        d.fillStyle(0xc89a5c).fillRect(-7, -46, 14, 36);
        d.fillStyle(0xc89a5c).fillCircle(0, -52, 6);
        d.lineStyle(1, 0x22cc66, 1).strokeRect(-9, -58, 18, 50);
        dummy.add(d);
        const hit = this.add.rectangle(0, 0, 20, 12).setStrokeStyle(1, 0xff2244).setFillStyle(0xff2244, 0.35).setVisible(false);
        this.layer.add([dummy, hit]);
        return { dummy, hit };
      },
      async beat(dan, { dummy, hit }, row, gen) {
        const move = row ? "kick" : "punch";
        const tag = row ? ["ACTIVE 3F", "+2 ON BLOCK"] : ["STARTUP 4F", "-1 ON BLOCK"];
        dan.play(A(move));
        await this.wait(90);
        if (!this.alive(gen)) return;
        hit.setPosition(dan.x + 32, dan.y - (row ? 34 : 66)).setVisible(true);
        sfx.block();
        this.shake(dummy, 2);
        this.pop(tag[0], 128, ERA_FLOOR - 124, "#ff2244");
        await this.wait(140);
        hit.setVisible(false);
        await new Promise((r) => dan.once("animationcomplete", r));
        dan.play(A("idle"));
        await this.wait(500);
        if (!this.alive(gen)) return;
        this.pop(tag[1], 128, ERA_FLOOR - 108, "#22cc66");
        await this.wait(700);
      },
    },

    // SEP: a run with a hole in the level. He clips into it and the clock
    // drops.
    speedrun: {
      standX: 40,
      build(floor) {
        const hole = this.add.container(140, floor - 44).setScale(1.4);
        const h = this.add.graphics();
        h.fillStyle(0x7c3cff, 0.5).fillCircle(0, 0, 15);
        h.fillStyle(0x2a0a55, 1).fillCircle(0, 0, 10);
        h.fillStyle(0x000000, 1).fillCircle(0, 0, 5);
        hole.add(h);
        this.tweens.add({ targets: hole, angle: 360, duration: 1400, repeat: -1 });
        this.tweens.add({ targets: hole, scale: 1.15, duration: 500, yoyo: true, repeat: -1 });
        this.layer.add(hole);
        return { hole, time: 61.27 };
      },
      async beat(dan, state, row, gen) {
          dan.play(A("walk"));
        dan.anims.timeScale = 2.2;
        await this.tweenTo(dan, { x: 104, duration: 520 });
        if (!this.alive(gen)) return;
        dan.anims.timeScale = 1;
        dan.play(A("uppercut"));
        sfx.whiff();
        await this.tweenTo(dan, { x: 140, y: ERA_FLOOR - 36, scale: 0.8, duration: 360, ease: "Quad.easeOut" });
        if (!this.alive(gen)) return;
        sfx.hit();
        this.tweens.add({ targets: dan, alpha: 0, duration: 60, yoyo: true, repeat: 4 });
        await this.wait(420);
        if (!this.alive(gen)) return;
        state.time = Math.max(9.99, state.time - (row ? 7.42 : 12.88));
        this.pop("GLITCH!", 140, ERA_FLOOR - 100, "#7c3cff");
        const t = state.time;
        const m = Math.floor(t / 60);
        const sec = (t % 60).toFixed(2).padStart(5, "0");
        this.pop(`${m}:${sec}`, 60, ERA_FLOOR - 124, "#ffe14d");
        dan.setAlpha(0).setScale(3).setPosition(-24, ERA_FLOOR);
        dan.play(A("walk"));
        dan.setAlpha(1);
        await this.tweenTo(dan, { x: 40, duration: 500 });
        if (!this.alive(gen)) return;
        dan.play(A("idle"));
        await this.wait(400);
      },
    },
  };

  // One small arcade cabinet for the Steam ladder. `color` is its marquee;
  // light() wakes the screen up in that color and leaves it on.
  function steamCabinet(x, floor, color) {
    const tone = parseInt(color.slice(1), 16);
    const cab = this.add.container(x, floor);
    const c = this.add.graphics();
    c.fillStyle(0x1d1d2b).fillRect(-11, -60, 22, 60);
    c.fillStyle(0x2c2c40).fillRect(-11, -60, 2, 60);
    c.fillStyle(0x0a0a12).fillRect(-8, -48, 16, 14);
    c.fillStyle(0x3a3a55).fillRect(-12, -30, 24, 5);
    c.fillStyle(0xff3355).fillRect(-8, -29, 2, 2);
    c.fillStyle(0x4fffd2).fillRect(1, -29, 2, 2).fillRect(5, -29, 2, 2);
    c.fillStyle(0xffe14d).fillRect(-3, -14, 6, 3);
    cab.add(c);
    const marquee = this.add.rectangle(0, -56, 22, 8, tone).setAlpha(0.35);
    const screen = this.add.rectangle(0, -41, 14, 12, 0x161626);
    cab.add([marquee, screen]);
    this.layer.add(cab);
    return {
      cab,
      light: () => {
        marquee.setAlpha(1);
        screen.setFillStyle(tone);
        this.tweens.add({ targets: screen, alpha: 0.45, duration: 110, yoyo: true, repeat: 3 });
      },
    };
  }

  // ── the cards ─────────────────────────────────────────────────────────
  const ROUTINES = {
    async intro(card, gen) {
      this.background(card.bg, 0);
      // The far street, where the bus goes by behind him.
      const street = this.add.graphics();
      street.fillStyle(0x10213a, 0.18).fillRect(0, 200, W, 10);
      street.fillStyle(0xffffff, 0.5).fillRect(0, 210, W, 1);
      this.layer.add(street);
      const bus = this.bus(210);
      const dan = this.fighter(W / 2, 262, 4);
      const moves = ["punch", "uppercut", "kick", "punch", "punch"];
      let n = 0;
      this.time.delayedCall(700, () => this.alive(gen) && this.drive(bus, gen, 4200));
      await this.wait(1200);
      while (this.alive(gen)) {
        sfx.whiff();
        await this.act(dan, moves[n++ % moves.length]);
        await this.wait(900);
      }
    },

    async consoleWars(card, gen) {
      const floor = 236;
      this.background(card.bg, floor);
      // Two anonymous 32-bit boxes: a light one with a disc lid, a dark one with a slot.
      const boxA = this.add.container(34, floor);
      const ga = this.add.graphics();
      ga.fillStyle(0xd4d4dc).fillRect(-20, -22, 40, 22);
      ga.fillStyle(0x9a9aa8).fillCircle(0, -14, 7);
      ga.fillStyle(0x3a3a46).fillRect(-16, -5, 8, 2).fillRect(8, -5, 8, 2);
      boxA.add(ga);
      const boxB = this.add.container(146, floor);
      const gb = this.add.graphics();
      gb.fillStyle(0x2a2a33).fillRect(-20, -22, 40, 22);
      gb.fillStyle(0x55556a).fillRect(-14, -17, 28, 4);
      gb.fillStyle(0xff3355).fillRect(12, -6, 3, 3);
      boxB.add(gb);
      this.layer.add([boxA, boxB]);

      const dan = this.fighter(-20, floor, 3);
      dan.play(A("walk"));
      await this.tweenTo(dan, { x: W / 2, duration: 1500 });
      if (!this.alive(gen)) return;
      dan.play(A("idle"));
      await this.wait(400);

      dan.setFlipX(true);
      dan.play(A("punch"));
      await this.wait(90);
      sfx.hit();
      this.shake(boxA);
      this.pop("32 BITS!", 34, floor - 40, "#ffe14d");
      await new Promise((r) => dan.once("animationcomplete", r));
      dan.play(A("idle"));
      await this.wait(700);
      if (!this.alive(gen)) return;

      dan.play(A("kick"));
      await this.wait(110);
      sfx.hit();
      this.tweens.add({ targets: boxB, angle: 18, x: 160, duration: 160, yoyo: true });
      this.pop("ALSO 32!", 146, floor - 40, "#7cf4ff");
      await new Promise((r) => dan.once("animationcomplete", r));
      dan.play(A("idle"));
      await this.wait(800);
      if (!this.alive(gen)) return;

      dan.play(A("win"));
      sfx.win();
      this.pop("HISTORY: SETTLED", W / 2, floor - 108, "#fff");
    },

    async topMoves(card, gen) {
      const floor = 158;
      this.background(card.bg, 0);
      const ring = this.add.graphics();
      ring.fillStyle(0x000000, 0.12).fillEllipse(W / 2, floor, 70, 10);
      this.layer.add(ring);
      const dan = this.fighter(W / 2, floor, 3);
      await this.wait(500);
      const plan = [
        ["punch", 0, "JAB"],
        ["uppercut", 1, "UPPERCUT"],
        ["kick", 2, "KICK"],
        ["block", 3, "BLOCK"],
        ["hurt", 4, "OOF"],
      ];
      let i = 0;
      while (this.alive(gen)) {
        const [move, row, word] = plan[i++ % plan.length];
        onEvent?.({ type: "row", row });
        if (move === "block") {
          dan.play(A("block"));
          sfx.block();
          this.pop(word, W / 2 + 34, floor - 80, "#1b1b1b");
          await this.wait(800);
          dan.play(A("idle"));
        } else if (move === "hurt") {
          // A rogue controller flies in from off-card.
          const pad = this.add.image(W + 8, floor - 78, "px").setScale(5, 3).setTint(0x333344);
          this.layer.add(pad);
          await this.tweenTo(pad, { x: W / 2 + 6, angle: -540, duration: 380 });
          if (!this.alive(gen)) return;
          sfx.hit();
          this.pop(word, W / 2 - 30, floor - 90, "#ff3355");
          this.tweens.add({ targets: pad, x: W + 30, y: floor - 140, alpha: 0, duration: 400 });
          await this.act(dan, "hurt");
        } else {
          sfx.whiff();
          this.pop(word, W / 2 + 34, floor - 80, "#1b1b1b");
          await this.act(dan, move);
        }
        await this.wait(650);
      }
    },

    async polygons(card, gen) {
      const floor = 236;
      this.background(card.bg, floor);
      const dan = this.fighter(W / 2, floor, 3);
      const colors = [0xff4fd8, 0x4fffd2, 0xffe14d, 0x7c8cff, 0xff7a4f];
      const burst = this.add.particles(0, 0, "px", {
        speed: { min: 40, max: 120 },
        lifespan: 500,
        scale: { start: 1.5, end: 0 },
        tint: colors,
        emitting: false,
      });
      this.layer.add(burst);
      let n = 0;
      let blocked = 0;
      await this.wait(600);
      while (this.alive(gen)) {
        const c = colors[n % colors.length];
        const tri = this.add.graphics({ x: 70 + Math.random() * 40, y: -16 });
        // Stroked triangles: WebGL draws these joins as points since 4.3.
        tri.fillStyle(c, 0.55).fillTriangle(-9, 7, 9, 7, 0, -9);
        tri.lineStyle(2, c, 1).strokeTriangle(-9, 7, 9, 7, 0, -9);
        this.layer.add(tri);
        const hurt = n % 4 === 3;
        this.tweens.add({ targets: tri, angle: 360, duration: 700, repeat: -1 });
        await this.tweenTo(tri, { y: floor - 92, x: W / 2 + (Math.random() * 10 - 5), duration: 650, ease: "Quad.easeIn" });
        if (!this.alive(gen)) return;
        if (hurt) {
          sfx.hit();
          burst.explode(14, tri.x, tri.y);
          tri.destroy();
          this.pop("OW", W / 2 - 34, floor - 104, "#ff3355");
          await this.act(dan, "hurt");
        } else {
          blocked++;
          dan.play(A("block"));
          sfx.block();
          const dir = Math.random() < 0.5 ? -1 : 1;
          this.tweens.add({ targets: tri, x: tri.x + dir * 80, y: tri.y - 30, alpha: 0, duration: 500, onComplete: () => tri.destroy() });
          this.pop(`BLOCKED ×${blocked}`, W / 2 + dir * 36, floor - 110, "#fff");
          await this.wait(320);
          dan.play(A("idle"));
        }
        n++;
        await this.wait(260);
      }
    },

    async eras(card, gen) {
      this.background(card.bg, 0);
      const floor = 92;
      const dan = this.fighter(150, floor, 2);
      await this.wait(700);
      let flip = false;
      while (this.alive(gen)) {
        sfx.tick();
        await this.act(dan, "kick");
        await this.wait(500);
        flip = !flip;
        dan.setFlipX(flip);
        dan.play(A("walk"));
        await this.tweenTo(dan, { x: flip ? 120 : 150, duration: 700 });
        if (!this.alive(gen)) return;
        dan.play(A("idle"));
        await this.wait(400);
      }
    },

    // One YouTube era: two video tiles in HTML, and down here a little prop
    // that Digi Daniel works over while each tile lights up in turn.
    async eraVideos(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, 0);
      const g = this.add.graphics();
      g.fillStyle(0x000000, 0.18).fillRect(0, floor, W, H - floor);
      g.fillStyle(0x111111, 0.5).fillRect(0, floor, W, 1);
      this.layer.add(g);
      const prop = ERA_PROPS[card.theme] ?? ERA_PROPS.arcade;
      const state = prop.build.call(this, floor);
      const dan = this.fighter(-24, floor, 3);
      dan.play(A("walk"));
      await this.tweenTo(dan, { x: prop.standX, duration: 1100 });
      if (!this.alive(gen)) return;
      dan.play(A("idle"));
      let row = 0;
      while (this.alive(gen)) {
        onEvent?.({ type: "row", row });
        await prop.beat.call(this, dan, state, row, gen);
        if (!this.alive(gen)) return;
        row = 1 - row;
        await this.wait(500);
      }
    },

    // JUL: a saucer comes down, beams him up, keeps him a while and drops
    // him back off.
    async ufo(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, floor);
      const stars = this.add.graphics();
      for (let i = 0; i < 40; i++) {
        stars.fillStyle(0xffffff, 0.3 + ((i * 37) % 7) / 10).fillRect((i * 53) % W, 60 + ((i * 97) % 230), 1, 1);
      }
      this.layer.add(stars);
      const dan = this.fighter(W / 2, floor, 2);
      const beam = this.add.graphics();
      beam.fillStyle(0xfff3a0, 0.35).fillTriangle(W / 2 - 8, 206, W / 2 + 8, 206, W / 2 + 34, floor);
      beam.fillTriangle(W / 2 - 8, 206, W / 2 - 34, floor, W / 2 + 34, floor);
      beam.setAlpha(0);
      const ship = this.add.container(-40, 196);
      const s = this.add.graphics();
      s.fillStyle(0x9fe8ff, 0.8).fillEllipse(0, -6, 18, 12);
      s.fillStyle(0x8a93a8).fillEllipse(0, 2, 46, 11);
      s.fillStyle(0x5b6276).fillRect(-23, 2, 46, 2);
      ship.add(s);
      const lights = [];
      for (let i = -2; i <= 2; i++) {
        const l = this.add.rectangle(i * 8, 3, 3, 2, 0xffe14d);
        lights.push(l);
        ship.add(l);
      }
      this.layer.add([beam, dan, ship]);
      this.tweens.add({ targets: lights, alpha: 0.2, duration: 180, yoyo: true, repeat: -1, delay: (_t, _k, _v, i) => i * 60 });
      this.tweens.add({ targets: ship, y: 192, duration: 700, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      while (this.alive(gen)) {
        dan.setPosition(W / 2, floor).setAlpha(1).setScale(2).setAngle(0);
        dan.play(A("idle"));
        ship.x = -40;
        await this.tweenTo(ship, { x: W / 2, duration: 1100, ease: "Quad.easeOut" });
        if (!this.alive(gen)) return;
        sfx.tick();
        await this.tweenTo(beam, { alpha: 1, duration: 250 });
        if (!this.alive(gen)) return;
        dan.play(A("hurt"));
        this.pop("?!", W / 2 + 22, floor - 70, "#ffe14d");
        sfx.whiff();
        await this.tweenTo(dan, { y: 214, angle: 360, scale: 0.8, duration: 1200, ease: "Sine.easeIn" });
        if (!this.alive(gen)) return;
        dan.setAlpha(0);
        await this.tweenTo(beam, { alpha: 0, duration: 200 });
        await this.wait(900);
        if (!this.alive(gen)) return;
        sfx.hit();
        await this.tweenTo(beam, { alpha: 1, duration: 150 });
        dan.setAlpha(1).setAngle(0);
        await this.tweenTo(dan, { y: floor, scale: 2, duration: 500, ease: "Bounce.easeOut" });
        if (!this.alive(gen)) return;
        this.tweenTo(beam, { alpha: 0, duration: 200 });
        dan.play(A("win"));
        sfx.win();
        onEvent?.({ type: "stamp" });
        this.pop("DISCLOSED!", W / 2, floor - 84, "#ffe14d");
        await this.tweenTo(ship, { x: W + 50, duration: 900, ease: "Quad.easeIn" });
        await this.wait(1200);
      }
    },

    // Syntax: top 0.1% of viewers. The count runs up to the videos watched,
    // one punch per tick, then the rank lands.
    async topFan(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, 0);
      const g = this.add.graphics();
      g.fillStyle(0x000000, 0.12).fillEllipse(W / 2, floor, 60, 8);
      this.layer.add(g);
      const dan = this.fighter(W / 2, floor, 2);
      const total = card.fan.watched;
      await this.wait(900);
      const moves = ["punch", "punch", "kick", "uppercut"];
      let n = 0;
      let count = 0;
      while (count < total && this.alive(gen)) {
        count = Math.min(total, count + Math.ceil(total / 9) + (n % 3));
        onEvent?.({ type: "count", value: count });
        sfx.tick();
        await this.act(dan, moves[n++ % moves.length]);
      }
      if (!this.alive(gen)) return;
      onEvent?.({ type: "count", value: total });
      await this.wait(250);
      sfx.win();
      onEvent?.({ type: "rank" });
      dan.play(A("win"));
      const confetti = this.add.particles(W / 2, floor - 60, "px", {
        speed: { min: 50, max: 130 },
        angle: { min: 200, max: 340 },
        gravityY: 160,
        lifespan: 1400,
        scale: { min: 1, max: 2 },
        tint: [0xffc83d, 0xff3355, 0x111111, 0xffffff],
        emitting: false,
      });
      this.layer.add(confetti);
      confetti.explode(40);
      this.pop("TOP 0.1%", W / 2, floor - 84, "#ffc83d");
    },

    // ── Chapter 4: the Steam year ───────────────────────────────────────
    // Six cabinets, one per month Steam listed. He walks the row, wakes each
    // one up, and the panel above (HTML) shows that month's top three.
    async steamLadder(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, floor);
      const xs = card.ladder.map((_, i) => 22 + i * 27);
      const cabs = card.ladder.map(([, color], i) => steamCabinet.call(this, xs[i], floor, color));
      // He walks in from the left and stops first at xs[0] - 10.
      this.loadHouseGame(cabs.map((c, i) => [c.cab, 0, -41, 14, 12, xs[i]]), xs[0] - 10);
      const dan = this.fighter(-24, floor, 2);
      await this.wait(500);
      for (let i = 0; i < cabs.length; i++) {
        if (!this.alive(gen)) return;
        dan.play(A("walk"));
        await this.tweenTo(dan, { x: xs[i] - 10, duration: i ? 360 : 800 });
        if (!this.alive(gen)) return;
        dan.play(A(i % 3 === 2 ? "uppercut" : i % 2 ? "kick" : "punch"));
        await this.wait(100);
        if (!this.alive(gen)) return;
        sfx.hit();
        this.shake(cabs[i].cab, 2);
        cabs[i].light();
        onEvent?.({ type: "row", row: i });
        await new Promise((r) => dan.once("animationcomplete", r));
        dan.play(A("idle"));
        await this.wait(1250);
      }
      if (!this.alive(gen)) return;
      dan.play(A("win"));
      sfx.win();
      this.pop("6 CABINETS CLEARED", W / 2, floor - 92, "#ffe14d");
    },

    // Top four as a character select: the cursor (HTML) lands on each game
    // and Digi Daniel shows a move for it, then locks in number one.
    async steamSelect(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, 0);
      const g = this.add.graphics();
      g.fillStyle(0x000000, 0.22).fillEllipse(W / 2, floor, 44, 7);
      this.layer.add(g);
      const dan = this.fighter(W / 2, floor, 2);
      await this.wait(700);
      const moves = ["uppercut", "punch", "kick", "block"];
      for (let i = 0; i < card.roster.length; i++) {
        if (!this.alive(gen)) return;
        onEvent?.({ type: "row", row: i });
        sfx.tick();
        await this.wait(260);
        if (!this.alive(gen)) return;
        if (moves[i] === "block") {
          sfx.block();
          dan.play(A("block"));
          await this.wait(600);
          dan.play(A("idle"));
        } else {
          sfx.whiff();
          await this.act(dan, moves[i]);
        }
        await this.wait(950);
      }
      if (!this.alive(gen)) return;
      onEvent?.({ type: "row", row: 0 });
      sfx.tick();
      await this.wait(350);
      if (!this.alive(gen)) return;
      onEvent?.({ type: "stamp" });
      sfx.win();
      dan.play(A("win"));
      this.pop("P1 READY", W / 2 + 40, floor - 40, "#ffe14d");
    },

    // The longest streak as a combo on a training dummy, one hit per day.
    async steamCombo(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, 0);
      const g = this.add.graphics();
      g.fillStyle(0x000000, 0.18).fillRect(0, floor, W, H - floor);
      g.fillStyle(0x111111, 0.5).fillRect(0, floor, W, 1);
      this.layer.add(g);
      const dummy = this.add.container(138, floor).setScale(1.5);
      const d = this.add.graphics();
      d.fillStyle(0x6b4a2b).fillRect(-2, -10, 4, 10);
      d.fillStyle(0xc89a5c).fillRect(-7, -46, 14, 36);
      d.fillStyle(0xc89a5c).fillCircle(0, -52, 6);
      d.fillStyle(0xff3355).fillRect(-7, -34, 14, 3);
      dummy.add(d);
      this.layer.add(dummy);
      const sparks = this.add.particles(0, 0, "px", {
        speed: { min: 40, max: 110 },
        lifespan: 320,
        scale: { start: 1.4, end: 0 },
        tint: [0xffe14d, 0xffffff, 0xff3355],
        emitting: false,
      });
      this.layer.add(sparks);
      const dan = this.fighter(-24, floor, 3);
      dan.play(A("walk"));
      await this.tweenTo(dan, { x: 92, duration: 900 });
      if (!this.alive(gen)) return;
      dan.play(A("idle"));
      await this.wait(300);
      const moves = ["punch", "punch", "kick", "punch", "kick", "punch", "kick", "uppercut"];
      for (let i = 0; i < card.combo.hits; i++) {
        if (!this.alive(gen)) return;
        const move = moves[i % moves.length];
        dan.play(A(move));
        await this.wait(80);
        if (!this.alive(gen)) return;
        sfx.hit();
        this.shake(dummy, 2);
        sparks.explode(8, 124, floor - (move === "kick" ? 34 : move === "uppercut" ? 78 : 62));
        onEvent?.({ type: "count", value: i + 1 });
        await new Promise((r) => dan.once("animationcomplete", r));
      }
      if (!this.alive(gen)) return;
      dan.play(A("idle"));
      sfx.ko();
      await this.tweenTo(dummy, { x: W + 40, y: floor - 60, angle: 200, duration: 520, ease: "Quad.easeOut" });
      if (!this.alive(gen)) return;
      onEvent?.({ type: "stamp" });
      dan.play(A("win"));
      sfx.win();
    },

    // Tale of the tape: Digi Daniel against a dimmed mirror of himself, the
    // average Steam player. One hit per stat he wins, then the K.O.
    async steamVersus(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, floor);
      const dan = this.fighter(52, floor, 3);
      // Tint shows on WebGL; the dimming alone carries it on Canvas.
      const rival = this.fighter(128, floor, 3).setFlipX(true).setTint(0x55557a).setAlpha(0.7);
      const home = { dan: dan.x, rival: rival.x };
      await this.wait(1000);
      let hp = 100;
      const moves = ["punch", "kick"];
      for (let i = 0; i < card.versus.tape.length; i++) {
        if (!this.alive(gen)) return;
        onEvent?.({ type: "row", row: i });
        await this.wait(700);
        if (!this.alive(gen)) return;
        dan.play(A("walk"));
        await this.tweenTo(dan, { x: 94, duration: 260 });
        if (!this.alive(gen)) return;
        dan.play(A(moves[i % 2]));
        await this.wait(90);
        if (!this.alive(gen)) return;
        sfx.hit();
        hp -= 35;
        onEvent?.({ type: "hp", value: hp });
        this.act(rival, "hurt");
        this.pop(card.versus.tape[i][1], 128, floor - 104, "#ffe14d");
        await new Promise((r) => dan.once("animationcomplete", r));
        dan.play(A("walk"));
        await this.tweenTo(dan, { x: home.dan, duration: 300 });
        if (!this.alive(gen)) return;
        dan.play(A("idle"));
        await this.wait(600);
      }
      if (!this.alive(gen)) return;
      dan.play(A("walk"));
      await this.tweenTo(dan, { x: 98, duration: 260 });
      if (!this.alive(gen)) return;
      dan.play(A("uppercut"));
      await this.wait(100);
      if (!this.alive(gen)) return;
      sfx.ko();
      this.cameras.main.shake(220, 0.02);
      onEvent?.({ type: "hp", value: 0 });
      rival.play(A("ko"));
      this.tweens.add({ targets: rival, x: home.rival + 14, duration: 400 });
      await new Promise((r) => dan.once("animationcomplete", r));
      if (!this.alive(gen)) return;
      onEvent?.({ type: "stamp" });
      dan.play(A("win"));
      sfx.win();
    },

    // End-of-stage bonus count: each line ticks in with a hit, then confetti.
    async steamBonus(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, 0);
      const g = this.add.graphics();
      g.fillStyle(0x000000, 0.14).fillEllipse(W / 2, floor, 48, 7);
      this.layer.add(g);
      const dan = this.fighter(W / 2, floor, 2);
      await this.wait(700);
      for (let i = 0; i < card.tally.length; i++) {
        if (!this.alive(gen)) return;
        onEvent?.({ type: "row", row: i });
        sfx.tick();
        sfx.whiff();
        await this.act(dan, i % 2 ? "kick" : "punch");
        await this.wait(380);
      }
      if (!this.alive(gen)) return;
      onEvent?.({ type: "stamp" });
      sfx.win();
      dan.play(A("win"));
      const confetti = this.add.particles(W / 2, floor - 40, "px", {
        speed: { min: 50, max: 120 },
        angle: { min: 200, max: 340 },
        gravityY: 160,
        lifespan: 1400,
        scale: { min: 1, max: 2 },
        tint: [0xffc83d, 0xff3355, 0x4fffd2, 0xffffff],
        emitting: false,
      });
      this.layer.add(confetti);
      confetti.explode(36);
    },

    // ── Chapter 5: the Discord year ─────────────────────────────────────
    // Voice chat: he talks into a mic, the minutes count up to 161, and the
    // mic keeps flicking to MUTED (Discord's own question: how much of that
    // were you muted?).
    async discordVoice(card, gen) {
      const floor = 236;
      this.background(card.bg, floor);
      const stand = this.add.graphics();
      stand.fillStyle(0x0b1d22).fillRect(128, floor - 56, 2, 56).fillRect(120, floor - 2, 18, 2);
      stand.fillStyle(0x0b1d22).fillRect(110, floor - 58, 20, 2);
      stand.fillStyle(0x3ee6f0).fillRoundedRect(104, floor - 68, 7, 11, 3);
      this.layer.add(stand);
      const slash = this.add.rectangle(107, floor - 62, 16, 2, 0xff3355).setAngle(-45).setVisible(false);
      this.layer.add(slash);
      const dan = this.fighter(68, floor, 3);
      const total = card.voice.minutes;
      let shown = 0;
      let muted = false;
      await this.wait(900);
      const steps = 46;
      for (let i = 1; i <= steps; i++) {
        if (!this.alive(gen)) return;
        if (i % 9 === 4) {
          muted = !muted;
          slash.setVisible(muted);
          onEvent?.({ type: "mute", value: muted });
          if (muted) sfx.block();
        }
        if (!muted && i % 3 === 0) this.ring(112, floor - 62);
        if (!muted && i % 7 === 0) dan.play(A(i % 14 ? "punch" : "kick")).once("animationcomplete", () => dan.play(A("idle")));
        shown = Math.round((total * i) / steps);
        onEvent?.({ type: "count", value: shown });
        if (i % 2 === 0) sfx.tick();
        await this.wait(72);
      }
      if (!this.alive(gen)) return;
      slash.setVisible(false);
      onEvent?.({ type: "mute", value: false });
      onEvent?.({ type: "stamp" });
      sfx.win();
      dan.play(A("win"));
      for (let k = 0; k < 3 && this.alive(gen); k++) {
        this.ring(112, floor - 62);
        await this.wait(260);
      }
    },

    // Text chat: every message is a speech bubble he throws like a fireball.
    // Forty of them, then his four favourite emoji as a move list.
    async discordChat(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, floor);
      const dan = this.fighter(-20, floor, 2.5);
      dan.play(A("walk"));
      await this.tweenTo(dan, { x: 34, duration: 600 });
      if (!this.alive(gen)) return;
      dan.play(A("idle"));
      const bubble = (y) => {
        const b = this.add.container(52, y);
        const g = this.add.graphics();
        g.fillStyle(0xffffff).fillRoundedRect(-6, -4, 12, 8, 2);
        g.fillStyle(0xffffff).fillTriangle(-4, 3, -1, 3, -6, 7);
        g.fillStyle(0x12606a).fillRect(-3, -1, 2, 2).fillRect(0, -1, 2, 2).fillRect(3, -1, 2, 2);
        b.add(g);
        this.layer.add(b);
        this.tweens.add({ targets: b, x: W + 20, duration: 700, ease: "Linear", onComplete: () => b.destroy() });
      };
      const sent = card.chat.sent;
      const per = 5;
      for (let i = 0; i < sent / per; i++) {
        if (!this.alive(gen)) return;
        dan.play(A(i % 2 ? "kick" : "punch"));
        const done = new Promise((r) => dan.once("animationcomplete", r));
        await this.wait(90);
        for (let k = 0; k < per; k++) {
          if (!this.alive(gen)) return;
          bubble(floor - 58 + ((k * 7 + i * 3) % 26));
          onEvent?.({ type: "count", value: i * per + k + 1 });
          sfx.whiff();
          await this.wait(55);
        }
        await done;
        dan.play(A("idle"));
        await this.wait(120);
      }
      if (!this.alive(gen)) return;
      onEvent?.({ type: "stamp" });
      sfx.block();
      await this.wait(900);
      const moves = ["punch", "uppercut", "kick", "punch"];
      for (let i = 0; i < card.chat.faves.length; i++) {
        if (!this.alive(gen)) return;
        onEvent?.({ type: "row", row: i });
        dan.play(A(moves[i]));
        await this.wait(90);
        if (!this.alive(gen)) return;
        sfx.hit();
        this.pop(card.chat.faves[i][0], 80, floor - 80, "#fff");
        await new Promise((r) => dan.once("animationcomplete", r));
        dan.play(A("idle"));
        await this.wait(650);
      }
      if (!this.alive(gen)) return;
      dan.play(A("win"));
      sfx.win();
    },

    // Favourite servers as a stage select. The cursor (HTML) climbs from
    // number three to number one and locks it; he warps onto that stage.
    async discordStage(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, floor);
      const plat = this.add.graphics();
      plat.fillStyle(0x0b1d22).fillRect(46, floor - 6, 88, 6);
      const glow = this.add.rectangle(W / 2, floor - 7, 88, 2, 0x3ee6f0).setAlpha(0.4);
      this.layer.add([plat, glow]);
      const dan = this.fighter(W / 2, floor - 6, 2.5).setAlpha(0);
      await this.wait(800);
      const order = [2, 1, 0];
      for (const i of order) {
        if (!this.alive(gen)) return;
        onEvent?.({ type: "row", row: i });
        sfx.tick();
        glow.setFillStyle(parseInt(card.servers[i].tone.slice(1), 16)).setAlpha(0.8);
        await this.wait(900);
      }
      if (!this.alive(gen)) return;
      onEvent?.({ type: "stamp" });
      sfx.win();
      this.cameras.main.flash(160, 255, 255, 255);
      dan.setAlpha(1);
      this.ring(W / 2, floor - 40, 0xffc83d);
      dan.play(A("win"));
      await this.wait(900);
      for (let d = 1; d <= card.days.value; d++) {
        if (!this.alive(gen)) return;
        onEvent?.({ type: "count", value: d });
        sfx.tick();
        if (d % 3 === 0) {
          dan.play(A(d % 2 ? "kick" : "punch"));
          dan.once("animationcomplete", () => dan.play(A("idle")));
        }
        await this.wait(170);
      }
      if (!this.alive(gen)) return;
      onEvent?.({ type: "rank" });
      sfx.win();
      dan.play(A("win"));
    },

    // The world's picks (Discord-wide, not his) roll in while a crowd of
    // tiny players marches past. Then he cuts through the crowd: he wasn't
    // keeping score here, but Chapter 4 was.
    async discordWorld(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, floor);
      const tones = [0x3ee6f0, 0xff4fd8, 0xffe14d, 0x7c8cff, 0xff7a4f, 0x4fffd2];
      const crowd = [];
      for (let i = 0; i < 40; i++) {
        const p = this.add.container(-10 - i * 9, floor);
        const g = this.add.graphics();
        g.fillStyle(tones[i % tones.length]).fillRect(-1, -6, 3, 4);
        g.fillStyle(0xf2c9a0).fillRect(-1, -8, 3, 2);
        g.fillStyle(0x0b1d22).fillRect(-1, -2, 1, 2).fillRect(1, -2, 1, 2);
        p.add(g);
        this.layer.add(p);
        crowd.push(p);
      }
      const march = this.tweens.add({ targets: crowd, x: `+=${W + 380}`, duration: 9000 });
      for (const [i, p] of crowd.entries()) {
        this.tweens.add({ targets: p, y: floor - 1, duration: 140, yoyo: true, repeat: -1, delay: (i % 5) * 50 });
      }
      const dan = this.fighter(W - 30, floor, 2).setFlipX(true);
      await this.wait(600);
      for (let i = 0; i < card.world.length; i++) {
        if (!this.alive(gen)) return;
        onEvent?.({ type: "row", row: i });
        sfx.tick();
        await this.wait(1150);
      }
      if (!this.alive(gen)) return;
      march.pause();
      onEvent?.({ type: "stamp" });
      dan.play(A("walk"));
      await this.tweenTo(dan, { x: W / 2 + 10, duration: 500 });
      if (!this.alive(gen)) return;
      dan.play(A("uppercut"));
      await this.wait(100);
      sfx.ko();
      this.cameras.main.shake(200, 0.015);
      for (const p of crowd) {
        if (Math.abs(p.x - dan.x) < 50) {
          this.tweens.add({ targets: p, y: floor - 40 - Math.random() * 40, x: p.x + (p.x < dan.x ? -30 : 30), angle: 180, alpha: 0, duration: 600, ease: "Quad.easeOut" });
        }
      }
      this.pop("8-DAY COMBO", W / 2, floor - 96, "#ffe14d");
      await new Promise((r) => dan.once("animationcomplete", r));
      if (!this.alive(gen)) return;
      dan.play(A("win"));
      sfx.win();
    },

    // His squad steps up one at a time (HTML cards), then the sidekick links
    // up: a headset orb on a voice line that counts to 370 minutes.
    async discordSquad(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, floor);
      const dan = this.fighter(52, floor, 2.5);
      await this.wait(700);
      for (let i = 0; i < card.squad.length; i++) {
        if (!this.alive(gen)) return;
        onEvent?.({ type: "row", row: i });
        sfx.tick();
        await this.act(dan, i === 1 ? "kick" : "punch");
        await this.wait(650);
      }
      if (!this.alive(gen)) return;
      onEvent?.({ type: "stamp" });
      const orb = this.add.container(138, floor - 62);
      const o = this.add.graphics();
      o.fillStyle(0x2a1a55).fillCircle(0, 0, 12);
      o.lineStyle(2, 0xff7a2f).strokeCircle(0, 0, 12);
      o.lineStyle(2, 0xffffff).beginPath().arc(0, 0, 7, Math.PI, 0).strokePath();
      o.fillStyle(0xffffff).fillRect(-8, -1, 3, 5).fillRect(5, -1, 3, 5);
      orb.add(o);
      const line = this.add.graphics();
      this.layer.add([line, orb]);
      orb.setScale(0);
      sfx.win();
      await this.tweenTo(orb, { scale: 1, duration: 380, ease: "Back.easeOut" });
      if (!this.alive(gen)) return;
      this.tweens.add({ targets: orb, y: floor - 66, duration: 700, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      this.followers.push(() => {
        line.clear();
        line.lineStyle(1, 0x3ee6f0, 0.9).lineBetween(dan.x + 6, dan.y - 66, orb.x - 12, orb.y);
      });
      const total = card.sidekick.voice;
      const steps = 40;
      for (let i = 1; i <= steps; i++) {
        if (!this.alive(gen)) return;
        onEvent?.({ type: "count", value: Math.round((total * i) / steps) });
        if (i % 4 === 0) {
          this.ring(orb.x, orb.y, 0xff7a2f);
          sfx.tick();
        }
        await this.wait(60);
      }
      if (!this.alive(gen)) return;
      onEvent?.({ type: "rank" });
      dan.play(A("win"));
      sfx.win();
    },

    // Bonus stage: his Discord avatar unlocks, read off one by one on a
    // display stand under a light ring. When the headband unlocks he puts
    // it on and keeps it on.
    async discordUnlocks(card, gen) {
      const floor = 262;
      this.background(card.bg, 0);
      const g = this.add.graphics();
      g.fillStyle(0x0b1d22).fillEllipse(W / 2, floor + 4, 70, 14);
      g.fillStyle(0x1d3a40).fillEllipse(W / 2, floor, 62, 10);
      g.lineStyle(1, 0x3ee6f0, 0.7).strokeEllipse(W / 2, floor, 62, 10);
      this.layer.add(g);
      const halo = this.add.ellipse(W / 2, floor - 120, 46, 9).setStrokeStyle(2, 0x3ee6f0, 1);
      this.layer.add(halo);
      this.tweens.add({ targets: halo, alpha: 0.4, duration: 600, yoyo: true, repeat: -1 });
      const dan = this.fighter(W / 2, floor, 3);
      const band = this.headband(dan);
      await this.wait(800);
      const moves = ["hurt", "punch", "kick", "uppercut", "punch"];
      for (let i = 0; i < card.unlocks.length; i++) {
        if (!this.alive(gen)) return;
        onEvent?.({ type: "row", row: i });
        sfx.tick();
        this.cameras.main.flash(90, 62, 230, 240);
        if (i === 1) {
          band.setVisible(true);
          sfx.win();
          this.pop("HEADBAND ON", W / 2, floor - 112, "#f064d2");
        }
        await this.act(dan, moves[i]);
        await this.wait(800);
      }
      if (!this.alive(gen)) return;
      onEvent?.({ type: "stamp" });
      dan.play(A("win"));
      sfx.win();
      const confetti = this.add.particles(W / 2, floor - 60, "px", {
        speed: { min: 50, max: 120 },
        angle: { min: 200, max: 340 },
        gravityY: 160,
        lifespan: 1400,
        scale: { min: 1, max: 2 },
        tint: [0x6e34aa, 0xf064d2, 0x3ee6f0, 0xffffff],
        emitting: false,
      });
      this.layer.add(confetti);
      confetti.explode(36);
    },

    // ── Chapter 6: the Lime year ────────────────────────────────────────
    // Title card: a postcard sky (sun rays, drifting clouds, birds) and Digi
    // Daniel cruising through on a green scooter, lap after lap.
    async limePostcard(card, gen) {
      const floor = 236;
      this.background(card.bg, floor);
      const rays = this.add.graphics({ x: W / 2, y: 150 });
      rays.lineStyle(2, LIME_DARK, 0.22);
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        rays.lineBetween(Math.cos(a) * 26, Math.sin(a) * 26, Math.cos(a) * 280, Math.sin(a) * 280);
      }
      this.layer.add(rays);
      this.tweens.add({ targets: rays, angle: 360, duration: 60000, repeat: -1 });
      for (const [cx, cy, sc, dur] of [[30, 118, 1, 16000], [140, 176, 0.8, 21000], [95, 204, 1.2, 26000]]) {
        const c = this.add.graphics({ x: cx, y: cy }).setScale(sc);
        c.fillStyle(LIME, 0.95).fillRoundedRect(-13, -4, 26, 8, 4).fillCircle(-5, -5, 5).fillCircle(4, -7, 7);
        this.layer.add(c);
        this.tweens.add({ targets: c, x: cx + 60, duration: dur, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      }
      for (const [bx, by] of [[40, 96], [128, 132], [150, 108]]) {
        const b = this.add.graphics({ x: bx, y: by });
        b.fillStyle(LIME_DARK).fillRect(-4, -1, 3, 1).fillRect(-1, 0, 2, 1).fillRect(1, -1, 3, 1);
        this.layer.add(b);
        this.tweens.add({ targets: b, scaleY: -1, duration: 260, yoyo: true, repeat: -1 });
        this.tweens.add({ targets: b, x: bx - 30, y: by - 8, duration: 9000, yoyo: true, repeat: -1 });
      }
      const bus = this.bus(floor - 14);
      this.time.delayedCall(2600, () => this.alive(gen) && this.drive(bus, gen, 3800));
      const { ride, dan, spin } = this.scooter(-40, floor);
      spin(true);
      await this.tweenTo(ride, { x: 64, duration: 1300, ease: "Quad.easeOut" });
      if (!this.alive(gen)) return;
      spin(false);
      dan.play(A("win"));
      sfx.win();
      this.pop("NO TRAFFIC!", 96, floor - 110, "#0e7a22");
      await this.wait(1100);
      while (this.alive(gen)) {
        dan.play(A("idle"));
        spin(true);
        this.push(dan);
        await this.tweenTo(ride, { x: W + 40, duration: 1700 });
        if (!this.alive(gen)) return;
        ride.x = -40;
        this.push(dan);
        await this.tweenTo(ride, { x: 64, duration: 1500, ease: "Quad.easeOut" });
        if (!this.alive(gen)) return;
        spin(false);
        await this.wait(700);
      }
    },

    // First ride: the calendar (HTML) flips day by day to the 17th, he
    // uppercuts it so the date gets circled, then a scooter rolls in and he
    // rides off on ride number one.
    async limeFirst(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, floor);
      const dan = this.fighter(-20, floor, 3);
      dan.play(A("walk"));
      await this.tweenTo(dan, { x: 62, duration: 900 });
      if (!this.alive(gen)) return;
      dan.play(A("idle"));
      const day = card.first.day;
      for (let d = 1; d <= day; d++) {
        if (!this.alive(gen)) return;
        onEvent?.({ type: "count", value: d });
        sfx.tick();
        await this.wait(d > day - 4 ? 260 : 90);
      }
      if (!this.alive(gen)) return;
      dan.play(A("uppercut"));
      await this.wait(100);
      sfx.hit();
      this.cameras.main.flash(120, 255, 255, 255);
      onEvent?.({ type: "stamp" });
      this.pop("CIRCLED!", 120, 170, "#111");
      await new Promise((r) => dan.once("animationcomplete", r));
      if (!this.alive(gen)) return;
      dan.play(A("win"));
      await this.wait(1200);
      if (!this.alive(gen)) return;
      const { ride, dan: rider, spin } = this.scooter(-40, floor);
      rider.setVisible(false);
      spin(true);
      await this.tweenTo(ride, { x: dan.x - 2, duration: 700, ease: "Quad.easeOut" });
      if (!this.alive(gen)) return;
      spin(false);
      dan.setVisible(false);
      rider.setVisible(true);
      sfx.block();
      this.pop("RIDE 1 OF 8", W / 2, floor - 120, "#0e7a22");
      await this.wait(700);
      if (!this.alive(gen)) return;
      spin(true);
      this.push(rider);
      await this.tweenTo(ride, { x: W + 40, duration: 1500, ease: "Quad.easeIn" });
    },

    // Most traveled area: a Phoenix sunset, mountains and saguaros. No map:
    // he rides laps across the desert and the word PHOENIX slams in.
    async limeArea(card, gen) {
      const floor = 236;
      this.background(card.bg, floor);
      const sun = this.add.circle(W / 2, floor - 52, 34, 0xffc23d);
      this.layer.add(sun);
      for (let i = 0; i < 4; i++) {
        this.layer.add(this.add.rectangle(W / 2, floor - 52 + 6 + i * 7, 70, 1 + i, 0xff8a5c));
      }
      const hills = this.add.graphics();
      hills.fillStyle(0x6a2f6e).fillTriangle(-10, floor, 46, floor - 58, 110, floor);
      hills.fillTriangle(70, floor, 140, floor - 44, 200, floor);
      hills.fillStyle(0x3b1c5a).fillTriangle(-20, floor, 22, floor - 30, 70, floor);
      hills.fillTriangle(110, floor, 166, floor - 36, 210, floor);
      this.saguaro(hills, 26, floor, 34, 0x1d2a2a);
      this.saguaro(hills, 150, floor, 42, 0x1d2a2a);
      this.saguaro(hills, 104, floor, 22, 0x1d2a2a);
      this.layer.add(hills);
      const bus = this.bus(floor - 10);
      this.time.delayedCall(3200, () => this.alive(gen) && this.drive(bus, gen, 3800));
      const { ride, dan, spin } = this.scooter(-40, floor);
      spin(true);
      this.push(dan);
      await this.tweenTo(ride, { x: W / 2, duration: 1600, ease: "Quad.easeOut" });
      if (!this.alive(gen)) return;
      spin(false);
      onEvent?.({ type: "stamp" });
      sfx.win();
      dan.play(A("win"));
      await this.wait(1400);
      let dir = 1;
      while (this.alive(gen)) {
        dan.play(A("idle"));
        spin(true);
        this.push(dan);
        await this.tweenTo(ride, { x: dir > 0 ? W + 40 : -40, duration: 1300 });
        if (!this.alive(gen)) return;
        dir = -dir;
        ride.scaleX = dir;
        this.push(dan);
        await this.tweenTo(ride, { x: W / 2, duration: 1400, ease: "Quad.easeOut" });
        if (!this.alive(gen)) return;
        spin(false);
        await this.wait(500);
      }
    },

    // Total trips: one passport stamp (HTML) per ride. He hits the card
    // eight times and each hit slams down a stamp.
    async limeTrips(card, gen) {
      const floor = ERA_FLOOR;
      this.background(card.bg, floor);
      const dan = this.fighter(W / 2, floor, 3);
      await this.wait(700);
      const moves = ["punch", "punch", "kick", "uppercut"];
      for (let i = 1; i <= card.trips.total; i++) {
        if (!this.alive(gen)) return;
        dan.play(A(moves[(i - 1) % moves.length]));
        await this.wait(90);
        if (!this.alive(gen)) return;
        sfx.hit();
        this.cameras.main.shake(90, 0.006);
        onEvent?.({ type: "count", value: i });
        await new Promise((r) => dan.once("animationcomplete", r));
        dan.play(A("idle"));
        await this.wait(380);
      }
      if (!this.alive(gen)) return;
      onEvent?.({ type: "stamp" });
      dan.play(A("win"));
      sfx.win();
      const confetti = this.add.particles(W / 2, floor - 80, "px", {
        speed: { min: 50, max: 120 },
        angle: { min: 200, max: 340 },
        gravityY: 160,
        lifespan: 1400,
        scale: { min: 1, max: 2 },
        tint: [LIME, LIME_DARK, 0xffffff, 0xffe14d],
        emitting: false,
      });
      this.layer.add(confetti);
      confetti.explode(36);
    },

    // Longest ride: the desert road scrolls under him while the odometer
    // (HTML) counts to 5.3. A finish flag slides in at the end.
    async limeLongest(card, gen) {
      const floor = 236;
      this.background(card.bg, floor);
      const far = this.add.graphics();
      far.fillStyle(0xb98ac8).fillTriangle(-10, floor, 40, floor - 34, 96, floor);
      far.fillTriangle(70, floor, 128, floor - 46, 196, floor);
      this.layer.add(far);
      const cacti = this.add.container(0, 0);
      const cg = this.add.graphics();
      for (let x = 10; x < W + 120; x += 60) this.saguaro(cg, x, floor, 26 + ((x * 7) % 14), 0x2d7a3a);
      cacti.add(cg);
      const road = this.add.graphics();
      road.fillStyle(0x3a3a44).fillRect(0, floor + 8, W, 52);
      road.fillStyle(0xf4f0e6).fillRect(0, floor + 8, W, 2).fillRect(0, floor + 58, W, 2);
      road.fillStyle(LIME, 0.85).fillRect(0, floor + 46, W, 8);
      const dashes = this.add.container(0, 0);
      const dg = this.add.graphics();
      dg.fillStyle(0xffe14d);
      for (let x = 0; x < W + 48; x += 24) dg.fillRect(x, floor + 32, 12, 2);
      dashes.add(dg);
      this.layer.add([cacti, road, dashes]);
      const { ride, dan, spin } = this.scooter(64, floor + 52);
      const scroll = [
        this.tweens.add({ targets: dashes, x: -24, duration: 180, repeat: -1 }),
        this.tweens.add({ targets: cacti, x: -60, duration: 1400, repeat: -1 }),
      ];
      spin(true);
      this.push(dan);
      const tenths = Math.round(card.longest.miles * 10);
      for (let i = 1; i <= tenths; i++) {
        if (!this.alive(gen)) return;
        onEvent?.({ type: "count", value: i });
        if (i % 2 === 0) sfx.tick();
        if (i % 12 === 0) this.push(dan);
        if (i === tenths - 8) {
          const flag = this.add.container(W + 20, floor + 8);
          const fg = this.add.graphics();
          fg.fillStyle(0x111111).fillRect(0, -44, 2, 44);
          for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 4; c++) fg.fillStyle((r + c) % 2 ? 0x111111 : 0xffffff).fillRect(2 + c * 4, -44 + r * 4, 4, 4);
          }
          flag.add(fg);
          this.layer.add(flag);
          this.tweens.add({ targets: flag, x: 122, duration: 8 * 95 });
        }
        await this.wait(95);
      }
      if (!this.alive(gen)) return;
      scroll.forEach((t) => t.pause());
      spin(false);
      onEvent?.({ type: "stamp" });
      sfx.win();
      dan.play(A("win"));
      this.pop("FINISH!", 128, floor - 70, "#111");
      await this.tweenTo(ride, { x: 84, duration: 300, ease: "Quad.easeOut" });
    },

    // Lime-wide, not his: the car trips Lime riders replaced, counted up
    // while he charges a giant battery a bar at a time. Then his own part,
    // and the Ride Replay postcard (HTML) to close the chapter.
    async limeBattery(card, gen) {
      const floor = 220;
      this.background(card.bg, floor);
      const bat = this.add.container(126, floor - 52);
      const bg = this.add.graphics();
      bg.lineStyle(3, LIME, 1).strokeRoundedRect(-22, -44, 44, 88, 6);
      bg.fillStyle(LIME).fillRect(-9, -51, 18, 6);
      bat.add(bg);
      const bars = [0, 1, 2, 3].map((i) => {
        const b = this.add.rectangle(0, 32 - i * 20, 34, 16, LIME).setAlpha(0.15);
        bat.add(b);
        return b;
      });
      const bolt = this.add.graphics();
      bolt.fillStyle(0xf4f0e6).fillTriangle(4, -30, -10, 4, 2, 4).fillTriangle(-2, 30, 12, -4, 0, -4);
      bat.add(bolt);
      this.layer.add(bat);
      const dan = this.fighter(80, floor, 2);
      await this.wait(700);
      const total = card.battery.total;
      const steps = 48;
      for (let i = 1; i <= steps; i++) {
        if (!this.alive(gen)) return;
        const t = i / steps;
        onEvent?.({ type: "count", value: Math.round(total * (1 - (1 - t) ** 3)) });
        if (i % 2 === 0) sfx.tick();
        if (i % 12 === 0) {
          const b = bars[i / 12 - 1];
          dan.play(A(i === steps ? "uppercut" : "punch"));
          sfx.hit();
          this.shake(bat, 2);
          b.setAlpha(1);
          this.tweens.add({ targets: b, scaleX: 1.15, duration: 90, yoyo: true });
          dan.once("animationcomplete", () => dan.play(A("idle")));
        }
        await this.wait(80);
      }
      if (!this.alive(gen)) return;
      this.cameras.main.flash(160, 31, 209, 58);
      onEvent?.({ type: "stamp" });
      sfx.win();
      this.tweens.add({ targets: bolt, alpha: 0.3, duration: 160, yoyo: true, repeat: -1 });
      await this.wait(1300);
      if (!this.alive(gen)) return;
      onEvent?.({ type: "rank" });
      dan.play(A("win"));
      sfx.win();
    },

    async loading(card, gen) {
      const floor = 236;
      this.background(card.bg, floor);
      // The boss: a loading bar that never finishes.
      const boss = this.add.container(W / 2, 128);
      const frame = this.add.graphics();
      frame.lineStyle(2, 0xffffff, 1).strokeRect(-70, -10, 140, 20);
      const fill = this.add.rectangle(-67, 0, 1, 14, 0x4fffd2).setOrigin(0, 0.5);
      boss.add([frame, fill]);
      this.layer.add(boss);
      const bar = { p: 0 };
      const setP = (p) => {
        bar.p = p;
        fill.width = Math.max(1, 134 * p);
        onEvent?.({ type: "pct", value: Math.round(p * 100) });
      };
      const fillTo = (p, ms) =>
        this.tweenTo(bar, { p, duration: ms, onUpdate: () => setP(bar.p) });

      setP(0);
      const dan = this.fighter(-20, floor, 3);
      dan.play(A("walk"));
      this.tweens.add({ targets: dan, x: 60, duration: 1200, onComplete: () => dan.play(A("idle")) });
      await fillTo(0.99, 1600);

      for (let round = 0; round < 2; round++) {
        if (!this.alive(gen)) return;
        this.pop("99%...", W / 2 + 40, 104, "#ffe14d");
        await this.wait(500);
        dan.play(A("uppercut"));
        await this.wait(90);
        sfx.hit();
        this.shake(boss, 4);
        setP(0.03);
        this.pop(round ? "AGAIN?!" : "NOOO", W / 2, 96, "#ff3355");
        await new Promise((r) => dan.once("animationcomplete", r));
        dan.play(A("idle"));
        await fillTo(0.99, 1100);
      }
      if (!this.alive(gen)) return;

      // The bar fights back.
      await this.tweenTo(boss, { x: 76, y: floor - 70, angle: -12, duration: 180, ease: "Quad.easeIn" });
      if (!this.alive(gen)) return;
      sfx.ko();
      this.cameras.main.shake(220, 0.02);
      dan.play(A("ko"));
      this.tweenTo(boss, { x: W / 2, y: 128, angle: 0, duration: 500 });
      await this.wait(900);
      onEvent?.({ type: "score" });
    },

    // Chapter 7: the movie theater. App.svelte puts the feature on the
    // screen (HTML video, sharp at any size); this is the house: the
    // projector beam, the dust in it and the seats, with him in the middle
    // of row one.
    async nowShowing(card, gen) {
      this.background(card.bg, 0);
      onEvent?.({ type: "ad", id: FEATURE.id, where: "NOW SHOWING" });
      const beam = this.add.graphics();
      beam.fillStyle(0xfff3c0, 0.09).fillTriangle(W / 2, H + 10, 52, 70, 128, 70);
      beam.fillTriangle(W / 2, H + 10, 52, 198, 128, 198);
      this.layer.add(beam);
      this.tweens.add({ targets: beam, alpha: 0.6, duration: 90, yoyo: true, repeat: -1, repeatDelay: 1700 });
      const dust = this.add.particles(0, 0, "px", {
        x: { min: 64, max: 116 },
        y: { min: 200, max: 290 },
        lifespan: 2600,
        speedY: { min: -6, max: -2 },
        speedX: { min: -3, max: 3 },
        alpha: { start: 0.5, end: 0 },
        scale: 0.5,
        frequency: 160,
      });
      this.layer.add(dust);
      const dan = this.fighter(W / 2, 322, 2);
      const seats = this.add.graphics();
      for (let row = 0; row < 2; row++) {
        const y = 290 + row * 18;
        seats.fillStyle(row ? 0x050811 : 0x0b1328);
        for (let x = -8 + row * 10; x < W; x += 22) seats.fillRoundedRect(x, y, 18, 24, 4);
      }
      this.layer.add(seats);
      await this.wait(2200);
      if (!this.alive(gen)) return;
      onEvent?.({ type: "stamp" });
      while (this.alive(gen)) {
        await this.wait(3200);
        if (!this.alive(gen)) return;
        await this.act(dan, "win");
      }
    },

    async outro(card, gen) {
      this.background(card.bg, 0);
      const dan = this.fighter(W / 2, 270, 4);
      dan.play(A("win"));
      sfx.win();
      const confetti = this.add.particles(0, -6, "px", {
        x: { min: 0, max: W },
        lifespan: 4500,
        speedY: { min: 35, max: 80 },
        speedX: { min: -20, max: 20 },
        rotate: { min: 0, max: 360 },
        scale: { min: 1, max: 2 },
        tint: [0xff4fd8, 0x4fffd2, 0xffe14d, 0x7c8cff, 0xff3355],
        frequency: 40,
        quantity: 2,
      });
      this.layer.add(confetti);
      if (!this.alive(gen)) return;
    },
  };

  const game = new P.Game({
    type: P.AUTO,
    parent,
    width: W,
    height: H,
    pixelArt: true,
    backgroundColor: "#000000",
    scale: { mode: P.Scale.FIT, autoCenter: P.Scale.CENTER_BOTH },
    input: { mouse: false, touch: false, keyboard: false },
    audio: { noAudio: true },
    banner: false,
    scene: StoryScene,
  });

  return {
    show(i) {
      pending = i;
      if (scene) scene.showCard(i);
    },
    pause() {
      game.scene.pause("story");
    },
    resume() {
      game.scene.resume("story");
    },
    destroy() {
      game.destroy(true);
    },
  };
}
