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

export const W = 180;
export const H = 320;
const A = (k) => `digidaniel_${k}`;

const BG = {
  sky: [0x9fd3ff, 0x9fd3ff, 0xe8f6ff, 0xe8f6ff],
  dusk: [0xff8a5c, 0xff8a5c, 0x3b1c5a, 0x3b1c5a],
  mint: [0xa9f0dc, 0xa9f0dc, 0xf3fff9, 0xf3fff9],
  violet: [0x8f6bff, 0x8f6bff, 0x1a1033, 0x1a1033],
  night: [0x0d1b3d, 0x0d1b3d, 0x02040c, 0x02040c],
};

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
      this.showCard(pending);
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

    // ── card switching ───────────────────────────────────────────────────
    showCard(i) {
      this.gen++;
      this.tweens.killAll();
      this.time.removeAllEvents();
      if (this.layer) this.layer.destroy();
      this.layer = this.add.container(0, 0);
      const card = STORY[i];
      const run = ROUTINES[card.scene];
      run.call(this, card, this.gen).catch((e) => console.warn("[digi-story]", e));
    }
  }

  // ── the cards ─────────────────────────────────────────────────────────
  const ROUTINES = {
    async intro(card, gen) {
      this.background(card.bg, 0);
      const dan = this.fighter(W / 2, 262, 4);
      const moves = ["punch", "uppercut", "kick", "punch", "punch"];
      let n = 0;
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

      dan.setFlipX(false);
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
