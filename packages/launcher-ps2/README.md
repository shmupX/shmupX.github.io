# @shmupx/launcher-ps2

The codemonkey.games launcher as a **PlayStation 2 skin**, run by
[AthenaEnv](https://github.com/DanielSant0s/AthenaEnv) (its rolling `latest`
release). The same dashboard as the browser's — the orb, the four rows, the XBOX
/ XBOX 360 / NINTENDO themes and the house colours — drawn for a TV and a
DualShock.

```sh
deno task build:ps2:launcher                       # build/ps2-launcher/CMG/
deno task build:ps2:launcher --zip                 # …and CMG.zip
deno task build:ps2:launcher --iso                 # …and CMG.iso, a PS2 disc
deno task build:ps2:launcher --freedvdboot 2.10    # …and CMG-freedvdboot.iso
deno task build:ps2:launcher --game squad          # with a game built in
```

## Running it

| Way in      | What to do                                                                                                |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| USB stick   | copy `CMG/` to the root of a FAT32 stick, start `mass:/CMG/athena.elf` from uLaunchELF                    |
| Memory card | copy `CMG/` to `mc0:/CMG` with uLaunchELF and start `athena.elf` from there                               |
| Disc        | burn `CMG.iso` (a console that boots homebrew discs, or PCSX2)                                            |
| FreeDVDBoot | burn `CMG-freedvdboot.iso` as a DVD at the slowest speed; the disc's uLaunchELF starts `cdfs:/ATHENA.ELF` |

## What each row is on a PS2

| Browser row | PS2 skin                                                                                                                                                                                             |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Games       | every AthenaEnv build found in `games/` beside the launcher and in `CMG/games/` on USB and memory card 1 — a `deno task build:ps2` folder dropped there shows up after SELECT (rescan). ✕ starts it. |
| eShop       | `catalog.json`, built from `static/games.manifest.json`: each title marked **PLAY** when its build is on the console, otherwise PS2 / WEB / ARCADE with where it plays                               |
| Settings    | theme, glow hue (XBOX), scanlines — saved to `cmg-settings.json` beside the launcher, or `mc0:/CMG/` when that is a disc                                                                             |
| System      | the Desktop row's PS2 meaning: homebrew ELFs found in `APPS/` and `BOOT/` (uLaunchELF, OPL…), rescan, exit to the PS2 browser                                                                        |

Pad: ↑↓ move, ✕ select, ○ / △ back, ←→ change a setting, L1/R1 page, L2/R2 next
screen, SELECT rescan.

A game folder can carry a `cmg.json`
(`{ "id", "title", "sub", "players",
"icon" }`); the build writes one for each
`--game`. Folder names are lower case `a-z 0-9 _` so they survive the disc's ISO
9660 names.

## Layout

- `skin/` — the console code, plain JavaScript for AthenaEnv's QuickJS, joined
  in file-name order into `main.js`: `00-theme.js` (the house palettes, OKLCH to
  RGB), `10-device.js` (devices, scanning, settings), `20-draw.js` (type and
  shapes), `30-launcher.js` (screens and input), `90-main.js` (the loop).
- `lib/build.ts` — stages the folder, zip and discs (AthenaEnv download, ISO
  9660 writer and FreeDVDBoot base all come from `@shmupx/shmup-harbor`).
- `lib/catalog.ts` — the eShop catalog and its icons; `lib/unzip.ts` — reads a
  `build:ps2:zip` archive for `--game`.
- `tests/` — the skin run under Deno against a fake AthenaEnv (devices, pad,
  drawing), and a build of the folder, zip and disc.

## Not tested on hardware

The skin has been run only against the fake AthenaEnv in `tests/`, not on a
console or in PCSX2: font sizes, the colour of the GS's alpha, how fast the
backdrop draws, and launching a game from a disc (AthenaEnv started from `cdfs:`
reads the disc's root `ATHENA.INI`, which is why that one turns sound on) want a
first run on the real thing.
