# tools/build-level

Export a single Firebase level as a standalone **Cordova** (Android APK / iOS
project) or **Electron** (Linux AppImage / Windows .exe / macOS .dmg) app —
built entirely from cmg's own in-repo game. There is **no external 2019-es7
checkout** and **no `CMG_ES7_REPO`** env var. This is what the level editor's
"Export to APK" button (`static/editor/index.html` → `routes/api/build-apk.ts`)
drives.

## Run

```
node tools/build-level <levelName> <android|ios|linux|windows|mac|desktop|all> [flags]
```

`desktop` resolves to the desktop app this host builds natively: `windows` on
Windows, `mac` on macOS, `linux` everywhere else. `all` stays what it always was
— linux, android, ios. `deno task build:windows <levelName>` / `build:linux` /
`build:mac` are wrappers around this.

Flags: `--stage-only` (stage `www/` and stop — no native compile),
`--project-only` (android / ios: stage the Cordova project — platform added,
plugins in, `cordova prepare` run — and stop before compiling it; the artifact
is the project directory, which is what `.github/workflows/ios-publish.yml`
archives and signs on a GitHub Mac), `--build-number <n>` (config.xml's
`ios-CFBundleVersion`, and `android-versionCode` when `n` is a plain integer —
what App Store Connect tells two uploads of one version apart by),
`--out <dir>`, `--package-id <id>`, `--title <label>` (what the phone's launcher
calls the app, over the record's title; with `--package-id` it makes a second
app of one level, like `2028-PS2` from `foo`, that installs beside the first —
the level, its leaderboard and the slug stay the level's), `--skip-bgm`,
`--win-target <portable|nsis|zip|dir>` (default `portable` — one self-contained
`.exe`, the closest thing to the AppImage), `--win-arch <x64|arm64|ia32>`
(default `x64`, _not_ the host arch), `--linux-arch <x64|arm64|armv7l>`
(default: this host's when building **on** Linux, `x64` when cross-building,
where the host arch says nothing about where the AppImage will run),
`--mac-target <dmg|zip|dir>` (default `dmg`), `--mac-arch <x64|arm64|universal>`
(default this host's, since a Mac build only happens on a Mac),
`--level-file <path>` (read the level from a local JSON file instead of
Firebase; kyle, when the cloud has no record, is read from
`static/games/kyle/game.json`, the same file the site plays), `--no-god` /
`--god` (bake god mode off / on whatever the record's `godMode` says; a build
players get says `--no-god`, since a god run never reaches the leaderboard),
`--update-channel <url>` (the self-update below), `--apk-feed <url>` (Android:
the APK update below).

### The self-update (`--update-channel`)

An app built with
`--update-channel https://codemonkey.games/app-updates/2028-ai/manifest.json`
stays an installed game: every launch plays the files on the device and needs no
network. In the background, once the game has been up a few seconds (at most
every hour, never offline or under data saving), `www/app-updater.js`
(`lib/app-updater-client.js`) reads that one small manifest, compares each
file's SHA-256 with what the app has (`www/app-update.json`, written at build
time by `lib/app-update.js`), and when files differ shows the update screen:
what changed (the commits since this build, which the channel carries), the
size, and an Install button. Install downloads them with a live progress bar,
checks each one, keeps them in IndexedDB and restarts the game onto them; Later
hides the screen and downloads them quietly (over 5 MB, not on cellular) for the
**next** launch, and the screen waits 12 hours before asking about that build
again. If that launch does not bring the game up (a script that fails to load,
or no running scene within 30 seconds, or two launches that never get there),
the app goes back to the files it shipped with and never fetches that update
again.

What moves: `game.bundle.js`, `lib/phaser.min.js`, the shared plugins
(`phaser-global.js`, `extract-mode.js`, `gamepad-compatibility-plugin.js`,
`firebase-config.js`) and `assets/` — the base game a push to main changes. What
does not: the level the app was built from (`foo.json`), its own music
(`assets/custom-bgm/`), and everything native (the Cordova shell, plugins,
`config.xml`, `phaser-game.html` itself), which still take a new APK.

The update screen is Svelte 5 (`svelte-src/app-update`), built to
`lib/app-update-screen.js` by `deno task app-update:screen` and committed. It
ships in the app and rides the channel too, so a change to it reaches apps that
already have it.

### The APK update (`--apk-feed`)

Some changes need a new APK. An Android app built with `--apk-feed <url>` (and a
rising `--build-number`, which becomes its versionCode) also reads the small
JSON at `<url>`, which `apk-feed.js` writes beside the APK
(`.github/workflows/level-release.yml` puts `<name>.apk.json` on the
`<name>-builds` release). A higher versionCode there shows the same screen;
Install downloads the APK with live progress, checks its size, SHA-256, package
and versionCode, and hands it to Android's installer through
`scaffold/plugins/cordova-plugin-app-update` ("Install unknown apps" is asked
for once, then Android shows its own update prompt and restarts the app).

Android installs an update only over an app signed with the same key. When the
feed or the download names a different signing certificate, the screen says a
fresh install is needed (uninstalling clears what the app saved on the phone)
and links the release page instead of downloading. So in-place updates need
every APK signed with one project key; see level-release.yml.

The manifest is written by `deno task app-update:channel`
(`scripts/app-update/build-channel.ts`) on every deploy, as part of
`deno task
build`; main.ts serves it and the files it lists with CORS, since the
app's page is `https://localhost`. `tests/app_update_channel_test.ts` pins a
fresh build and the channel to the same bytes, so a newly installed app
downloads nothing.

Every export also bundles the leaderboard's Firebase SDK (`www/lib/firebase/`,
downloaded at build time, gstatic as the fallback), and paints a first screen
(`#boot-splash`, the game's name) with the page, before any script runs.

Output goes to `build/<slug>/` (git-ignored): `www/` (staged app), `cordova/` or
`electron/` (native project), and `dist/` (the artifact).

## How it works

1. **Fetch** the level record from the evil-invaders RTDB
   (`lib/fetch-level.js`): `shmupX/levels/<name>`, else the key
   `shmupX/levelAliases/<name lowercased>` names, so `2019` builds `2019-PS2`.
   Never the root `levels/` — that is cmg's catalog in the database the two apps
   share (`lib/rtdb-root.js`).
2. **Stage `www/`** (`lib/stage.js`) from `static/games/2028-ai/`:
   - the whole `assets/` tree + `lib/phaser.min.js`,
   - `game.bundle.js` — cmg's own game bundle, **patched for offline hosting**:
     asset base → document-relative, level URL → local `foo.json`,
   - `foo.json` — the full level record (kept intact so its `atlasImageDataURL`
     can be merged over the base atlas **at runtime** by the level-loader
     ScenePlugin; there is no offline atlas-baking step),
   - `phaser-game.html` — an offline port of `routes/games/2028-ai.tsx`
     (`lib/shell-template.js`).
3. **Download** custom BGM into `www/assets/custom-bgm/`
   (`lib/download-bgm.js`).
4. **Rebrand** `config.xml` / electron `package.json` / `manifest.json` with the
   level name + `com.easierbycode.<slug>` (`lib/rebrand.js`).
5. **Compile** via `cordova` / `electron-builder` (`lib/run-cordova.js`,
   `lib/run-electron.js`), sourcing project scaffolding from `scaffold/`.

Because the exported app reuses the same `game.bundle.js`, assets, and
level-loader plugin as the hosted game, any level that plays in cmg's 2028-ai
game renders identically in the exported build.

## Requirements

- **Node** on PATH (the route spawns `node`).
- **Android:** cordova + Android SDK + Gradle + JDK, `ANDROID_SDK_ROOT`.
- **Linux:** `electron-builder` toolchain (installed on demand into the build).
  On a **Windows host** it also needs **WSL with `squashfs-tools`**: the
  AppImage is assembled by `mksquashfs`, and every copy electron-builder ships
  is a Linux binary Windows cannot execute, so `lib/appimage-bridge.js` points
  it at `bin/mksquashfs.cmd`, which forwards the call into WSL. No distro, no
  AppImage — the build refuses up front and says why.
- **Windows:** the same electron-builder toolchain, plus `wine` on `PATH` when
  building from Linux/macOS — electron-builder rcedits the packaged `.exe`
  (icon + version resources) through it for every target, `zip` included.
- **macOS:** the same electron-builder toolchain, on a **macOS host** — the
  `.dmg` is built with `hdiutil` and what goes in it is signed with `codesign`
  (a Developer ID from the keychain if there is one, ad-hoc otherwise).
- Runs from a **source checkout** (`deno task dev`) or from the packaged desktop
  app (`deno task build:windows` / `build:linux` / `build:mac`) — a
  `deno compile` VFS can't be a `node` working directory, so there
  `routes/api/build-apk.ts` copies the embedded tool + game onto real disk first
  and runs the build from that copy.

## `scaffold/`

Cordova/Electron project files vendored from 2019-es7 (config.xml, electron
main/preload/afterPack, hooks, res, icons, plugins, manifest.json). These are
data inputs to the native build, not game code. Excluded from deno fmt/lint via
`deno.json`.
