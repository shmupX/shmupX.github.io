// The third-party software that ships in shmupX: the site at codemonkey.games,
// the games and tools on it, and the desktop, Android and iOS apps.
// `deno task license:build` turns this list into static/license/index.html
// (codemonkey.games/license, also /third-party-licenses and /opensource).
//
// Each copyright line is copied from the component's own LICENSE file at the
// version named (npm tarball, the file vendored in static/, or the upstream
// repository), not written from memory. A component with no copyright line in
// its licence says who it is `by` instead. When a version changes in
// deno.lock or a vendored file is replaced, change it here and rebuild.

export interface Component {
  name: string;
  version?: string;
  /** The copyright line exactly as the component's licence file gives it. */
  copyright?: string;
  /** Who it is by, when its licence file has no copyright line. */
  by?: string;
  /** Where it is in shmupX. */
  use: string;
  /** Where its source is. */
  source: string;
  /** A NOTICE file the licence asks to be passed on with it. */
  notice?: string;
}

export interface LicenseSection {
  id: string;
  title: string;
  /** File in scripts/license/texts/ holding the licence text. */
  text?: string;
  /** Where the licence text lives, for one we link instead of reproduce. */
  link?: string;
  note?: string;
  components: Component[];
}

export const SECTIONS: LicenseSection[] = [
  {
    id: "apache-2.0",
    title: "Apache License 2.0",
    text: "apache-2.0.txt",
    components: [
      {
        name: "Apache Cordova Android",
        version: "14.0.1",
        copyright: "Copyright 2015-2020 The Apache Software Foundation",
        use: "the Android app",
        source: "https://github.com/apache/cordova-android",
        notice:
          "Apache Cordova\nCopyright 2015-2020 The Apache Software Foundation\n\n" +
          "This product includes software developed at\nThe Apache Software Foundation (http://www.apache.org/).",
      },
      {
        name: "Apache Cordova iOS",
        version: "7.1.1",
        copyright: "Copyright 2012 The Apache Software Foundation",
        use: "the iOS app",
        source: "https://github.com/apache/cordova-ios",
        notice:
          "Apache Cordova\nCopyright 2012 The Apache Software Foundation\n\n" +
          "This product includes software developed at\nThe Apache Software Foundation (http://www.apache.org/).",
      },
      {
        name: "Firebase JavaScript SDK",
        version: "10.12.5",
        copyright: "Copyright 2017-2023 Google LLC",
        use: "cloud levels, saves and leaderboards (loaded from Google)",
        source: "https://github.com/firebase/firebase-js-sdk",
      },
      {
        name: "Just Another Hand",
        version: "1.000",
        copyright:
          "Copyright (c) 2010 by Brian J. Bonislawsky DBA Astigmatic (AOETI). All rights reserved.",
        use: "a font in the music player",
        source: "https://fonts.google.com/specimen/Just+Another+Hand",
      },
      {
        name: "Transformers.js",
        version: "4.3.2",
        by: "Hugging Face",
        use: "MV Creator's automatic subtitles (loaded on demand)",
        source: "https://github.com/huggingface/transformers.js",
      },
    ],
  },
  {
    id: "mit",
    title: "MIT License",
    text: "mit.txt",
    components: [
      {
        name: "AthenaEnv",
        copyright: "Copyright (c) 2025 Daniel Santos",
        use: "the PlayStation 2 builds (SQUAD's disc and USB folder)",
        source: "https://github.com/DanielSant0s/AthenaEnv",
      },
      {
        name: "base64-js",
        version: "1.5.1",
        copyright: "Copyright (c) 2014 Jameson Little",
        use: "online two-player (netplay)",
        source: "https://github.com/beatgammit/base64-js",
      },
      {
        name: "clsx",
        version: "2.1.1",
        copyright:
          "Copyright (c) Luke Edwards <luke.edwards05@gmail.com> (lukeed.com)",
        use: "part of the Svelte runtime",
        source: "https://github.com/lukeed/clsx",
      },
      {
        name: "Deno",
        copyright: "Copyright 2018-2026 the Deno authors",
        use: "the server and the desktop apps",
        source: "https://github.com/denoland/deno",
      },
      {
        name: "Deno Standard Library (@std)",
        copyright: "Copyright 2018-2022 the Deno authors.",
        use: "the server",
        source: "https://github.com/denoland/std",
      },
      {
        name: "eventemitter3",
        version: "5",
        copyright: "Copyright (c) 2014 Arnout Kazemier",
        use: "inside Phaser",
        source: "https://github.com/primus/eventemitter3",
      },
      {
        name: "Fresh",
        version: "2.3.3",
        copyright: "Copyright (c) 2021-2023 Luca Casonato",
        use: "the server",
        source: "https://github.com/denoland/fresh",
      },
      {
        name: "nipplejs",
        version: "0.10",
        copyright: "Copyright (c) 2014 Yoann Moinet <yoann.moinet@gmail.com>",
        use: "inside EmulatorJS (touch joystick)",
        source: "https://github.com/yoannmoinet/nipplejs",
      },
      {
        name: "ONNX Runtime Web",
        version: "1.31.0-dev.20260914",
        copyright: "Copyright (c) Microsoft Corporation",
        use: "MV Creator's automatic subtitles (loaded on demand)",
        source: "https://github.com/microsoft/onnxruntime",
      },
      {
        name: "Phaser",
        version: "4.3.0",
        copyright: "Copyright (c) 2026 Richard Davey, Phaser Studio Inc.",
        use: "the games, the level editor and the Digi Story",
        source: "https://github.com/phaserjs/phaser",
      },
      {
        name: "Phaser",
        version: "4.2.1",
        copyright: "Copyright (c) 2026 Richard Davey, Phaser Studio Inc.",
        use: "SQUAD's in-browser build",
        source: "https://github.com/phaserjs/phaser",
      },
      {
        name: "Preact",
        version: "10.29.8",
        copyright: "Copyright (c) 2015-present Jason Miller",
        use: "the launcher page",
        source: "https://github.com/preactjs/preact",
      },
      {
        name: "@preact/signals",
        version: "2.11.1",
        copyright: "Copyright (c) 2022-present Preact Team",
        use: "the launcher page",
        source: "https://github.com/preactjs/signals",
      },
      {
        name: "@preact/signals-core",
        version: "1.14.4",
        copyright: "Copyright (c) 2022-present Preact Team",
        use: "the launcher page",
        source: "https://github.com/preactjs/signals",
      },
      {
        name: "preact-render-to-string",
        version: "6.7.0",
        copyright: "Copyright (c) 2015 Jason Miller",
        use: "the server",
        source: "https://github.com/preactjs/preact-render-to-string",
      },
      {
        name: "QR Code generator library",
        copyright: "Copyright (c) Project Nayuki. (MIT License)",
        use: "the prize-claim QR code in the game",
        source: "https://github.com/nayuki/QR-Code-generator",
      },
      {
        name: "QuickJS",
        copyright:
          "Copyright (c) 2017-2021 Fabrice Bellard, Copyright (c) 2017-2021 Charlie Gordon",
        use: "inside AthenaEnv, and the QuickJS launcher (as WebAssembly)",
        source: "https://bellard.org/quickjs/",
      },
      {
        name: "quickjs-emscripten",
        version: "0.32.0",
        copyright:
          "quickjs-emscripten copyright (c) 2019-2024 Jake Teton-Landis",
        use: "the QuickJS launcher",
        source: "https://github.com/justjake/quickjs-emscripten",
      },
      {
        name: "safe-stable-stringify",
        version: "2.5.0",
        copyright: "Copyright (c) Ruben Bridgewater",
        use: "online two-player (netplay)",
        source: "https://github.com/BridgeAR/safe-stable-stringify",
      },
      {
        name: "SNES platformer example",
        copyright: "Copyright (c) 2022 NovaSquirrel",
        use: "the engine under Super Mario SP",
        source: "https://github.com/NovaSquirrel/snes-platformer-example",
      },
      {
        name: "Sucrase",
        version: "3.35.0",
        copyright: "Copyright (c) 2012-2018 various contributors (see AUTHORS)",
        use: "level editor scene scripts (loaded on demand)",
        source: "https://github.com/alangpierce/sucrase",
      },
      {
        name: "Svelte",
        version: "5.56.10",
        copyright: "Copyright (c) 2016-2025 Svelte Contributors",
        use:
          "the launcher, MV Creator, every maker, the Digi Story and Genius Avenue (5.16.0 in level editor scene scripts)",
        source: "https://github.com/sveltejs/svelte",
      },
      {
        name: "Whisper base.en model",
        copyright: "Copyright (c) 2022 OpenAI",
        use: "MV Creator's automatic subtitles (downloaded on demand)",
        source: "https://github.com/openai/whisper",
      },
    ],
  },
  {
    id: "bsd-3-clause",
    title: "BSD 3-Clause License",
    note:
      "Each of these carries its own copy of the licence, reproduced below.",
    components: [
      {
        name: "Chromium Embedded Framework (CEF)",
        copyright:
          "Copyright (c) 2008-2020 Marshall A. Greenblatt. Portions Copyright (c) 2006-2009 Google Inc. All rights reserved.",
        use: "the Linux and macOS desktop apps",
        source: "https://github.com/chromiumembedded/cef",
      },
      {
        name: "Chromium",
        copyright: "Copyright 2015 The Chromium Authors",
        use: "inside CEF",
        source: "https://www.chromium.org/",
      },
    ],
  },
  {
    id: "ofl-1.1",
    title: "SIL Open Font License 1.1",
    text: "ofl-1.1.txt",
    components: [
      {
        name: "IBM Plex Mono",
        copyright: 'Copyright © 2017 IBM Corp. with Reserved Font Name "Plex"',
        use: "a font on some pages (loaded from Google Fonts)",
        source: "https://github.com/IBM/plex",
      },
      {
        name: "Orbitron",
        version: "2.001",
        copyright:
          'Copyright 2018 The Orbitron Project Authors (https://github.com/theleagueof/orbitron), with Reserved Font Name: "Orbitron"',
        use: "the display font across the site and games",
        source: "https://github.com/theleagueof/orbitron",
      },
      {
        name: "Share Tech Mono",
        copyright:
          "Copyright (c) 2012, Carrois Type Design, Ralph du Carrois (post@carrois.com www.carrois.com), with Reserved Font Name 'Share'",
        use: "the body font across the site",
        source: "https://fonts.google.com/specimen/Share+Tech+Mono",
      },
      {
        name: "Zen Kaku Gothic New",
        copyright:
          "Copyright 2022 The Zen Kaku Gothic Project Authors (https://github.com/googlefonts/zen-kakugothic)",
        use: "a font on some pages (loaded from Google Fonts)",
        source: "https://github.com/googlefonts/zen-kakugothic",
      },
    ],
  },
  {
    id: "zlib",
    title: "zlib License",
    text: "zlib.txt",
    components: [
      {
        name: "Terrific Audio Driver",
        version: "0.1.1",
        copyright: "Copyright (c) 2023, Marcus Rowe",
        use: "the sound driver inside the Super Mario SP cartridge",
        source: "https://github.com/undisbeliever/terrific-audio-driver",
      },
    ],
  },
  {
    id: "gpl-3.0",
    title: "GNU General Public License 3.0",
    text: "gpl-3.0.txt",
    note:
      "The complete corresponding source of EmulatorJS 4.2.3 is at https://github.com/EmulatorJS/EmulatorJS (tag v4.2.3). shmupX ships it unmodified, beside the game, not combined with shmupX's own code.",
    components: [
      {
        name: "EmulatorJS",
        version: "4.2.3",
        by: "the EmulatorJS project",
        use: "Super Mario SP (the Super Famicom player)",
        source: "https://github.com/EmulatorJS/EmulatorJS",
      },
    ],
  },
  {
    id: "afl-2.0",
    title: "Academic Free License 2.0",
    text: "afl-2.0.txt",
    components: [
      {
        name: "PS2SDK",
        copyright: "Copyright 2001-2004, ps2dev - <http://www.ps2dev.org>",
        use: "inside AthenaEnv",
        source: "https://github.com/ps2dev/ps2sdk",
      },
    ],
  },
  {
    id: "snes9x",
    title: "Snes9x License",
    text: "snes9x.txt",
    note:
      "Snes9x may be used and passed on free of charge, for non-commercial purposes only.",
    components: [
      {
        name: "Snes9x (libretro core)",
        copyright:
          "(c) Copyright 1996 - 2002 Gary Henderson and Jerremy Koot, and the other authors listed below",
        use: "inside EmulatorJS, for Super Mario SP",
        source: "https://github.com/snes9xgit/snes9x",
      },
    ],
  },
  {
    id: "cc-by-4.0",
    title: "Creative Commons Attribution 4.0",
    link: "https://creativecommons.org/licenses/by/4.0/",
    components: [
      {
        name: "Font Awesome Free icons",
        copyright: "Copyright 2023 Fonticons, Inc.",
        use: "inside EmulatorJS (its menu icons)",
        source: "https://fontawesome.com/license/free",
      },
      {
        name: "Twemoji",
        version: "14.0.2",
        copyright: "Copyright 2019 Twitter, Inc and other contributors",
        use: "the emoji sprites in the cloud game kyle",
        source: "https://github.com/twitter/twemoji",
      },
    ],
  },
  {
    id: "bsl-1.1",
    title: "Business Source License 1.1",
    text: "bsl-1.1-spacetimedb.txt",
    note:
      "Not an open source licence. SpacetimeDB 2.8.3 is used under its Additional Use Grant, reproduced below, and changes to the GNU Affero General Public License 3.0 with a linking exception on 2031-08-18.",
    components: [
      {
        name: "SpacetimeDB TypeScript SDK",
        version: "2.8.3",
        copyright: "(c) 2023 Clockwork Laboratories, Inc.",
        use: "online two-player (netplay)",
        source: "https://github.com/clockworklabs/SpacetimeDB",
      },
    ],
  },
];

/** The BSD section's texts: each component's own copy, in the order above. */
export const BSD_TEXTS: Record<string, string> = {
  "Chromium Embedded Framework (CEF)": "bsd-3-clause-cef.txt",
  "Chromium": "bsd-3-clause-chromium.txt",
};
