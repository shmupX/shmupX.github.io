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
    // 2028's own TAP OR CLICK START line, read from its UI atlas (lettering.js).
    startFrame: "titleStartText.gif",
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
  // Chapter 4: Daniel's Steam 2026 year in review, told as an arcade run.
  // Game names are words only: no box art, no logos and none of Steam's own
  // screens. Shares are the playtime percentages Steam gave for each month.
  {
    scene: "steamLadder",
    ms: 13500,
    bg: "night",
    kicker: "CHAPTER 4 · STEAM",
    title: "ARCADE LADDER",
    ladder: [
      ["MAY", "#ff4fd8", [["DEMONIZER (DEMO)", "93%"], ["SUBNAUTICA", "6%"], ["STREET FIGHTER V", "<1%"]]],
      ["JUN", "#ff7a4f", [["CRIMSONLAND", "66%"], ["VENGEFUL GUARDIAN: MOONRIDER", "13%"], ["HUNTDOWN", "8%"]]],
      ["JUL", "#4fffd2", [["CASTLE CRASHERS", "43%"], ["CRIMSONLAND", "22%"], ["STREET FIGHTER V", "15%"]]],
      ["SEP", "#ffe14d", [["STREET FIGHTER V", "37%"], ["HUNTDOWN", "13%"], ["SAMURAI SHODOWN NEOGEO COLL.", "9%"]]],
      ["OCT", "#7c8cff", [["STREET FIGHTER V", "57%"], ["SF 30TH ANNIVERSARY COLL.", "23%"], ["ULTRA STREET FIGHTER IV", "10%"]]],
      ["NOV", "#ff3355", [["ULTRA STREET FIGHTER IV", "57%"], ["SF 30TH ANNIVERSARY COLL.", "22%"], ["SHOOTY SKIES", "18%"]]],
    ],
  },
  {
    scene: "steamSelect",
    ms: 10500,
    bg: "violet",
    kicker: "YOUR TOP 4 ON STEAM",
    title: "PLAYER SELECT",
    roster: [
      { name: "ULTRA STREET FIGHTER IV", share: "39%", stats: "29 SESSIONS · 7-DAY STREAK", line: "FIRST PLAYED IN OCTOBER. INSTANTLY HOOKED." },
      { name: "SF 30TH ANNIVERSARY COLLECTION", share: "16%", stats: "20 SESSIONS · 3-DAY STREAK", line: "NEW IN 2026. STARTED IN OCTOBER." },
      { name: "STREET FIGHTER V", share: "12%", stats: "108 SESSIONS · 6-DAY STREAK", line: "BACK SINCE FEBRUARY. 38% OF IT IN SEPTEMBER." },
      { name: "SHOOTY SKIES", share: "12%", stats: "3 SESSIONS · 2-DAY STREAK", line: "THREE SITTINGS. TWELVE PERCENT OF THE YEAR." },
    ],
  },
  {
    scene: "steamCombo",
    ms: 9000,
    bg: "blush",
    kicker: "LONGEST DAILY STREAK",
    title: "8-DAY COMBO",
    combo: {
      hits: 8,
      from: "FRI NOV 13",
      to: "SAT NOV 21",
      median: 6,
      games: ["ULTRA SF IV", "SF 30TH", "STREET FIGHTER V", "CRIMSONLAND", "SHOOTY SKIES", "KUSAN (DEMO)"],
    },
  },
  {
    scene: "steamVersus",
    ms: 10000,
    bg: "dusk",
    versus: {
      p1: "DIGI DANIEL",
      p2: "AVG STEAM PLAYER",
      tape: [
        ["LONGEST STREAK", "8 DAYS", "6 DAYS"],
        ["TIME IN 2026 RELEASES", "40%", "10%"],
      ],
      style: "FIGHTING · 2D FIGHTER · SHOOT 'EM UP · TOP-DOWN SHOOTER",
    },
  },
  {
    scene: "steamBonus",
    ms: 10000,
    bg: "sky",
    kicker: "STAGE CLEAR",
    title: "BONUS TALLY",
    tally: [
      ["WITH A CONTROLLER", "31%", "16 GAMES · 137 SESSIONS"],
      ["DEMOS TRIED", "22", "63 SESSIONS · DEMONIZER GOT 59% OF DEMO TIME"],
      ["ACHIEVEMENTS", "6", "UNLOCKED THIS YEAR"],
      ["BADGES", "4", "EARNED"],
      ["NEW FRIENDS", "2", "ADDED"],
      ["SETUP", "3 OS", "MOST HOURS ON WINDOWS · MOST GAMES ON LINUX · A BIT OF MACOS"],
    ],
  },
  // Chapter 5: Daniel's Discord 2026 recap, told as an online lobby. His own
  // numbers, from his recap screens. Friends are their display names only
  // (no profile pictures), and the game picks on the world card are
  // Discord-wide, not his. No logos, box art or Discord's own artwork.
  {
    scene: "discordVoice",
    ms: 9500,
    bg: "teal",
    kicker: "CHAPTER 5 · DISCORD",
    title: "VOICE CHAT",
    voice: { minutes: 161, label: "VOICE MINUTES", long: "2 HR 41 MIN ON THE MIC" },
    caption: "Discord asked how much of that he was muted for. The historian is not telling.",
  },
  {
    scene: "discordChat",
    ms: 10000,
    bg: "teal",
    kicker: "TEXT CHAT",
    title: "FIREBALL MODE",
    chat: {
      sent: 40,
      ghosted: "GHOSTED: NOT COUNTED",
      emoji: 11,
      faves: [
        ["❤️", "HEART"],
        ["😅", "SWEAT SMILE"],
        ["🤘", "ROCK ON"],
        ["SOON™", "CUSTOM EMOJI"],
      ],
    },
  },
  {
    scene: "discordStage",
    ms: 11000,
    bg: "teal",
    kicker: "FAVORITE SERVERS",
    title: "STAGE SELECT",
    servers: [
      { name: "GOOGLE DEVELOPER COMMUNITY", note: "DEVFEST 2026 · VIRTUAL", voice: 116, msgs: 0, tone: "#ffc83d" },
      { name: "TIKTOK SHOP FOR CREATORS…", note: "STAGE 2", tone: "#ff4f7a" },
      { name: "GAMEHUB FOR MAC", note: "STAGE 3", tone: "#4fb3ff" },
    ],
    days: { value: 11, line: "DAYS IN HIS TOP SERVER", rank: "TOP 38% OF SERVER VISITORS" },
  },
  {
    scene: "discordWorld",
    ms: 10500,
    bg: "night",
    kicker: "DISCORD-WIDE · NOT HIS",
    title: "WORLD RANKINGS",
    world: [
      ["MOST POPULAR", "ROBLOX"],
      ["BREAKOUT HIT", "MECCHA CHAMELEON"],
      ["BIGGEST INDIE", "MECCHA CHAMELEON"],
      ["MOST WATCHED", "LEAGUE OF LEGENDS"],
      ["NEVER SKIPPED A GAME DAY", "120,000 PLAYERS"],
    ],
    verdict: ["DISCORD: \"YOU WEREN'T KEEPING SCORE\"", "CHAPTER 4: 8-DAY COMBO"],
  },
  {
    scene: "discordSquad",
    ms: 10500,
    bg: "violet",
    kicker: "YOUR DISCORD SQUAD",
    title: "TAG TEAM",
    squad: [
      ["KYLE | LP HQ", "#ff7a2f"],
      ["LIFEPRENEUR", "#ffc83d"],
      ["KENNY B 2.0", "#4fffd2"],
    ],
    sidekick: { name: "KYLE | LP HQ", msgs: 0, voice: 370, line: "Zero messages. 370 voice minutes. Peak friendship." },
  },
  {
    scene: "discordUnlocks",
    ms: 11000,
    bg: "teal",
    kicker: "BONUS STAGE",
    title: "NEW GEAR",
    unlocks: [
      ["CONFUSED", "FACE", "HOPPED IN VOICE"],
      ["HEADBAND", "HEAD", "HIT UP HIS TOP SERVER"],
      ["COWPOKE", "OUTFIT", "POPPED OFF A MESSAGE"],
      ["PLATFORMS", "SHOES", "DROPPED AN EMOJI"],
      ["TAKE OUT BAG", "HAND", "PLAYED AT LEAST ONE GAME"],
    ],
    earned: "EARNED 7/15 · 6/14",
  },
  // Chapter 6: Daniel's Lime "Ride Replay 2026", told as a scooter run. His
  // own numbers, from his Ride Replay screens. Lime's route maps stay off the
  // card (they show where he rides): the area is the word PHOENIX and a
  // desert skyline. The car-trips figure is Lime-wide, not his, and says so.
  // No Lime logo, stamps or artwork: everything here is drawn fresh.
  {
    scene: "limePostcard",
    ms: 9000,
    bg: "lime",
    kicker: "CHAPTER 6 · LIME",
    title: "GREETINGS FROM THE BIKE LANE",
    caption: "A commute became a sightseeing tour. A detour became a discovery. Traffic lost every round.",
  },
  {
    scene: "limeFirst",
    ms: 8500,
    bg: "lime",
    kicker: "FIRST RIDE OF 2026",
    title: "ROUND 1",
    first: { month: "JANUARY", day: 17, place: "PHOENIX" },
  },
  {
    scene: "limeArea",
    ms: 9500,
    bg: "dusk",
    kicker: "MOST TRAVELED AREA",
    title: "HOME TURF",
    area: "PHOENIX",
    caption: "Lime drew the route. The historian left the map at home and kept the whole city.",
  },
  {
    scene: "limeTrips",
    ms: 9500,
    bg: "lime",
    kicker: "TOTAL TRIPS IN 2026",
    title: "PASSPORT STAMPS",
    trips: { total: 8, stamp: "BIKE LANE ARRIVALS", line: "RIDES IN 2026" },
  },
  {
    scene: "limeLongest",
    ms: 10000,
    bg: "sky",
    kicker: "LONGEST RIDE OF 2026",
    title: "DISTANCE RUN",
    longest: { miles: 5.3, line: "LONGEST RIDE OF 2026" },
  },
  {
    scene: "limeBattery",
    ms: 11500,
    bg: "night",
    kicker: "LIME-WIDE · NOT JUST HIS",
    title: "FULL CHARGE",
    battery: {
      total: 83650087,
      label: "CAR TRIPS LIME RIDERS REPLACED",
      share: "HIS PART: 8 RIDES",
    },
    replay: {
      head: "RIDE REPLAY 2026 · MY YEAR OF LIMING PLACES",
      stats: [
        ["RIDES", "8"],
        ["FIRST", "JAN 17 · PHOENIX"],
        ["LONGEST", "5.3 MILES"],
      ],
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
  // Chapter 7: the shmupX trailer kit's output, teed up as the next thing
  // he'll remember seeing: the C2 Short on a movie theater screen. The same
  // kit's games and music videos turn up all over the earlier cards too (a
  // bus with the launch date, arcade cabinets, two-frame flashes; scene.js).
  {
    scene: "nowShowing",
    ms: 16000,
    bg: "night",
    kicker: "CHAPTER 7 · SHMUPX TRAILER KIT",
    title: "NOW SHOWING",
    theater: {
      genres: "GAME DEMO · TRAILER · MUSIC VIDEO",
      quote: "I'll always remember exactly where I was when I first saw this.",
      credit: "C2 · TEAM SLEEP · CUT IN MV CREATOR",
    },
  },
  {
    scene: "outro",
    ms: 0,
    bg: "sky",
    bubble: ["YOU SURVIVED", "32 BITS"],
    sub: "Same time next era. Remember where you were.",
    end: true,
  },
];
