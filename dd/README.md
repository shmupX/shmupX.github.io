# DD

DD is codemonkey.games, the launcher and shmupX in one Electrobun desktop app
(macOS, Windows, Linux), with a small WebAssembly core shared by the Bun
process and every view. Screens are Svelte 5 only.

The plan, stages and risks: [DD plan](https://claude.ai/artifact/LDnRnWhwsJLCEAC6sN7oto).

## What's here (M1)

| Part | File | What it does |
| --- | --- | --- |
| Bun main process | `src/bun/index.ts` | Opens the DD window, loads the core, answers the view's RPC, opens codemonkey.games pages (only that site and its subdomains) in their own windows |
| Bridge | `src/bridge/index.ts` | The only view file that imports `electrobun/view`; exposes the RPC as `window.dd` |
| Svelte 5 app | `src/mainview/` | Home (tools, games, the eShop shelf read from `../static/games.manifest.json`), Core, Porch Patrol |
| WASM core | `core/src/lib.rs` → `src/shared/dd-core.wasm` (2.2 KB) | `dd_motion_grid` (what moved in a camera frame), `dd_onsets` + `dd_tempo` (drum hits and BPM) |
| Core loader | `src/shared/core.ts` | One loader for Bun and the views |
| Tests | `test/core.test.ts` | `bun test`: motion grid, hits and tempo at 90 to 174 BPM, silence, memory growth |

Porch Patrol is the camera-feed shmup prototype: movement in your webcam (or
the built-in demo feed) spawns invaders, and a security-camera style clock is
the score clock. Frames stay in the view's memory; nothing is recorded, saved
or sent.

## M2 so far

- **Play offline:** the eShop web games (Sh'M↑ Party, 2019, EVIL INVADERS '95,
  EVIL INVADERS, RONAGUN) install from their zips into DD's data folder and
  play from a server on 127.0.0.1 only (`src/bun/games.ts`). Zip paths can't
  climb out of the game's folder, and only codemonkey.games, easierbycode.com
  and github.com downloads are accepted.
- **Favorites:** star any card; stars live in DD's `settings.json`
  (`src/bun/settings.ts`), or localStorage when the view runs in a browser.
- **Gamepads:** d-pad or left stick moves between buttons, A presses, B jumps
  back to the top (`src/mainview/lib/gamepad.svelte.ts`).

## Test builds

Every change to `dd/` runs the **DD test build** workflow
(`.github/workflows/dd-build.yml`) on macOS (Apple Silicon) and Windows. It
opens the built app (`scripts/smoke.ts`), checks the window's view reaches the
core and that an eShop game installs and serves offline, and keeps the
installers on the run's page for 14 days (Artifacts). Nothing is released.

- **Mac:** open the DMG, drag DD-canary to Applications. It isn't signed yet:
  right-click → Open the first time, or run
  `xattr -dr com.apple.quarantine /Applications/DD-canary.app`.
- **Windows:** unzip, run `DD-Setup-canary.exe`; at SmartScreen pick
  More info → Run anyway.

## Running it

Electrobun 2.x ships its toolchain through Hutch, so the first `dev` downloads
Hutch, Bun and the Electrobun devkit into `~/.hutch` and `.hutch/devkit`.

```sh
cd dd
bun install
bun run dev        # Vite builds the view, then Electrobun opens DD
bun test           # core tests
bunx vite dev      # the view alone in a browser (no Bun side)
```

Rebuilding the core needs Rust with the `wasm32-unknown-unknown` target:

```sh
rustup target add wasm32-unknown-unknown
bun run core       # builds core/ and copies dd-core.wasm into src/shared
```

`bun run build:canary` and `bun run build:stable` make installers. Signing and
notarization are off in `electrobun.config.ts` until the Developer ID
certificate is on the build Mac.

## Rules DD keeps

- Svelte 5 for every screen.
- No second copy of shmupX data in git: DD reads `../static` and the RTDB in
  place. Builds copy files into the app bundle only.
- Electrobun is pinned to 2.0.8.
