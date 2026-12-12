// The Stadia cue (static/stadia-cue.js): on Android the launcher holds a game
// ready and starts it when a Stadia controller shows up; desktop never waits.

import { assertEquals } from "@std/assert";
import {
  cueName,
  DEFAULT_CUE,
  hasStadia,
  platformKind,
  readCue,
  safeCueUrl,
  waitsForStadia,
} from "../static/stadia-cue.js";

const ORIGIN = "https://foodbaby.codemonkey.games";

const UA = {
  desktopChrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  macChrome:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
  androidWebView:
    "Mozilla/5.0 (Linux; Android 16; Pixel 9 Build/BP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36",
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
};

Deno.test("platformKind tells desktop Chrome, Chrome on Android and the Android app apart", () => {
  assertEquals(platformKind({ userAgent: UA.desktopChrome }, {}), "desktop");
  assertEquals(platformKind({ userAgent: UA.macChrome, maxTouchPoints: 0 }, {}), "desktop");
  assertEquals(platformKind({ userAgent: UA.androidChrome }, {}), "android-chrome");
  // Chrome's reduced UA still says Android; so does the client hint.
  assertEquals(
    platformKind({ userAgent: "", userAgentData: { platform: "Android" } }, {}),
    "android-chrome",
  );
  assertEquals(platformKind({ userAgent: UA.androidWebView }, {}), "android-app");
  assertEquals(platformKind({ userAgent: UA.androidChrome }, { cordova: {} }), "android-app");
  assertEquals(platformKind({ userAgent: UA.iphone }, {}), "ios");
  // An iPad asking for the desktop site says Macintosh, but it has touch.
  assertEquals(platformKind({ userAgent: UA.macChrome, maxTouchPoints: 5 }, {}), "ios");
  assertEquals(waitsForStadia("android-chrome"), true);
  assertEquals(waitsForStadia("android-app"), true);
  assertEquals(waitsForStadia("desktop"), false);
  assertEquals(waitsForStadia("ios"), false);
});

Deno.test("readCue: Android holds the passed game, or the base editor when none is passed; desktop holds nothing", () => {
  const game = "/games/2028-ai?level=foodbaby";
  const search = "?cue=" + encodeURIComponent(game);
  assertEquals(readCue(search, "android-chrome", ORIGIN), { url: game, explicit: true });
  assertEquals(readCue(search, "android-app", ORIGIN), { url: game, explicit: true });
  assertEquals(readCue("", "android-chrome", ORIGIN), { url: DEFAULT_CUE, explicit: false });
  assertEquals(readCue("?debug=1", "android-app", ORIGIN), { url: DEFAULT_CUE, explicit: false });
  assertEquals(readCue(search, "desktop", ORIGIN), null);
  assertEquals(readCue("", "desktop", ORIGIN), null);
  assertEquals(readCue(search, "ios", ORIGIN), null);
  // A cue that is not safe is no cue at all, not the default.
  assertEquals(readCue("?cue=https%3A%2F%2Fevil.example%2F", "android-chrome", ORIGIN), null);
});

Deno.test("safeCueUrl takes this origin's paths and cmg's arcade player, nothing else", () => {
  assertEquals(safeCueUrl("/spriteX/", ORIGIN), "/spriteX/");
  assertEquals(safeCueUrl("/editor/?new=foodbaby", ORIGIN), "/editor/?new=foodbaby");
  const arcade =
    "https://cmg.easierbycode.deno.net/arcade/play.html?rom=sfex2&bios=coh3002c%2Cqsound_hle";
  assertEquals(safeCueUrl(arcade, ORIGIN), arcade);
  for (
    const bad of [
      "//evil.example/",
      "/\\evil.example/",
      "https://evil.example/",
      "http://cmg.easierbycode.deno.net/arcade/play.html",
      "javascript:alert(1)",
      "",
      null,
    ]
  ) {
    assertEquals(safeCueUrl(bad, ORIGIN), null, String(bad));
  }
});

Deno.test("cueName names the subdomain, else what the URL opens", () => {
  assertEquals(cueName("/games/2028-ai?level=foodbaby", "foodbaby.codemonkey.games"), "foodbaby");
  assertEquals(cueName("/spriteX/", "spritex.codemonkey.games"), "spritex");
  assertEquals(cueName("/games/2028-ai?level=cmg", "codemonkey.games"), "cmg");
  assertEquals(cueName("/spriteX/", "codemonkey.games"), "spriteX");
  assertEquals(cueName("/editor/?game=2028-ai&play=elfin", "codemonkey.games"), "elfin");
  assertEquals(cueName("/editor/?new=yourmamashouse", "codemonkey.games"), "yourmamashouse");
  assertEquals(cueName(DEFAULT_CUE, "codemonkey.games"), "Editor");
});

Deno.test("hasStadia finds a Stadia by the id each browser gives it, wired or Bluetooth", () => {
  const pad = (id: string, connected = true) => ({ id, connected });
  // Desktop Chrome, wired.
  assertEquals(
    hasStadia([pad("Stadia Controller rev. A (STANDARD GAMEPAD Vendor: 18d1 Product: 9400)")]),
    true,
  );
  // Chrome on Android / the app's WebView: the device name alone.
  assertEquals(hasStadia([null, pad("Stadia Controller rev. A")]), true);
  // Bluetooth mode names itself Stadia plus a serial.
  assertEquals(hasStadia([pad("Stadia7K2D-3c1f")]), true);
  // Firefox.
  assertEquals(hasStadia([pad("18d1-9400-Stadia Controller rev. A")]), true);
  // Not a Stadia, or gone.
  assertEquals(hasStadia([pad("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)")]), false);
  assertEquals(hasStadia([pad("Stadia Controller rev. A", false)]), false);
  assertEquals(hasStadia([]), false);
  assertEquals(hasStadia(null), false);
});
