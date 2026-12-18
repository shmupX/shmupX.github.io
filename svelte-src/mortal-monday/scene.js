// The Phaser 4 half of MORTAL MONDAY's attract mode: one scene that redraws
// itself for each card of story.js, the same build as the Digi Story's
// scene.js (svelte-src/digi-story), on the Phaser the page loads as a classic
// script (/games/2028-ai/lib/phaser.min.js).
//
// Words never go on the canvas: it is 320x240, upscaled nearest-neighbour, so
// text would blur. The scene reports pops through onEvent and App.svelte
// letters them in HTML.
//
// Two fighters and no new pixels:
//   Agent Hazey   spriteX's atlases/hazey, read in place from Firebase (the
//                 atlas easierbycode.com/hbh and the staff roll play): three
//                 frames, flapped at hbh's 5 fps.
//   Digi Daniel   the Digi Story's own sheet, atlas and animation file.
// Every fight pose is a tween, a flip or a tint of those frames.

import { STORY, W, H, MOVES } from "./story.js";
import { sfx } from "../digi-story/sfx.js";

const DB = "https://evil-invaders-default-rtdb.firebaseio.com";
// spriteX keys its frames by the UTF-16 hex of "atlas_s0".."atlas_s2", the
// same keys the staff roll cuts (static/games/2028-ai/game.bundle.js).
const HAZEY_FRAMES = [0, 1, 2].map((i) => `k_00610074006c00610073005f0073003${i}`);
const FLOOR = 214;
const A = (k) => `digidaniel_${k}`;

// Torch-lit stone hall colours.
const STONE = 0x2a1d22;
const STONE_LIT = 0x3c2a2e;
const MORTAR = 0x140c10;

export function startStory(parent, { art = "", onReady, onEvent, onError }) {
  const P = globalThis.Phaser;
  if (!P) {
    onError?.("Phaser did not load.");
    return null;
  }
  let scene = null;
  let pending = 0;
  let game = null;
  let stopped = false;

  class AttractScene extends P.Scene {
    constructor() {
      super("attract");
      this.gen = 0;
      this.layer = null;
      this.followers = [];
    }

    update() {
      for (const f of this.followers) f();
    }

    preload() {
      this.load.atlas("digidaniel", `${art}/digi-story/art/digidaniel.png`, `${art}/digi-story/art/digidaniel.json`);
      this.load.animation("digidanielAnims", `${art}/digi-story/art/digidaniel_anims.json`);
      const h = globalThis.__mortalMondayHazey;
      if (h) this.load.atlas("hazey", h.png, h.json);
      this.load.on("loaderror", (file) => onError?.(`Could not load ${file.key}.`));
    }

    create() {
      const g = this.add.graphics();
      g.fillStyle(0xffffff, 1).fillRect(0, 0, 2, 2);
      g.generateTexture("px", 2, 2);
      g.destroy();
      if (this.textures.exists("hazey")) {
        this.anims.create({
          key: "hazey_flap",
          frames: HAZEY_FRAMES.map((frame) => ({ key: "hazey", frame })),
          frameRate: 5,
          repeat: -1,
        });
      }
      scene = this;
      onReady?.(P.VERSION);
      this.showCard(pending);
    }

    // ── helpers ──────────────────────────────────────────────────────────
    wait(ms) {
      return new Promise((res) => this.time.delayedCall(ms, res));
    }

    alive(gen) {
      return gen === this.gen && this.layer;
    }

    tweenTo(target, props) {
      return new Promise((res) => this.tweens.add({ targets: target, ...props, onComplete: res }));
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

    pop(text, x, y, opts = {}) {
      onEvent?.({ type: "pop", text, x: x / W, y: y / H, ...opts });
    }

    // The stone hall: banded dark wall, brick courses, two pillars, two
    // torches that flicker and spit embers, and a flagstone floor.
    hall({ dim = 0 } = {}) {
      const g = this.add.graphics();
      const top = P.Display.Color.IntegerToColor(0x0b0609);
      const bot = P.Display.Color.IntegerToColor(0x2a141a);
      const bands = 30;
      for (let b = 0; b < bands; b++) {
        const k = b / (bands - 1);
        g.fillStyle(P.Display.Color.GetColor(
          Math.round(top.red + (bot.red - top.red) * k),
          Math.round(top.green + (bot.green - top.green) * k),
          Math.round(top.blue + (bot.blue - top.blue) * k),
        ), 1).fillRect(0, Math.floor((b * FLOOR) / bands), W, Math.ceil(FLOOR / bands) + 1);
      }
      // Brick courses on the back wall.
      g.fillStyle(MORTAR, 0.55);
      for (let y = 24; y < FLOOR; y += 14) {
        g.fillRect(0, y, W, 1);
        const off = (y / 14) % 2 ? 0 : 14;
        for (let x = off; x < W; x += 28) g.fillRect(x, y - 13, 1, 13);
      }
      // Pillars.
      for (const px of [52, 268]) {
        g.fillStyle(STONE, 1).fillRect(px - 18, 20, 36, FLOOR - 20);
        g.fillStyle(STONE_LIT, 1).fillRect(px - 18, 20, 6, FLOOR - 20);
        g.fillStyle(MORTAR, 1).fillRect(px + 16, 20, 2, FLOOR - 20);
        g.fillStyle(STONE_LIT, 1).fillRect(px - 22, 20, 44, 8).fillRect(px - 22, FLOOR - 10, 44, 10);
        for (let y = 40; y < FLOOR - 10; y += 22) g.fillStyle(MORTAR, 0.8).fillRect(px - 18, y, 36, 1);
      }
      // Floor: flagstones fading toward the back.
      g.fillStyle(0x1a1014, 1).fillRect(0, FLOOR, W, H - FLOOR);
      g.fillStyle(0x4a2a30, 1).fillRect(0, FLOOR, W, 1);
      g.lineStyle(1, MORTAR, 1);
      for (let x = -20; x < W + 60; x += 34) g.lineBetween(x, FLOOR, (x - W / 2) * 1.6 + W / 2, H);
      g.lineBetween(0, FLOOR + 10, W, FLOOR + 10);
      this.layer.add(g);
      for (const tx of [52, 268]) this.torch(tx, 70);
      if (dim) this.layer.add(this.add.rectangle(0, 0, W, H, 0x000000, dim).setOrigin(0));
    }

    torch(x, y) {
      const glow = this.add.circle(x, y - 6, 26, 0xff8a2a, 0.16);
      const g = this.add.graphics();
      g.fillStyle(0x3b2a20).fillRect(x - 2, y, 4, 12);
      g.fillStyle(0x6b4a34).fillRect(x - 4, y - 1, 8, 3);
      const flame = this.add.container(x, y - 2);
      const outer = this.add.rectangle(0, 0, 8, 12, 0xff6a1a).setOrigin(0.5, 1);
      const inner = this.add.rectangle(0, 0, 4, 7, 0xffe14d).setOrigin(0.5, 1);
      flame.add([outer, inner]);
      this.layer.add([glow, g, flame]);
      this.tweens.add({ targets: flame, scaleY: 1.3, scaleX: 0.8, duration: 120, yoyo: true, repeat: -1, ease: "Stepped", easeParams: [2] });
      this.tweens.add({ targets: glow, alpha: 0.28, scale: 1.12, duration: 260, yoyo: true, repeat: -1 });
      const embers = this.add.particles(x, y - 10, "px", {
        speedY: { min: -30, max: -12 },
        speedX: { min: -6, max: 6 },
        lifespan: 900,
        frequency: 160,
        scale: { start: 0.6, end: 0.2 },
        alpha: { start: 1, end: 0 },
        tint: [0xffe14d, 0xff6a1a],
      });
      this.layer.add(embers);
    }

    hazey(x, y = FLOOR, scale = 1) {
      if (!this.textures.exists("hazey")) {
        // Offline: a stand-in so the loop still runs.
        const s = this.add.rectangle(x, y, 40 * scale, 56 * scale, 0xe8b9c8).setOrigin(0.5, 1);
        this.layer.add(s);
        s.setFlipX = () => s;
        s.play = () => s;
        s.setTint = () => s;
        s.clearTint = () => s;
        return s;
      }
      const s = this.add.sprite(x, y, "hazey", HAZEY_FRAMES[0]).setOrigin(0.5, 1).setScale(scale);
      s.play("hazey_flap");
      this.layer.add(s);
      return s;
    }

    dan(x, y = FLOOR, scale = 2) {
      const d = this.add.sprite(x, y, "digidaniel").setOrigin(0.5, 1).setScale(scale);
      d.play(A("idle"));
      this.layer.add(d);
      return d;
    }

    // The locked fighter: a black cut-out of Digi Daniel's own frame. A fill
    // tint under WebGL; the canvas renderer can't tint, so there the frame
    // fades to a faint shape instead of showing him in full colour.
    silhouette(sprite) {
      sprite.anims.pause();
      if (this.game.renderer.type === P.WEBGL && P.TintModes) {
        return sprite.setTint(0x000000).setTintMode(P.TintModes.FILL);
      }
      return sprite.setAlpha(0.12);
    }

    shadow(sprite, w = 30) {
      const sh = this.add.ellipse(sprite.x, FLOOR + 1, w, 5, 0x000000, 0.45);
      this.layer.addAt(sh, this.layer.list.indexOf(sprite));
      this.followers.push(() => sh.setPosition(sprite.x, FLOOR + 1));
      return sh;
    }

    flashHit(target, color = 0xff3344) {
      target.setTint?.(color);
      this.time.delayedCall(140, () => target.clearTint?.());
    }

    spark(x, y, color = 0xffe14d) {
      const p = this.add.particles(x, y, "px", {
        speed: { min: 40, max: 120 },
        lifespan: 320,
        quantity: 14,
        scale: { start: 1.4, end: 0 },
        tint: [color, 0xffffff],
        emitting: false,
      });
      this.layer.add(p);
      p.explode(14);
    }

    // A ghost trail behind Hazey, for the Doppelganger Dash.
    afterimages(src, count = 3) {
      if (!this.textures.exists("hazey")) return;
      for (let i = 1; i <= count; i++) {
        this.time.delayedCall(i * 45, () => {
          if (!this.layer) return;
          const g = this.add.image(src.x, src.y, "hazey", src.frame.name)
            .setOrigin(0.5, 1).setScale(src.scaleX, src.scaleY).setFlipX(src.flipX)
            .setTint(0xff4fd8).setAlpha(0.55);
          this.layer.add(g);
          this.tweens.add({ targets: g, alpha: 0, duration: 260, onComplete: () => g.destroy() });
        });
      }
    }

    lightning() {
      const g = this.add.graphics();
      g.lineStyle(2, 0xd8ecff, 1);
      let x = 40 + Math.random() * 240;
      let y = 0;
      g.beginPath();
      g.moveTo(x, y);
      while (y < 110) {
        x += (Math.random() - 0.5) * 26;
        y += 8 + Math.random() * 12;
        g.lineTo(x, y);
      }
      g.strokePath();
      this.layer.add(g);
      this.cameras.main.flash(110, 200, 220, 255);
      this.time.delayedCall(140, () => g.destroy());
    }

    // ── card switching ───────────────────────────────────────────────────
    showCard(i) {
      this.gen++;
      this.tweens.killAll();
      this.time.removeAllEvents();
      this.followers = [];
      if (this.layer) this.layer.destroy();
      this.layer = this.add.container(0, 0);
      this.cameras.main.resetFX();
      const card = STORY[i];
      const run = ROUTINES[card.scene];
      run.call(this, card, this.gen).catch((e) => console.warn("[mortal-monday]", e));
    }
  }

  // ── the cards ──────────────────────────────────────────────────────────
  const ROUTINES = {
    // Title: the hall in a storm. Hazey stands in the torchlight and the
    // lightning keeps time; App.svelte slams MORTAL MONDAY in over it.
    async title(card, gen) {
      this.hall({ dim: 0.25 });
      const spot = this.add.ellipse(W / 2, FLOOR, 120, 16, 0xffd28a, 0.18);
      this.layer.add(spot);
      const h = this.hazey(W / 2, FLOOR, 2);
      h.setAlpha(0);
      this.tweenTo(h, { alpha: 1, duration: 700 });
      onEvent?.({ type: "title" });
      sfx.ko();
      for (let k = 0; k < 4; k++) {
        await this.wait(k ? 1500 : 500);
        if (!this.alive(gen)) return;
        this.lightning();
        sfx.hat();
      }
    },

    // Choose your fighter: the P1 cursor tries every tile and lands on Hazey.
    async select(card, gen) {
      this.hall({ dim: 0.45 });
      const tiles = [
        { id: "dan", x: 82 },
        { id: "locked", x: 160 },
        { id: "hazey", x: 238 },
      ];
      const TY = 168;
      const TW = 72;
      const TH = 64;
      for (const t of tiles) {
        const r = this.add.rectangle(t.x, TY, TW, TH, 0x10080c, 0.9).setStrokeStyle(2, 0x6a3a44);
        this.layer.add(r);
        if (t.id === "dan") this.dan(t.x, TY + TH / 2 - 2, 1.8);
        if (t.id === "hazey") this.hazey(t.x, TY + TH / 2 - 2, 1).stop?.();
        if (t.id === "locked") {
          t.sprite = this.silhouette(this.dan(t.x, TY + TH / 2 - 2, 1.8));
        }
      }
      const cursor = this.add.rectangle(tiles[0].x, TY, TW + 4, TH + 4).setStrokeStyle(3, 0xffe14d);
      this.layer.add(cursor);
      this.tweens.add({ targets: cursor, alpha: 0.45, duration: 180, yoyo: true, repeat: -1 });
      let preview = null;
      const show = (id) => {
        preview?.destroy();
        if (id === "hazey") preview = this.hazey(W / 2, 128, 1.5);
        else if (id === "dan") preview = this.dan(W / 2, 128, 3).setFlipX(false);
        else {
          preview = this.silhouette(this.dan(W / 2, 128, 3));
        }
        onEvent?.({ type: "fighter", id });
      };
      const path = ["dan", "locked", "dan", "locked", "hazey"];
      for (const [i, id] of path.entries()) {
        if (!this.alive(gen)) return;
        const t = tiles.find((x) => x.id === id);
        cursor.setPosition(t.x, TY);
        show(id);
        sfx.tick();
        await this.wait(i === path.length - 1 ? 0 : 700);
      }
      if (!this.alive(gen)) return;
      this.cameras.main.flash(160, 255, 80, 120);
      sfx.win();
      cursor.setStrokeStyle(3, 0xff4fd8);
      onEvent?.({ type: "chosen", id: "hazey" });
      this.tweenTo(preview, { y: 122, duration: 160, yoyo: true, repeat: 2 });
    },

    // Versus: the two of them slide in from either side and VS slams down.
    async versus(card, gen) {
      const g = this.add.graphics();
      g.fillStyle(0x5a0f3a, 1).fillPoints([{ x: 0, y: 0 }, { x: 190, y: 0 }, { x: 130, y: H }, { x: 0, y: H }], true);
      g.fillStyle(0x0f2f5a, 1).fillPoints([{ x: 190, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 130, y: H }], true);
      g.lineStyle(3, 0xffe14d, 1).lineBetween(190, 0, 130, H);
      this.layer.add(g);
      const h = this.hazey(-80, 200, 2);
      const d = this.dan(W + 60, 200, 4).setFlipX(true);
      this.tweenTo(h, { x: 84, duration: 420, ease: "Back.easeOut" });
      await this.tweenTo(d, { x: 244, duration: 420, ease: "Back.easeOut" });
      if (!this.alive(gen)) return;
      this.cameras.main.shake(200, 0.02);
      sfx.hit();
      onEvent?.({ type: "vs" });
    },

    // The fight: one round, played by the attract mode's AI. Hazey wins it,
    // with both of her moves from the move list.
    async fight(card, gen) {
      this.hall();
      const hp = { hazey: 1, dan: 1 };
      const bars = this.add.graphics();
      this.layer.add(bars);
      const drawBars = () => {
        bars.clear();
        for (const [who, x0, dir] of [["hazey", 14, 1], ["dan", 306, -1]]) {
          const w = 132;
          const x = dir > 0 ? x0 : x0 - w;
          bars.fillStyle(0x000000, 1).fillRect(x - 2, 10, w + 4, 12);
          bars.fillStyle(0xc81e2a, 1).fillRect(x, 12, w, 8);
          const fw = Math.round(w * hp[who]);
          bars.fillStyle(0x2fd13a, 1).fillRect(dir > 0 ? x : x + w - fw, 12, fw, 8);
          bars.fillStyle(0xffffff, 0.35).fillRect(dir > 0 ? x : x + w - fw, 12, fw, 2);
        }
      };
      const hurt = (who, by) => {
        hp[who] = Math.max(0, hp[who] - by);
        drawBars();
      };
      drawBars();

      const h = this.hazey(92, FLOOR, 1);
      const d = this.dan(236, FLOOR, 2).setFlipX(true);
      this.shadow(h, 40);
      this.shadow(d, 24);
      const go = () => this.alive(gen);

      this.pop("ROUND 1", W / 2, 96, { size: "big", ms: 1100 });
      await this.wait(1200);
      if (!go()) return;
      this.pop("FIGHT!", W / 2, 96, { size: "huge", tone: "red", ms: 800 });
      sfx.ko();
      await this.wait(700);
      if (!go()) return;

      // Daniel walks in and throws a jab; Hazey hops over it.
      d.play(A("walk"));
      await this.tweenTo(d, { x: 150, duration: 700 });
      if (!go()) return;
      const jab = this.act(d, "punch");
      sfx.whiff();
      await this.tweenTo(h, { y: FLOOR - 34, duration: 180, yoyo: true, ease: "Quad.easeOut" });
      await jab;
      if (!go()) return;

      // His kick lands.
      this.act(d, "kick");
      await this.wait(160);
      if (!go()) return;
      sfx.hit();
      this.flashHit(h);
      this.spark(h.x + 14, FLOOR - 34);
      hurt("hazey", 0.22);
      await this.tweenTo(h, { x: h.x - 22, duration: 160, ease: "Quad.easeOut" });
      await this.wait(300);
      if (!go()) return;

      // DOPPELGANGER DASH: back, down-forward, forward and a punch.
      this.pop(MOVES[0].name, W / 2, 62, { tone: "pink", ms: 1300 });
      this.afterimages(h, 4);
      sfx.whiff();
      await this.tweenTo(h, { x: d.x - 34, scaleX: 1.15, scaleY: 0.9, duration: 220, ease: "Cubic.easeIn" });
      if (!go()) return;
      h.setScale(1);
      sfx.hit();
      this.spark(d.x - 6, FLOOR - 40, 0xff4fd8);
      this.cameras.main.shake(140, 0.012);
      this.act(d, "hurt");
      this.flashHit(d);
      hurt("dan", 0.34);
      this.pop("HIT!", d.x, FLOOR - 76, { ms: 500 });
      await this.tweenTo(d, { x: d.x + 26, duration: 200, ease: "Quad.easeOut" });
      await this.wait(350);
      if (!go()) return;

      // He comes back with an uppercut; she ducks into a guard.
      d.play(A("walk"));
      await this.tweenTo(d, { x: h.x + 44, duration: 300 });
      if (!go()) return;
      this.act(d, "uppercut");
      await this.tweenTo(h, { scaleY: 0.8, scaleX: 1.1, duration: 90, yoyo: true, hold: 160 });
      sfx.block();
      this.pop("BLOCK", h.x, FLOOR - 70, { ms: 500, tone: "blue" });
      hurt("hazey", 0.04);
      await this.wait(350);
      if (!go()) return;

      // DESPAIR'S EMBRACE: a spinning three-hit hug that ends the round.
      this.pop(MOVES[1].name, W / 2, 62, { tone: "pink", ms: 1500 });
      for (let k = 0; k < 3; k++) {
        if (!go()) return;
        h.setFlipX(!h.flipX);
        this.afterimages(h, 2);
        await this.tweenTo(h, { x: d.x - 26 + k * 6, y: FLOOR - 14, duration: 110, yoyo: true });
        h.setFlipX(!h.flipX);
        sfx.hit();
        this.spark(d.x - 4, FLOOR - 30 - k * 8, k === 2 ? 0xff4fd8 : 0xffe14d);
        this.flashHit(d);
        this.act(d, "hurt", null);
        hurt("dan", k === 2 ? 1 : 0.14);
        this.pop(`${k + 1} HIT${k ? "S" : ""}`, 268, 48, { ms: 400, tone: "gold" });
      }
      if (!go()) return;
      this.cameras.main.flash(220, 255, 40, 70);
      this.cameras.main.shake(260, 0.02);
      sfx.ko();
      d.play(A("ko"));
      await this.tweenTo(d, { x: d.x + 30, duration: 420, ease: "Quad.easeOut" });
      await this.wait(500);
      if (!go()) return;

      // Hazey's victory hop.
      this.pop("HAZEY WINS", W / 2, 84, { size: "huge", tone: "red", ms: 2600 });
      this.pop("TOTAL DESPAIR", W / 2, 112, { tone: "gold", ms: 2600, delay: 400 });
      sfx.win();
      this.tweens.add({ targets: h, y: FLOOR - 16, duration: 200, yoyo: true, repeat: -1, repeatDelay: 300, ease: "Quad.easeOut" });
    },

    // Move list: Hazey dashes back and forth with a ghost trail behind her.
    async moves(card, gen) {
      this.hall({ dim: 0.55 });
      const h = this.hazey(70, FLOOR, 1);
      this.shadow(h, 40);
      let right = true;
      while (this.alive(gen)) {
        await this.wait(700);
        if (!this.alive(gen)) return;
        this.afterimages(h, 4);
        sfx.whiff();
        h.setFlipX(!right);
        await this.tweenTo(h, { x: right ? 250 : 70, duration: 260, ease: "Cubic.easeIn" });
        right = !right;
      }
    },

    // High scores: Digi Daniel walks the floor, Hazey flaps in the corner.
    async scores(card, gen) {
      this.hall({ dim: 0.7 });
      this.hazey(286, FLOOR, 0.75);
      const d = this.dan(-20, FLOOR, 1.5);
      d.play(A("walk"));
      this.tweens.add({ targets: d, x: 250, duration: 5200 });
    },
  };

  // Hazey first (a data URL and its atlas, read from Firebase), then the game.
  fetch(`${DB}/atlases/hazey.json`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((entry) => {
      if (stopped) return;
      if (entry?.png && entry?.json) {
        globalThis.__mortalMondayHazey = {
          png: entry.png,
          json: typeof entry.json === "string" ? JSON.parse(entry.json) : entry.json,
        };
      }
      game = new P.Game({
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
        scene: AttractScene,
      });
    });

  return {
    show(i) {
      pending = i;
      if (scene) scene.showCard(i);
    },
    pause() {
      game?.scene.pause("attract");
    },
    resume() {
      game?.scene.resume("attract");
    },
    destroy() {
      stopped = true;
      game?.destroy(true);
    },
  };
}
