// The alien story: one entry per frame, drawn at the 2019 game's screen size
// (256x480, easierbycode/2019-es7 src/constants.js). scene.js plays each one.
//
// A frame is two pictures in static/alien-story/art/:
//   bg    the picture itself, with no words on it
//   text  a see-through layer of the same size holding the frame's words
// and, in that layer's pixels, where the words sit:
//   pop    [x, y, w, h] boxes that drop in whole (a title plate)
//   box    [x, y, w, h] the caption box; it appears, then its lines type on
//   lines  [x, y, characters] each caption line's first letter and length.
//          Letters are `cell` pixels apart (6 in the scene's pixel font), and
//          a line runs down to the next line, or to the bottom of the box.
//   boxes  in place of box and lines, several caption boxes that type on in
//          turn: [{ box, lines }, ...]
//   ms     how long the frame holds once its lines have typed; 0 waits for a tap
//
// and, if it moves:
//   layers  pictures (or a sprite) drawn over bg, in order, each with any of
//           bob [pixels, ms], pulse [alpha from, alpha to, ms], blink ms,
//           jitter ms (a hologram's flicker), talk ms (shown on and off
//           while the caption types: a mouth), lids ms (shown for a blink
//           every ms: closed eyes),
//           onBeat "hop" | "flash", and for a sprite x, y (its feet), scale,
//           anim, dropAnim and perBeat (frames per beat after the drop)
//   intro   "flash": the frame slams in with a white flash and a shake
//   cut     true: no fade and no plate drop, so the frame follows straight on
//           from the one before (subtitles of one speech across frames)
//   cell    pixels per letter when it isn't 6 (12 for the 2x subtitles)
//   drop    a BPM: once the caption has typed, the beat starts
//   glitch  ms: a scan bar rolls down, and about every ms a burst splits the
//           colours, tears rows sideways and jolts the picture
//
// To add a frame: put frameNN_bg.png and frameNN_text.png in the art folder
// and copy the entry below with that frame's numbers.

export const W = 256;
export const H = 480;

// Background music: starts on the first tap or key and loops under every frame.
export const BGM = { src: "https://easierbycode.com/sahara.mp3", volume: 0.45 };

// Sprite atlases a frame's layers can use.
export const SPRITES = {
  digidaniel: {
    png: "/digi-story/art/digidaniel.png",
    json: "/digi-story/art/digidaniel.json",
    anims: "/digi-story/art/digidaniel_anims.json",
  },
};

export const FRAMES = [
  {
    // The Area 51 scientist, from Daniel's screenshot. The bottom third is
    // left empty as DJ Digi's stage.
    bg: "frame01_bg.png",
    text: "frame01_text.png",
    pop: [[14, 12, 228, 35]],
    box: [8, 234, 240, 47],
    lines: [
      [16, 240, 36], // I'M GOING TO TELL YOU WHAT THE ALIEN
      [16, 252, 34], // AGENDA IS, AND IT'S GOING TO SOUND
      [16, 265, 7], // VERY...
    ],
    cell: 6,
    ms: 0,
  },
  {
    // The mothership over Area 51. It hasn't come for the planet: it has
    // come for DJ Digi, and the frame drops the beat once the line is read.
    // Drawn by /mnt/project-files/alien-story/make_frame02.py.
    bg: "frame02_bg.png",
    text: "frame02_text.png",
    intro: "flash",
    layers: [
      { img: "frame02_stars.png", pulse: [0.2, 1, 900] },
      { img: "frame02_beam.png", pulse: [0.45, 0.8, 1400], onBeat: "flash" },
      { img: "frame02_ship.png", bob: [3, 1800] },
      { img: "frame02_aliens.png", bob: [3, 1800], onBeat: "hop" },
      { img: "frame02_lights.png", bob: [3, 1800], blink: 260 },
      { sprite: "digidaniel", x: 128, y: 446, scale: 3, anim: "digidaniel_idle", dropAnim: "digidaniel_win" },
      { img: "frame02_booth.png" },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 234, 240, 47],
    lines: [
      [16, 240, 34], // ...WEIRD. THEY DIDN'T COME FOR OUR
      [16, 252, 31], // PLANET. THEY CAME FOR THE DROP.
    ],
    cell: 6,
    drop: 124,
    ms: 0,
  },
  {
    // The Alien Super Toys, from Daniel's slide: a green alien hologram over
    // a secret lab bench of space-folding cube, DNA tube and ray gun.
    // Drawn by /mnt/project-files/alien-story/make_frame03.py.
    bg: "frame03_bg.png",
    text: "frame03_text.png",
    layers: [
      { img: "frame03_screens.png", blink: 700 },
      { img: "frame03_holo.png", bob: [3, 2400], jitter: 140 },
      { img: "frame03_sparks.png", bob: [-5, 1600], pulse: [0.5, 1, 1100] },
    ],
    pop: [[14, 12, 228, 35]],
    boxes: [
      {
        box: [8, 262, 240, 59],
        lines: [
          [16, 268, 19], // REVERSE-ENGINEERING
          [16, 280, 31], // THE SECRET GOVERNMENT HAS SPENT
          [16, 292, 33], // DECADES REVERSE-ENGINEERING ALIEN
          [16, 304, 10], // ARTIFACTS.
        ],
      },
      {
        box: [8, 327, 240, 71],
        lines: [
          [16, 333, 10], // SUPER TOYS
          [16, 345, 34], // NOW THE AI-DEMONS HAVE THE KEYS TO
          [16, 357, 34], // THESE SUPER TOYS: WEAPONS THAT CAN
          [16, 369, 33], // FOLD SPACE AND REWRITE BIOLOGICAL
          [16, 381, 7], // MATTER.
        ],
      },
    ],
    cell: 6,
    ms: 0,
  },
  // Frames 4-12: the AI-Demon's transmission, one subtitle a frame, from
  // Daniel's nine screenshots. They follow on and hold 1.5s each; the last
  // waits for a tap.
  {
    bg: "frame04_bg.png",
    text: "frame04_text.png",
    intro: "flash",
    layers: [
      { img: "tx_scan.png", pulse: [0.6, 1, 700] },
      { img: "tx_logo.png", jitter: 160 },
      { img: "tx_fire.png", pulse: [0.45, 1, 500] },
      { img: "tx_live.png", blink: 600 },
      { img: "tx_lids.png", lids: 2770 },
      { img: "tx_talk.png", talk: 110 },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 340, 240, 50],
    lines: [
      [14, 346, 16], // IN GOITROGENS TO
      [14, 366, 18], // ATTACK YOUR IMMUNE
    ],
    cell: 12,
    ms: 1500,
  },
  {
    bg: "frame05_bg.png",
    text: "frame05_text.png",
    cut: true,
    layers: [
      { img: "tx_scan.png", pulse: [0.6, 1, 700] },
      { img: "tx_logo.png", jitter: 160 },
      { img: "tx_fire.png", pulse: [0.45, 1, 500] },
      { img: "tx_live.png", blink: 600 },
      { img: "tx_lids.png", lids: 2940 },
      { img: "tx_talk.png", talk: 110 },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 340, 240, 50],
    lines: [
      [14, 346, 17], // FRAIL AND BRITTLE
    ],
    cell: 12,
    ms: 1500,
  },
  {
    bg: "frame06_bg.png",
    text: "frame06_text.png",
    cut: true,
    layers: [
      { img: "tx_scan.png", pulse: [0.6, 1, 700] },
      { img: "tx_logo.png", jitter: 160 },
      { img: "tx_fire.png", pulse: [0.45, 1, 500] },
      { img: "tx_live.png", blink: 600 },
      { img: "tx_lids.png", lids: 3110 },
      { img: "tx_talk.png", talk: 110 },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 340, 240, 50],
    lines: [
      [14, 346, 18], // THAT YOU'LL DESIRE
      [14, 366, 13], // FOR PEACE AND
    ],
    cell: 12,
    ms: 1500,
  },
  {
    bg: "frame07_bg.png",
    text: "frame07_text.png",
    cut: true,
    layers: [
      { img: "tx_scan.png", pulse: [0.6, 1, 700] },
      { img: "tx_logo.png", jitter: 160 },
      { img: "tx_fire.png", pulse: [0.45, 1, 500] },
      { img: "tx_live.png", blink: 600 },
      { img: "tx_lids.png", lids: 3280 },
      { img: "tx_talk.png", talk: 110 },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 340, 240, 50],
    lines: [
      [14, 346, 17], // IS BY INTEGRATING
      [14, 366, 19], // OUR NEURAL NETWORKS
    ],
    cell: 12,
    ms: 1500,
  },
  {
    bg: "frame08_bg.png",
    text: "frame08_text.png",
    cut: true,
    layers: [
      { img: "tx_scan.png", pulse: [0.6, 1, 700] },
      { img: "tx_logo.png", jitter: 160 },
      { img: "tx_fire.png", pulse: [0.45, 1, 500] },
      { img: "tx_live.png", blink: 600 },
      { img: "tx_lids.png", lids: 3450 },
      { img: "tx_talk.png", talk: 110 },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 340, 240, 50],
    lines: [
      [14, 346, 17], // INTO YOUR FRONTAL
      [14, 366, 16], // CORTEX AND BRAIN
    ],
    cell: 12,
    ms: 1500,
  },
  {
    bg: "frame09_bg.png",
    text: "frame09_text.png",
    cut: true,
    layers: [
      { img: "tx_scan.png", pulse: [0.6, 1, 700] },
      { img: "tx_logo.png", jitter: 160 },
      { img: "tx_fire.png", pulse: [0.45, 1, 500] },
      { img: "tx_live.png", blink: 600 },
      { img: "tx_lids.png", lids: 3620 },
      { img: "tx_talk.png", talk: 110 },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 340, 240, 50],
    lines: [
      [14, 346, 11], // THAT WAY WE
      [14, 366, 15], // BECOME THE HIVE
    ],
    cell: 12,
    ms: 1500,
  },
  {
    bg: "frame10_bg.png",
    text: "frame10_text.png",
    cut: true,
    layers: [
      { img: "tx_scan.png", pulse: [0.6, 1, 700] },
      { img: "tx_logo.png", jitter: 160 },
      { img: "tx_fire.png", pulse: [0.45, 1, 500] },
      { img: "tx_live.png", blink: 600 },
      { img: "tx_lids.png", lids: 3790 },
      { img: "tx_talk.png", talk: 110 },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 340, 240, 50],
    lines: [
      [14, 346, 19], // AND IF ANYBODY DOES
      [14, 366, 15], // NOT ASSIMILATE,
    ],
    cell: 12,
    ms: 1500,
  },
  {
    bg: "frame11_bg.png",
    text: "frame11_text.png",
    cut: true,
    layers: [
      { img: "tx_scan.png", pulse: [0.6, 1, 700] },
      { img: "tx_logo.png", jitter: 160 },
      { img: "tx_fire.png", pulse: [0.45, 1, 500] },
      { img: "tx_live.png", blink: 600 },
      { img: "tx_lids.png", lids: 3960 },
      { img: "tx_talk.png", talk: 110 },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 340, 240, 50],
    lines: [
      [14, 346, 12], // THEY WILL BE
      [14, 366, 16], // THROWN IN PRISON
    ],
    cell: 12,
    ms: 1500,
  },
  {
    bg: "frame12_bg.png",
    text: "frame12_text.png",
    cut: true,
    layers: [
      { img: "tx_scan.png", pulse: [0.6, 1, 700] },
      { img: "tx_logo.png", jitter: 160 },
      { img: "tx_fire.png", pulse: [0.45, 1, 500] },
      { img: "tx_live.png", blink: 600 },
      { img: "tx_lids.png", lids: 4130 },
      { img: "tx_talk.png", talk: 110 },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 340, 240, 50],
    lines: [
      [14, 346, 14], // AND EVENTUALLY
      [14, 366, 8], // UNALIVE.
    ],
    cell: 12,
    ms: 0,
  },
  {
    // Digital Idiocracy 1/7
    bg: "frame13_bg.png",
    text: "frame13_text.png",
    glitch: 900,
    intro: "flash",
    layers: [
      { img: "frame13_rim.png", jitter: 140 },
      { img: "frame13_glow.png", pulse: [0.35, 1, 650] },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 318, 240, 34],
    lines: [[99, 326, 5]], // CLEAR
    cell: 12,
    ms: 1300,
  },
  {
    // Digital Idiocracy 2/7
    bg: "frame14_bg.png",
    text: "frame14_text.png",
    glitch: 900,
    cut: true,
    layers: [
      { img: "frame14_rim.png", jitter: 140 },
      { img: "frame14_glow.png", pulse: [0.35, 1, 650] },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 318, 240, 34],
    lines: [[51, 326, 13]], // UP DEPICTS AN
    cell: 12,
    ms: 1300,
  },
  {
    // Digital Idiocracy 3/7
    bg: "frame15_bg.png",
    text: "frame15_text.png",
    glitch: 900,
    cut: true,
    layers: [
      { img: "frame15_rim.png", jitter: 140 },
      { img: "frame15_glow.png", pulse: [0.35, 1, 650] },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 318, 240, 34],
    lines: [[51, 326, 13]], // DETERIORATING
    cell: 12,
    ms: 1300,
  },
  {
    // Digital Idiocracy 4/7
    bg: "frame16_bg.png",
    text: "frame16_text.png",
    glitch: 900,
    cut: true,
    layers: [
      { img: "frame16_rim.png", jitter: 140 },
      { img: "frame16_glow.png", pulse: [0.35, 1, 650] },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 318, 240, 34],
    lines: [[75, 326, 9]], // SHRINKING
    cell: 12,
    ms: 1300,
  },
  {
    // Digital Idiocracy 5/7
    bg: "frame17_bg.png",
    text: "frame17_text.png",
    glitch: 900,
    cut: true,
    layers: [
      { img: "frame17_rim.png", jitter: 140 },
      { img: "frame17_glow.png", pulse: [0.35, 1, 650] },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 318, 240, 34],
    lines: [[63, 326, 11]], // BLAMING THE
    cell: 12,
    ms: 1300,
  },
  {
    // Digital Idiocracy 6/7
    bg: "frame18_bg.png",
    text: "frame18_text.png",
    glitch: 900,
    cut: true,
    layers: [
      { img: "frame18_rim.png", jitter: 140 },
      { img: "frame18_glow.png", pulse: [0.35, 1, 650] },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 318, 240, 34],
    lines: [[57, 326, 12]], // ON EXCESSIVE
    cell: 12,
    ms: 1300,
  },
  {
    // Digital Idiocracy 7/7
    bg: "frame19_bg.png",
    text: "frame19_text.png",
    glitch: 1400,
    cut: true,
    layers: [
      { img: "frame19_glow.png", pulse: [0.35, 1, 900] },
    ],
    pop: [[14, 12, 228, 35]],
    box: [8, 318, 240, 34],
    lines: [[57, 326, 12]], // THEY BELIEVE
    cell: 12,
    ms: 0,
  },
];
