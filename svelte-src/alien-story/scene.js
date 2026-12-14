// The Phaser 4 half of the alien story: one scene that plays each frame of
// story.js at 256x480, upscaled with nearest-neighbour.
//
// It uses the Phaser the page loads as a classic script
// (/games/2028-ai/lib/phaser.min.js, the build every game on the site runs).
//
// A frame plays in four beats: the picture fades in, the title plate drops in,
// the caption box appears empty, then its lines type on a letter at a time.
// The words stay the frame's own pixels: each line is the text layer cropped
// a little wider every letter, and the empty box is the same layer with the
// line pixels painted over in the box's own colour.
//
// A frame can also have moving layers (bob, pulse, blink, jitter, a sprite) that come
// in with the picture, an intro (a flash and a shake), and a drop: once its
// caption has typed, a beat starts and the layers marked onBeat move to it.

import { FRAMES, H, SPRITES, W } from "./story.js";
import { sfx } from "../digi-story/sfx.js";

const ART = "/alien-story/art/";
const TYPE_MS = 42;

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
      this.typing = null;
    }

    preload() {
      const sprites = new Set();
      FRAMES.forEach((f, i) => {
        this.load.image(`bg${i}`, ART + f.bg);
        if (f.text) this.load.image(`text${i}`, ART + f.text);
        (f.layers ?? []).forEach((l, n) => {
          if (l.img) this.load.image(`layer${i}_${n}`, ART + l.img);
          if (l.sprite) sprites.add(l.sprite);
        });
      });
      for (const key of sprites) {
        const s = SPRITES[key];
        this.load.atlas(key, s.png, s.json);
        if (s.anims) this.load.animation(`${key}Anims`, s.anims);
      }
      this.load.on("loaderror", (file) => onError?.(`Could not load ${file.key}.`));
    }

    create() {
      scene = this;
      onReady?.(P.VERSION);
      this.showFrame(pending);
    }

    // A frame's caption boxes: `boxes`, or the single `box` and `lines`.
    boxesOf(f) {
      return f.boxes ?? (f.box ? [{ box: f.box, lines: f.lines }] : []);
    }

    // Two layers made once per frame from its text layer: the caption boxes
    // with their words painted out in each box's own colour, and the words
    // alone on nothing (so typing them on over a box doesn't darken it twice).
    captionLayers(i, f) {
      const box = `box${i}`;
      const ink = `ink${i}`;
      if (this.textures.exists(box)) return { box, ink };
      const src = this.textures.get(`text${i}`).getSourceImage();
      const boxTex = this.textures.createCanvas(box, W, H);
      const inkTex = this.textures.createCanvas(ink, W, H);
      const bctx = boxTex.getContext();
      const ictx = inkTex.getContext();
      bctx.drawImage(src, 0, 0);
      for (const b of this.boxesOf(f)) {
        const [bx, by, bw, bh] = b.box;
        const img = bctx.getImageData(bx, by, bw, bh);
        const words = ictx.createImageData(bw, bh);
        const d = img.data;
        // The box's fill is the pixel just inside its border.
        const at = (x, y) => ((y - by) * bw + (x - bx)) * 4;
        const fill = d.slice(at(bx + 2, by + 2), at(bx + 2, by + 2) + 4);
        for (const [x, y, w, h] of this.lineRects(b, f.cell)) {
          for (let yy = y; yy < y + h; yy++) {
            for (let xx = x; xx < x + w; xx++) {
              const p = at(xx, yy);
              const isFill = d[p] === fill[0] && d[p + 1] === fill[1] && d[p + 2] === fill[2] && d[p + 3] === fill[3];
              if (!isFill) words.data.set(d.subarray(p, p + 4), p);
              d.set(fill, p);
            }
          }
        }
        bctx.putImageData(img, bx, by);
        ictx.putImageData(words, bx, by);
      }
      boxTex.refresh();
      inkTex.refresh();
      return { box, ink };
    }

    lineRects(b, cell = 6) {
      const [, by, , bh] = b.box;
      return b.lines.map(([x, y, chars], n) => {
        const next = b.lines[n + 1];
        const bottom = next ? next[1] : by + bh - 2;
        return [x, y, chars * cell, bottom - y];
      });
    }

    // Whether a letter cell holds any ink (so spaces type on silently).
    inkMap(i, f, b) {
      const src = this.textures.get(`text${i}`).getSourceImage();
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(src, 0, 0);
      const cell = f.cell ?? 6;
      return this.lineRects(b, cell).map(([x, y, w, h]) => {
        const d = ctx.getImageData(x, y, w, h).data;
        const cells = [];
        for (let cx = 0; cx < w; cx += cell) {
          let ink = false;
          for (let yy = 0; yy < h && !ink; yy++) {
            for (let xx = cx; xx < Math.min(cx + cell, w) && !ink; xx++) {
              const p = (yy * w + xx) * 4;
              ink = d[p + 3] > 200 && d[p] + d[p + 1] + d[p + 2] > 360;
            }
          }
          cells.push(ink);
        }
        return cells;
      });
    }

    wait(ms) {
      return new Promise((res) => this.time.delayedCall(ms, res));
    }

    tween(targets, props) {
      return new Promise((res) => this.tweens.add({ targets, ...props, onComplete: res }));
    }

    showFrame(i) {
      this.gen++;
      this.tweens.killAll();
      this.time.removeAllEvents();
      if (this.layer) this.layer.destroy();
      this.layer = this.add.container(0, 0);
      this.typing = null;
      this.cur = i;
      this.moving = [];
      this.cameras.main.setZoom(1);
      this.cameras.main.resetFX?.();
      this.play(i, this.gen).catch((e) => console.warn("[alien-story]", e));
    }

    async play(i, gen) {
      const f = FRAMES[i];
      const alive = () => gen === this.gen;

      const pic = this.add.container(0, 0).setAlpha(0);
      this.layer.add(pic);
      pic.add(this.add.image(0, 0, `bg${i}`).setOrigin(0));
      this.moving = (f.layers ?? []).map((l, n) => this.addLayer(pic, i, n, l));
      if (f.glitch) this.glitchFrame(pic, i, f.glitch, gen);
      if (f.cut) {
        // Straight on from the frame before, like the next subtitle of a video.
        pic.setAlpha(1);
      } else if (f.intro === "flash") {
        pic.setAlpha(1);
        this.cameras.main.flash(320, 255, 255, 255);
        this.cameras.main.shake(420, 0.02);
        sfx.hit();
        await this.wait(450);
      } else {
        await this.tween(pic, { alpha: 1, duration: 450 });
      }
      if (!alive() || !f.text) return this.done(gen);

      for (const [x, y, w, h] of f.pop ?? []) {
        const plate = this.add.image(0, 0, `text${i}`).setOrigin(0).setCrop(x, y, w, h);
        this.layer.add(plate);
        if (f.cut) continue;
        plate.y = -(y + h);
        sfx.whiff();
        await this.tween(plate, { y: 0, duration: 520, ease: "Bounce.easeOut" });
        if (!alive()) return;
      }

      const boxes = this.boxesOf(f);
      if (!boxes.length) return this.done(gen);
      const cell = f.cell ?? 6;
      const layers = this.captionLayers(i, f);
      // Every box and line exists from the start, hidden, so a tap can show
      // them all at once.
      const shown = boxes.map((b) => {
        const [bx, by, bw, bh] = b.box;
        const box = this.add.image(0, 6, layers.box).setOrigin(0).setCrop(bx, by, bw, bh).setAlpha(0);
        this.layer.add(box);
        const lines = this.lineRects(b, cell).map(([x, y, w, h], n) => {
          const img = this.add.image(0, 0, layers.ink).setOrigin(0).setVisible(false);
          this.layer.add(img);
          return { img, x, y, w, h, chars: b.lines[n][2] };
        });
        return { b, box, lines, ink: this.inkMap(i, f, b) };
      });
      const reveal = (l, chars) => {
        l.img.setVisible(chars > 0).setCrop(l.x, l.y, Math.min(l.w, chars * cell), l.h);
      };
      this.typing = {
        finish: () =>
          shown.forEach((s) => {
            this.tweens.killTweensOf(s.box);
            s.box.setAlpha(1).setY(0);
            s.lines.forEach((l) => reveal(l, l.chars));
          }),
      };

      for (const s of shown) {
        await this.wait(f.cut ? 120 : 250);
        if (!alive() || !this.typing) return;
        await this.tween(s.box, { y: 0, alpha: 1, duration: 220 });
        for (let n = 0; n < s.lines.length; n++) {
          for (let c = 1; c <= s.lines[n].chars; c++) {
            if (!alive() || !this.typing) return;
            reveal(s.lines[n], c);
            if (s.ink[n][c - 1]) sfx.tick();
            await this.wait(TYPE_MS);
          }
          await this.wait(TYPE_MS * 3);
        }
      }
      this.done(gen);
    }

    // Glitch: a scan bar rolls down the picture, and every so often (about
    // every "glitch" ms) a burst splits the colours, tears a few rows sideways
    // and jolts the camera for a moment. A cut frame starts with a burst.
    glitchFrame(pic, i, every, gen) {
      const alive = () => gen === this.gen;
      const bar = this.add.rectangle(0, 0, W, 5, 0xffffff, 0.1).setOrigin(0);
      pic.add(bar);
      this.tweens.add({ targets: bar, y: { from: -5, to: H }, duration: 2600, repeat: -1 });
      const burst = (big) => {
        if (!alive()) return;
        const bits = [];
        const dx = P.Math.Between(2, big ? 6 : 4);
        for (const [tint, x] of [[0xff2050, -dx], [0x20e0ff, dx]]) {
          bits.push(this.add.image(x, 0, `bg${i}`).setOrigin(0).setTint(tint)
            .setBlendMode(P.BlendModes.ADD).setAlpha(0.5));
        }
        const tears = P.Math.Between(2, big ? 7 : 4);
        for (let t = 0; t < tears; t++) {
          const y = P.Math.Between(40, H - 40);
          const h = P.Math.Between(2, big ? 22 : 10);
          const off = P.Math.Between(6, big ? 34 : 18) * (Math.random() < 0.5 ? -1 : 1);
          bits.push(this.add.image(off, 0, `bg${i}`).setOrigin(0).setCrop(0, y, W, h));
        }
        if (Math.random() < 0.5) {
          const y = P.Math.Between(60, H - 60);
          bits.push(this.add.rectangle(0, y, W, P.Math.Between(1, 3), 0xffffff, 0.7).setOrigin(0));
        }
        bits.forEach((b) => pic.add(b));
        if (big) this.cameras.main.shake(120, 0.008);
        sfx.tick();
        this.time.delayedCall(P.Math.Between(60, big ? 160 : 100), () => {
          bits.forEach((b) => b.destroy());
          // half the time it stutters once more
          if (alive() && Math.random() < 0.5) this.time.delayedCall(50, () => burst(false));
        });
      };
      const next = () => {
        this.time.delayedCall(P.Math.Between(every * 0.4, every * 1.4), () => {
          if (!alive()) return;
          burst(Math.random() < 0.35);
          next();
        });
      };
      if (FRAMES[i].cut || FRAMES[i].intro) burst(true);
      next();
    }

    // One moving layer: an image (or a sprite) in a holder of its own, so a
    // bob can move the holder while a beat hops the image inside it.
    addLayer(pic, i, n, l) {
      const holder = this.add.container(0, 0);
      pic.add(holder);
      let obj;
      if (l.sprite) {
        obj = this.add.sprite(l.x, l.y, l.sprite).setOrigin(0.5, 1).setScale(l.scale ?? 1);
        if (l.flip) obj.setFlipX(true);
        if (l.anim) obj.play(l.anim);
      } else {
        obj = this.add.image(0, 0, `layer${i}_${n}`).setOrigin(0);
      }
      holder.add(obj);
      if (l.bob) {
        const [dy, ms] = l.bob;
        this.tweens.add({ targets: holder, y: dy, duration: ms / 2, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      }
      if (l.pulse) {
        const [a0, a1, ms] = l.pulse;
        obj.setAlpha(a0);
        this.tweens.add({ targets: obj, alpha: a1, duration: ms / 2, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      }
      if (l.jitter) {
        // A hologram's flicker: now and then it slips a pixel and dims.
        this.time.addEvent({
          delay: l.jitter,
          loop: true,
          callback: () => {
            const glitch = Math.random() < 0.3;
            obj.x = glitch ? (Math.random() < 0.5 ? -1 : 1) : 0;
            obj.setAlpha(glitch ? 0.55 + Math.random() * 0.2 : 0.9 + Math.random() * 0.1);
          },
        });
      }
      if (l.talk) {
        // A mouth that moves only while the caption is typing.
        obj.setVisible(false);
        this.time.addEvent({
          delay: l.talk,
          loop: true,
          callback: () => obj.setVisible(!!this.typing && !obj.visible && Math.random() < 0.8),
        });
      }
      if (l.lids) {
        // Eyes that close for a moment every so often.
        obj.setVisible(false);
        this.time.addEvent({
          delay: l.lids,
          loop: true,
          callback: () => {
            obj.setVisible(true);
            this.time.delayedCall(110, () => obj.setVisible(false));
          },
        });
      }
      if (l.blink) {
        this.time.addEvent({ delay: l.blink, loop: true, callback: () => obj.setAlpha(obj.alpha > 0.5 ? 0.25 : 1) });
      }
      return { l, obj, holder };
    }

    // The drop: a beat at the frame's BPM. The camera kicks, the speakers
    // thump, and each layer with onBeat moves to it.
    startDrop(f) {
      const beat = 60000 / f.drop;
      const cam = this.cameras.main;
      for (const m of this.moving) {
        if (m.l.dropAnim) m.obj.play({ key: m.l.dropAnim, frameRate: (f.drop / 60) * (m.l.perBeat ?? 1) });
        if (m.l.onBeat === "flash") this.tweens.killTweensOf(m.obj);
      }
      let n = 0;
      const hit = () => {
        sfx.thump();
        if (n % 2) sfx.hat();
        n++;
        cam.setZoom(1.035);
        this.tweens.add({ targets: cam, zoom: 1, duration: beat * 0.6, ease: "Quad.easeOut" });
        for (const m of this.moving) {
          if (m.l.onBeat === "hop") {
            m.obj.y = -3;
            this.tweens.add({ targets: m.obj, y: 0, duration: beat * 0.5, ease: "Bounce.easeOut" });
          } else if (m.l.onBeat === "flash") {
            m.obj.setAlpha(1);
            this.tweens.add({ targets: m.obj, alpha: m.l.pulse?.[0] ?? 0.4, duration: beat * 0.9 });
          }
        }
      };
      cam.flash(200, 140, 255, 180);
      hit();
      this.time.addEvent({ delay: beat, loop: true, callback: hit });
    }

    // Tap while typing: show every line at once.
    skip() {
      if (!this.typing) return false;
      this.typing.finish();
      this.typing = null;
      this.done(this.gen);
      return true;
    }

    done(gen) {
      if (gen !== this.gen || this.dropped === gen) return;
      this.typing = null;
      this.dropped = gen;
      const f = FRAMES[this.cur];
      if (f.drop) this.startDrop(f);
      onEvent?.({ type: "typed" });
    }
  }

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
      if (scene) scene.showFrame(i);
    },
    // True when a tap finished the typing instead of moving on.
    skip() {
      return scene ? scene.skip() : false;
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
