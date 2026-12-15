// The story: one entry per card. App.svelte draws the words, scene.js draws
// what happens behind them (the card's `scene` names a routine there).
// `ms` is how long the card holds before it moves on by itself; 0 waits for a tap.

export const STORY = [
  {
    scene: "intro",
    ms: 6500,
    bg: "sky",
    bubble: ["DIGI DANIEL'S", "32-BIT RECAP"],
    sub: "A gaming history lesson. With fists.",
    burst: "TAP ANYWHERE",
  },
  {
    scene: "consoleWars",
    ms: 8000,
    bg: "dusk",
    kicker: "CHAPTER 1 · 1994",
    title: "THE 32-BIT WARS",
    caption: "Two boxes. 64 bits between them. Nobody agreed on anything, so the historian settled it.",
  },
  {
    scene: "topMoves",
    ms: 8500,
    bg: "mint",
    bubble: ["YOUR TOP", "MOVES"],
    list: [
      ["JAB", "4,096"],
      ["UPPERCUT", "2,048"],
      ["FRONT KICK", "1,024"],
      ["BLOCK", "512"],
      ["GETTING HIT", "A LOT"],
    ],
  },
  {
    scene: "polygons",
    ms: 8000,
    bg: "violet",
    kicker: "CHAPTER 2 · 1996",
    title: "POLYGONS ATTACK",
    caption: "Everything turned into triangles. Most of them were blocked. Not all of them.",
  },
  {
    scene: "eras",
    ms: 9000,
    bg: "sky",
    bubble: ["YOUR ERAS"],
    tag: "CHAPTER 3 · YOUTUBE",
    year: "2026",
    eras: [
      ["JAN", "RETRO GAMING ARCADE ERA", "teal"],
      ["MAR", "INDIE GAME DEV DEEP DIVE", "violet"],
      ["JUL", "THE UFO DISCLOSURE SUMMER", "gold"],
      ["SEP", "SPEEDRUN EXPLORATION PHASE", "red"],
    ],
  },
  // One card per era that YouTube opened up, with the kinds of video it
  // listed under it. Thumbnails stay off: each video is a little CRT with
  // YouTube's own words for it underneath.
  {
    scene: "eraVideos",
    theme: "arcade",
    ms: 8500,
    bg: "mint",
    era: ["JAN", "RETRO GAMING ARCADE ERA", "teal"],
    line: "Back to the source: one cabinet, one board, one quarter at a time.",
    videos: ["Arcade cabinet restoration", "Street Fighter history"],
  },
  {
    scene: "eraVideos",
    theme: "framedata",
    ms: 8500,
    bg: "lilac",
    era: ["MAR", "INDIE GAME DEV DEEP DIVE", "violet"],
    line: "Then he stopped watching fighters and started building them. Frame by frame.",
    videos: ["Game engine tutorials", "Fighting game mechanics"],
  },
  {
    scene: "ufo",
    ms: 8500,
    bg: "night",
    era: ["JUL", "THE UFO DISCLOSURE SUMMER", "gold"],
    line: "The truth was out there. So was Digi Daniel.",
    dossier: [
      ["SUBJECT", "DIGI DANIEL"],
      ["SEASON", "SUMMER 2026"],
      ["LAST SEEN", "UNDER A BEAM"],
      ["VIDEOS", "REDACTED"],
    ],
  },
  {
    scene: "eraVideos",
    theme: "speedrun",
    ms: 8500,
    bg: "blush",
    era: ["SEP", "SPEEDRUN EXPLORATION PHASE", "red"],
    line: "Every second counts. Some of them can be skipped.",
    videos: ["Mario glitch hunting", "3D platformer speedruns"],
  },
  {
    scene: "topFan",
    ms: 9000,
    bg: "sky",
    kicker: "BONUS STAGE",
    fan: {
      headline: "TOP 0.1% OF VIEWERS",
      channel: "SYNTAX",
      rank: "#59",
      watched: 225,
    },
  },
  {
    scene: "loading",
    ms: 9000,
    bg: "night",
    kicker: "FINAL BOSS",
    title: "NOW LOADING",
    score: "LOAD TIMES 1 · HISTORIAN 0",
  },
  {
    scene: "outro",
    ms: 0,
    bg: "sky",
    bubble: ["YOU SURVIVED", "32 BITS"],
    sub: "Same time next era.",
    end: true,
  },
];
