// Mona Lisa second-boss course (codemonkey.games/mona-lisa).
//
// Shang Tsung's chair holds Mona Lisa. Mini Mona Lisas stand where the
// guards usually stand. Six Oni heads flank the skyline. The losing
// player's head is the volleyball: Phaser 4.3.0 Arcade physics carries
// gravity, bounce, spin, wall/floor/throne/guard hits, and the rallies
// that last until the next course.
//
// ?bridge=1 is the 2028.Ai overlay: it posts mona-lisa-complete when the
// course ends. ?attract=1 plays itself. ?debug=1 draws Arcade bodies.

import {
  BEAT_MS,
  BPM,
  COURSE_SECONDS,
  GUARD_SPOTS,
  HEIGHT,
  HUD,
  ONI_SPOTS,
  PHASER_VERSION,
  PHYSICS,
  WIDTH,
  courseDone,
  monaTurn,
  phaseAt,
  rallySpeed,
} from "./course.js";

const PARAMS = new URLSearchParams(location.search);
const BRIDGE = PARAMS.get("bridge") === "1";
const ATTRACT = PARAMS.get("attract") === "1" || BRIDGE;
const DEBUG = PARAMS.get("debug") === "1";
const ART = "/mona-lisa/art/";
const FLOOR = 348;

if (BRIDGE) document.body.classList.add("bridge");

class MonaLisaScene extends Phaser.Scene {
  constructor() {
    super("MonaLisaScene");
  }

  preload() {
    this.load.image("mona", ART + "mona.png");
    this.load.image("face", ART + "face.png");
    this.load.image("mini", ART + "mona-mini.png");
    this.load.image("throne", ART + "throne.png");
    this.load.image("head", ART + "head.png");
    this.load.image("oni", ART + "oni.png");
    this.load.image("oniFloorL", ART + "oni-floor-l.png");
    this.load.image("oniFloorR", ART + "oni-floor-r.png");
    this.load.image("ninja", ART + "ninja.png");
    this.load.image("fighter", ART + "fighter.png");
    this.load.image("announcer", ART + "announcer.png");
    this.load.image("babality", ART + "babality.png");
    this.load.audio("ur", "/mona-lisa/audio/ur-ref.mp3");
  }

  create() {
    this.elapsed = 0;
    this.rally = 0;
    this.hp = 100;
    this.mood = "watch";
    this.hitStopUntil = 0;
    this.turnAt = 0;
    this.finished = false;
    this.beatPulse = 0;
    this.trails = [];
    this.hazards = [];
    this.helpOrbs = [];

    this.drawSky();
    this.drawSkyline();
    this.grid = this.add.graphics().setDepth(2);
    this.drawGrid(0);
    this.viz = this.add.graphics().setDepth(40);

    this.onis = ONI_SPOTS.map((spot, i) => {
      const s = this.add.image(spot.x, spot.y, "oni").setDepth(4).setScale(1.05);
      s.baseY = spot.y;
      s.phase = i * 0.7;
      return s;
    });

    this.throne = this.physics.add.staticImage(WIDTH / 2, 198, "throne")
      .setDepth(8)
      .setScale(1.05);
    this.throne.refreshBody();

    this.mona = this.physics.add.staticImage(WIDTH / 2, 148, "mona")
      .setDepth(9)
      .setScale(0.92);
    this.mona.refreshBody();
    this.mona.body.setSize(70, 78);
    this.mona.body.setOffset(52, 40);
    this.monaAura = this.add.image(WIDTH / 2, 148, "mona")
      .setDepth(8)
      .setScale(1.02)
      .setTint(0xff44cc)
      .setAlpha(0.28)
      .setBlendMode(Phaser.BlendModes.ADD);

    this.minis = GUARD_SPOTS.map((spot) => {
      const mini = this.physics.add.staticImage(spot.x, spot.y, "mini")
        .setDepth(10)
        .setScale(1.15);
      mini.refreshBody();
      mini.side = spot.side;
      mini.homeX = spot.x;
      mini.homeY = spot.y;
      return mini;
    });

    this.add.image(42, 300, "oniFloorL").setDepth(16).setScale(1.1);
    this.add.image(694, 300, "oniFloorR").setDepth(16).setScale(1.1);
    this.ninja = this.add.image(148, 318, "ninja").setDepth(18).setScale(1.15);
    this.fighter = this.physics.add.sprite(WIDTH / 2, 322, "fighter")
      .setDepth(20)
      .setScale(1.05);
    this.fighter.body.setAllowGravity(false);
    this.fighter.body.setImmovable(true);
    this.fighter.body.setSize(28, 70);
    this.announcer = this.add.image(590, 318, "announcer").setDepth(18).setScale(1.1);

    this.headGlow = this.add.circle(WIDTH / 2, 118, 22, 0xff44cc, 0.28).setDepth(21);
    this.head = this.physics.add.sprite(WIDTH / 2, 118, "head").setDepth(22).setScale(1.55);
    this.head.body.setCircle(12, 6, 6);
    this.head.setBounce(PHYSICS.headBounce, PHYSICS.headBounce);
    this.head.setCollideWorldBounds(true);
    this.head.setDrag(PHYSICS.headDrag, 0);
    this.head.setMaxVelocity(PHYSICS.headMaxSpeed, PHYSICS.headMaxSpeed);
    this.head.setVelocity(90, -40);
    this.head.setAngularVelocity(120);
    this.physics.world.setBounds(8, 8, WIDTH - 16, FLOOR - 8);

    this.hitReady = { mona: 0, left: 0, right: 0, fighter: 0 };
    this.physics.add.collider(this.head, this.throne, () => this.onSolidHit("throne"));
    this.physics.add.overlap(this.head, this.mona, () => this.onMonaHit());
    this.minis.forEach((mini) => {
      this.physics.add.overlap(this.head, mini, () => this.onMiniHit(mini));
    });
    this.physics.add.overlap(this.head, this.fighter, () => this.onFighterHit());

    this.cursors = this.input.keyboard.createCursorKeys();
    this.bumpKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.input.on("pointerdown", (p) => {
      this.fighter.x = Phaser.Math.Clamp(p.worldX, 80, WIDTH - 80);
      this.bumpHead(PHYSICS.playerBump);
    });

    this.buildHud();
    this.startAudio();

    this.physics.world.on("worldbounds", (body) => {
      if (body.gameObject === this.head) this.onSolidHit("wall");
    });
    this.head.body.onWorldBounds = true;

    window.__MONA_LISA__ = {
      version: Phaser.VERSION,
      expected: PHASER_VERSION,
      scene: this,
      get rally() {
        return window.__MONA_LISA__.scene.rally;
      },
      get phase() {
        return phaseAt(window.__MONA_LISA__.scene.elapsed).id;
      },
      get head() {
        const h = window.__MONA_LISA__.scene.head;
        return { x: h.x, y: h.y, vx: h.body.velocity.x, vy: h.body.velocity.y, spin: h.body.angularVelocity };
      },
    };
  }

  drawSky() {
    const g = this.add.graphics().setDepth(0);
    g.fillGradientStyle(0x050014, 0x050014, 0x0a1848, 0x123060, 1);
    g.fillRect(0, 0, WIDTH, HEIGHT);
    for (let i = 0; i < 48; i++) {
      const x = (i * 97) % WIDTH;
      const y = (i * 37) % 150;
      g.fillStyle(0xaad4ff, 0.35 + (i % 3) * 0.15);
      g.fillRect(x, y, 2, 2);
    }
  }

  drawSkyline() {
    const g = this.add.graphics().setDepth(1);
    const bases = [40, 70, 110, 150, 190, 230, 280, 330, 390, 450, 510, 560, 610, 660, 700];
    bases.forEach((x, i) => {
      const h = 40 + ((i * 17) % 70);
      const w = 22 + (i % 4) * 8;
      g.fillStyle(0x071028, 1);
      g.fillRect(x, 248 - h, w, h);
      g.fillStyle(0x3cf0ff, 0.55);
      for (let wy = 248 - h + 6; wy < 240; wy += 8) {
        for (let wx = x + 3; wx < x + w - 3; wx += 6) {
          if (((wx + wy + i) & 3) === 0) g.fillRect(wx, wy, 2, 3);
        }
      }
    });
    g.fillStyle(0x06101c, 1);
    g.fillRect(0, 248, WIDTH, HEIGHT - 248);
  }

  drawGrid(scroll) {
    const g = this.grid;
    g.clear();
    g.lineStyle(1, 0x2ad4ff, 0.55);
    const horizon = 252;
    for (let i = 0; i < 14; i++) {
      const t = i / 13;
      const y = horizon + t * t * 110;
      g.lineBetween(0, y, WIDTH, y);
    }
    for (let i = -10; i <= 10; i++) {
      const x0 = WIDTH / 2 + i * 18;
      const x1 = WIDTH / 2 + i * 70;
      g.lineBetween(x0, horizon, x1 + (scroll % 40), HEIGHT - 28);
    }
  }

  buildHud() {
    const style = {
      fontFamily: "Consolas, Monaco, monospace",
      fontSize: "11px",
      color: "#9cf6ff",
      stroke: "#041028",
      strokeThickness: 3,
    };
    this.add.image(WIDTH / 2, 22, "babality").setDepth(50).setScale(0.72);
    this.lyric = this.add.text(WIDTH / 2, 46, HUD.lyric, {
      ...style,
      fontSize: "14px",
      color: "#ff7af0",
    }).setOrigin(0.5).setDepth(50);
    this.add.text(8, 8, HUD.premiere, style).setDepth(50);
    this.add.text(WIDTH - 8, 8, HUD.remix, style).setOrigin(1, 0).setDepth(50);
    this.add.text(8, HEIGHT - 44, HUD.marketing, style).setDepth(50);
    this.add.text(WIDTH - 8, HEIGHT - 44, HUD.track, style).setOrigin(1, 0).setDepth(50);
    this.bpmText = this.add.text(8, 22, HUD.bpm, style).setDepth(50);
    this.lapText = this.add.text(WIDTH - 8, 22, HUD.finalLap, {
      ...style,
      color: "#ffe27a",
    }).setOrigin(1, 0).setDepth(50).setAlpha(0.25);
    this.rallyText = this.add.text(WIDTH / 2, HEIGHT - 44, "RALLY 0", {
      ...style,
      fontSize: "13px",
      color: "#ffe27a",
    }).setOrigin(0.5).setDepth(50);
    this.phaseText = this.add.text(WIDTH / 2, 62, "BABALITY!", {
      ...style,
      color: "#ffe27a",
    }).setOrigin(0.5).setDepth(50);
    this.hpText = this.add.text(8, 36, "HP 100", style).setDepth(50);
    this.moodText = this.add.text(WIDTH - 8, 36, "MONA WATCHES", {
      ...style,
      color: "#ff9af0",
    }).setOrigin(1, 0).setDepth(50);
  }

  startAudio() {
    const unlock = () => {
      if (this.sound.locked) this.sound.unlock();
      if (!this.music && this.cache.audio.exists("ur")) {
        this.music = this.sound.add("ur", { loop: true, volume: 0.55 });
        this.music.play();
      }
    };
    this.input.once("pointerdown", unlock);
    this.input.keyboard.once("keydown", unlock);
    if (ATTRACT) this.time.delayedCall(200, unlock);
  }

  update(_time, delta) {
    if (this.finished) return;
    const dt = delta / 1000;
    this.elapsed += dt;
    const phase = phaseAt(this.elapsed);
    this.phaseText.setText(phase.label);
    this.lapText.setAlpha(phase.id === "final" || phase.id === "bridge" ? 1 : 0.7);

    const beat = (this.elapsed * 1000) / BEAT_MS;
    this.beatPulse = 0.5 + 0.5 * Math.sin(beat * Math.PI * 2);
    this.onis.forEach((oni) => {
      oni.setScale(1.02 + this.beatPulse * 0.12);
      oni.y = oni.baseY + Math.sin(this.elapsed * 2 + oni.phase) * 4;
      oni.setTint(this.beatPulse > 0.7 ? 0xff66ff : 0xffffff);
    });
    this.monaAura.setAlpha(0.18 + this.beatPulse * 0.22);
    this.monaAura.x = this.mona.x + Math.sin(this.elapsed * 18) * (phase.id === "twist" ? 3 : 1);
    this.drawGrid(this.elapsed * 40);
    this.drawVisualizer();
    this.spawnTrail();

    if (this.time.now < this.hitStopUntil) {
      this.head.body.moves = false;
      return;
    }
    this.head.body.moves = true;

    this.steerFighter(dt);
    this.runMonaTurn();
    this.tickHazards(dt);

    this.headGlow.x = this.head.x;
    this.headGlow.y = this.head.y;
    this.headGlow.setScale(1 + this.beatPulse * 0.15);
    this.lyric.x = WIDTH / 2 + Math.sin(this.elapsed * 22) * (phase.id === "rally" ? 2 : 0);
    this.rallyText.setText("RALLY " + this.rally);
    this.hpText.setText("HP " + Math.max(0, this.hp | 0));
    this.moodText.setText("MONA " + this.mood.toUpperCase());

    if (this.head.y > FLOOR - 18 && Math.abs(this.head.body.velocity.y) < 40) {
      this.hp = Math.max(0, this.hp - 4);
      this.serveHead();
    }

    if (courseDone(this.elapsed)) this.finishCourse();
  }

  steerFighter(dt) {
    const speed = 180;
    let dir = 0;
    if (this.cursors.left.isDown) dir -= 1;
    if (this.cursors.right.isDown) dir += 1;
    if (ATTRACT) {
      const target = Phaser.Math.Clamp(this.head.x, 90, WIDTH - 90);
      dir = Math.sign(target - this.fighter.x);
      if (Math.abs(target - this.fighter.x) < 8) dir = 0;
      if (this.head.y > 280 && Math.abs(this.head.x - this.fighter.x) < 28) {
        this.onFighterHit();
      }
    }
    this.fighter.x = Phaser.Math.Clamp(this.fighter.x + dir * speed * dt, 80, WIDTH - 80);
    this.fighter.body.updateFromGameObject();
    if (Phaser.Input.Keyboard.JustDown(this.bumpKey)) this.bumpHead(PHYSICS.playerBump);
    this.ninja.y = 318 + Math.sin(this.elapsed * 3) * 2;
    this.announcer.y = 318 + Math.sin(this.elapsed * 3 + 1) * 2;
  }

  runMonaTurn() {
    if (this.elapsed < this.turnAt) return;
    const phase = phaseAt(this.elapsed);
    this.mood = monaTurn(this.elapsed, this.rally);
    this.turnAt = this.elapsed + (phase.id === "final" ? 1.6 : 2.4);
    if (this.mood === "help") this.helpBurst();
    else if (this.mood === "hurt") this.hurtBurst();
    else if (this.mood === "volley") this.volleyPass();
  }

  helpBurst() {
    this.hp = Math.min(100, this.hp + 8);
    const orb = this.add.circle(this.mona.x, this.mona.y + 40, 6, 0x66ffcc, 0.9).setDepth(24);
    this.helpOrbs.push(orb);
    this.tweens.add({
      targets: orb,
      x: this.fighter.x,
      y: this.fighter.y - 20,
      duration: 420,
      onComplete: () => {
        orb.destroy();
        this.helpOrbs = this.helpOrbs.filter((o) => o !== orb);
      },
    });
    this.head.setVelocity(this.head.body.velocity.x * 0.7, -220);
    this.flash(0x66ffcc);
  }

  hurtBurst() {
    const laser = this.add.rectangle(this.mona.x, this.mona.y + 50, 8, 180, 0xff44aa, 0.85)
      .setDepth(23)
      .setAngle(Phaser.Math.Between(-25, 25));
    this.hazards.push({ obj: laser, until: this.elapsed + 0.7, kind: "laser" });
    const dx = this.fighter.x - this.head.x;
    this.head.setVelocity(dx * 1.4, 260);
    this.head.setAngularVelocity(dx > 0 ? 360 : -360);
    this.hp = Math.max(0, this.hp - 6);
    this.cameras.main.shake(120, 0.006);
    this.flash(0xff44aa);
    this.hitStop(PHYSICS.hitStopMs);
  }

  volleyPass() {
    const speed = rallySpeed(this.rally, phaseAt(this.elapsed).id);
    const towardMini = this.rally % 2 === 0 ? this.minis[0] : this.minis[1];
    const dx = towardMini.x - this.head.x;
    this.head.setVelocity(dx * 1.6 * speed, -300 * speed);
    this.head.setAngularVelocity(dx > 0 ? 280 : -280);
    this.rally += 1;
    this.hitStop(PHYSICS.hitStopMs);
    this.flash(0xff7af0);
  }

  canHit(key, ms = 220) {
    if (this.time.now < (this.hitReady[key] || 0)) return false;
    this.hitReady[key] = this.time.now + ms;
    return true;
  }

  separateFrom(x, y, dist = 26) {
    const dx = this.head.x - x;
    const dy = this.head.y - y;
    const len = Math.hypot(dx, dy) || 1;
    this.head.x += (dx / len) * dist;
    this.head.y += (dy / len) * dist;
    this.head.body.updateFromGameObject();
  }

  bumpHead(impulse) {
    if (!this.head.body.moves) return;
    const dx = this.head.x - this.fighter.x;
    this.head.setVelocity(dx * 3.2, -Math.abs(impulse));
    this.head.setAngularVelocity(dx * 8);
    this.rally += 1;
    this.hitStop(40);
  }

  onFighterHit() {
    if (!this.canHit("fighter", 180)) return;
    this.separateFrom(this.fighter.x, this.fighter.y, 30);
    this.bumpHead(PHYSICS.playerBump * rallySpeed(this.rally, phaseAt(this.elapsed).id));
  }

  onMiniHit(mini) {
    if (!this.canHit(mini.side, 200)) return;
    const dir = mini.side === "left" ? 1 : -1;
    const speed = rallySpeed(this.rally, phaseAt(this.elapsed).id);
    const spike = this.rally > 4 && this.rally % 3 === 0;
    this.separateFrom(mini.x, mini.y, 28);
    this.head.setVelocity(dir * PHYSICS.miniBump * speed, spike ? 220 * speed : -PHYSICS.miniBump * speed);
    this.head.setAngularVelocity(dir * 300);
    this.rally += 1;
    mini.setTint(0xff66ff);
    this.time.delayedCall(80, () => mini.clearTint());
    this.hitStop(PHYSICS.hitStopMs);
  }

  onMonaHit() {
    if (!this.canHit("mona", 240)) return;
    const mood = this.mood;
    this.separateFrom(this.mona.x, this.mona.y, 36);
    if (mood === "help") {
      this.head.setVelocity(this.head.body.velocity.x * 0.4, -PHYSICS.monaBump);
      this.hp = Math.min(100, this.hp + 3);
    } else if (mood === "hurt") {
      this.head.setVelocity((this.fighter.x - this.head.x) * 2, PHYSICS.monaBump);
      this.hp = Math.max(0, this.hp - 5);
    } else {
      const dir = this.head.x < WIDTH / 2 ? 1 : -1;
      this.head.setVelocity(dir * PHYSICS.monaBump, -PHYSICS.monaBump);
    }
    this.head.setAngularVelocity(this.head.body.velocity.x * PHYSICS.spinFromHit);
    this.rally += 1;
    this.hitStop(PHYSICS.hitStopMs);
    this.cameras.main.shake(80, 0.004);
  }

  onSolidHit(kind) {
    this.head.setAngularVelocity(this.head.body.velocity.x * PHYSICS.spinFromHit);
    if (kind === "wall" && Math.abs(this.head.body.velocity.x) > 180) {
      this.flash(0x66d4ff);
    }
  }

  serveHead() {
    this.head.setPosition(WIDTH / 2 + Phaser.Math.Between(-40, 40), 110);
    this.head.setVelocity(Phaser.Math.Between(-80, 80), 40);
    this.head.setAngularVelocity(Phaser.Math.Between(-180, 180));
  }

  hitStop(ms) {
    this.hitStopUntil = this.time.now + ms;
  }

  flash(color) {
    const cam = this.cameras.main;
    cam.flash(60, (color >> 16) & 255, (color >> 8) & 255, color & 255, false);
  }

  spawnTrail() {
    if ((this.elapsed * 30 | 0) % 2 !== 0) return;
    const ghost = this.add.image(this.head.x, this.head.y, "head")
      .setDepth(21)
      .setAlpha(0.35)
      .setTint(0xff44cc)
      .setAngle(this.head.angle);
    this.trails.push(ghost);
    this.tweens.add({
      targets: ghost,
      alpha: 0,
      duration: 220,
      onComplete: () => ghost.destroy(),
    });
    if (this.trails.length > 12) this.trails.shift();
  }

  tickHazards() {
    this.hazards = this.hazards.filter((h) => {
      if (this.elapsed > h.until) {
        h.obj.destroy();
        return false;
      }
      h.obj.alpha = 0.45 + this.beatPulse * 0.5;
      const dx = Math.abs(h.obj.x - this.fighter.x);
      if (h.kind === "laser" && dx < 18) this.hp = Math.max(0, this.hp - 0.4);
      return true;
    });
  }

  drawVisualizer() {
    const g = this.viz;
    g.clear();
    g.fillStyle(0x040814, 0.85);
    g.fillRect(0, HEIGHT - 26, WIDTH, 26);
    const bars = 48;
    for (let i = 0; i < bars; i++) {
      const h = 4 + Math.abs(Math.sin(this.elapsed * 8 + i * 0.45)) * 16 * (0.4 + this.beatPulse);
      const x = 8 + i * ((WIDTH - 16) / bars);
      g.fillStyle(i % 3 === 0 ? 0xff4ad8 : 0x3cf0ff, 0.9);
      g.fillRect(x, HEIGHT - 8 - h, 8, h);
    }
  }

  finishCourse() {
    this.finished = true;
    this.phaseText.setText("NEXT COURSE");
    this.head.setVelocity(0, 0);
    this.cameras.main.fadeOut(700, 5, 0, 20);
    this.time.delayedCall(800, () => {
      if (BRIDGE && window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "mona-lisa-complete", rally: this.rally }, "*");
      }
    });
  }
}

if (typeof Phaser === "undefined") {
  throw new Error("Phaser 4.3.0 did not load from /games/2028-ai/lib/phaser.min.js");
}
if (Phaser.VERSION !== PHASER_VERSION) {
  console.warn("Expected Phaser " + PHASER_VERSION + ", got " + Phaser.VERSION);
}

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "stage",
  width: WIDTH,
  height: HEIGHT,
  backgroundColor: "#050014",
  pixelArt: true,
  banner: false,
  physics: {
    default: "arcade",
    arcade: {
      gravity: { y: PHYSICS.gravityY },
      debug: DEBUG,
    },
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [MonaLisaScene],
});

window.__MONA_LISA_GAME__ = game;
window.__MONA_LISA_BPM__ = BPM;
window.__MONA_LISA_SECONDS__ = COURSE_SECONDS;
