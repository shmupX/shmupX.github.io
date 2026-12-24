// The house ads: every known shmupX game and music video, for the city of the
// 32-bit recap to advertise. Each card shuffles one in (scene.js), and the
// world carries it four ways:
//   embedded    its video plays on a screen in the scene (bus, cabinet, flash)
//   playable    PLAY / WATCH opens it
//   sharable    SHARE hands its link to the share sheet
//   multiplayer 2P opens a game with online two-player on (?online=1, see
//               README-Technical "Online")
// Names, links and videos are the ones lib/project-links.ts and static/
// already publish. `video` is a same-origin MP4 (so Phaser can draw its frames
// on a canvas), and `tag` is the few letters a screen with no video shows.

export const SITE = "https://codemonkey.games";

// shmupX RC0, from the README's release plan: the maker and the 2028 demo
// release on January 7, 2027.
export const LAUNCH = "01.07.27";

// The featured presentation: the shmupX trailer kit's C2 Short (the MV
// Creator ARCADE stage to Team Sleep's C2), cut down to 540x960 for this page.
export const FEATURE = {
  id: "c2",
  kind: "mv",
  name: "C2",
  by: "TEAM SLEEP",
  url: "/c2/",
  video: "/digi-story/c2-short.mp4",
  poster: "/digi-story/c2-short-poster.jpg",
  tag: "C2",
};

export const ADS = [
  FEATURE,
  {
    id: "2028",
    kind: "game",
    name: "PSYOPS.AI (2028.AI)",
    url: "/games/2028-ai?level=foo",
    online: "/games/2028-ai?level=foo&online=1",
    video: "/commercial/commercial.mp4",
    tag: "2028",
  },
  {
    id: "95",
    kind: "game",
    name: "EVIL INVADERS '95",
    url: "/games/2028-ai?level=95-demo",
    online: "/games/2028-ai?level=95-demo&online=1",
    tag: "EI 95",
  },
  {
    id: "2019",
    kind: "game",
    name: "2019",
    url: "/games/2028-ai?level=2019-PS2",
    online: "/games/2028-ai?level=2019-PS2&online=1",
    tag: "2019",
  },
  {
    id: "squirrel-nuts",
    kind: "game",
    name: "SQUIRREL NUTS",
    url: "/nora/",
    video: "/nora/squirrel-nuts-short.mp4",
    tag: "NUTS",
  },
  {
    id: "squad",
    kind: "game",
    name: "SQUAD",
    url: "/games/squad/",
    tag: "SQUAD",
  },
  {
    id: "maker",
    kind: "game",
    name: "SH'M↑ MAKER",
    url: "/guide/",
    video: "/shmupx-guide.mp4",
    tag: "MAKER",
  },
  {
    id: "shout",
    kind: "mv",
    name: "SHOUT IT INTO EXISTENCE",
    url: "/shout/shout-into-existence.mp4",
    video: "/shout/shout-into-existence-short.mp4",
    tag: "SHOUT",
  },
  {
    id: "daltonius",
    kind: "mv",
    name: "DALTONIUS BOSS BATTLE",
    url: "/daltonius/",
    video: "/daltonius/daltonius-boss-short.mp4",
    tag: "BOSS",
  },
  {
    id: "midas",
    kind: "mv",
    name: "MIDAS",
    url: "/mv/?demo=midas",
    video: "/midas.mp4",
    tag: "MIDAS",
  },
  {
    id: "2002",
    kind: "mv",
    name: "2002 TOP 10 WORD CLOUD",
    url: "https://easierbycode.com/mv/2002-top10-word-cloud.mp4",
    tag: "2002",
  },
];

const BY_ID = new Map(ADS.map((a) => [a.id, a]));

/** The ad called `id`, or the featured one. */
export function adById(id) {
  return BY_ID.get(id) ?? FEATURE;
}

/** A random ad that isn't `last`: the next shuffle. */
export function shuffleAd(last) {
  const pool = ADS.filter((a) => a.id !== last);
  return pool[Math.floor(Math.random() * pool.length)];
}

/** Where an ad's link goes, absolute, for sharing. */
export function adHref(ad, path = ad.url) {
  return new URL(path, SITE).href;
}
