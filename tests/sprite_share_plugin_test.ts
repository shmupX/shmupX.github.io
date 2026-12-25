// Sprite Share (packages/shmup-harbor/tools/build-level/scaffold/plugins/
// cordova-plugin-sprite-share): sharing a picture to the Android app opens
// SpriteShareActivity, which loads
// file:///android_asset/www/sprite-share/sprite-picker.html.
//
// Every APK through RC0.121526 shipped without that folder. The plugin laid
// the picker down as <resource-file>s inside assets/www, and `cordova prepare`
// rebuilds assets/www from www + platform_www and deletes everything else,
// so the share stopped at "Failed to load the Sprite Share UI." These pin the
// fix: the picker goes in as <asset>s, every file the page loads is one of
// them, the activity loads the path they land on, and the build refuses an
// android project without them.

import { assert, assertEquals, assertThrows } from "@std/assert";
import { join } from "@std/path";
import { createRequire } from "node:module";

const PLUGIN =
  "packages/shmup-harbor/tools/build-level/scaffold/plugins/cordova-plugin-sprite-share";
const xml = Deno.readTextFileSync(join(PLUGIN, "plugin.xml"));
const android = xml.slice(
  xml.indexOf('<platform name="android">'),
  xml.indexOf('<platform name="ios">'),
);

function assetTargets(): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of android.matchAll(/<asset\s+src="([^"]+)"\s+target="([^"]+)"/g)) {
    out.set(m[2], m[1]);
  }
  return out;
}

Deno.test("no resource-file aims into assets/www, which prepare wipes", () => {
  assert(!/<resource-file[^>]*assets\/www/.test(android), android);
});

Deno.test("the picker page and every file it loads are <asset>s under sprite-share/", () => {
  const targets = assetTargets();
  const html = Deno.readTextFileSync(join(PLUGIN, "www", "sprite-picker.html"));
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assertEquals(refs.sort(), ["sprite-detect.js", "sprite-picker-app.js", "sprite-picker.css"]);
  for (const f of ["sprite-picker.html", ...refs]) {
    const src = targets.get("sprite-share/" + f);
    assertEquals(src, "www/" + f, "no <asset> lands sprite-share/" + f);
  }
});

Deno.test("the activity loads the page where the assets land", () => {
  const kt = Deno.readTextFileSync(
    join(PLUGIN, "src", "android", "SpriteShareActivity.kt"),
  );
  assert(kt.includes('PICKER_ASSET = "www/sprite-share/sprite-picker.html"'));
  assert(kt.includes('loadUrl("file:///android_asset/$PICKER_ASSET")'));
  // An install without the page says so instead of a bare "failed to load".
  assert(kt.includes("assets.open(PICKER_ASSET)"));
});

Deno.test("an android project without the picker does not build", () => {
  const require = createRequire(import.meta.url);
  const { assertSpriteShareUi } = require(
    "../packages/shmup-harbor/tools/build-level/lib/run-cordova.js",
  );
  const root = Deno.makeTempDirSync();
  try {
    // No Sprite Share in this build: nothing to check.
    assertSpriteShareUi(root);
    Deno.mkdirSync(join(root, "app/src/main/java/com/easierbycode/spriteshare"), {
      recursive: true,
    });
    assertThrows(() => assertSpriteShareUi(root), Error, "Failed to load the Sprite Share UI");
    const dir = join(root, "app/src/main/assets/www/sprite-share");
    Deno.mkdirSync(dir, { recursive: true });
    for (const f of ["sprite-picker.html", "sprite-picker.css", "sprite-picker-app.js"]) {
      Deno.writeTextFileSync(join(dir, f), "");
    }
    assertThrows(() => assertSpriteShareUi(root), Error, "sprite-detect.js");
    Deno.writeTextFileSync(join(dir, "sprite-detect.js"), "");
    assertSpriteShareUi(root);
  } finally {
    Deno.removeSync(root, { recursive: true });
  }
});
