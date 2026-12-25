<script>
  import { onMount, onDestroy, untrack } from 'svelte';
  import Osd from './Osd.svelte';
  import SavPicker from './SavPicker.svelte';
  import SteamNudge from './SteamNudge.svelte';
  // Whether this copy should offer to install itself. A Linux AppImage cannot
  // update where it sits, and the offer is the repair; the decision is pure and
  // lives in static/steam-nudge.js because tests/steam_nudge_test.ts is the
  // only place it can be exercised without a real AppImage runtime.
  import { steamNudge } from '../static/steam-nudge.js';
  // Haptics for a same-origin game that has none of its own: it rumbles with the
  // game's sounds. Installed into the frame when it loads (injectFrameHaptics),
  // governed by the Guide's Haptics row like the 2028-ai runtime's own.
  import { installFrameHaptics } from '../static/frame-haptics.js';
  import {
    GAME_FAVS_KEY, favRowId, isGameFav, launchTarget, readGameFavs,
    shelfPlayUrl, toggleGameFav,
  } from '../static/steam-favorites.js';
  // The PS2 shelf the level editor files its own builds in, and the rule for
  // what emu-sw.js is allowed to mirror. Shared with static/editor/index.html
  // (which imports the same module at runtime) so the two cannot drift — see
  // static/ps2-library.js.
  import {
    addPs2Game,
    emuStateFor,
    ensureEmuCore,
    ensurePs2Core,
    getPs2Game,
    listPs2Games,
    onPs2LibraryChanged,
    ps2WebUrl,
  } from '../static/ps2-library.js';
  // The eShop: the global game list (data/eshop.json via the manifest, plus
  // games published from the level editor to the database), the Cache Storage
  // installs of its web builds, and the Dezaemon shelf its .sav games land on.
  // Both modules are shared with static/editor/index.html the same way
  // ps2-library.js is — the editor publishes, this list installs — so the two
  // read one store and one catalog. See static/eshop-library.js and
  // static/deza-shelf.js.
  // The pairing QR under the BUILD CODE. Shared with the editor the same way
  // the modules above are — see static/qr.js.
  import { builderPairUrl, qrSvg } from '../static/qr.js';
  import {
    ESHOP_PREFIX,
    checkWebUpdate,
    entryUrl,
    githubRepo,
    hasInstalledWebGames,
    installArcadeGame,
    installDezaGame,
    installWebGame,
    installedArcadeGames,
    installedDezaGames,
    installedWebGames,
    loadEshopCatalog,
    loadEshopCover,
    onEshopChanged,
    statusLabel,
    uninstallArcadeGame,
    uninstallDezaGame,
    uninstallWebGame,
  } from '../static/eshop-library.js';
  import {
    backfillDezaShelfCovers,
    defaultVersionFor,
    libraryCards,
    normalizeVersion,
    versionFeatures,
    getDezaShelfEntry,
    listDezaShelf,
    onDezaShelfChanged,
  } from '../static/deza-shelf.js';
  // The SNES shelf: Super Famicom Dezaemon dumps this browser holds, and the
  // published library they can be installed from. Shared with the editor the
  // same way — a .srm opened from its IMPORT sheet is filed onto the very
  // store this section reads. See static/snes-shelf.js and static/snes-library.js.
  import {
    backfillSnesShelfCovers,
    listSnesShelf,
    onSnesShelfChanged,
  } from '../static/snes-shelf.js';
  import {
    findSnesRom,
    SNES_BYOD_FILE,
    SNES_BYOD_PLAYER,
    SNES_BYOD_READY,
    SNES_CORE_ID,
    snesBootFiles,
  } from '../static/snes-library.js';
  // The PlayStation Dezaemons: Dezaemon+ (1996) and Dezaemon Kids! (1998),
  // found on this machine by /api/dezaemon-psx. Unlike the SNES's, the player
  // is not ours — it is cmg's, mirrored under this origin — so the constants
  // that have to match it live in one place. See static/psx-library.js.
  import {
    findPsxDiscs,
    psxBiosCaveat,
    psxBootFile,
    psxCardsByGame,
    PSX_BYOD_FILE,
    PSX_BYOD_PLAYER,
    PSX_BYOD_READY,
    PSX_CORE_ID,
  } from '../static/psx-library.js';
  // Two players at the launcher — two used pads, or a Legion Go's halves both
  // in hand — and the eShop's 2P filter that follows from it. Pure, so the
  // rule is tested under Deno (tests/two_player_presence_test.ts).
  import {
    createFilterAuto, createPresence, filterPickedByHand, notePad, stepFilterAuto, verdict as twoPlayerVerdict,
  } from '../static/two-player-presence.js';
  // The remote export queue: builds queued from this browser (the editor it
  // embeds queues them) for a desktop to make, and this machine's own build
  // server when it is a local install. Shared with the editor the same way —
  // static/export-queue.js is the one module both read.
  import {
    cancelJob as cancelExportJob,
    dismissJob as dismissExportJob,
    downloadBlob,
    fetchQueuedArtifact,
    formatBuilderCode,
    jobArtifactLabel as exportJobArtifactLabel,
    jobStatusText as exportJobStatusText,
    jobTitle as exportJobTitle,
    jobWaiting as exportJobWaiting,
    markReceived as markExportReceived,
    notifyJobDone,
    ps2DiscArtifact,
    watchJobs as watchExportJobs,
  } from '../static/export-queue.js';
  // The watch's half of the same pairing: a game picked on the wrist starts
  // here. Shares the BUILD CODE with the export queue above but a different
  // subtree — see static/watch-launch.js for why this page, and not the
  // daemon in tools/watch-bridge/, is what listens.
  import {
    publishPlaying,
    publishShelves,
    sameOriginPath,
    watchLaunches,
  } from '../static/watch-launch.js';
  // The music player docked in the sidebar (static/music-player/) and the
  // watch remote that drives it — a paired watchAmp picking the song. See
  // static/watch-music.js and "The music player and the watch remote" in
  // README-Technical.
  import {
    ensureWatchCode,
    findTrack,
    formatWatchCode,
    libraryFromState,
    playingFromState,
    publishMusic,
    setWatchMusicEnabled,
    watchMusic,
    watchMusicEnabled,
  } from '../static/watch-music.js';
  // The Guide's background-music selector: the tracks on offer, the pick as
  // it is remembered, and the looping <audio> that plays it (see "Sound: the
  // background-music pick" below).
  import {
    bgmOptions,
    bgmTrack,
    createBgmPlayer,
    loadBgmChoice,
    loadBgmUnlocks,
    saveBgmChoice,
    unlockBgmTracks,
  } from '../static/osd-bgm.js';
  // The touch controller: laid over the game when the machine has a
  // touchscreen and no pad, or shown on the built-in screen while the game is
  // on a monitor (see "Touch Controller" below).
  import {
    decodePadState,
    gamepadFromState,
    mountVirtualPad,
    PAD_CHANNEL,
  } from '../static/virtual-pad/virtual-pad.js';

  const MAIN_MENU = [
    { id: 'games',    label: 'Games',    tag: '01 / disc.io',  num: '0x01' },
    { id: 'eshop',    label: 'eShop',    tag: '02 / net.shop', num: '0x02' },
    { id: 'settings', label: 'Settings', tag: '03 / config',   num: '0x03' },
    { id: 'desktop',  label: 'Desktop',  tag: '04 / wkstn.ui', num: '0x04' },
  ];

  // Baked-in fallback snapshot of the game list — the offline / pre-manifest
  // seed. At runtime loadManifest() replaces it with the fetched same-origin
  // manifest (static/games.manifest.json); this inline copy only renders when
  // the manifest fetch fails (fully offline).
  const SEED_GAMES = [
    { id: 'shmupx', name: 'shmupX', title: 'SHMUPX', sub: 'Level Editor // Phaser 4', icon: '/icons/2028-icon.png', size: '— MB', date: '—', url: '/editor/?game=2028-ai' },
  ];

  // Reactive base game list: starts as the baked seed, then replaced at
  // runtime by the fetched manifest (see loadManifest). The rendered GAMES
  // list is derived from this — see below.
  let manifestGames = $state([...SEED_GAMES]);
  // Origin the active manifest came from; game `url`s resolve against it
  // ('' = same-origin / relative — always the case here, which keeps frames
  // root-relative so mapped gamepad→keyboard input injection works).
  let manifestOrigin = $state('');

  let screen = $state('dashboard'); // 'dashboard' | 'games' | 'eshop' | 'library' | 'settings' | 'emulators'
  let menuSel = $state(0);           // start on Games
  let gameSel = $state(0);
  let clockStr = $state('--:--:--');
  // Same clock without the seconds, for the cramped strip header. Set in the
  // tick beside clockStr rather than sliced off it — a slice would cut the
  // 12-hour string's AM/PM away.
  let clockShort = $state('--:--');
  let gameSrc = $state(null);
  let gameOn = $state(false);
  // ─── The music player sidebar ──────────────────────────────────────────────
  // The deck at static/music-player/, docked over a running game (see "The
  // music player" below). Held apart from gameSrc/gameOn so opening or
  // closing it never touches the game.
  let musicSrc = $state(null);
  let musicOpen = $state(false);
  // True while the deck is mounted only because a game or the watch asked for
  // it and nobody has opened the sidebar: .music-sidebar.armed parks the frame
  // at 2 transparent pixels instead of offscreen (see the CSS for why
  // offscreen would starve its feed). Cleared the moment the sidebar opens.
  let musicArmed = $state(false);
  // The game's own BGM channel is held at zero while the deck plays.
  let musicDucked = $state(false);
  // The docked frame once it has registered over the `music-player:` protocol.
  // Not reactive — only read inside message handlers.
  let currentMusicPlayer = null;
  // A game that scores itself from the deck's analyser feed posts
  // cmg-music-autostart; see startMusicForGame.
  let musicAutostartWanted = false;
  let musicAutostartPlaying = false;
  // ─── Watch music remote ────────────────────────────────────────────────────
  // Off until switched on — Settings › WATCH REMOTE, or the Guide's Music
  // section — and both show the pairing code. While on, this page listens for
  // song picks from the paired watch and reports the deck's library and state
  // back (static/watch-music.js). The code is reactive because those rows
  // display it; the rest is plumbing only read inside handlers.
  let watchMusicOn = $state(false);
  let watchMusicCode = $state('');
  let stopWatchMusic = null;
  let lastMusicState = null;     // the deck's latest `state`, whoever asked
  let watchLaunch = null;        // { id, album, track } — the press last acted on
  let watchFailed = null;        // { id, detail } — the press last refused
  let watchPendingPlay = null;   // a press waiting for the deck to boot
  let watchPendingTimer = null;
  let watchLibraryJson = '';     // last library/playing published, to skip
  let watchPlayingJson = '';     // re-sending what the watch already has
  let bootGone = $state(false);
  let gameRowEls = $state([]);
  let gameListEl = $state(null);

  // ─── Section strip ─────────────────────────────────────────────────────────
  // The catalog is a section of ONE screen: the strip across the top selects a
  // section, the list under it shows that section's rows. `secSel` indexes
  // SECTIONS (below); `stripFocus` says which of the two the cursor is in —
  // Down off the strip enters the list, Up from row 0 returns to it, so the
  // two halves behave like one continuous column.
  //
  // The strip only earns its row when there is more than one section to switch
  // between: shmupX ships the catalog alone, and a one-tile rail is pure chrome.
  // `stripShown` gates the markup and `stripOn` is the focus flag every consumer
  // reads — a hidden strip can never hold the cursor, whatever stripFocus says.
  let secSel = $state(0);
  let stripFocus = $state(true);
  let stripEl = $state(null);
  let tileEls = $state([]);
  // The selected section's file picker, rendered once and re-pointed by the
  // section descriptor. No current section declares one, but the plumbing
  // stays generic — a section with a `picker` gets it back for free.
  let byodInputEl = $state(null);
  let byodBtnEl = $state(null);

  // ─── Emulators (opt-in downloads) ──────────────────────────────────────────
  // shmupX ships no emulator cores. static/emulators.json is the catalogue;
  // installing one records its id here and hands its path prefixes to
  // static/emu-sw.js, which from then on answers those paths from Cache Storage,
  // pulling anything it does not already hold from the cmg origin. Every byte
  // therefore arrives SAME-ORIGIN, which is what lets the launcher's mapped
  // gamepad→keyboard input reach the player frame at all.
  //
  // Nothing is downloaded up front beyond the player page, the ROM manifest and
  // the catalogue's shared scripts (see installCore); the core wasm, BIOS and
  // ROMs materialise as the player asks for them.
  const EMU_KEY = 'shmupx-emulators';
  const EMU_SW = '/emu-sw.js';
  const EMU_CATALOG = '/emulators.json';
  // emu-sw.js's own cache name and state key. The worker sends no reply, but it
  // persists the state it applied here, which is the only ack available — see
  // pushEmuState. Keep in sync with CACHE / STATE_URL in static/emu-sw.js.
  const EMU_CACHE = 'shmupx-emu-v1';
  const EMU_STATE_URL = '/__emu-state.json';
  function loadInstalledEmus() {
    try {
      const v = JSON.parse(localStorage.getItem(EMU_KEY) || '[]');
      return Array.isArray(v) ? v.filter((s) => typeof s === 'string') : [];
    } catch (_) { return []; }
  }
  let emuCatalog = $state(null);              // parsed /emulators.json, null until fetched
  let emuInstalled = $state(loadInstalledEmus());
  // Fetched ROM manifests, keyed by core id. undefined = not read yet, null =
  // the read failed, [] = a real empty shelf (several consoles deploy none).
  let emuManifests = $state({});
  // In-flight manifest reads, so a re-entrant call can't double-fetch. Plain
  // Set, not $state: nothing renders off it.
  const emuManifestPending = new Set();
  // Per-core install progress: { busy, step, total, err }.
  let emuStatus = $state({});
  // Row cursor per installed section, keyed by core id — the sections are
  // dynamic, so they share one map instead of a rune each.
  let emuSecSel = $state({});
  let emuSel = $state(0);                     // cursor on the Emulators screen
  let emuRowEls = $state([]);

  let emuCores = $derived(emuCatalog?.cores || []);
  let emuShared = $derived(emuCatalog?.shared || []);
  let installedCores = $derived(emuCores.filter((c) => emuInstalled.includes(c.id)));

  // The worker only answers paths it has been handed: the union of every
  // installed core's prefixes, each core's tile icon (which lives under /icons/
  // on the cmg origin, outside its own prefixes) and the catalogue's shared
  // scripts (which sit at the root, under no core at all). With nothing
  // installed the message is empty and the worker stays out of the way.
  //
  // The rule itself lives in static/ps2-library.js because the editor installs
  // the PS2 core too, and two copies of it would eventually disagree about what
  // the worker may mirror. It returns plain arrays, which is what postMessage
  // needs — a $state-backed one is not structured-cloneable.
  //
  // Read from storage rather than from this tab's `emuInstalled`. The set is
  // shared: a second tab, and the level editor through static/ps2-library.js
  // from an iframe of this very page, write it too. A push describes what the
  // worker should mirror for the WHOLE origin, so it has to be built from the
  // copy everyone writes, not the one this tab happened to load at boot.
  // Every writer here persists before it pushes, so storage is never behind.
  function emuState() {
    return emuStateFor(emuCatalog, loadInstalledEmus());
  }

  // Registration is not control, and only control puts the worker in front of
  // THIS page's fetches. A hard reload loads the document outside the worker,
  // and so does DevTools' "Bypass for network"; either leaves the page
  // uncontrolled for its whole life while the registration stays active and
  // perfectly healthy. Every mirrored path 404s against this origin in that
  // state, so the launcher has to tell it apart from a broken install — the
  // fix is a plain reload, and reinstalling cannot work because the warm's own
  // fetches would bypass the worker in exactly the same way.
  function hasEmuController() {
    try { return !!navigator.serviceWorker?.controller; } catch (_) { return false; }
  }
  let emuControlled = $state(hasEmuController());

  // A claim can land after a shelf has already given up — the worker installed
  // by this very page load claims it a moment later — so read those again
  // rather than leaving a note up that is no longer true.
  //
  // The new worker in front of the page also knows only what it read from Cache
  // Storage when it started, which can pre-date the state this page handed to
  // the worker it replaced. Nothing in the hand-off tells us which of the two
  // got it, so re-push rather than trust the race.
  async function onEmuControllerChange() {
    if (!hasEmuController()) return;
    emuControlled = true;
    // Catch up with the shared set before describing it: the claim may well be
    // another tab's install, or the editor's, and this tab's copy predates it.
    emuInstalled = loadInstalledEmus();
    await pushEmuState();
    for (const c of installedCores) {
      if (emuManifests[c.id] === null) loadEmuManifest(c, true);
    }
  }

  // Registering is idempotent — register() on an already-installed worker
  // resolves with the existing one. Resolves once the worker is not merely
  // active but CONTROLLING this page; when a claim never lands the wait gives
  // up, and emuControlled below is what records that it did.
  let emuSwReady = null;
  function readyEmuWorker() {
    if (emuSwReady) return emuSwReady;
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    emuSwReady = (async () => {
      await navigator.serviceWorker.register(EMU_SW);
      navigator.serviceWorker.addEventListener('controllerchange', onEmuControllerChange);
      const reg = await navigator.serviceWorker.ready;
      // A worker this page retired keeps controlling it until it unloads, and
      // re-registering resurrects that same worker rather than starting a
      // second one, so there is no later claim to wait for. Being controlled
      // at all is the condition; the state push that follows is what makes
      // whoever is in front of the page mirror again.
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) => {
          const done = () => { clearTimeout(timer); resolve(); };
          // A claim that never lands must not hang an install forever.
          const timer = setTimeout(done, 8000);
          navigator.serviceWorker.addEventListener('controllerchange', done, { once: true });
          // The worker may have claimed the page between the check above and
          // the listener attaching; controllerchange would never fire again.
          if (navigator.serviceWorker.controller) done();
        });
      }
      emuControlled = hasEmuController();
      return reg;
      // Not cached as a permanent failure: a retire, a reload, or a server that
      // has come back should get a fresh attempt rather than the stale null.
      // static/ps2-library.js does the same for the same reason.
    })().catch(() => { emuSwReady = null; return null; });
    return emuSwReady;
  }

  // The controller comes first: it is the worker that answers THIS page's
  // fetches, and it is not always registration.active. During an update the two
  // are different workers for a moment, and a page still controlled by a worker
  // whose registration has been retired has an active that is already gone.
  // Sending the state anywhere else acknowledges through Cache Storage, which
  // both can write, and proves nothing about the one actually serving us.
  async function emuWorker() {
    const reg = await readyEmuWorker();
    return navigator.serviceWorker?.controller || reg?.active || null;
  }

  // The worker handles the message asynchronously, and a fetch that beats it
  // lands on this origin — a 404 — instead of the mirror. There is no reply
  // channel, but the worker persists the state it applied, so wait for that copy
  // to match before treating the mirrored paths as live.
  async function confirmEmuState(state) {
    const want = state.prefixes.join('|');
    for (let i = 0; i < 60; i++) {
      try {
        const res = await (await caches.open(EMU_CACHE)).match(EMU_STATE_URL);
        if (res) {
          const got = await res.json();
          if (got.origin === state.origin && (got.prefixes || []).join('|') === want) return true;
        }
      } catch (_) { return false; } // no Cache Storage — nothing to wait for
      await new Promise((r) => setTimeout(r, 40));
    }
    return false;
  }

  async function pushEmuState() {
    // Snapshot before awaiting so the message can't describe a set that moved
    // on while the worker was coming up. emuState() builds plain arrays of plain
    // strings on purpose — a $state-backed array is not structured-cloneable.
    const state = emuState();
    // With nothing installed and no worker anywhere, do not register one: a
    // worker at scope "/" sits in front of every same-origin request on every
    // page, and a visitor who never opted into a console gains nothing from it.
    // Install registers it. A worker that already EXISTS still gets the empty
    // state — that is how uninstalling the last core tells it to stop answering
    // — whether or not it has claimed this page: a hard reload leaves the page
    // uncontrolled while the registration stays active.
    //
    // Returns whether the worker is known to have taken the state. Callers that
    // are about to act on that — uninstallCore, before it throws the cache away
    // — have to know the difference between an acknowledgement and a timeout.
    if (
      !state.prefixes.length &&
      !navigator.serviceWorker?.controller &&
      !(await navigator.serviceWorker?.getRegistration())
    ) return true; // no worker anywhere, which is the state being asked for
    const w = await emuWorker();
    if (!w) return false;
    w.postMessage({ type: 'emu-state', state });
    return await confirmEmuState(state);
  }

  function persistEmus() {
    try { localStorage.setItem(EMU_KEY, JSON.stringify(emuInstalled)); } catch (_) {}
  }

  // Read once per install and cached. An empty array is a real answer, so it is
  // stored as-is and the section renders its shelf note rather than an error.
  async function loadEmuManifest(core, force = false) {
    if (!core) return;
    // A core with no manifest has no shelf to read: most local cores, whose
    // every row is something this machine holds. Leaving the id unset is the
    // right answer rather than a null: emuNote's manifest states are about the
    // mirror, and the sections that have no mirror write their own note (see
    // the Super Famicom one).
    if (!core.manifest) return;
    if (emuManifestPending.has(core.id)) return;
    if (!force && emuManifests[core.id] !== undefined) return;
    emuManifestPending.add(core.id);
    try {
      // A mirrored shelf exists only on the mirror, so with the worker not in
      // front of this page the fetch is a certain 404 against our own origin.
      // Record the failure without making it, so the note can say what
      // actually fixes it rather than blaming the core. A local shelf — the
      // Switch's cartridge list, served by this origin out of its member pack
      // — has no mirror to wait for.
      if (!core.local) {
        await readyEmuWorker();
        if (!emuControlled) throw new Error('the mirror is not in front of this page');
      }
      const r = await fetch(core.manifest, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const data = await r.json();
      emuManifests = { ...emuManifests, [core.id]: Array.isArray(data) ? data : [] };
    } catch (_) {
      emuManifests = { ...emuManifests, [core.id]: null };
    } finally {
      emuManifestPending.delete(core.id);
    }
  }

  // Install: record the core, hand the worker its prefixes, then warm the few
  // files the section needs to be usable immediately — the player page, the ROM
  // manifest, and the catalogue's shared scripts. These are same-origin fetches
  // the worker mirrors and keeps, which is why the section works offline after.
  //
  // A failed warm leaves the core INSTALLED and flags the row instead of rolling
  // back: the worker is already primed, so nothing is broken by keeping it, and
  // A on the flagged row retries the same warm.
  //
  // A core flagged `local` in the catalogue skips all of that — see the branch
  // below. It is served from this origin, so there is no mirror to prime.
  async function installCore(id) {
    const core = emuCores.find((c) => c.id === id);
    if (!core || emuStatus[id]?.busy) return;
    // Merge with storage rather than append to this tab's copy: the editor
    // installs the PS2 core straight through static/ps2-library.js, from an
    // iframe of this page, and appending to a set read at boot would drop it.
    const installedNow = loadInstalledEmus();
    if (!installedNow.includes(id) || !emuInstalled.includes(id)) {
      emuInstalled = [...new Set([...installedNow, id])];
      persistEmus();
    }
    const set = (v) => (emuStatus = { ...emuStatus, [id]: v });
    // A core flagged `local` is served by this origin — the Super Famicom one
    // is static/snes/play.html — so there is no mirror in the picture at all:
    // nothing to push, no worker to wait on being in front of the page, and
    // nothing to warm but the player itself, which is a plain static file. The
    // early return matters as much as the shorter list: a visitor whose only
    // core is local should not end up with a service worker in front of every
    // request on the site to serve a page this origin already serves.
    if (core.local) {
      set({ busy: true, step: 0, total: 1, err: '' });
      try {
        const r = await fetch(core.player, { cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        await r.arrayBuffer();
      } catch (e) {
        set({ busy: false, step: 0, total: 1, err: 'MISSING · ' + core.player });
        showToast(core.name + ': could not fetch ' + core.player + ' — press A to retry.');
        return;
      }
      set({ busy: false, step: 1, total: 1, err: '' });
      // A local core with a shelf list (the Switch's cartridges) reads it
      // from this origin; loadEmuManifest skips the mirror for a local core.
      await loadEmuManifest(core, true);
      return;
    }
    // A catalogue `shared` entry ending in "/" is a PREFIX for the worker to
    // answer, not a file: the origin 404s it, and without a CORS header, so the
    // worker's upstream fetch throws and the warm reads as a 504. Nothing to
    // warm there. Same rule as ensurePs2Core in static/ps2-library.js.
    const targets = [core.player, core.manifest, ...emuShared]
      .filter((path) => path && !path.endsWith('/'));
    set({ busy: true, step: 0, total: targets.length, err: '' });
    await pushEmuState();
    // Every warm target is a mirrored path, so an uncontrolled page would 404
    // on all of them and flag a core that is not broken. The state push above
    // still counts — the next load's worker reads it — so this only has to say
    // what the user has to do.
    if (!emuControlled) {
      set({ busy: false, step: 0, total: targets.length, err: 'RELOAD NEEDED · mirror not in front of this page' });
      showToast(core.name + ': reload this page first — the mirror is not in front of it.');
      return;
    }
    let done = 0;
    for (const path of targets) {
      try {
        const r = await fetch(path, { cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        // Drain the body: the worker's cache.put() only completes once the
        // response has been read, so progress must not run ahead of it.
        await r.arrayBuffer();
      } catch (e) {
        set({ busy: false, step: done, total: targets.length, err: 'WARM FAILED · ' + path });
        showToast(core.name + ': could not fetch ' + path + ' — press A to retry.');
        return;
      }
      set({ busy: true, step: ++done, total: targets.length, err: '' });
    }
    set({ busy: false, step: done, total: targets.length, err: '' });
    await loadEmuManifest(core, true);
  }

  // Nothing is installed any more, so the worker has no business sitting in
  // front of every same-origin request on the site for the rest of this
  // browser's life. This is the mirror of the rule in pushEmuState that
  // declines to register one for a visitor who never opted in.
  //
  // Order matters, and the empty state has to have been pushed already:
  // unregister() removes the REGISTRATION, but the active worker goes on
  // controlling pages that are already open until they unload, so the push is
  // what stops this page's fetches being answered for the rest of its life.
  // Dropping the cache is a second, independent stop rather than a repetition
  // of the first — a worker that restarts finds no state entry, and readState
  // decodes that to an empty set whose origin is "", which mirrors nothing. It
  // is that redundancy that makes delete-then-unregister safe, so keep both.
  // The cache goes in one piece rather than prefix by prefix, because an
  // eviction deliberately keeps the worker's own state entry and there is
  // nothing left to keep it for.
  async function retireEmuWorker() {
    try { await caches.delete(EMU_CACHE); } catch (_) { /* already gone */ }
    // The same worker serves the eShop's installed web games out of their own
    // cache (static/eshop-library.js), and those do not go away with the last
    // emulator core. While any is installed the registration stays — the emu
    // cache is still evicted above, and the empty state already pushed is what
    // stops the mirroring — and only the emulator half of the worker retires.
    let keep = false;
    try { keep = await hasInstalledWebGames(); } catch (_) { keep = false; }
    if (!keep) {
      try {
        // By script, not by scope: getRegistration() with no argument answers
        // for this document's URL and would hand back whatever registration
        // best matches it, which need not be ours.
        for (const reg of await navigator.serviceWorker.getRegistrations()) {
          const script = reg.active?.scriptURL || reg.waiting?.scriptURL ||
            reg.installing?.scriptURL || '';
          if (script.endsWith(EMU_SW)) await reg.unregister();
        }
      } catch (_) { /* leave it registered rather than fail the uninstall */ }
    }
    // Re-installing later in this same page has to register again, so the
    // memoised "the worker is ready" promise cannot be left standing.
    //
    // emuControlled is deliberately NOT forced false. The retired worker goes
    // on controlling this page, and a re-install re-registers it and hands it a
    // fresh state, at which point it mirrors again — measured, not assumed.
    // Declaring the mirror gone here made the next install refuse with
    // "RELOAD NEEDED" while it was in fact working.
    emuSwReady = null;
  }

  // Uninstall: drop the id, persist, re-state the worker (so it stops answering
  // those paths) and only then evict — the two messages arrive in order, so the
  // worker is never asked to serve a prefix it has just dropped the bytes for.
  async function uninstallCore(id) {
    const core = emuCores.find((c) => c.id === id);
    if (!core) return;
    // Re-read the set first: the level editor installs the PS2 core straight
    // through static/ps2-library.js, from an iframe of this very page, and this
    // copy was last read at boot. Writing a stale array back would drop a core
    // the user installed since — and now that the last one out retires the
    // worker, that would take the mirror with it.
    emuInstalled = loadInstalledEmus().filter((x) => x !== id);
    persistEmus();
    // A Saturn the local Dezaemon 2 disc auto-installed (see initDezaemonDisc)
    // must not come straight back on the next boot once the user has taken it
    // off — "off" is the one value the auto-add leaves alone.
    if (id === SATURN_CORE_ID) {
      try { localStorage.setItem(SATURN_AUTO_KEY, 'off'); } catch (_) { /* session-only */ }
    }
    // Same bargain for the Super Famicom: a shelf with carts on it would
    // otherwise re-add the core on the next boot.
    if (id === SNES_CORE_ID) {
      try { localStorage.setItem(SNES_AUTO_KEY, 'off'); } catch (_) { /* session-only */ }
    }
    // And for the PlayStation. This one matters more than the other two: the
    // psx core is MIRRORED, so auto-adding it registers the service worker
    // and warms ~12 MB. A user who takes it off must be able to keep it off.
    if (id === PSX_CORE_ID) {
      try { localStorage.setItem(PSX_AUTO_KEY, 'off'); } catch (_) { /* session-only */ }
    }
    const m = { ...emuManifests }; delete m[core.id]; emuManifests = m;
    const s = { ...emuStatus }; delete s[core.id]; emuStatus = s;
    const acked = await pushEmuState();
    // Last one out: the shared scripts, the mirrored bytes and the worker
    // itself all go together, so there is nothing to evict piecemeal.
    //
    // Only on a confirmed push, though. A worker that never took the empty set
    // still believes it is mirroring, and it answers this page until the page
    // unloads: deleting the cache under it just makes it re-open an empty one
    // and pull every byte back from the origin, with no registration left to
    // ever evict them again.
    if (!installedCores.length) {
      if (acked) await retireEmuWorker();
      else showToast(core.name + ': uninstalled, but the mirror did not answer — reload to finish clearing it.');
      return;
    }
    // Spread out of the reactive proxy: a $state-backed array is not structured-
    // cloneable and postMessage throws DataCloneError on it, silently leaving
    // every mirrored byte in the cache.
    const gone = [...(core.prefixes || [])];
    if (core.icon) gone.push(core.icon);
    const w = await emuWorker();
    if (w) w.postMessage({ type: 'emu-evict', prefixes: gone });
  }

  // ─── The local PS2 shelf ───────────────────────────────────────────────────
  // PS2 games built on this machine — the level editor's TARGET -> PS2 export,
  // filed through static/ps2-library.js. They live in IndexedDB rather than on
  // the mirror, so they are read here and shown ahead of the hosted rows in the
  // PlayStation 2 section. Nothing else in the launcher knows they are local.
  let ps2Local = $state([]);
  async function refreshPs2Local() {
    try { ps2Local = await listPs2Games(); } catch (_) { ps2Local = []; }
  }
  // The editor files a disc through static/ps2-library.js — from this page's
  // own game frame, most of the time — and ensurePs2Core puts the core into
  // the shared set on the way. Both of this tab's copies were read at boot,
  // so → PS2 LIBRARY used to land on a launcher whose PLAYSTATION 2 section
  // was missing, or showed the shelf without the new disc, until a reload.
  // The library announces itself (onPs2LibraryChanged); re-read both here.
  async function refreshPs2Shelf() {
    const now = loadInstalledEmus();
    if (now.some((id) => !emuInstalled.includes(id))) {
      emuInstalled = [...new Set([...emuInstalled, ...now])];
      await pushEmuState();
      for (const c of installedCores) {
        if (emuManifests[c.id] === undefined) loadEmuManifest(c);
      }
    }
    await refreshPs2Local();
  }
  // What A does on a filed disc, wherever the disc is offered: its web build.
  // Play! cannot boot an AthenaEnv disc (README: the HLE kernel stalls in
  // init_taskman — a black screen with a frame counter), so the disc is never
  // handed to it. A disc filed before records carried `web` has nothing to
  // play and says so; re-exporting the level from the editor adds it.
  function playPs2Record(record) {
    const url = ps2WebUrl(record?.web);
    if (url) { launchGame('shmupx', url); return true; }
    showToast('Play! cannot boot this disc (AthenaEnv stalls in its HLE kernel). Re-export the level from the editor to get its web build.');
    return false;
  }

  // ─── The local arcade shelf ────────────────────────────────────────────────
  // Arcade boards installed from the eShop. Unlike the PS2 and SNES shelves
  // these hold no bytes — the romset is a zip this origin serves and the record
  // is the catalog row that points at it (static/eshop-library.js). They are
  // shown ahead of whatever the core's own mirrored manifest lists, so a board
  // installed here sits above the hosted shelf in the same section.
  let arcadeLocal = $state([]);
  async function refreshArcadeLocal() {
    // The shelf is localStorage and outlives the catalog read, so a board
    // installed while debug was on would otherwise still have a row in the
    // ARCADE section with it off. installArcadeGame records the status for
    // exactly this.
    try { arcadeLocal = withoutDebug(await installedArcadeGames()); } catch (_) { arcadeLocal = []; }
  }

  // ─── The local SNES shelf ──────────────────────────────────────────────────
  // Super Famicom Dezaemon dumps this browser holds: imported from disk by the
  // editor's IMPORT sheet, or installed off the published library. They
  // live in IndexedDB, like the PS2 discs above, so they are read here rather
  // than off the mirror.
  //
  // Unlike every other shelf in this launcher, a row here is not enough to play
  // with: the dump is a SAVE, and the cartridge it belongs to is not ours to
  // ship. /api/dezaemon-sfc says whether this machine has one — snesRom holds
  // that answer, and the section's rows say "no cartridge" rather than offering
  // a Play that could only fail.
  //
  // The section turns itself on the way the Sega Saturn one does (see
  // initDezaemonDisc): a machine that has the cartridge, or a shelf that
  // already holds a cart, wants the console without a trip through Settings.
  // "off" is the one value the auto-add leaves alone, so a core the user took
  // off does not come straight back on the next boot.
  const SNES_AUTO_KEY = 'shmupx-snes-auto';
  let snesLocal = $state([]);
  let snesRom = $state(null);
  async function refreshSnesLocal() {
    try { snesLocal = await listSnesShelf(); } catch (_) { snesLocal = []; }
    // Covers render one by one into a list that is already on screen; the
    // subscription below brings each one back here as it lands.
    if (snesLocal.length) backfillSnesShelfCovers().catch(() => {});
    autoAddSnesCore();
  }
  async function initSnesRom() {
    snesRom = await findSnesRom();
    autoAddSnesCore();
  }
  async function autoAddSnesCore() {
    if (!emuCatalog) return;
    if (!snesRom?.available && !snesLocal.length) return;
    let auto = null;
    try { auto = localStorage.getItem(SNES_AUTO_KEY); } catch (_) { /* unreadable */ }
    if (auto === 'off' || loadInstalledEmus().includes(SNES_CORE_ID)) return;
    // Cheap now that the core is local: installCore records the id and fetches
    // static/snes/play.html once to prove it is there. Nothing is downloaded
    // and no service worker is registered, so auto-adding the section costs a
    // machine with a cartridge on it nothing it would not pay to open it.
    await installCore(SNES_CORE_ID);
    try { localStorage.setItem(SNES_AUTO_KEY, '1'); } catch (_) { /* session-only */ }
  }

  // ─── The local Dezaemon 2 disc ─────────────────────────────────────────────
  // A Dezaemon 2 image in dev-fixtures/ (routes/api/dezaemon-disc) turns the
  // Sega Saturn section on by itself: the disc is what the level editor's .sav
  // exports run on, so a checkout that has it wants the console without a trip
  // through Settings. The route answers { available: false } on Deploy and the
  // whole thing stays dormant there.
  //
  // The section then leads with two local rows: the disc itself, handed to the
  // browser core as a bring-your-own file (see launchLocalSaturn), and — when
  // the route found a Mednafen — the desktop emulator, which has the 512 KB
  // cartridge the browser core lacks and so takes any exported game.
  const DEZA_DISC_URL = '/api/dezaemon-disc';
  const SATURN_SAVE_URL = '/api/saturn-save';
  const SATURN_CORE_ID = 'saturn';
  // "1" = this launcher auto-installed the core, "off" = the user uninstalled
  // it and the auto-add must not force it back. Unset = never decided.
  const SATURN_AUTO_KEY = 'shmupx-saturn-auto';
  let dezaDisc = $state(null); // the route's answer, null until read / unavailable
  async function initDezaemonDisc() {
    try {
      const r = await fetch(DEZA_DISC_URL, { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      dezaDisc = d && d.available ? d : null;
    } catch (_) { dezaDisc = null; }
    if (!dezaDisc || !emuCatalog) return;
    let auto = null;
    try { auto = localStorage.getItem(SATURN_AUTO_KEY); } catch (_) { /* unreadable */ }
    if (auto === 'off' || loadInstalledEmus().includes(SATURN_CORE_ID)) return;
    await installCore(SATURN_CORE_ID);
    try { localStorage.setItem(SATURN_AUTO_KEY, '1'); } catch (_) { /* session-only */ }
  }
  // The disc row's subtitle and size come straight from what the route found.
  let dezaDiscFiles = $derived((dezaDisc?.files || []).map((f) => f.name).join(' · '));
  let dezaDiscSize = $derived.by(() => {
    const bytes = (dezaDisc?.files || []).reduce((n, f) => n + (f.size || 0), 0);
    return bytes ? (bytes / 1048576).toFixed(1) + ' MB' : '—';
  });

  // ─── The local PlayStation discs ───────────────────────────────────────────
  // /api/dezaemon-psx answers with every PlayStation Dezaemon in dev-fixtures/
  // and every memory card beside them. The discs turn the PLAYSTATION section
  // on the way the Dezaemon 2 image turns on the Sega Saturn one; the cards do
  // NOT, because a card is not bootable — nothing here can write one into the
  // emulator's memory card yet — and auto-installing a MIRRORED core costs a
  // permanent service-worker registration and ~12 MB, which is not a price to
  // pay for rows you cannot press A on.

  // "1" = this launcher auto-installed the core, "off" = the user uninstalled
  // it and the auto-add must not force it back. Unset = never decided.
  const PSX_AUTO_KEY = 'shmupx-psx-auto';
  let psxMedia = $state(null); // the route's answer, null until read / unavailable
  async function initDezaemonPsx() {
    try {
      const d = await findPsxDiscs();
      psxMedia = d && d.available ? d : null;
    } catch (_) { psxMedia = null; }
    if (!psxMedia || !emuCatalog) return;
    let auto = null;
    try { auto = localStorage.getItem(PSX_AUTO_KEY); } catch (_) { /* unreadable */ }
    if (auto === 'off' || loadInstalledEmus().includes(PSX_CORE_ID)) return;
    await installCore(PSX_CORE_ID);
    try { localStorage.setItem(PSX_AUTO_KEY, '1'); } catch (_) { /* session-only */ }
  }
  // Per-disc, because there are two of them and either may be here alone.
  function psxDiscFiles(d) { return (d?.files || []).map((f) => f.name).join(' · '); }
  function psxDiscSize(d) {
    const bytes = d?.zipSize || (d?.files || []).reduce((n, f) => n + (f.size || 0), 0);
    return bytes ? (bytes / 1048576).toFixed(1) + ' MB' : '—';
  }
  let psxCardGroups = $derived(psxCardsByGame(psxMedia));

  // The browser Saturn player's bring-your-own-disc mode: the player boots on a
  // File posted to it from its parent, never on a URL, because EmulatorJS
  // wants a File of the frame's own realm. So the launcher opens the player
  // with ?byod=1, waits for its "saturn-byod-ready", then fetches the disc as
  // a zip (cue + bin) and posts it in. The cue inside names the content
  // "Dezaemon 2", which is what names the core's internal-memory .srm — the
  // file static/saturn-saves.js stages exported games into.
  const SATURN_BYOD_PLAYER = '/saturn/play.html?byod=1';
  const SATURN_BYOD_NAME = 'Dezaemon 2';
  function launchLocalSaturn() {
    chromeDismissed = false;
    frameUrl = null;
    gameSrc = SATURN_BYOD_PLAYER;
    setTimeout(() => { gameOn = true; }, 30);
  }
  // An arcade board the mirror has never heard of. Same shape as the Saturn
  // disc below and for the same reason: the player wants a File of its own
  // frame's realm, so the launcher opens it with ?byob=1, waits for its
  // "arcade-byob-ready" and posts the romset it asked for. The player then
  // resolves the game's recipe and MAME core itself.
  let arcadePending = null; // the board the player about to open is asking for
  function launchArcadeBoard(record, core) {
    if (!record) { showToast('That arcade board is no longer on the shelf.'); return; }
    const player = core?.player || emuCores.find((c) => c.id === record.core)?.player;
    if (!player) {
      showToast('No player for the ' + record.core + ' core — install it from Settings → Emulators.');
      return;
    }
    arcadePending = record;
    chromeDismissed = false;
    frameUrl = null;
    // -coin_impulse 1: MAME counts a credit for every frame the coin line is
    // held, so the launcher's Select tap (which holds the key long enough for
    // MAME to sample it at all) would otherwise buy five or six at a time.
    // One frame's impulse makes one tap one credit, whatever the hold.
    gameSrc = player + '?byob=1&args=' + encodeURIComponent('-coin_impulse 1');
    // An arcade board is a cabinet: it has no windowed form to go back to, and
    // every one of them wants the whole screen. So the launcher asks on launch
    // rather than leaving it to the R3 shortcut, and asks for every board — the
    // shelf is all cabinets, so there is nothing here to flag per game.
    //
    // Through requestFullscreenFromPad, not requestFullscreen, for the reason
    // documented there: Chrome grants fullscreen only on transient user
    // activation, and a gamepad press is not one. Launched by click or tap it
    // goes fullscreen now; launched from the pad the request is refused, the
    // intent is latched, and the next real gesture cashes it in. Already
    // fullscreen — kiosk and desktop builds always are — and it is a no-op.
    requestFullscreenFromPad();
    setTimeout(() => { gameOn = true; }, 30);
  }
  async function deliverArcadeBoard(frame) {
    const record = arcadePending;
    if (!record) return;
    arcadePending = null;
    try {
      const r = await fetch(record.romUrl, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const blob = await r.blob();
      const file = new File([blob], record.rom + '.zip', { type: 'application/zip' });
      // Same-origin only: the player is ours (the worker mirrors it under our
      // origin) and the board is a file this origin already serves.
      frame.postMessage({ type: 'arcade-byob-file', file, name: record.rom }, location.origin);
    } catch (e) {
      showToast('Could not hand "' + record.name + '" to the arcade player: ' + (e?.message || e));
    }
  }
  async function deliverSaturnDisc(frame) {
    try {
      const r = await fetch(DEZA_DISC_URL + '?zip=1', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const blob = await r.blob();
      const file = new File([blob], SATURN_BYOD_NAME + '.zip', { type: 'application/zip' });
      // Same-origin only: the player is ours (the worker mirrors it under our
      // origin) and the disc is the user's own file, not for anyone else.
      frame.postMessage({ type: 'saturn-byod-file', file, name: SATURN_BYOD_NAME }, location.origin);
    } catch (e) {
      showToast('Could not hand the Dezaemon 2 disc to the Saturn player: ' + (e?.message || e));
    }
  }
  // The SNES player's bring-your-own-cart mode, the same shape as the Saturn
  // disc above and for the same reason: EmulatorJS wants Files of the frame's
  // own realm, so the launcher opens the player with ?byod=1, waits for its
  // "snes-byod-ready" and posts what it asked for.
  //
  // TWO files, which is what makes this different. A Saturn row is a disc that
  // boots on its own; a SNES row is 128 KB of SRAM that means nothing without
  // Athena's cartridge under it, so the ROM (off this machine, via
  // /api/dezaemon-sfc, or out of static/ in a packaged build) goes in beside
  // the save, and the save is named after the ROM because that is how a
  // libretro core pairs a .srm with its cart.
  //
  // A null record is the CART ITSELF — the Dezaemon row the section leads with
  // — which boots the ROM with no save under it. That is the one row here that
  // does not need a shelf, and the reason the section is worth opening on a
  // machine that has just found the cartridge and shelved nothing yet.
  let snesPending = null; // the record the player about to open is asking for
  let snesPendingBare = false; // ...or the bare cartridge, which has no record
  function launchLocalSnes(record) {
    if (!snesRom?.available) {
      showToast(
        'No Dezaemon (Super Famicom) ROM on this machine, so there is no ' +
        'cartridge to run "' + (record?.title || 'this save') + '" in. Put one ' +
        'in dev-fixtures/ (or set $DEZAEMON_SFC_ROM) and reopen this section.',
      );
      return;
    }
    snesPending = record || null;
    snesPendingBare = !record;
    chromeDismissed = false;
    frameUrl = null;
    gameSrc = SNES_BYOD_PLAYER;
    setTimeout(() => { gameOn = true; }, 30);
  }
  async function deliverSnesCart(frame) {
    const record = snesPending;
    if (!record && !snesPendingBare) return;
    try {
      const { rom, sram, title } = await snesBootFiles(record);
      // Same-origin only: the player is ours (static/snes/play.html, off this
      // very origin), and both files are the user's own.
      frame.postMessage({ type: SNES_BYOD_FILE, rom, sram, name: title }, location.origin);
    } catch (e) {
      const what = record ? '"' + (record.title || 'the cart') + '"' : 'the Dezaemon cartridge';
      showToast('Could not hand ' + what + ' to the SNES player: ' + (e?.message || e));
    }
  }
  // The PlayStation player's bring-your-own-disc mode. Shaped like the
  // Saturn's, not the SNES's: ONE file, because that is what the player takes
  // ({ type: 'psx-byod-file', file, name }), and the file is a zip holding the
  // cue and its track files. The cue's base name is the content name, which is
  // what will name the core's memory card when a writer for it exists.
  //
  // It checks the mirror first, which the Saturn's does not. This player is not
  // ours: /psx/play.html only resolves while the worker is in front of the
  // page, and without it the iframe loads a 404 with no error path at all.
  let psxPending = null; // the disc record the player about to open asked for
  function launchLocalPsx(disc) {
    if (!disc) return;
    if (!emuControlled) {
      showToast(
        'The PlayStation player is mirrored from another origin and the mirror ' +
        'is not in front of this page. Reload and try again.',
      );
      return;
    }
    psxPending = disc;
    chromeDismissed = false;
    frameUrl = null;
    gameSrc = PSX_BYOD_PLAYER;
    setTimeout(() => { gameOn = true; }, 30);
  }
  async function deliverPsxDisc(frame) {
    const disc = psxPending;
    if (!disc) return;
    try {
      const { file, name } = await psxBootFile(disc);
      // Same-origin only: the player is ours (the worker mirrors it under our
      // origin) and the disc is the user's own file, not for anyone else.
      frame.postMessage({ type: PSX_BYOD_FILE, file, name }, location.origin);
    } catch (e) {
      showToast('Could not hand ' + disc.title + ' to the PlayStation player: ' + (e?.message || e));
    }
  }
  // A memory-card row is not a game. The cards are on disk and readable, and
  // nothing in this launcher can put one into the emulator's card — that is the
  // writer, and it does not exist yet. So the row says what it is and what is
  // missing rather than offering a Play that could only fail, exactly as the
  // SNES section does for a save with no cartridge under it.
  function explainPsxCards(row) {
    // "The disc row above" only when there is one for THIS game. The cards are
    // walked out of dev-fixtures/ whatever discs are beside them — the route
    // looks for the two separately — so a machine holding the Dezaemon+ image
    // and a folder of Kids! cards gets this row with no Kids! disc above it,
    // and sending someone to a row that boots the other game is worse than
    // telling them which image is missing.
    const disc = (psxMedia?.discs || []).some((d) => d.game === row.game);
    showToast(
      row.count + ' ' + row.gameTitle + ' memory-card ' +
      (row.count === 1 ? 'save' : 'saves') + ' in dev-fixtures/. The launcher ' +
      'can find and read them; writing one into the emulator’s memory card is ' +
      'not built yet, so there is nothing to boot. ' +
      (disc
        ? 'The ' + row.gameTitle + ' disc row runs the game itself.'
        : 'No ' + row.gameTitle + ' disc on this machine either — put its image ' +
          'in dev-fixtures/ to play it.'),
    );
  }

  // The Mednafen row: nothing to show in the frame, the route starts the
  // desktop emulator with whatever cartridge save is already installed beside
  // the disc (the editor's → MEDNAFEN CART writes that one).
  async function launchMednafen() {
    showToast('Starting Mednafen…');
    try {
      const r = await fetch(SATURN_SAVE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ launch: true }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || d.reason || ('HTTP ' + r.status));
      showToast(d.launched ? 'Mednafen launched with Dezaemon 2.' : 'Mednafen: nothing launched — ' + (d.reason || 'see the server log'));
    } catch (e) {
      showToast('Mednafen: ' + (e?.message || e));
    }
  }

  // Boot: read the saved set, read the catalogue, hand the worker the current
  // state (which registers it only when something is installed), then fill in
  // the installed cores' shelves. Strictly sequential — a manifest read before
  // the worker holds the prefixes would 404 against this origin.
  async function initEmulators() {
    refreshPs2Local();
    refreshArcadeLocal();
    try {
      const r = await fetch(EMU_CATALOG, { cache: 'no-store' });
      if (r.ok) emuCatalog = await r.json();
    } catch (_) { /* no catalogue — the Emulators screen says so */ }
    await pushEmuState();
    if (!emuCatalog) return;
    for (const c of installedCores) loadEmuManifest(c);
  }

  // A core is FLAGGED when something it needs did not arrive: a warm that
  // failed, or a shelf that could not be read. Both are fixed by the same
  // retry, so both put RETRY on the row rather than leaving Uninstall under
  // the cursor — the ✕ on the row is still how you uninstall.
  function emuFlagged(c) {
    if (!c) return false;
    // A console a member pack provides is the pack's to flag, not the core's.
    if (packSectionFor(c.id)) return false;
    if (emuStatus[c.id]?.err) return true;
    return emuInstalled.includes(c.id) && emuManifests[c.id] === null;
  }

  // Row badge on the Emulators screen — the same GET / ⬇ / INSTALLED vocabulary
  // the network installs use elsewhere in the launcher. A console a member
  // pack provides (packSections) has nothing to install: the pack is it.
  function emuBadge(c) {
    if (packSectionFor(c.id)) return { cls: 'ok', text: 'MEMBER PACK' };
    const st = emuStatus[c.id];
    if (st?.busy) return { cls: 'dl', text: '⬇ ' + st.step + ' / ' + st.total };
    if (emuFlagged(c)) return { cls: 'err', text: '! RETRY' };
    return emuInstalled.includes(c.id)
      ? { cls: 'ok', text: 'INSTALLED' }
      : { cls: 'get', text: 'GET ⬇' };
  }

  function activateEmulator(i) {
    const c = emuCores[i];
    if (!c) return;
    emuSel = i;
    if (emuStatus[c.id]?.busy) return;
    sfx.enter();
    const fromPack = packSectionFor(c.id);
    if (fromPack) {
      showToast(c.name + ' comes from the ' + fromPack.packTitle + ' member pack — its tile is in the strip already.');
      return;
    }
    // A on a flagged row retries rather than uninstalling — the fix for a
    // half-installed core, or for one whose shelf never arrived, is the one
    // press already under the cursor. The ✕ on the row still uninstalls.
    if (emuInstalled.includes(c.id) && !emuFlagged(c)) uninstallCore(c.id);
    else installCore(c.id);
  }

  let emuCurrent = $derived(emuCores[emuSel]);
  let emuCounterText = $derived(
    String(Math.min(emuSel + 1, emuCores.length)).padStart(2, '0') + ' / ' +
    String(emuCores.length).padStart(2, '0')
  );
  let emuStateLabel = $derived.by(() => {
    const c = emuCurrent;
    if (!c) return '—';
    const fromPack = packSectionFor(c.id);
    if (fromPack) return 'MEMBER PACK · ' + String(fromPack.packTitle).toUpperCase();
    const st = emuStatus[c.id];
    if (st?.busy) return 'INSTALLING ' + st.step + ' / ' + st.total;
    if (st?.err) return st.err;
    if (emuFlagged(c)) return 'SHELF UNAVAILABLE';
    return emuInstalled.includes(c.id) ? 'INSTALLED' : 'NOT INSTALLED';
  });
  let emuActionLabel = $derived.by(() => {
    const c = emuCurrent;
    if (!c) return 'Select';
    if (packSectionFor(c.id)) return 'Member pack';
    const st = emuStatus[c.id];
    if (st?.busy) return 'Working…';
    if (emuFlagged(c)) return 'Retry';
    return emuInstalled.includes(c.id) ? 'Uninstall' : 'Install';
  });

  // ─── Settings → Theme ──────────────────────────────────────────────────────
  // Dashboard skins. 'xbox' is the shipped green look; 'xbox360' is the
  // Xbox-360 blades skin extracted from the embedded blade OSD that used to
  // ship inside 2019 TURBO / 2028.Ai; 'nintendo' is the NES cabinet palette
  // ported from codemonkey-games-launcher (body.theme-* overrides in
  // dashboard.css).
  const THEMES = [
    { id: 'xbox', label: 'XBOX' },
    { id: 'xbox360', label: 'XBOX 360' },
    { id: 'nintendo', label: 'NINTENDO' },
  ];
  // ─── Settings → Exports / Build Server ─────────────────────────────────────
  // Exports queued from this browser — the editor's EXPORT button does that
  // wherever it is served from somewhere that cannot build (the hosted site,
  // the installed PWA, a phone) — and, when THIS launcher is a local install,
  // the build server that makes such builds for other devices. Both halves
  // are static/export-queue.js + lib/export-worker.ts; the launcher lists,
  // collects and toggles.
  let exportJobs = $state([]);          // live job records, newest first
  let exportsSel = $state(0);
  let exportsRowEls = $state([]);
  let exportBusy = $state({});          // jobId → what is happening to it right now
  let exportFiled = $state({});         // jobId → PS2 library id once the disc is filed
  let exportSeen = {};                  // jobId → last status, to toast a finish
  let stopExportWatch = null;
  let builder = $state(null);           // /api/export-worker status; null off a local host
  let builderBusy = $state(false);
  let builderTimer = null;

  let exportsSummary = $derived.by(() => {
    if (!exportJobs.length) return 'nothing queued  ·  export from the editor';
    const n = (s) => exportJobs.filter((j) => j.status === s).length;
    // 'waiting' is a job held for a desktop new enough to build it — still
    // queued, to whoever asked for it (static/export-queue.js WAITING_STATUS).
    const queued = exportJobs.filter(exportJobWaiting).length;
    const parts = [];
    if (n('building')) parts.push(n('building') + ' building');
    if (queued) parts.push(queued + ' queued');
    if (n('done')) parts.push(n('done') + ' ready');
    if (n('failed')) parts.push(n('failed') + ' failed');
    return parts.join('  ·  ') || exportJobs.length + ' listed';
  });
  let builderSummary = $derived.by(() => {
    if (!builder) return '';
    if (!builder.running) return 'OFF  ·  code ' + formatBuilderCode(builder.code) + '  ·  press to switch on';
    const targets = Object.entries(builder.platforms || {}).filter(([, ok]) => ok).map(([p]) => p.toUpperCase());
    const doing = builder.current
      ? '  ·  building "' + builder.current.level + '"'
      : builder.queued ? '  ·  ' + builder.queued + ' queued' : '';
    return 'ON  ·  code ' + formatBuilderCode(builder.code) + '  ·  ' + (targets.join(' ') || 'no targets detected') + doing;
  });

  // The address to put in the pairing QR. This machine's own, where it has one
  // another device can reach (/api/host works it out — lib/lan-address.ts), so
  // the phone lands on THIS launcher's editor and needs no internet to get
  // there. Loopback is no use to anything but this screen, so when there is no
  // LAN address the code points at the hosted editor instead, which is where a
  // phone would otherwise have had to go looking.
  const HOSTED_EDITOR_ORIGIN = 'https://codemonkey.games';
  let pairOrigin = $derived.by(() => {
    if (hostDevice && hostDevice.lanOrigin) return hostDevice.lanOrigin;
    try {
      const here = new URL(location.href);
      const loopback = here.hostname === 'localhost' || here.hostname === '::1' ||
        here.hostname.startsWith('127.');
      if (!loopback) return here.origin;
    } catch (_) { /* fall through */ }
    return HOSTED_EDITOR_ORIGIN;
  });

  // The BUILD CODE as something a camera can read: the editor with ?builder=
  // already on it, which that page reads on boot and stores. Printed BESIDE the
  // letters rather than instead of them — the point is that both ways in are on
  // screen at the moment the code is needed, so pairing costs one glance and
  // either eight keystrokes or none. Only while the server is actually on:
  // a code for a worker that is off pairs a device to nothing.
  let builderQr = $derived.by(() => {
    if (!builder || !builder.running || !builder.code) return '';
    try {
      return qrSvg(builderPairUrl(builder.code, pairOrigin), {
        ecc: 'M',
        // A camera wants dark-on-light whatever theme the launcher is wearing.
        dark: '#000',
        light: '#fff',
        label: 'Pair a device with this build server',
      });
    } catch (_) { return ''; }
  });

  // ─── Add to Steam ──────────────────────────────────────────────────────────
  // Adding the launcher as a non-Steam game is six steps in a desktop session
  // the player may not even be in — on a handheld in Game Mode it means leaving
  // Game Mode for a file picker that hides AppImages. /api/steam does it in one
  // press (lib/steam-shortcut.ts). The row only exists where there is something
  // to add: the route answers 403 on the hosted origin, and reports no binary
  // in a source checkout, so `steam` stays null in both.
  let steam = $state(null);
  let steamBusy = $state(false);
  let steamDone = $state('');
  let steamSummary = $derived.by(() => {
    if (!steam) return '';
    if (steamBusy) return steam.install && steam.install.can ? 'installing…' : 'adding…';
    if (steamDone) return steamDone;
    if (!steam.binary) return steam.reason || 'nothing to add from a source checkout';
    if (!steam.steamFound) return 'Steam is not installed on this machine';
    // An AppImage is added by INSTALLING it first: it cannot patch itself where
    // it sits, so the copy is what the updater writes into later
    // (lib/launcher-install.ts). Worth saying before the press, because it
    // copies about a gigabyte rather than writing one file.
    if (steam.install && steam.install.can) return 'press to install it and add it to your Steam library';
    const what = steam.binary.kind === 'appimage'
      ? 'this AppImage'
      : steam.binary.kind === 'macos-app' ? 'this app bundle' : 'this launcher';
    return 'press to add ' + what + ' to your Steam library';
  });

  async function refreshSteam() {
    try {
      const r = await fetch('/api/steam', { cache: 'no-store' });
      if (!r.ok) { steam = null; return; }
      const data = await r.json();
      // A launcher with nothing to add is still worth a row when Steam IS here
      // — it says why — but a source checkout with no Steam has nothing to say.
      steam = data && data.ok && (data.binary || data.steamFound) ? data : null;
    } catch (_) { steam = null; }
  }

  // ─── Favorites → Steam ─────────────────────────────────────────────────────
  // A starred row (F, L3, or its ☆) gets an entry of its own in Steam's
  // library, as the shelf's starred games do: the page only writes the star —
  // a packaged launcher's server sees every change to the key and writes the
  // entries (lib/steam-favorites.ts). The row below says what the last sync
  // did and switches it off; off takes the entries back out.
  let gameFavs = $state((() => {
    try { return readGameFavs(localStorage.getItem(GAME_FAVS_KEY)); } catch (_) { return []; }
  })());
  let steamFavs = $state(null);
  let steamFavsTimer = 0;
  let steamFavsSummary = $derived.by(() => {
    if (!steamFavs) return '';
    if (!steamFavs.enabled) return 'OFF  ·  stars stay in the launcher';
    const last = steamFavs.last;
    const n = (steamFavs.favorites || []).length;
    if (last && !last.ok) return 'ON  ·  ' + (last.reason || (last.problems || [])[0] || 'not synced yet');
    if (!n) return 'ON  ·  star a game (F · L3) or a shelf game (X) to put it in Steam';
    return 'ON  ·  ' + n + (n === 1 ? ' game' : ' games') + ' in Steam' +
      (last && last.steamRunning && last.added && last.added.length ? '  ·  RESTART STEAM to see new ones' : '');
  });
  async function refreshSteamFavs() {
    try {
      const r = await fetch('/api/steam-favorites', { cache: 'no-store' });
      const data = r.ok ? await r.json() : null;
      // Only where there is a binary for Steam to run: a checkout has none.
      steamFavs = data && data.ok && data.available ? data : null;
    } catch (_) { steamFavs = null; }
  }
  // The server syncs a moment after a star changes; read what it did after it.
  function refreshSteamFavsSoon() {
    clearTimeout(steamFavsTimer);
    steamFavsTimer = setTimeout(refreshSteamFavs, 3000);
  }
  async function setSteamFavs(enabled) {
    try {
      const r = await fetch('/api/steam-favorites', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'enable', enabled }),
      });
      const data = await r.json();
      if (data && data.ok) steamFavs = data;
      showToast('Steam favorites: ' + (steamFavsSummary || (enabled ? 'on' : 'off')));
    } catch (e) {
      showToast('Steam favorites: ' + (e?.message || e));
    }
  }
  function toggleRowFav(section, row) {
    if (!section || !row) return;
    const next = toggleGameFav(gameFavs, section.id, row);
    if (!next) return;
    gameFavs = next;
    try { localStorage.setItem(GAME_FAVS_KEY, JSON.stringify(next)); } catch (_) { /* a star for this session only */ }
    sfx.nav();
    const name = row.name || row.title || '';
    const on = isGameFav(next, section.id, row);
    showToast(on
      ? '★ ' + name + (steamFavs?.enabled ? ' — its own game in Steam' : '')
      : name + ' unstarred');
    refreshSteamFavsSoon();
  }

  // ─── Member files (the Steam build) ────────────────────────────────────────
  // What the Steam build leaves out comes back as shmupx-member-*.zip packs
  // (lib/member-packs.ts). The row imports them; dropping them into the
  // members folder works as well, and needs no restart either.
  let members = $state(null);
  let memberInputEl = $state(null);
  // ─── The sections member packs add ─────────────────────────────────────────
  // A pack's member.json may carry `ui`: strip sections in the shape of a
  // catalogue core (lib/member-ui.ts), which /api/members hands over with the
  // pack. The Switch pack's tile, shelf and cartridge picker are one; any
  // console a later pack brings is another, with nothing here that knows it
  // by name. A section exists exactly as long as its pack does: it appears
  // the moment MEMBER FILES imports one (refreshMembers), and goes when the
  // next read finds the pack gone. Each is served by this origin out of the
  // pack, so it is `local` to everything below — no mirror, no worker — and
  // its player opens the way launchEmuRow opens a catalogue core's.
  let packSections = $derived.by(() => {
    const out = [];
    const seen = new Set();
    for (const p of members?.packs || []) {
      for (const s of p.ui?.sections || []) {
        if (seen.has(s.id)) continue;
        seen.add(s.id);
        out.push({ ...s, local: true, pack: p.id, packTitle: p.title || p.id });
      }
    }
    return out;
  });
  // The pack section that provides a catalogue core's console, when one does:
  // the core needs no install then, and its tile is the pack's.
  function packSectionFor(id) {
    return packSections.find((s) => s.id === id) || null;
  }
  // A section's shelf is read when its pack arrives, and again on every later
  // read of the packs: an import replaces a pack's zip, shelf list and all.
  // Forced, so a list read before the pack was there is not the one kept.
  // untrack: the read inside loadEmuManifest must not make this effect follow
  // the shelves it fills.
  $effect(() => {
    const sections = packSections;
    untrack(() => {
      for (const s of sections) if (s.manifest) loadEmuManifest(s, true);
    });
  });
  let membersSummary = $derived.by(() => {
    if (!members) return '';
    const have = (members.packs || []).length;
    const missing = (members.missing || []).length;
    const added = packSections.length;
    return (have ? have + ' installed' : 'none installed') +
      (missing ? '  ·  ' + missing + ' not' : '') +
      (added ? '  ·  ' + added + (added === 1 ? ' shelf' : ' shelves') + ' in the strip' : '') +
      '  ·  press to import a pack';
  });
  async function refreshMembers() {
    try {
      const r = await fetch('/api/members', { cache: 'no-store' });
      const data = r.ok ? await r.json() : null;
      members = data && data.ok && data.available ? data : null;
    } catch (_) { members = null; }
  }
  async function importMemberFiles(e) {
    const files = [...(e.currentTarget.files || [])];
    e.currentTarget.value = '';
    for (const file of files) {
      try {
        const r = await fetch('/api/members', {
          method: 'POST',
          headers: { 'x-file-name': file.name, 'content-type': 'application/zip' },
          body: file,
        });
        const data = await r.json();
        // Say what the strip gained, since that is the part the player sees.
        const adds = (data?.ok && data.pack.ui?.sections || []).map((s) => s.title).join(', ');
        showToast(data && data.ok
          ? 'Member files: ' + (data.pack.title || data.pack.id) + ' — ' + data.pack.count + ' file(s)' +
            (adds ? ' · ' + adds + ' added to the strip' : '')
          : 'Member files: ' + ((data && data.error) || ('HTTP ' + r.status)));
      } catch (err) {
        showToast('Member files: ' + (err?.message || err));
      }
    }
    refreshMembers();
  }

  // A pack section's bring-your-own picker. Its player is a top-level page
  // when the section is isolated, so the picked File cannot be posted into a
  // frame; it is parked in IndexedDB for the player to collect — the handoff
  // lib/member-ui.ts names and static/switch/play.html reads — and the player
  // opened with ?byo=1. The accepted extensions come from the section's own
  // picker, so this knows nothing about cartridges.
  const BYO_DATABASE = 'shmupx-byo';
  const BYO_STORE = 'files';
  const BYO_KEY = 'file';
  let packPickerError = $state({});
  function parkByoFile(file) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(BYO_DATABASE, 1);
      open.onupgradeneeded = () => { open.result.createObjectStore(BYO_STORE); };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(BYO_STORE, 'readwrite');
        tx.objectStore(BYO_STORE).put(file, BYO_KEY);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  }
  async function onPackPickerChange(ev, s) {
    const input = ev.currentTarget;
    const files = Array.from(input.files || []);
    // Allow re-picking the same file after a cancel by clearing the value.
    setTimeout(() => { try { input.value = ''; } catch (_) {} }, 0);
    if (!files.length) return;
    const setErr = (msg) => (packPickerError = { ...packPickerError, [s.id]: msg });
    const exts = String(s.picker?.accept || '').split(',').map((t) => t.trim().toLowerCase())
      .filter((t) => t.startsWith('.'));
    const main = exts.length
      ? files.find((f) => exts.some((ext) => f.name.toLowerCase().endsWith(ext)))
      : files[0];
    if (!main) { setErr('Pick a ' + exts.join(' / ') + ' file.'); return; }
    setErr('');
    try {
      await parkByoFile(main);
    } catch (e) {
      setErr('Handoff failed: ' + (e?.message || e));
      return;
    }
    sfx.enter();
    chromeDismissed = false;
    const url = s.player + '?byo=1';
    if (s.isolated) { location.href = url; return; }
    gameSrc = url;
    setTimeout(() => { gameOn = true; }, 30);
  }
  // The empty-shelf note for a pack section that wrote none of its own.
  function packNote(s) {
    return {
      title: 'NOTHING ON THIS SHELF',
      pre: 'The ', path: s.packTitle, post: ' member pack lists nothing to play yet.',
      hint: [],
    };
  }

  // Answers whether anything was written, for the first-run offer below: a
  // press that failed has to leave that offer up, since it is the only way back
  // to it. The Settings row ignores the result.
  async function addToSteam() {
    if (steamBusy || !steam) return false;
    if (!steam.binary || !steam.steamFound) { showToast(steamSummary); return false; }
    steamBusy = true;
    try {
      const r = await fetch('/api/steam', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'add' }),
      });
      const data = await r.json();
      if (!data || !data.ok) {
        steamDone = '';
        showToast('Could not add to Steam: ' + ((data && (data.error || (data.problems || [])[0])) || ('HTTP ' + r.status)));
        return false;
      }
      steam = { ...steam, ...data };
      const already = (data.installed || []).every((i) => i.action === 'unchanged');
      // Steam reads shortcuts.vdf at startup and writes its own copy back when
      // it quits, so a shortcut added under a running client is discarded on
      // exit. There is no way around that — only a way to say so.
      // `installedApp` is the copy on disk; `installed` is the list of Steam
      // accounts written. Both are reported, and neither is the other.
      const app = data.installedApp;
      steamDone = (already ? 'already in your library' : 'added to your library') +
        (app && app.ok ? '  ·  installed, and updates from now on' : '') +
        (app && !app.ok ? '  ·  not installed, so it will not update' : '') +
        (data.steamRunning ? '  ·  RESTART STEAM to see it' : '') +
        (data.installed.length > 1 ? '  ·  ' + data.installed.length + ' accounts' : '') +
        // macOS only (lib/steam-input.ts): Steam Input keeps the pad from the
        // launcher there, so the entry is switched off — at once with Steam
        // closed, else when it next closes while this launcher is open.
        (data.steamInput && data.steamInput.changed ? '  ·  Steam Input off, so the pad reaches shmupX' : '') +
        (data.steamInput && data.steamInput.state === 'steam-open' ? '  ·  Steam Input goes off when you quit Steam with shmupX still open' : '');
      // The install failing is not the press failing — the shortcut is there —
      // but it is the reason updates stay off, so it does not pass silently.
      if (app && !app.ok && app.error) showToast('Added to Steam, but not installed: ' + app.error);
      showToast(steamDone.replace(/\s+·\s+/g, ' — '));
      return true;
    } catch (e) {
      showToast('Could not add to Steam: ' + (e?.message || e));
      return false;
    } finally {
      steamBusy = false;
    }
  }

  // ─── ...and the offer to do it, on a first run ─────────────────────────────
  // The row above is where ADD TO STEAM lives for good — six rows down a screen
  // two screens in. A player who double-clicked the AppImage will never go
  // looking for it, and until they do, their launcher cannot update itself at
  // all: lib/self-update.ts refuses outright, because the mount is read-only.
  // So on the one launch where that is true of them, the offer comes out to
  // meet them. static/steam-nudge.js decides; everything here is the surface.
  const STEAM_NUDGE_SEEN_KEY = 'cmg-steam-nudge-seen';
  // Read eagerly, once — a lazy read would mean writing $state from inside the
  // $derived below. A store that cannot be read counts as NOT seen: an offer
  // shown twice is a nuisance, a launcher that silently never updates again is
  // the bug the offer exists to stop.
  let steamNudgeSeen = $state((() => {
    try { return localStorage.getItem(STEAM_NUDGE_SEEN_KEY) === '1'; } catch (_) { return false; }
  })());
  let steamNudgeDismissed = $state(false);
  let steamNudgeDone = $state(false);
  let steamNudgeSel = $state(0);
  let steamNudgeVerdict = $derived(steamNudge(steam, {
    seen: steamNudgeSeen,
    dismissed: steamNudgeDismissed,
    done: steamNudgeDone,
  }));
  // Held back until the boot flash has gone: it covers the screen at z-index
  // 200 for 1.6s, so an overlay mounting under it spends its entrance unseen.
  let steamNudgeOpen = $derived(bootGone && steamNudgeVerdict.show);

  function markSteamNudgeSeen() {
    steamNudgeSeen = true;
    try { localStorage.setItem(STEAM_NUDGE_SEEN_KEY, '1'); } catch (_) { /* session-only */ }
  }
  // Dismissing remembers, the same as accepting does: the offer is once per
  // machine, not once per launch. Settings keeps the row for afterwards.
  function dismissSteamNudge() {
    steamNudgeDismissed = true;
    markSteamNudgeSeen();
  }
  function steamNudgeMove(dir) {
    steamNudgeSel = Math.min(1, Math.max(0, steamNudgeSel + dir));
  }
  async function steamNudgeActivate() {
    if (steamNudgeSel !== 0) { dismissSteamNudge(); return; }
    if (steamBusy) return;
    const ok = await addToSteam();
    // A press that failed already said why in its own toast, and this panel is
    // the only way back to the button — so only a success closes the matter.
    // It closes it through this flag and never by re-reading the route:
    // /api/steam surveys BEFORE it installs and spreads that survey into the
    // reply, so install.can is still true afterwards, and re-fetching says the
    // same thing — this process goes on being the AppImage until the player
    // launches the copy.
    if (!ok) return;
    steamNudgeDone = true;
    markSteamNudgeSeen();
  }

  // ─── Updates ───────────────────────────────────────────────────────────────
  // The updater has no surface of its own: it polls on the runtime's timer,
  // patches a dylib nobody sees, and takes effect on a launch that has not
  // happened yet. Every refusal in lib/self-update.ts is therefore invisible —
  // a launcher that will never update again looks exactly like a current one —
  // so the row exists to say which of the two this is. /api/update has no POST
  // and neither does this: `Deno.autoUpdate` has no "check now", and a button
  // that armed a second poller instead would be a lie with a spinner on it.
  let updates = $state(null);
  let updatesSummary = $derived.by(() => {
    if (!updates) return '';
    // A staged update is the only state with news in it, so it wins.
    if (updates.staged) return 'shmupX ' + updates.staged + ' is ready  ·  it starts next time you open this';
    if (!updates.enabled) return 'off  ·  ' + (updates.reason || 'no reason given');
    const on = updates.version ? '  ·  on ' + updates.version : '';
    // armedAt, not "last checked": the runtime reports nothing per poll, so a
    // channel that 404s every hour looks exactly like one that is up to date.
    // Claiming a check that nothing performed would be the same sin the
    // refusals undid.
    return 'watching ' + (updates.channel || 'this build') + on +
      (updates.rolledBack ? '  ·  last update rolled back' : '');
  });

  async function refreshUpdates() {
    try {
      const r = await fetch('/api/update', { cache: 'no-store' });
      if (!r.ok) { updates = null; return; }
      const data = await r.json();
      // A source checkout never armed anything and has nothing to say about a
      // binary it is not; the hosted origin answered 403 above.
      updates = data && data.ok && (data.started || data.enabled) ? data : null;
    } catch (_) { updates = null; }
  }

  // ─── Version ───────────────────────────────────────────────────────────────
  // Which copy this is, in the three terms that actually identify one: the
  // release it reports as, the commit its content was built from, and when that
  // build happened.
  //
  // They come from two places because they answer two different questions. The
  // release is Deno.desktopVersion, over /api/update — the value `deno desktop`
  // baked in from deno.json, and the exact string the updater compares a
  // manifest's `version` against, so it is what decides whether a release
  // applies to this copy. Only a packaged launcher has one. The build id and
  // the timestamp are the manifest's own stamp (scripts/build-games-manifest.ts
  // at build time, and the moment of the build), and the manifest is refetched
  // on every load and redeployed on every push to main — so it, not the binary,
  // is the half of this launcher that moves.
  //
  // What that id IS depends on where the build ran, and the manifest says which
  // (`versionSource`) precisely because the shapes are not distinguishable by
  // eye: a commit SHA and the catalog content hash are both seven hex
  // characters, and the hosted site quietly showed the latter — frozen since
  // the last data/ change — for days while reading as the former.
  //
  // The two disagreeing is a real and readable state, not a bug to paper over:
  // a launcher that has not patched itself in months still fetches today's
  // manifest, and this row is where that shows.
  let manifestStamp = $state(null);

  // MM.DD.YY HH:MM, local — the same date shape the catalog rows use, plus the
  // clock, because "which build of today" is the usual question here.
  function stampTime(iso) {
    const at = new Date(iso ?? '');
    if (Number.isNaN(at.getTime())) return null;
    const p = (n) => String(n).padStart(2, '0');
    return p(at.getMonth() + 1) + '.' + p(at.getDate()) + '.' +
      String(at.getFullYear()).slice(2) + '  ' + p(at.getHours()) + ':' + p(at.getMinutes());
  }

  // Only a commit gets called a build. A deploy's own id and a hash of the
  // catalog are neither commits nor interchangeable with one, and saying
  // "build" over them is what made a five-day-old stamp look current. A
  // manifest predating versionSource carries no source, and keeps the old
  // wording rather than being relabelled on a guess.
  function stampLabel(stamp) {
    switch (stamp.source) {
      case 'deploy-build':
        return 'deploy ' + stamp.version;
      case 'content':
        return 'catalog ' + stamp.version;
      default:
        return 'build ' + stamp.version;
    }
  }

  let versionSummary = $derived.by(() => {
    const parts = [];
    if (updates?.version) parts.push('shmupX ' + updates.version);
    // No stamp means loadManifest never got one: the rows on screen are the
    // baked-in seeds, which is worth saying outright — a stale list that looks
    // current is exactly what a version row exists to catch.
    if (!manifestStamp) {
      parts.push('the manifest did not load  ·  showing the baked-in list');
      return parts.join('  ·  ');
    }
    if (manifestStamp.version) parts.push(stampLabel(manifestStamp));
    const at = stampTime(manifestStamp.generatedAt);
    if (at) parts.push('updated ' + at);
    return parts.join('  ·  ') || 'unknown';
  });

  // The route answers 403 on the hosted origin, which is how the launcher
  // learns it is not a local install: `builder` stays null and the BUILD
  // SERVER row never appears. The first GET starts the worker (unless the
  // user switched it off); later ones only look.
  async function refreshBuilder(autostart) {
    try {
      const r = await fetch('/api/export-worker' + (autostart ? '' : '?autostart=0'), { cache: 'no-store' });
      if (!r.ok) { builder = null; return; }
      const data = await r.json();
      builder = data && data.ok ? data : null;
    } catch (_) { builder = null; }
  }

  async function builderAction(action) {
    if (builderBusy) return;
    builderBusy = true;
    try {
      const r = await fetch('/api/export-worker', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await r.json().catch(() => ({}));
      if (data && typeof data.code === 'string') builder = data;
      if (!r.ok || !data.ok) showToast('Build server: ' + (data.error || 'HTTP ' + r.status));
      else if (action === 'stop') showToast('Build server off — nothing more is built here until it is switched back on.');
      else showToast('Build server on — type BUILD CODE ' + formatBuilderCode(data.code) + ' into the editor on the other device.');
    } catch (e) {
      showToast('Build server: ' + (e?.message || e));
    } finally {
      builderBusy = false;
    }
  }

  function initExports() {
    stopExportWatch = watchExportJobs((jobs) => {
      for (const job of jobs) {
        const was = exportSeen[job.id];
        if (was && was !== job.status && job.status === 'done') {
          showToast(exportJobArtifactLabel(job).toUpperCase() + ' for "' + job.level + '" is ready — Settings › EXPORTS');
          sfx.enter();
          notifyJobDone(job);
        }
        exportSeen[job.id] = job.status;
      }
      exportJobs = jobs;
    });
    refreshBuilder(true);
    builderTimer = setInterval(() => { if (builder) refreshBuilder(false); }, 15000);
  }

  // ── The watch ─────────────────────────────────────────────────────────────

  let stopWatchChannel = null;
  let watchCode = null;

  // The code arrives asynchronously from /api/export-worker and changes if it
  // is regenerated in Settings, so the subscription follows it rather than
  // being made once at mount. On the hosted origin `builder` stays null and
  // nothing here ever runs — there is no desktop to launch anything on.
  $effect(() => {
    const code = builder?.code || null;
    if (code === watchCode) return;
    initWatchChannel(code);
  });

  // Tell the watch what this page is doing, in both directions.
  //
  // Ending matters because otherwise the wrist sits on NOW PLAYING for
  // something that stopped minutes ago. STARTING matters just as much and was
  // the subtler half: a game begun at the desktop's own keyboard used to leave
  // /playing on "idle", so the watch offered no controls for it. And a
  // watch-initiated launch that REPLACED a running game saw closeGame() flip
  // gameOn false and publish "idle" over the record the launch had only just
  // written — `watchLaunchPending` covers that window.
  let watchLaunchPending = false;
  $effect(() => {
    const on = gameOn;
    if (!watchCode) return;
    if (on) {
      watchLaunchPending = false;
      publishPlaying(watchCode, { state: 'playing', volume: Math.round(volBgm / 10) });
    } else if (!watchLaunchPending) {
      publishPlaying(watchCode, { state: 'idle' }, { replace: true });
    }
  });

  /**
   * Start a game because a watch asked for it.
   *
   * Every kind is resolved against a catalog this page already holds rather
   * than by building a path out of what arrived: the database is open-write, so
   * `game_id` is a key to look up, never a string to interpolate. A request
   * naming something we do not have is dropped with a toast, which is also what
   * happens when a game was uninstalled since the watch last refreshed.
   */
  function dispatchLaunch(req) {
    // Resolve FIRST, tear down second. Closing the running game before knowing
    // whether the request can be honoured means a watch asking for something
    // this desktop does not have — a game uninstalled since the wrist last
    // refreshed — kills what you were playing and puts nothing in its place.
    const target = resolveLaunch(req);
    if (!target) {
      showToast('Watch asked for ' + describeLaunch(req) + ', which is not installed here.');
      publishPlaying(watchCode, { state: 'error', id: req.id, detail: 'not installed here' });
      return;
    }

    // One at a time. The arcade and SFC paths hand a File to an emulator and
    // are singletons; starting a second on top of the first loses the first.
    if (gameOn) {
      if (req.replace === false) return;
      // closeGame() flips gameOn false, and the effect that watches it would
      // publish "idle" over the record this launch is about to write.
      watchLaunchPending = true;
      closeGame();
    }

    // A launch is a fresh record, so it replaces rather than merges — the
    // previous game's title must not survive into this one.
    publishPlaying(watchCode, {
      state: 'playing',
      detail: target.title,
      id: req.id,
      kind: req.kind,
      game_id: req.game_id || req.shelf_id || req.slug || null,
      title: target.title,
      started_at: Date.now(),
      volume: Math.round(volBgm / 10),
    }, { replace: true });

    target.run();
  }

  /** A human name for a request we could not honour. */
  function describeLaunch(req) {
    return req.game_id || req.shelf_id || req.slug || req.url || req.kind || 'a game';
  }

  /**
   * Turn a launch request into `{ title, run }`, or null when this desktop has
   * nothing to run for it.
   *
   * It resolves; it does not start anything. Every kind is matched against a
   * catalog this page already holds rather than by building a path out of what
   * arrived — the database is open-write, so `game_id` is a key to look up,
   * never a string to interpolate.
   */
  function resolveLaunch(req) {
    switch (req.kind) {
      case 'game': {
        const item = GAMES.find((g) => g.id === req.game_id);
        if (!item) return null;
        const url = sameOriginPath(req.url, window.location.origin) || undefined;
        if (!(url || item.url)) return null;
        return { title: item.title || item.name || item.id, run: () => launchGame(item.id, url) };
      }
      case 'eshop-web': {
        const g = eshopRows.find((r) => r.id === req.game_id);
        if (!g || !eshopInstalled[g.id]) return null;
        return { title: g.title || g.name || g.id, run: () => launchEshopWeb(g) };
      }
      case 'arcade': {
        const record = arcadeLocal.find((r) => r.id === req.game_id) || null;
        if (!record) return null;
        return { title: record.title || record.name || record.id, run: () => launchArcadeBoard(record) };
      }
      case 'deza': {
        const shelfId = req.shelf_id || req.slug;
        if (!shelfId) return null;
        // A local shelf export takes the editor's &playExport=<id> hand-off; a
        // cloud .sav takes &play=<slug>. Shelf rows carry the id as `shelfId`.
        const local = dezaShelfRows.find((r) => r.shelfId === shelfId || r.id === shelfId);
        if (local) {
          const id = local.shelfId || local.id || shelfId;
          return { title: local.title || shelfId, run: () => launchDezaShelfGame(id) };
        }
        return {
          title: shelfId,
          run: () => launchGame('shmupx', '/editor/?game=2028-ai&play=' + encodeURIComponent(shelfId)),
        };
      }
      case 'snes': {
        const record = snesLocal.find((r) => r.id === req.shelf_id) || null;
        if (!record) return null;
        return { title: record.title || record.id, run: () => launchLocalSnes(record) };
      }
      case 'ps2': {
        // The disc's web build, in the frame like any other game — never
        // Play! (playPs2Record). A disc with no web build is not runnable.
        const record = ps2Local.find((r) => r.id === req.shelf_id) || null;
        if (!record || !ps2WebUrl(record.web)) return null;
        return {
          title: record.title || record.id,
          run: () => { playPs2Record(record); },
        };
      }
      case 'url': {
        // The one field that is a capability rather than a name, so it is
        // clamped to this origin before it goes anywhere near the frame.
        const path = sameOriginPath(req.url, window.location.origin);
        if (!path) return null;
        return {
          title: path,
          run: () => {
            chromeDismissed = false;
            frameUrl = null;
            gameSrc = path;
            setTimeout(() => { gameOn = true; }, 30);
          },
        };
      }
      default:
        return null;
    }
  }


  /** Pause, resume, stop or set the volume of whatever the watch started. */
  function dispatchControl(cmd) {
    switch (cmd.action) {
      case 'pause':
      case 'resume': {
        if (!gameOn) return;
        const paused = cmd.action === 'pause';
        const iframe = document.getElementById('gameframe');
        try { iframe?.contentWindow?.postMessage({ type: 'cmg-pause', paused }, '*'); } catch (_) {}
        publishPlaying(watchCode, { state: paused ? 'paused' : 'playing', volume: Math.round(volBgm / 10) });
        return;
      }
      case 'stop':
        if (gameOn) closeGame();
        publishPlaying(watchCode, { state: 'idle' }, { replace: true });
        return;
      case 'volume': {
        // The watch's meter is ten segments; this page stores a percentage.
        const pct = Math.max(0, Math.min(10, Number(cmd.value) || 0)) * 10;
        setVolume('vol-bgm', pct);
        publishPlaying(watchCode, {
          state: gameOn ? 'playing' : 'idle',
          volume: Math.round(pct / 10),
        });
        return;
      }
    }
  }

  function initWatchChannel(code) {
    stopWatchChannel?.();
    stopWatchChannel = null;
    watchCode = code || null;
    if (!watchCode) return;
    stopWatchChannel = watchLaunches(watchCode, {
      onLaunch: dispatchLaunch,
      onControl: dispatchControl,
    });
    // Say what we are up to now, so a watch opened later is not told "idle"
    // about a game that is already running.
    publishPlaying(
      watchCode,
      { state: gameOn ? 'playing' : 'idle', volume: Math.round(volBgm / 10) },
      { replace: !gameOn },
    );
  }

  // The two shelves the watch cannot see: both live in this browser's own
  // IndexedDB. Republished whenever they change, so the wrist shows a count
  // that moves instead of the design's hardcoded 6 and 3.
  $effect(() => {
    const snes = snesLocal.length;
    // The PS2 shelf is the discs built here plus the eShop builds filed on it.
    const ps2 = ps2Local.length + eshopShelfGames('ps2').length;
    if (!watchCode) return;
    publishShelves(watchCode, { snes, ps2 });
  });

  // ── The music player ───────────────────────────────────────────────────────
  // AZLegendGolden's cassette deck, vendored at static/music-player/ and
  // docked in a sidebar that runs IN PARALLEL to whatever is on: the game
  // underneath keeps running and receiving input while the deck plays beside
  // it. Opening and closing it never touches gameSrc/gameOn. A game hands the
  // deck its music over cmg-music-album (the 2028-ai runtime does, once its
  // level resolves), which mounts the deck out of sight if nobody has opened
  // it; the Guide's Music → Music Player row slides it in.
  const MUSIC_PLAYER_URL = '/music-player/';
  const MUSIC_TITLE = 'MUSIC PLAYER';
  const MUSIC_LAST_KEY = 'shmupx-music:last-track';
  // ?m3u= on the launcher (or a subdomain that kept the query) is handed to
  // the docked deck, resolved against this page so a relative playlist
  // address still names the file the visitor meant.
  function musicPlayerSrc() {
    try {
      const page = new URLSearchParams(location.search);
      const raw = page.get('m3u');
      if (!raw || !raw.trim()) return MUSIC_PLAYER_URL;
      const playlist = new URL(raw.trim(), location.href);
      if (playlist.protocol !== 'http:' && playlist.protocol !== 'https:') {
        return MUSIC_PLAYER_URL;
      }
      const q = new URLSearchParams();
      q.set('m3u', playlist.href);
      if (page.get('autoplay') === '1') q.set('autoplay', '1');
      return MUSIC_PLAYER_URL + '?' + q.toString();
    } catch (_) {
      return MUSIC_PLAYER_URL;
    }
  }
  function postToMusicPlayer(message) {
    if (!currentMusicPlayer) return;
    // The deck is same-origin, so the target origin can be exact.
    try { currentMusicPlayer.postMessage(message, window.location.origin); } catch (_) { /* frame gone */ }
  }
  // Make sure the deck is mounted, without showing it. Shared by the things
  // that want music nobody opened by hand: a game handing over its album or
  // asking to be scored, and a paired watch picking a song.
  function mountMusicArmed() {
    if (!musicSrc) {
      // Deliberately NOT openMusic(): no sfx.enter() and musicOpen stays
      // false, so the frame mounts slid-out. It renders (the sidebar is hidden
      // with a transform, not display:none) which is what keeps its rAF — and
      // so the frequency feed — alive.
      musicSrc = musicPlayerSrc();
      musicOpen = false;
      musicArmed = true;
    }
    return true;
  }
  function openMusic() {
    sfx.enter();
    musicSrc = musicPlayerSrc();
    musicOpen = true;
    // Opening it for real supersedes the armed 2px parking spot. If a game had
    // already auto-mounted the deck the src is unchanged, so the iframe is NOT
    // remounted — the track that is playing keeps playing, and the sidebar
    // just slides over it.
    musicArmed = false;
  }
  function closeMusic() {
    if (!musicOpen) return;
    musicOpen = false;
    sfx.back();
    // Keep the iframe mounted through the slide-out, then drop it so its audio
    // stops (mirrors the .game-iframe unmount delay). A reopen during the
    // slide-out keeps it.
    currentMusicPlayer = null; // the frame is going away — stop brokering its feed
    musicDucked = false;
    setTimeout(() => {
      if (!musicOpen) { musicSrc = null; watchMusicGone(); }
    }, 350);
  }
  // Remember what is playing so the next autostart resumes it rather than
  // shuffling. The deck itself is stateless across reloads — its `state` only
  // describes the live session — so the launcher is what gives "last played"
  // any meaning. Written from every event/state we see, not just autostarted
  // ones, so a track picked by hand is what we come back to.
  function rememberLastTrack(st) {
    if (!st || !st.currentAlbumId || !st.currentTrackId) return;
    try {
      localStorage.setItem(MUSIC_LAST_KEY, JSON.stringify({ album: st.currentAlbumId, track: st.currentTrackId }));
    } catch (_) { /* storage disabled/full — autostart just goes random */ }
  }
  function lastTrack() {
    try {
      const v = JSON.parse(localStorage.getItem(MUSIC_LAST_KEY) || 'null');
      return (v && v.album && v.track) ? v : null;
    } catch (_) { return null; }
  }
  // Last played if it is still in the library, else random. The library check
  // is the point: albums come and go (a game pushes its own), and a stale id
  // would otherwise resolve to nothing.
  function pickAutostartTrack(st) {
    const albums = ((st && st.albums) || []).filter((a) => a?.tracks?.length);
    if (!albums.length) return null;
    const last = lastTrack();
    if (last) {
      const album = albums.find((a) => a.id === last.album);
      const track = album?.tracks.find((t) => t.id === last.track);
      if (album && track) return { album: album.id, track: track.id };
    }
    const album = albums[Math.floor(Math.random() * albums.length)];
    const track = album.tracks[Math.floor(Math.random() * album.tracks.length)];
    return { album: album.id, track: track.id };
  }
  // A game asked to be scored (cmg-music-autostart). Mount the deck if it is
  // not up yet, then ask what is in its library — the `state` reply is where
  // the track actually gets picked and played. `wanted` stays set after the
  // first attempt because the first one usually fails: browsers keep an
  // AudioContext suspended until the page has been interacted with, so a
  // boot-time play() is rejected (the deck parks on "Tap Play to start"). The
  // game re-asks on its first pointerdown, by which point the top document has
  // sticky activation and the same request lands. `playing` latches once the
  // deck reports real playback and stops us ever restarting a track under
  // someone.
  function startMusicForGame() {
    if (musicAutostartPlaying) return;
    mountMusicArmed();
    musicAutostartWanted = true;
    if (currentMusicPlayer) postToMusicPlayer({ type: 'music-player:get-state' });
  }

  // The album the running game handed over (cmg-music-album), checked: http(s)
  // URLs only, ids and titles bounded, at most MUSIC_ALBUM_MAX_TRACKS. Held so
  // a deck mounted later (or remounted after a close) gets it on its ready
  // handshake. The frame is our own, but a level's customAudioURLs are
  // whatever its author typed, so the album is treated like any other input.
  const MUSIC_ALBUM_MAX_TRACKS = 200;
  const MUSIC_TEXT_MAX = 120;
  let gameAlbum = null;
  function musicText(v, fallback) {
    const s = typeof v === 'string' ? v.trim() : '';
    return (s || fallback).slice(0, MUSIC_TEXT_MAX);
  }
  function sanitizeMusicAlbum(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = musicText(raw.id, '');
    if (!id || !Array.isArray(raw.tracks)) return null;
    const tracks = [];
    const seen = new Set();
    for (const t of raw.tracks) {
      if (tracks.length >= MUSIC_ALBUM_MAX_TRACKS) break;
      if (!t || typeof t !== 'object' || typeof t.url !== 'string') continue;
      let url;
      try { url = new URL(t.url, window.location.href); } catch (_) { continue; }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
      const tid = musicText(t.id, '');
      if (!tid || seen.has(tid)) continue;
      seen.add(tid);
      const track = { id: tid, title: musicText(t.title, tid), url: url.href };
      if (Number.isFinite(t.volume)) track.volume = Math.max(0, Math.min(1, t.volume));
      if (Number.isFinite(t.loopEnd) && t.loopEnd > 0) {
        track.loopEnd = t.loopEnd;
        track.loopStart = Number.isFinite(t.loopStart) && t.loopStart >= 0 ? t.loopStart : 0;
      }
      tracks.push(track);
    }
    if (!tracks.length) return null;
    return { id, title: musicText(raw.title, id), tracks };
  }
  function onGameMusicAlbum(raw) {
    const album = sanitizeMusicAlbum(raw);
    if (!album) return;
    gameAlbum = album;
    mountMusicArmed();
    if (currentMusicPlayer) postToMusicPlayer({ type: 'music-player:add-albums', albums: [album], select: album.id });
  }

  // ── Watch music remote ─────────────────────────────────────────────────────
  // The code the watch is paired by. On a desktop running shmupX it is the
  // BUILD CODE (one code pairs a wrist to everything — the watch app's game
  // launcher pairs by it too); on the hosted site, which has no build server,
  // one this page made up and remembers.
  function watchMusicPairingCode() {
    return builder?.code || ensureWatchCode();
  }
  // Tell the paired watch what the deck has and what it is doing. Skips a
  // record identical to the last one sent — a track change arrives as three
  // deck events — unless `force`, which is how a `sync` gets an answer even
  // when nothing changed (the watch reads the write itself as "desktop here").
  function publishWatchMusic({ force = false } = {}) {
    if (!watchMusicOn || !watchMusicCode) return;
    // No state means the deck is not up, not that its library is empty: the
    // albums the watch already holds are still what a press would get.
    if (lastMusicState) {
      const library = libraryFromState(lastMusicState);
      const json = JSON.stringify(library);
      if (force || json !== watchLibraryJson) {
        watchLibraryJson = json;
        publishMusic(watchMusicCode, 'library', library);
      }
    }
    const playing = playingFromState(lastMusicState, { launch: watchLaunch, failed: watchFailed });
    const json = JSON.stringify(playing);
    if (force || json !== watchPlayingJson) {
      watchPlayingJson = json;
      publishMusic(watchMusicCode, 'playing', playing);
    }
  }
  function failWatchLaunch(req, detail) {
    watchFailed = { id: req.id, detail };
    publishWatchMusic();
  }
  // Play what the watch asked for. The ids that reach the deck are the ones it
  // reported itself (findTrack), never the strings that arrived.
  function playForWatch(req) {
    const found = findTrack(lastMusicState, req.album, req.track);
    if (!found) { failWatchLaunch(req, 'not in the library'); return; }
    watchLaunch = { id: req.id, album: found.album.id, track: found.track.id };
    postToMusicPlayer({ type: 'music-player:play', album: found.album.id, track: found.track.id });
    // A browser may refuse to start audio nobody clicked for, and the deck
    // posts no event for a play() that was rejected. Ask what actually
    // happened so the wrist is told the truth — the track, paused.
    setTimeout(() => postToMusicPlayer({ type: 'music-player:get-state' }), 1500);
  }
  function onWatchLaunch(req) {
    watchFailed = null;
    mountMusicArmed();
    if (currentMusicPlayer && lastMusicState) { playForWatch(req); return; }
    // The deck is still booting (or was just mounted for this press). Hold the
    // press for its `ready`, with a deadline so a deck that never comes up is
    // reported rather than left for the watch to time out on.
    watchPendingPlay = req;
    clearTimeout(watchPendingTimer);
    watchPendingTimer = setTimeout(() => {
      if (watchPendingPlay !== req) return;
      watchPendingPlay = null;
      failWatchLaunch(req, 'music player did not start');
    }, 10000);
    if (currentMusicPlayer) postToMusicPlayer({ type: 'music-player:get-state' });
  }
  function onWatchControl(cmd) {
    if (cmd.action === 'sync') {
      // The watch opened its remote. Answer straight away with what we know —
      // that write is what tells it a desktop is here — and bring the deck up
      // so there is a library to offer; its `ready` publishes the rest.
      mountMusicArmed();
      publishWatchMusic({ force: true });
      if (currentMusicPlayer) postToMusicPlayer({ type: 'music-player:get-state' });
      return;
    }
    // pause · resume · stop · next · prev are the deck's own command names.
    postToMusicPlayer({ type: 'music-player:' + cmd.action });
  }
  // The deck said something. Serve a press that was waiting for it, then
  // report. True when a press was played — the caller's cue that the listener
  // has chosen the music and autostart should stand down.
  function watchMusicHeard() {
    let played = false;
    if (watchPendingPlay && currentMusicPlayer && lastMusicState) {
      const req = watchPendingPlay;
      watchPendingPlay = null;
      clearTimeout(watchPendingTimer);
      playForWatch(req);
      played = true;
    }
    publishWatchMusic();
    return played;
  }
  // The deck was unmounted: nothing is playing and nothing answers.
  function watchMusicGone() {
    lastMusicState = null;
    watchLaunch = null;
    publishWatchMusic();
  }
  function startWatchMusic() {
    stopWatchMusic?.();
    stopWatchMusic = null;
    if (!watchMusicOn) return;
    watchMusicCode = watchMusicPairingCode();
    watchLibraryJson = '';
    watchPlayingJson = '';
    stopWatchMusic = watchMusic(watchMusicCode, { onLaunch: onWatchLaunch, onControl: onWatchControl });
    // Say what we are up to now, so a watch that opens later is not shown
    // whatever the last session left in the database.
    publishWatchMusic({ force: true });
    if (currentMusicPlayer) postToMusicPlayer({ type: 'music-player:get-state' });
  }
  function setWatchMusic(on) {
    if (!on && watchMusicOn && watchMusicCode) {
      // Going quiet: leave "idle" behind rather than a song the watch could no
      // longer do anything about.
      publishMusic(watchMusicCode, 'playing', playingFromState(null));
    }
    watchMusicOn = !!on;
    setWatchMusicEnabled(watchMusicOn);
    startWatchMusic();
    if (watchMusicOn) showToast('Watch remote on — type ' + formatWatchCode(watchMusicCode) + ' into watchAmp → ♪ Desktop music.');
  }
  // The BUILD CODE arrives asynchronously (refreshBuilder) and can be
  // regenerated in Settings; while the remote is on, it follows the code.
  $effect(() => {
    const code = builder?.code || null;
    if (!watchMusicOn || !code) return;
    if (code === untrack(() => watchMusicCode)) return;
    untrack(startWatchMusic);
  });

  // The deck speaks the `music-player:` protocol. It registers itself here on
  // its ready handshake, and while a track plays it streams
  // `music-player:frequency` — the analyser bands driving its on-screen light
  // rig — which is relayed to the running game frame so a game's own
  // visualization can pulse in lock-step with the deck's lights.
  function onMusicPlayerMessage(e) {
    const d = e?.data;
    if (!d || typeof d.type !== 'string' || d.type.indexOf('music-player:') !== 0) return;
    // Only our own docked frame counts as the music player — a window we did
    // not mount cannot be e.source — and it is same-origin, so the origin is
    // checked too.
    const mframe = document.getElementById('musicframe');
    if (!mframe || e.source !== mframe.contentWindow) return;
    if (e.origin && e.origin !== window.location.origin) return;
    const command = d.type.slice('music-player:'.length);
    // ready, event and state all carry the deck's full state; keep the latest
    // for the watch remote, which needs the library to resolve a press.
    if (d.state && command !== 'frequency') lastMusicState = d.state;
    const playing = !!(d.state && !d.state.paused && d.state.currentTrackId);
    if (command === 'ready' || command === 'register') {
      currentMusicPlayer = mframe.contentWindow;
      // The running game's album, for a deck that booted (or re-booted) after
      // the game handed it over.
      if (gameAlbum) postToMusicPlayer({ type: 'music-player:add-albums', albums: [gameAlbum], select: gameAlbum.id });
      // Always ask for the state. The deck only sends its events — a track
      // picked by hand on it, a pause, an album added later — to windows that
      // have spoken to it, so the question is what registers this page as its
      // client; the watch's record and the BGM ducking both depend on hearing
      // them. (A game that asked for music before the frame booted, or a watch
      // press that arrived first, is served off the reply too.)
      postToMusicPlayer({ type: 'music-player:get-state' });
      if (watchMusicHeard()) { musicAutostartPlaying = true; musicAutostartWanted = false; }
      return;
    }
    if (command === 'event') {
      // Track changes, play/pause, ended. Whatever is on now is what we resume.
      rememberLastTrack(d.state);
      if (playing) musicAutostartPlaying = true;
      musicDucked = playing;
      watchMusicHeard();
      return;
    }
    if (command === 'state') {
      // The get-state reply — the only place autostart picks and plays.
      rememberLastTrack(d.state);
      musicDucked = playing;
      // A watch press served off this reply is the listener choosing the music.
      if (watchMusicHeard()) { musicAutostartPlaying = true; musicAutostartWanted = false; return; }
      if (!musicAutostartWanted) return;
      if (playing) {
        // Something is already playing. Leave it be — never restart a track
        // under the listener.
        musicAutostartPlaying = true;
        musicAutostartWanted = false;
        return;
      }
      const pick = pickAutostartTrack(d.state);
      if (!pick) return; // empty library — nothing to start
      // An explicit track matters: `play` with no track toggles playback, which
      // would PAUSE a deck that is already going.
      postToMusicPlayer({ type: 'music-player:play', album: pick.album, track: pick.track });
      return;
    }
    if (command === 'frequency') {
      // Adopt the frame as the current player if we missed its ready handshake,
      // then only broker the frame we have registered as the current player.
      if (!currentMusicPlayer) currentMusicPlayer = mframe.contentWindow;
      if (e.source !== currentMusicPlayer) return;
      // Forward the light-rig bands to the running game frame. targetOrigin
      // '*' is fine — the payload is numeric audio levels and the game frame
      // may be cross-origin. A game that does not listen simply ignores it.
      const gframe = document.getElementById('gameframe');
      const gw = gframe && gframe.contentWindow;
      if (gw) { try { gw.postMessage(d, '*'); } catch (_) { /* frame gone */ } }
    }
  }

  let exportCurrent = $derived(exportJobs[exportsSel]);
  let exportsCounterText = $derived(
    String(Math.min(exportsSel + 1, exportJobs.length)).padStart(2, '0') + ' / ' +
    String(exportJobs.length).padStart(2, '0')
  );
  // Row badge — the same GET / ⬇ / INSTALLED vocabulary the emulator rows use.
  function exportBadge(job) {
    if (exportBusy[job.id]) return { cls: 'dl', text: '⬇ ' + exportBusy[job.id] };
    switch (job.status) {
      case 'done':
        if (job.blobsFreed) return { cls: 'err', text: 'EXPIRED' };
        return { cls: 'ok', text: exportFiled[job.id] ? 'IN LIBRARY' : 'READY' };
      case 'failed': return { cls: 'err', text: '! FAILED' };
      case 'building': return { cls: 'dl', text: 'BUILDING' };
      case 'queued':
      case 'waiting': return { cls: '', text: 'QUEUED' };
      default: return { cls: '', text: String(job.status || '').toUpperCase() };
    }
  }
  function exportMark(job) {
    return { ps2: 'P2', android: 'AP', windows: 'EX', linux: 'LX', ios: 'IP' }[job.platform] || '◧';
  }
  let exportsActionLabel = $derived.by(() => {
    const j = exportCurrent;
    if (!j) return 'Select';
    if (exportBusy[j.id]) return 'Working…';
    if (j.status === 'done' && !j.blobsFreed) {
      if (j.platform === 'ps2') return exportFiled[j.id] ? 'Play' : 'Add to PS2 library';
      if (j.platform === 'android') return androidBuildForExport(j) ? 'Play on Mobile' : 'Install';
      return 'Download';
    }
    if (j.status === 'failed' && j.log) return 'Show log';
    if (exportJobWaiting(j)) return 'Cancel';
    return j.status === 'building' ? 'Building…' : 'Dismiss';
  });

  function setExportBusy(job, text) {
    if (text) exportBusy = { ...exportBusy, [job.id]: text };
    else {
      const next = { ...exportBusy };
      delete next[job.id];
      exportBusy = next;
    }
  }
  const exportMb = (n) => (n / 1048576).toFixed(1);

  // A on a row: collect a finished build (a PS2 disc is filed in the
  // PlayStation 2 shelf, anything else downloads — on Android an .apk goes on
  // to the installer), read a failure's log, cancel a job still waiting, or
  // dismiss what is left.
  async function activateExport(i) {
    const job = exportJobs[i];
    if (!job) return;
    exportsSel = i;
    if (exportBusy[job.id]) return;
    sfx.enter();
    if (job.status === 'done' && !job.blobsFreed) {
      // An Android build this desktop made is already on its Mobile shelf
      // (the APK landed in this machine's build tree): A plays it there.
      const apk = androidBuildForExport(job);
      if (apk) { screen = 'games'; secSel = Math.max(SECTIONS.findIndex((s) => s.id === 'mobile'), 0); stripFocus = false; playAndroidBuild(apk); return; }
      if (job.platform !== 'ps2') await downloadExport(job);
      else if (exportFiled[job.id]) await playFiledExport(job);
      else await fileExportToPs2(job);
      return;
    }
    if (job.status === 'failed' && job.log) { alert(job.log); return; }
    if (exportJobWaiting(job)) {
      try {
        showToast((await cancelExportJob(job.code, job.id)) ? 'Cancelled.' : 'Too late — the desktop already picked it up.');
      } catch (e) { showToast('Could not cancel: ' + (e?.message || e)); }
      return;
    }
    if (job.status !== 'building') dismissExport(job);
  }

  async function dismissExport(job) {
    delete exportSeen[job.id];
    await dismissExportJob(job.code, job.id);
    if (exportsSel > 0 && exportsSel >= exportJobs.length - 1) exportsSel = exportJobs.length - 2;
  }

  async function downloadExport(job) {
    const arts = job.artifacts || [];
    // The app itself first (.apk / .exe / .AppImage); a USB folder is a
    // second artifact the editor's own panel offers separately.
    let index = arts.findIndex((a) => a.kind !== 'usb-zip' && a.kind !== 'zip');
    if (index < 0) index = 0;
    const art = arts[index];
    if (!art) { showToast('That build has nothing to download.'); return; }
    setExportBusy(job, '0 / ' + exportMb(art.size) + ' MB');
    try {
      const blob = await fetchQueuedArtifact(job, index, (got, total) => setExportBusy(job, exportMb(got) + ' / ' + exportMb(total) + ' MB'));
      downloadBlob(blob, art.name);
      markExportReceived(job.code, job.id);
      showToast(art.kind === 'apk'
        ? art.name + ' downloaded — open it from your downloads to install.'
        : art.name + ' downloaded.');
    } catch (e) {
      showToast('Could not fetch ' + art.name + ': ' + (e?.message || e));
    } finally {
      setExportBusy(job, '');
    }
  }

  // The same hand-off the editor's "→ PS2 LIBRARY" makes: install the core if
  // it is not here, file the disc, and let the PlayStation 2 section show it.
  async function fileExportToPs2(job) {
    const disc = ps2DiscArtifact(job);
    if (!disc) { showToast('That build has no disc image.'); return; }
    setExportBusy(job, '0 / ' + exportMb(disc.artifact.size) + ' MB');
    try {
      const blob = await fetchQueuedArtifact(job, disc.index, (got, total) => setExportBusy(job, exportMb(got) + ' / ' + exportMb(total) + ' MB'));
      await ensurePs2Core((step) => setExportBusy(job, step));
      const record = await addPs2Game({ name: job.level, blob, source: 'built on ' + (job.workerName || 'the desktop'), web: job.web });
      exportFiled = { ...exportFiled, [job.id]: record.id };
      markExportReceived(job.code, job.id);
      // ensurePs2Core wrote the installed set to storage; merge it into this
      // tab's copy the way installCore does, so the section appears at once.
      emuInstalled = [...new Set([...loadInstalledEmus(), 'ps2'])];
      persistEmus();
      await pushEmuState();
      const core = emuCores.find((c) => c.id === 'ps2');
      if (core && emuManifests[core.id] === undefined) loadEmuManifest(core);
      await refreshPs2Local();
      showToast('"' + record.name + '" is in the PS2 library — see the PLAYSTATION 2 section, or press A to play it.');
    } catch (e) {
      showToast('Could not add it: ' + (e?.message || e));
    } finally {
      setExportBusy(job, '');
    }
  }

  async function playFiledExport(job) {
    try {
      const record = await getPs2Game(exportFiled[job.id]);
      if (!record) { showToast('That game is no longer in the library.'); return; }
      playPs2Record(record);
    } catch (e) {
      showToast('Could not start the PS2 game: ' + (e?.message || e));
    }
  }

  let SETTINGS_ITEMS = $derived([
    {
      id: 'theme',
      label: 'THEME',
      sub: THEMES.map((t) => (t.id === tweaks.theme ? `[ ${t.label} ]` : t.label)).join('  ·  '),
    },
    {
      id: 'avatar',
      label: 'AVATAR',
      sub: (AVATARS.includes(avatar) ? AVATARS : [avatar, ...AVATARS]).map((a) => (a === avatar ? `[ ${a} ]` : a)).join('  ') + '  ·  or type one',
    },
    {
      id: 'emulators',
      label: 'EMULATORS',
      sub: installedCores.length
        ? installedCores.map((c) => c.mark).join('  ·  ')
        : 'none installed  ·  add a console',
    },
    {
      id: 'exports',
      label: 'EXPORTS',
      sub: exportsSummary,
    },
    // The watch music remote: a paired watchAmp picking the song the docked
    // music player plays (static/watch-music.js). The row carries the code.
    {
      id: 'watch-music',
      label: 'WATCH REMOTE',
      sub: watchMusicOn
        ? 'ON  ·  code ' + formatWatchCode(watchMusicCode) + '  ·  type it into watchAmp → ♪ Desktop music'
        : 'OFF  ·  a paired watch picks what the music player plays',
    },
    // The on-screen pad for when no controller is connected — offered wherever
    // there is a touchscreen to put it on (see "Touch Controller").
    ...(isTouch || secondScreen?.available
      ? [{
        id: 'touchpad',
        label: 'TOUCH CONTROLLER',
        sub: touchPadPref
          ? 'ON  ·  no pad connected → the touchscreen is the pad'
          : 'OFF  ·  games wait for a real pad',
      }]
      : []),
    // ...and, on the desktop launcher, the built-in screen as that pad while a
    // monitor shows the game. Game Mode says why it cannot.
    ...(secondScreen?.available || /Game Mode/.test(secondScreen?.reason || '')
      ? [{
        id: 'touchpad-screen',
        label: 'CONTROLLER SCREEN',
        sub: !secondScreen?.available
          ? secondScreen.reason
          : touchPadScreenPref
          ? 'ON  ·  monitor connected → game there, controller on the built-in screen'
          : 'OFF  ·  the controller stays over the game',
      }]
      : []),
    // Only a local install is a build server (see refreshBuilder).
    ...(builder ? [{ id: 'builder', label: 'BUILD SERVER', sub: builderSummary }] : []),
    // ...and only a packaged launcher has a file to add (see refreshSteam).
    ...(steam ? [{ id: 'steam', label: 'ADD TO STEAM', sub: steamSummary }] : []),
    // Starred games as Steam entries of their own, wherever Steam is here.
    ...(steamFavs ? [{ id: 'steam-favs', label: 'STEAM FAVORITES', sub: steamFavsSummary }] : []),
    // The Steam build's member packs: what it left out, and the way back in.
    ...(members ? [{ id: 'members', label: 'MEMBER FILES', sub: membersSummary }] : []),
    // ...and only one that armed an updater has a channel to report.
    ...(updates ? [{ id: 'updates', label: 'UPDATES', sub: updatesSummary }] : []),
    // Last, and unconditional: every copy — hosted tab, source checkout,
    // packaged launcher — is some build of something, and this is the line a
    // bug report is read out of.
    { id: 'version', label: 'VERSION', sub: versionSummary },
  ]);
  let settingsSel = $state(0);
  let settingsRowEls = $state([]);
  // The catalog's own games. Reassigning manifestGames re-derives this; the
  // rendered Games list is gamesRows below, which puts the installed eShop
  // builds and the way into the shop after these.
  let GAMES = $derived([...manifestGames]);

  // ─── eShop ─────────────────────────────────────────────────────────────────
  // The global game list: data/eshop.json (baked into games.manifest.json) plus
  // whatever the level editor has published to the database, merged and
  // normalised by static/eshop-library.js. Two kinds of entry, two kinds of
  // install: a WEB build (a zip of a browser game) is unpacked into Cache
  // Storage and served same-origin under /eshop/<id>/ by emu-sw.js — it then
  // graduates into the Games list as a row of its own; a DEZA game (a Dezaemon
  // 2 .sav) is filed on the local shelf (static/deza-shelf.js), where the
  // coverflow and the editor's LOAD GAME drawer both read it.
  let eshopEntries = $state([]);     // the merged catalog, in catalog order
  let eshopErrors = $state([]);      // one line per source that did not answer
  let eshopLoaded = $state(false);   // the first read has finished (either way)
  let eshopOffline = $state(false);  // NEITHER source answered on the last read
  let eshopLoading = false;          // in-flight guard; nothing renders off it
  // id -> { busy, pct, label, err, updateAvailable, installedSha, latestSha }
  let eshopStatus = $state({});
  // id -> { kind, source, shelfId } for every installed game. Rebuilt from the
  // stores (Cache Storage, the shelf) rather than remembered, so an install the
  // editor made from its own frame shows up here too.
  let eshopInstalled = $state({});
  let eshopSel = $state(0);
  let eshopRowEls = $state([]);
  // Which screen B returns to: the shop is reachable from the main menu and
  // from the trailing ESHOP row of the Games list.
  let eshopFrom = $state('dashboard');
  // Ids whose GitHub head was compared this session. api.github.com allows 60
  // unauthenticated calls an hour, so one per installed game per session, and
  // again after that game is (re)installed.
  const eshopUpdatesChecked = new Set();

  // Keyed by id in the markup, so a catalog that ever handed two rows the same
  // id would throw at render — dedupe here as the belt to the library's braces.
  let eshopCatalogRows = $derived.by(() => {
    const seen = new Set();
    return eshopEntries.filter((g) => {
      if (!g || !g.id || seen.has(g.id)) return false;
      seen.add(g.id);
      return true;
    });
  });

  // ─── DEBUG games ──────────────────────────────────────────────────────────
  // A game whose status is DEBUG is not in the shop at all unless debug is on,
  // and does not appear on a console shelf either once installed. It is the
  // status itself that hides it, so a future one needs no code here.
  //
  // Same flag the engine comparison already reads (see
  // static/phaser-plugins/engine-compare.js): `?debug=1` in the URL, or
  // localStorage['shmupx-debug']. The URL SEEDS the store rather than replacing
  // it, because the packaged launcher opens at the server root with no query
  // string and no address bar (desktop.ts) — a flag that lived only in the URL
  // could never be switched on there, and `?debug=0` is the only way back off
  // in that window.
  //
  // Read once at boot, like padDebugOn: turning it on takes a reload, which is
  // how every other ?flag=1 in this launcher already behaves. It hides rows
  // from a screen; it is not a secret — data/eshop.json is served to anyone.
  const DEBUG_STATUS = 'DEBUG';
  const DEBUG_KEY = 'shmupx-debug';
  function readDebugFlag() {
    const q = qs('debug');
    if (q === '1' || q === '0') {
      try {
        if (q === '1') localStorage.setItem(DEBUG_KEY, '1');
        else localStorage.removeItem(DEBUG_KEY);
      } catch (_) { /* storage blocked — the URL still holds for this session */ }
      return q === '1';
    }
    try { return localStorage.getItem(DEBUG_KEY) === '1'; } catch (_) { return false; }
  }
  const debugOn = readDebugFlag();
  const isDebugEntry = (g) => String(g?.status || '') === DEBUG_STATUS;
  /** The rows a non-debug launcher is allowed to see. */
  const withoutDebug = (rows) =>
    debugOn ? rows : (rows || []).filter((g) => !isDebugEntry(g));

  // ─── Release status, and the filter over it ───────────────────────────────
  // A game's status — RELEASED, EARLY_ACCESS, … — comes off its catalog row,
  // or its own codemonkey.json (static/eshop-library.js reads that off the
  // repo), or its install record when the catalog is unreachable; a blank one
  // reads as RELEASED. The filter's choices are whatever statuses the catalog
  // actually holds. ◀ ▶ (this screen's horizontal axis, or F on a keyboard)
  // cycles it and the chips in the header pick one; ALL is the default and
  // nothing is remembered between visits.
  let eshopFilter = $state('ALL');
  function eshopStatusOf(g) {
    return (g && (g.status || eshopInstalled[g.id]?.source?.status)) || '';
  }
  const eshopStatusKey = (g) => eshopStatusOf(g) || 'RELEASED';
  // How many can play: the catalog row's word (a web build's `players`, a
  // published cart's game-mode bit recorded at publish), or — for a Dezaemon
  // game on the shelf — what the shelf read off the cart itself. 0 = unknown,
  // and unknown is not two-player: the 2P chip lists games that say so.
  function eshopPlayersOf(g) {
    return (g && (g.players || eshopInstalled[g.id]?.players)) || 0;
  }
  const eshopTwoPlayer = (g) => eshopPlayersOf(g) >= 2;
  let eshopHasTwoPlayer = $derived(eshopCatalogRows.some(eshopTwoPlayer));
  // The chips: ALL, then 2P (when any game is), then the statuses. 2P sits
  // beside ALL so the automatic flip below reads as one switch.
  let eshopFilters = $derived.by(() => {
    const seen = new Set(eshopCatalogRows.map(eshopStatusKey));
    const rest = [...seen].filter((s) => s !== 'RELEASED').sort();
    return ['ALL', ...(eshopHasTwoPlayer ? ['2P'] : []), ...(seen.has('RELEASED') ? ['RELEASED'] : []), ...rest];
  });
  // A filter whose games have left the catalog shows everything again.
  let eshopRows = $derived(
    eshopFilter === 'ALL' || !eshopFilters.includes(eshopFilter)
      ? eshopCatalogRows
      : eshopFilter === '2P'
        ? eshopCatalogRows.filter(eshopTwoPlayer)
        : eshopCatalogRows.filter((g) => eshopStatusKey(g) === eshopFilter)
  );
  // `keep` holds the highlighted game across the change where it survives —
  // what an automatic trim wants, so a press meant for the row under the
  // cursor cannot land on whatever slid into its place.
  function eshopApplyFilter(f, keep) {
    if (!eshopFilters.includes(f) || f === eshopFilter) return false;
    const wasId = keep ? eshopCurrent?.id : null;
    eshopFilter = f;
    const next = wasId ? eshopRows.findIndex((g) => g.id === wasId) : -1;
    eshopSel = next >= 0 ? next : 0;
    sfx.nav();
    return true;
  }
  // A filter picked by hand (a chip, ◀ ▶, F) wins over the automatic 2P
  // trim, and brings the chips back out so the choice can be seen.
  function eshopSetFilter(f) {
    eshopFilterAuto = filterPickedByHand(eshopFilterAuto);
    eshopChipsTucked = false;
    eshopApplyFilter(f);
  }
  function eshopCycleFilter(dir) {
    const i = Math.max(0, eshopFilters.indexOf(eshopFilter));
    const n = eshopFilters.length;
    eshopSetFilter(eshopFilters[(i + dir + n) % n]);
  }

  // ─── Two players at the launcher, and the 2P trim ────────────────────────
  // pollPad feeds every controller it sees to static/two-player-presence.js;
  // its verdict — two used pads, or a Legion Go's two halves both in hand —
  // trims the shop to two-player games by itself. The first time that ever
  // happens the chips do it in front of the player (ALL lit, a beat, 2P lit,
  // the list shorter) and then tuck away; afterwards it is silent. The
  // verdict also opens 2028.Ai's two-player gate for two real pads
  // (cmg-players-set), the way Split Controller mode opens it for halves.
  const TWO_PLAYER_SEEN_KEY = 'cmg-2p-filter-seen';
  const presence = createPresence();
  let twoPlayers = $state({ two: false, pads: 0, halves: false });
  let eshopFilterAuto = createFilterAuto();
  let eshopChipsTucked = $state(false);
  // Read once (this runs every animation frame) and remembered in the tab: a
  // browser that cannot store it shows the reveal rather than trimming behind
  // the player's back — the one thing the reveal exists to prevent.
  let twoPlayerSeen = null;
  function twoPlayerFilterSeen() {
    if (twoPlayerSeen === null) {
      try { twoPlayerSeen = localStorage.getItem(TWO_PLAYER_SEEN_KEY) === '1'; } catch (_) { twoPlayerSeen = false; }
    }
    return twoPlayerSeen;
  }
  function markTwoPlayerFilterSeen() {
    twoPlayerSeen = true;
    try { localStorage.setItem(TWO_PLAYER_SEEN_KEY, '1'); } catch (_) { /* ignore */ }
  }
  // One poll: note the pads, take the verdict, step the filter.
  function noteTwoPlayers(pads, now) {
    // The halves count only while they ARE two pads — Split Controller mode
    // live — and only on the split view's claim (the View tap) or both
    // sticks at once. A solo player's D-pad-then-A is not two players.
    const split = splitPadsOn && !legionFpsMode;
    let targets = null;
    let claimed = false;
    if (legionDetected) {
      try {
        const compat = window.CMGGamepadCompat;
        targets = new Set(compat?.splitTargets?.(pads) || []);
        claimed = !!compat?.splitStatus?.().some((s) => s.claimed);
      } catch (_) { targets = null; }
    }
    notePad(presence, pads, now, {
      legion: legionDetected,
      split,
      claimed,
      isLegionPad: (p) => !targets || targets.has(p.index),
      fps: legionFpsMode,
    });
    const v = twoPlayerVerdict(presence, now, { split, fps: legionFpsMode });
    if (v.two !== twoPlayers.two || v.pads !== twoPlayers.pads || v.halves !== twoPlayers.halves) twoPlayers = v;
    const { state, actions } = stepFilterAuto(eshopFilterAuto, {
      two: v.two,
      has2P: eshopHasTwoPlayer,
      onScreen: screen === 'eshop' && !gameOn,
      filter: eshopFilter,
      seen: twoPlayerFilterSeen(),
      now,
    });
    eshopFilterAuto = state;
    if (actions.showChips) eshopChipsTucked = false;
    if (actions.setFilter) eshopApplyFilter(actions.setFilter, true);
    if (actions.markSeen) markTwoPlayerFilterSeen();
    if (actions.hideChips) eshopChipsTucked = true;
  }
  // Tell the running game about two real pads (halves go by cmg-splitpads-set).
  function applyTwoPlayers() {
    const iframe = document.getElementById('gameframe') ||
      document.querySelector('.game-iframe iframe');
    const w = iframe && iframe.contentWindow;
    if (!w) return;
    try { w.postMessage({ type: 'cmg-players-set', value: twoPlayers.pads >= 2 ? 2 : 1 }, '*'); } catch (_) { /* ignore */ }
  }
  $effect(() => {
    void twoPlayers.pads;
    if (gameOn) applyTwoPlayers();
  });

  function setEshopStatus(id, patch) {
    eshopStatus = { ...eshopStatus, [id]: { ...(eshopStatus[id] || {}), ...patch } };
  }

  // Cover art for the published Dezaemon games, which have no icon of their
  // own: the database keeps each under its own node, so they are read one at
  // a time and only while the shop is on screen. id -> data URL | null (no art
  // or a failed read — either way, the row keeps its initials).
  let eshopCovers = $state({});
  const eshopCoverPending = new Set();
  function fetchEshopCover(g) {
    if (!g || g.icon || !g.hasCover || g.id in eshopCovers || eshopCoverPending.has(g.id)) return;
    eshopCoverPending.add(g.id);
    loadEshopCover($state.snapshot(g))
      .then((url) => { eshopCovers = { ...eshopCovers, [g.id]: typeof url === 'string' && url ? url : null }; })
      .catch(() => { eshopCovers = { ...eshopCovers, [g.id]: null }; })
      .finally(() => eshopCoverPending.delete(g.id));
  }
  $effect(() => {
    if (screen !== 'eshop') return;
    for (const g of eshopRows) fetchEshopCover(g);
  });
  // Never coverUrl directly: for a published game that is the database's JSON
  // node, not an image — loadEshopCover is what turns it into one.
  function eshopIcon(g) {
    return g?.icon || eshopCovers[g?.id] || null;
  }

  async function refreshEshop() {
    if (eshopLoading) return;
    eshopLoading = true;
    try {
      const { entries, errors, offline } = await loadEshopCatalog();
      // Gated here, at the one assignment to eshopEntries, rather than at
      // eshopCatalogRows: refreshEshopInstalled reads eshopEntries directly, so
      // a DEBUG install would otherwise still be counted in "N installed".
      // loadEshopCatalog has already applied each game's codemonkey.json, so a
      // status that came from the build rather than the row is stamped by now.
      eshopEntries = withoutDebug(Array.isArray(entries) ? entries : []);
      eshopErrors = (Array.isArray(errors) ? errors : []).map((e) => String(e?.message || e));
      // The library's verdict, not "no rows": one source answering with an
      // empty list is a quiet shop, not an offline one.
      eshopOffline = !!offline;
    } catch (e) {
      // Keep whatever the last read gave us; only the note changes.
      eshopErrors = [String(e?.message || e)];
      eshopOffline = true;
    } finally {
      eshopLoaded = true;
      eshopLoading = false;
    }
    await refreshEshopInstalled();
  }

  // What is installed, read back from the stores. Plain copies go to the
  // library: it may stamp `.state` on what it is handed, and a $state proxy
  // has no business being written to from outside.
  async function refreshEshopInstalled() {
    const next = {};
    try {
      const rows = await installedWebGames(eshopEntries.map((g) => $state.snapshot(g)));
      for (const g of rows || []) next[g.id] = { kind: 'web', source: g.state?.source || null };
    } catch (_) { /* no Cache Storage — nothing web is installed */ }
    try {
      for (const rec of (await installedDezaGames()) || []) {
        if (rec?.eshopId) next[rec.eshopId] = { kind: 'deza', shelfId: rec.id, players: Number(rec.players) || 0 };
      }
    } catch (_) { /* no IndexedDB — nothing deza is installed */ }
    try {
      for (const rec of (await installedArcadeGames()) || []) {
        next[rec.id] = { kind: 'arcade', core: rec.core, rom: rec.rom, players: Number(rec.players) || 0 };
      }
    } catch (_) { /* no localStorage — nothing arcade is installed */ }
    eshopInstalled = next;
    checkEshopUpdates();
  }

  // Compare each installed web build against its repo's head, once. Only a
  // known-and-different sha (or a catalog whose download URL / date moved on)
  // flags UPDATE — the library keeps a missing baseline quiet.
  function checkEshopUpdates() {
    for (const g of eshopCatalogRows) {
      if (g.kind !== 'web' || !eshopInstalled[g.id] || eshopUpdatesChecked.has(g.id)) continue;
      eshopUpdatesChecked.add(g.id);
      checkWebUpdate($state.snapshot(g)).then((r) => {
        if (!r) return;
        setEshopStatus(g.id, {
          updateAvailable: !!r.updateAvailable,
          installedSha: r.installedSha || null,
          latestSha: r.latestSha || null,
        });
      }).catch(() => { /* offline or rate-limited — stays INSTALLED */ });
    }
  }

  // The row vocabulary. Kind chip + net badge, same GET / ⬇ / INSTALLED / RETRY
  // set the Emulators screen uses, plus UPDATE when a newer build is known.
  function eshopBadge(g) {
    const st = eshopStatus[g.id];
    if (st?.busy) return { cls: 'dl', text: '⬇ ' + (st.pct || 0) + '%' };
    if (st?.err) return { cls: 'err', text: '! RETRY' };
    if (eshopInstalled[g.id]) {
      return st?.updateAvailable ? { cls: 'upd', text: 'UPDATE' } : { cls: 'ok', text: 'INSTALLED' };
    }
    return { cls: 'get', text: 'GET ⬇' };
  }
  function eshopKindLabel(g) {
    if (g?.kind === 'deza') return 'DEZA';
    if (g?.kind === 'arcade') return 'ARCADE';
    return 'WEB';
  }
  function eshopTypeLabel(g) {
    if (!g) return '—';
    if (g.kind === 'deza') return 'DEZA / .SAV';
    if (g.kind === 'arcade') return 'ARCADE / ' + String(g.rom || 'MAME').toUpperCase();
    return 'WEB / ' + (g.source === 'github' ? 'GITHUB' : 'ZIP');
  }
  // Where a game came from, for the disc panel and the graduated row's sub:
  // the repo for a GitHub build, the host for a plain zip, the editor for a
  // published cart.
  // A row's second line. Who made the game leads it — the listing's `author`,
  // which a published Dezaemon game takes from its cart's staff roll — because
  // the line is cut with an ellipsis and the name is the part worth keeping.
  function eshopRowSub(g) {
    const what = g.sub || eshopSourceLabel(g);
    return g.author ? 'by ' + g.author + ' · ' + what : what;
  }

  function eshopSourceLabel(g) {
    if (!g) return '—';
    if (g.origin === 'rtdb' || g.source === 'editor') return 'published from the editor';
    const r = githubRepo(g);
    if (r) return r.owner + '/' + r.repo;
    try {
      const u = new URL(g.downloadUrl || g.streamUrl || g.sav || '', window.location.origin);
      return u.origin === window.location.origin ? 'shmupx' : u.host;
    } catch (_) { return '—'; }
  }

  // Install (or, with force, reinstall — that is what UPDATE is). Progress
  // rides on the row badge; the result on a toast. A web build launches the
  // moment it is in, since the A that installed it meant "play"; a deza game
  // goes to the shelf and says so. A failure flags the row RETRY and leaves
  // whatever was installed before in place.
  async function eshopInstall(g, { launch = true, force = false } = {}) {
    const id = g.id;
    if (eshopStatus[id]?.busy) return;
    setEshopStatus(id, { busy: true, pct: 0, label: '', err: '' });
    const onProgress = (pct, label) => setEshopStatus(id, {
      busy: true,
      pct: Math.max(0, Math.min(100, Math.round(Number(pct) || 0))),
      label: typeof label === 'string' ? label : '',
    });
    const entry = $state.snapshot(g);
    try {
      if (g.kind === 'deza') await installDezaGame(entry, { onProgress });
      else if (g.kind === 'arcade') await installArcadeGame(entry, { onProgress });
      else await installWebGame(entry, { onProgress, force: force || !!eshopInstalled[id] });
      eshopUpdatesChecked.delete(id);
      setEshopStatus(id, { busy: false, pct: 100, err: '', updateAvailable: false });
      await refreshEshopInstalled();
      if (g.kind === 'deza') {
        refreshDezaShelf();
        showToast(g.name + ': ON THE SHELF');
      } else if (g.kind === 'arcade') {
        // installArcadeGame wrote the core into storage; merge it into this
        // tab's copy the way the PS2 export hand-off does, so the section
        // appears without a reload.
        const core = String(entry.core || '');
        emuInstalled = [...new Set([...loadInstalledEmus(), core])];
        persistEmus();
        await pushEmuState();
        const c = emuCores.find((x) => x.id === core);
        if (c && emuManifests[c.id] === undefined) loadEmuManifest(c);
        await refreshArcadeLocal();
        showToast(g.name + ' is in the ' + (c?.title || core.toUpperCase()) + ' section — press A there to play it.');
      } else {
        // A build whose row names a `shelf` lists in that console's section
        // rather than under Games, so the section has to exist: the core goes
        // in the way the PS2 export hand-off puts it in. Before the launch,
        // so the shelf is there when the game is left.
        if (entry.shelf) await shelveEshopWeb(g);
        if (launch && !gameOn) {
          // The A that started the install meant "play" — unless something
          // else has been launched in the meantime, which the new build must
          // not shove out of the frame.
          launchEshopWeb(g);
        } else if (gameOn && typeof gameSrc === 'string' && gameSrc.startsWith(ESHOP_PREFIX + id + '/')) {
          // Updated the game that is on screen — bring the new build up.
          const iframe = document.getElementById('gameframe');
          try { if (iframe) iframe.src = entryUrl(g); } catch (_) { /* ignore */ }
        }
      }
    } catch (e) {
      const msg = e?.message || String(e);
      setEshopStatus(id, { busy: false, err: msg });
      showToast(g.name + ': ' + msg);
    }
  }
  // Put the core a shelved web build lists under into the installed set, the
  // way fileExportToPs2 does for a disc: ensureEmuCore records it, hands the
  // worker its prefixes and warms the player page — the core's wasm stays
  // lazy, so a browser build costs no 30 MB download it will never run on.
  // A core that will not go in is a toast, not a failed install: the build
  // has landed, and eshopWebGames keeps it on the Games list until the
  // section exists (see shelvedElsewhere).
  async function shelveEshopWeb(g) {
    const shelf = String(g.shelf || '');
    const core = emuCores.find((c) => c.id === shelf);
    const section = core?.title || shelf.toUpperCase();
    try {
      await ensureEmuCore(shelf, core?.name || shelf.toUpperCase(), (step) => {
        setEshopStatus(g.id, { busy: true, pct: 100, label: String(step || '').toUpperCase() });
      });
      emuInstalled = [...new Set([...loadInstalledEmus(), shelf])];
      persistEmus();
      await pushEmuState();
      if (core && emuManifests[core.id] === undefined) loadEmuManifest(core);
      showToast(g.name + ' is in the ' + section + ' section — press A there to play it.');
    } catch (e) {
      showToast(g.name + ': installed, but the ' + section + ' section could not be added — ' + (e?.message || e));
    } finally {
      setEshopStatus(g.id, { busy: false, pct: 100, label: '' });
    }
  }
  function eshopUpdate(g) {
    if (!g || eshopStatus[g.id]?.busy) return;
    sfx.enter();
    eshopInstall(g, { launch: false, force: true });
  }
  // Confirm-free, like the emulator rows: the ✕ IS the confirmation, and a
  // reinstall is one press away on the shop screen.
  async function eshopUninstall(g) {
    const id = g?.id;
    if (!id || eshopStatus[id]?.busy) return;
    sfx.back();
    try {
      if (g.kind === 'deza') await uninstallDezaGame(id);
      else if (g.kind === 'arcade') await uninstallArcadeGame(id);
      else await uninstallWebGame(id);
    } catch (e) {
      showToast(g.name + ': could not uninstall — ' + (e?.message || e));
    }
    const s = { ...eshopStatus }; delete s[id]; eshopStatus = s;
    eshopUpdatesChecked.delete(id);
    await refreshEshopInstalled();
    if (g.kind === 'deza') refreshDezaShelf();
    // The core stays installed — its section may still hold the mirror's own
    // games — so only the board leaves.
    if (g.kind === 'arcade') await refreshArcadeLocal();
  }

  // A web build runs from its install: entryUrl is root-relative
  // ("/eshop/<id>/<entry>") and the worker answers it from Cache Storage, so
  // the frame is same-origin and the launcher's mapped pad input reaches it.
  // Per-game capabilities come off the catalog entry exactly as they do for a
  // manifest game.
  function launchEshopWeb(g) {
    if (!g) return;
    sfx.enter();
    chromeDismissed = false;
    frameUrl = null;
    rowPressCancel();
    initTwinStick(g.id, g);
    initTouchControls(g.id, g);
    initSplitPads(g.id, g);
    osdLevelEditor = g.levelEditor ? sanitizeLevelEditor(g.levelEditor, g.id) : null;
    gameSrc = entryUrl(g);
    setTimeout(() => { gameOn = true; }, 30);
  }
  // A Dezaemon game plays through the level editor's instant-play hand-off —
  // the road the coverflow already takes for a community cart — with
  // &playExport=<shelfId> in place of &play=<slug>, so the editor reads the
  // local shelf instead of the database. Launched as the shelf-owning catalog
  // entry (shmupX) so its capabilities stay keyed to it.
  //
  // opts.version ("og" | "mod") rides along as &version=, which the editor
  // hands on to the runtime with the game (see versionPlayParams in the editor
  // and versionParams in deza-shelf.js).
  // opts.edit swaps &playExport= for &editExport=: the same record, opened in
  // the editor rather than played.
  function launchDezaShelfGame(shelfId, opts) {
    if (!shelfId) return;
    const owner = GAMES.find((g) => rowHasSavPicker({ g })) || null;
    let url;
    try {
      const u = new URL(owner?.url || '/editor/?game=2028-ai', window.location.origin);
      u.searchParams.set(opts?.edit ? 'editExport' : 'playExport', shelfId);
      if (!opts?.edit && normalizeVersion(opts?.version)) u.searchParams.set('version', normalizeVersion(opts.version));
      url = u.pathname + u.search + u.hash;
    } catch (_) { return; }
    if (owner) { launchGame(owner.id, url); return; }
    sfx.enter();
    chromeDismissed = false;
    frameUrl = null;
    gameSrc = url;
    setTimeout(() => { gameOn = true; }, 30);
  }

  function activateEshop(i) {
    const g = eshopRows[i];
    if (!g) return;
    eshopSel = i;
    if (eshopStatus[g.id]?.busy) return;
    sfx.enter();
    // A on a flagged row retries the install, as on the Emulators screen.
    if (eshopInstalled[g.id] && !eshopStatus[g.id]?.err) {
      if (g.kind === 'deza') launchDezaShelfGame(eshopInstalled[g.id].shelfId);
      else if (g.kind === 'arcade') launchArcadeBoard(arcadeLocal.find((r) => r.id === g.id) || null);
      else launchEshopWeb(g);
      return;
    }
    eshopInstall(g);
  }

  function openEshop(from) {
    eshopFrom = from === 'games' ? 'games' : 'dashboard';
    screen = 'eshop';
    // Re-read on every visit: the editor may have published since boot, and a
    // catalog that was offline the first time deserves another go.
    refreshEshop();
  }

  // The row an eShop action applies to from the pad or the keyboard: the shop
  // screen's own row, or an installed build's row — in the Games list, or in
  // the console section its catalog row shelves it on (eshopShelfRows).
  function eshopRowInFocus() {
    if (gameOn) return null;
    if (screen === 'eshop') return eshopCurrent || null;
    if (screen === 'games' && !stripOn && curRow?.kind === 'eshop-web') return curRow.g;
    return null;
  }
  function actEshopUpdate() {
    const g = eshopRowInFocus();
    if (!g || !eshopInstalled[g.id] || !eshopStatus[g.id]?.updateAvailable) return false;
    eshopUpdate(g);
    return true;
  }
  function actEshopUninstall() {
    const g = eshopRowInFocus();
    if (!g || !eshopInstalled[g.id]) return false;
    eshopUninstall(g);
    return true;
  }

  let eshopCurrent = $derived(eshopRows[eshopSel]);
  let eshopCounterText = $derived(
    String(Math.min(eshopSel + 1, eshopRows.length)).padStart(2, '0') + ' / ' +
    String(eshopRows.length).padStart(2, '0')
  );
  let eshopStateLabel = $derived.by(() => {
    const g = eshopCurrent;
    if (!g) return !eshopLoaded ? 'READING…' : eshopOffline ? 'OFFLINE' : 'EMPTY';
    const st = eshopStatus[g.id];
    if (st?.busy) return 'INSTALLING ' + (st.pct || 0) + '%' + (st.label ? ' · ' + st.label : '');
    if (st?.err) return st.err;
    if (eshopInstalled[g.id]) return st?.updateAvailable ? 'UPDATE AVAILABLE' : 'INSTALLED';
    return 'NOT INSTALLED';
  });
  let eshopActionLabel = $derived.by(() => {
    const g = eshopCurrent;
    if (!g) return 'Select';
    const st = eshopStatus[g.id];
    if (st?.busy) return 'Working…';
    if (st?.err) return 'Retry';
    if (eshopInstalled[g.id]) return g.kind === 'deza' ? 'Play' : 'Launch';
    return 'Get';
  });

  // Installed web builds graduate into the Games list, right under the
  // catalog: a game you installed is a game you own. Deduped against the
  // manifest so the keyed {#each} never sees one id twice.
  // An installed web build whose catalog row names a `shelf` — an emulator
  // core id — lists in THAT console's section instead (eshopShelfRows):
  // Sh'M↑ Party's PS2 port belongs beside the discs, not under the globe.
  // Only while the shelf's core is installed, though. Installing the build
  // puts the core in (shelveEshopWeb), and this is the guard for the time
  // that part did not take: a build is never on no list at all.
  function shelvedElsewhere(g) {
    return !!g.shelf && emuInstalled.includes(g.shelf);
  }
  // The eShop builds filed on one console: installed web entries whose row
  // says `shelf: <core id>`.
  function eshopShelfGames(coreId) {
    return eshopCatalogRows.filter((g) => g.kind === 'web' && g.shelf === coreId && !!eshopInstalled[g.id]);
  }
  let eshopWebGames = $derived(
    eshopCatalogRows.filter((g) =>
      g.kind === 'web' && !!eshopInstalled[g.id] && !manifestGames.some((m) => m.id === g.id) &&
      !shelvedElsewhere(g))
  );
  let eshopMenuSub = $derived(
    eshopCatalogRows.length ? eshopCatalogRows.length + ' games · get more' : (eshopLoaded && eshopOffline ? 'catalog offline · retry' : 'get more games')
  );
  // The rendered Games list: shmupX's own catalog, the installed eShop builds,
  // then the way into the shop as a trailing submenu-style row.
  let gamesRows = $derived([
    ...GAMES.map((g) => ({
      key: g.id, name: g.name, title: g.title, sub: g.sub,
      icon: g.icon, size: g.size, date: g.date,
      type: 'GAME / IFRAME',
      g,
    })),
    ...eshopWebGames.map((g) => ({
      key: g.id, name: g.name, title: g.title || String(g.name).toUpperCase(),
      sub: 'ESHOP // ' + eshopSourceLabel(g) + (eshopStatusOf(g) ? ' · ' + statusLabel(eshopStatusOf(g)) : ''),
      icon: g.icon || null, size: g.size || '— MB', date: g.date || '—',
      type: 'ESHOP / INSTALLED', kind: 'eshop-web',
      g,
    })),
    // The LIBRARY: this browser's shelf as cards. Listed only once the shelf
    // holds something, so a launcher that has imported nothing shows no door
    // onto an empty room.
    ...(library.cards.length ? [{
      key: 'library-menu', name: 'Library', title: 'LIBRARY', sub: libraryCountText.toLowerCase(),
      icon: null, size: '— MB', date: 'LOCAL', type: 'SHELF / LIBRARY',
      submenu: true, kind: 'library-menu',
    }] : []),
    {
      key: 'eshop-menu', name: 'eShop', title: 'ESHOP', sub: eshopMenuSub,
      icon: null, size: '— MB', date: 'NET', type: 'NET / ESHOP',
      submenu: true, kind: 'eshop-menu',
    },
  ]);
  function activateGamesRow(i) {
    const r = gamesRows[i];
    if (!r) return;
    if (r.kind === 'library-menu') { sfx.enter(); openLibrary(); return; }
    if (r.kind === 'eshop-menu') { sfx.enter(); openEshop('games'); return; }
    if (r.kind === 'eshop-web') { launchEshopWeb(r.g); return; }
    launchGame(r.g?.id);
  }

  // ─── The local Dezaemon shelf, for the coverflow ───────────────────────────
  // Every record on the shelf — this browser's own .sav exports and the eShop's
  // installed Dezaemon games — as light rows the coverflow can lead with. The
  // bytes stay in IndexedDB: a row carries the id the editor's hand-off wants
  // (&playExport=<shelfId>) and the cover art, nothing heavier.
  let dezaShelfRows = $state([]);
  function dezaShelfRowOf(rec) {
    const eshop = rec.source === 'eshop';
    const row = {
      local: true,
      shelfId: rec.id,
      // The picker keys, anchors and pins by slug; a shelf id always carries a
      // ":" and so can never collide with a database slug.
      slug: rec.id,
      file: rec.file || '',
      title: rec.title || rec.id,
      titleJa: '',
      developer: eshop ? 'ESHOP'
        : rec.source === 'mod' ? 'MOD OF ' + String(rec.parent?.title || '?').toUpperCase()
        : rec.source === 'import' ? 'IMPORTED'
        : 'YOUR EXPORT',
      developerJa: '',
      genre: rec.palette ? String(rec.palette).toUpperCase() + ' PALETTE' : '',
      hasCover: false,
      cover: typeof rec.cover === 'string' ? rec.cover : '',
      video: '',
      url: '',
      eshop,
    };
    row._hay = savFold([row.title, row.developer, row.genre, 'shelf local'].join(' '));
    return row;
  }
  async function refreshDezaShelf() {
    let recs = [];
    try { recs = (await listDezaShelf()) || []; } catch (_) { recs = []; }
    dezaShelfRows = recs.map(dezaShelfRowOf);
    libraryRows = recs.map(libraryRowOf);
    // Rows filed before covers existed still show the "YOUR EXPORT" text card.
    // Render their title screens from the carts themselves and re-file them;
    // each one that lands notifies the shelf, which brings us back through
    // here, so they fade in one by one. Free once the shelf is covered, and a
    // failure leaves the row exactly as it is (static/deza-shelf.js).
    backfillDezaShelfCovers().catch(() => {});
  }

  // ─── LIBRARY: the shelf as game cards ──────────────────────────────────────
  // The same records the coverflow leads with, laid out as cards that say
  // what a row cannot: which VERSION to run — OG, the cart as the Saturn
  // played it (a one-hit ship, no HUD, its own weapons), or MOD, where the web
  // runtime's parts cross over to it (LIBRARY_FEATURES: continues, the combo
  // multiplier, the HUD, hit points, a story where the game has one) — and,
  // for a mod, the game it was forked from. libraryCards() orders them: each
  // game, then its mods; the ribbon on a mod jumps to its parent and the
  // parent counts its mods. Reached from the Games list's LIBRARY row.
  //
  // Light rows only — the carts stay in IndexedDB, as they do for the
  // coverflow; a card carries the shelf id the editor's hand-off wants.
  let libraryRows = $state([]);
  function libraryRowOf(rec) {
    return {
      id: rec.id,
      title: rec.title || rec.id,
      source: rec.source || '',
      parent: rec.parent && typeof rec.parent === 'object' ? { id: rec.parent.id || '', title: rec.parent.title || '' } : null,
      changes: Number(rec.changes) || 0,
      stages: Number(rec.stats?.stages) || rec.report?.stages?.length || 0,
      bosses: Number(rec.stats?.bosses) || 0,
      savedAt: rec.savedAt || 0,
      palette: rec.palette || '',
      cover: typeof rec.cover === 'string' ? rec.cover : '',
      // Only a mod can carry a story: a cart has nowhere to keep one.
      hasStory: !!(rec.web && rec.web.storyData),
    };
  }
  let library = $derived(libraryCards(libraryRows));
  let libraryCountText = $derived(
    library.games + (library.games === 1 ? ' GAME · ' : ' GAMES · ') + library.mods + (library.mods === 1 ? ' MOD' : ' MODS')
  );
  let libSel = $state(0);
  let libCardEls = $state([]);
  let libraryCurrent = $derived(library.cards[libSel]);
  // The VERSION each game was last set to, by shelf id. A game nobody has
  // set runs its default (a mod on MOD, anything else on OG). A pick stored
  // as "reboot" — what MOD was called — still reads as MOD.
  const LIB_VERSIONS_KEY = 'cmg-library-versions';
  function loadLibVersions() {
    try {
      const raw = JSON.parse(localStorage.getItem(LIB_VERSIONS_KEY) || '{}');
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    } catch (_) { return {}; }
  }
  let libVersions = $state(loadLibVersions());
  function libVersionOf(c) {
    const v = c ? libVersions[c.id] : '';
    return normalizeVersion(v) || defaultVersionFor(c);
  }
  function setLibVersion(c, v) {
    if (!c || libVersionOf(c) === v) return;
    libVersions = { ...libVersions, [c.id]: v };
    try { localStorage.setItem(LIB_VERSIONS_KEY, JSON.stringify(libVersions)); } catch (_) { /* session-only pick */ }
    sfx.nav();
  }
  // What a card's chips show: the parts the selected version plays the cart
  // with — its own Dezaemon weapons in OG, every part in MOD. A story is the
  // one MOD cannot conjure for a game that has none, and the chip says so.
  function libFeats(c) {
    return versionFeatures(libVersionOf(c), 'deza').map((f) => ({ ...f, on: f.on && (f.id !== 'story' || c.hasStory) }));
  }
  function libVersionNote(c) {
    if (libVersionOf(c) !== 'mod') return 'OG · AS THE SATURN PLAYED IT · ONE-HIT SHIP, SCORE LINE ONLY';
    return c.hasStory ? 'MOD · EVERY PART CROSSES OVER' : 'MOD · EVERY PART CROSSES OVER · THIS GAME HAS NO STORY';
  }
  const LIB_KIND_TAG = { mod: 'MOD', import: 'IMPORTED', eshop: 'ESHOP', export: 'YOUR EXPORT' };
  function libAgo(ts) {
    if (!ts) return '';
    const min = Math.max(0, Math.round((Date.now() - ts) / 60000));
    if (min < 1) return 'JUST NOW';
    if (min < 60) return min + ' MIN AGO';
    if (min < 1440) return Math.round(min / 60) + ' H AGO';
    return Math.round(min / 1440) + ' D AGO';
  }
  function libMeta(c) {
    if (c.isMod) {
      return [c.changes + (c.changes === 1 ? ' CHANGE' : ' CHANGES'), libAgo(c.savedAt)].filter(Boolean).join(' · ');
    }
    const parts = [];
    if (c.stages) parts.push(c.stages + (c.stages === 1 ? ' STAGE' : ' STAGES'));
    if (c.bosses) parts.push(c.bosses + (c.bosses === 1 ? ' BOSS' : ' BOSSES'));
    parts.push(c.kind === 'import' ? 'FROM .SAV' : c.kind === 'eshop' ? 'FROM THE ESHOP' : 'BUILT HERE');
    return parts.join(' · ');
  }
  function libParentCover(c) {
    return c.parentId ? (library.cards.find((x) => x.id === c.parentId)?.cover || '') : '';
  }
  function openLibrary() {
    screen = 'library';
    libSel = Math.min(libSel, Math.max(library.cards.length - 1, 0));
    refreshDezaShelf();
  }
  function playLibraryCard(i) {
    const c = library.cards[i];
    if (!c) return;
    libSel = i;
    launchDezaShelfGame(c.id, { version: libVersionOf(c) });
  }
  function editLibraryCard(i) {
    const c = library.cards[i];
    if (!c) return;
    libSel = i;
    launchDezaShelfGame(c.id, { edit: true });
  }
  // The ribbon on a mod: put the cursor on the game it came from.
  function libJumpToParent(c) {
    const i = library.cards.findIndex((x) => x.id === c.parentId);
    if (i < 0) { sfx.back(); return; }
    libSel = i;
    sfx.nav();
  }
  let libraryActionLabel = $derived(
    libraryCurrent ? 'Play ' + (libVersionOf(libraryCurrent) === 'mod' ? 'Mod' : 'OG') : 'Select'
  );
  // The cards wrap into a grid (.lib-cards is flex-wrap), so the cursor moves
  // in two dimensions: ◀ ▶ step a card, ▲ ▼ step a ROW. The column count is
  // read off the rendered cards — however many share the first card's top
  // edge — so a phone's one-column shelf and a TV's three behave alike.
  // The VERSION switch, which used to sit on ◀ ▶, lives on X (FBTN_LEFT) now.
  function libCols() {
    const first = libCardEls[0];
    if (!first) return 1;
    const top = first.offsetTop;
    let n = 0;
    for (const el of libCardEls) {
      if (!el) continue;
      if (Math.abs(el.offsetTop - top) > 2) break;
      n++;
    }
    return Math.max(n, 1);
  }
  // ◀ ▶ walk the cards in reading order; a fresh press wraps at either end,
  // like every list here (see navMove).
  function libMoveH(dir, fresh = true) {
    const max = library.cards.length - 1;
    if (max < 0) return;
    let next = libSel + dir;
    if (next < 0) next = fresh && max > 0 ? max : 0;
    else if (next > max) next = fresh && max > 0 ? 0 : max;
    libSel = next;
  }
  // ▲ ▼ move a row. Off the bottom of a column that is shorter than the last
  // row lands on the last card; off the top or bottom edge a fresh press wraps
  // within the column, a held repeat parks at the edge.
  function libMove(dir, fresh = false) {
    const max = library.cards.length - 1;
    if (max < 0) return;
    const cols = libCols();
    const next = libSel + dir * cols;
    if (next >= 0 && next <= max) { libSel = next; return; }
    const col = libSel % cols;
    if (dir > 0) {
      // Is there a row below at all? Then its last card is the landing.
      const lastRow = Math.floor(max / cols);
      const row = Math.floor(libSel / cols);
      if (row < lastRow) { libSel = max; return; }
      if (fresh) libSel = col;
    } else if (fresh) {
      // The bottom-most card in this column.
      let bottom = col;
      while (bottom + cols <= max) bottom += cols;
      libSel = bottom;
    }
  }
  function libToggleVersion() {
    const c = libraryCurrent;
    if (!c) return;
    setLibVersion(c, libVersionOf(c) === 'mod' ? 'og' : 'mod');
    sfx.nav();
  }

  // --- online 2P presence -------------------------------------------------
  //
  // Which catalogue entries somebody is playing RIGHT NOW, so a row can say so
  // and launch straight into the game's own join panel. Keyed by the netplay
  // session's gameId, which for a shipped game is its catalogue id.
  //
  // Entirely optional: the client is imported lazily and every failure path
  // leaves this empty, so a launcher with no network looks exactly as it does
  // today.
  let liveRuns = $state({});
  let liveTotal = $state(null);
  let netplayApi = null;

  // A session is keyed by the LEVEL being played, not by a catalogue row —
  // shmupX's single entry covers every level its editor can open, so an exact
  // id match would never fire for it. So: an exact match wins where one exists
  // (a future catalogue entry that is one specific game), and otherwise any
  // live run counts toward the shmupX-hosted rows, which is what those rows
  // actually mean. External games get nothing, correctly: this launcher has no
  // idea what is happening inside somebody else's origin.
  function liveFor(row) {
    if (!row) return null;
    const exact = liveRuns[row.key];
    if (exact) return exact;
    const url = row.g && row.g.url;
    const ours = typeof url === 'string' && !/^https?:/i.test(url);
    return ours ? liveTotal : null;
  }

  async function initNetplayPresence() {
    try {
      const mod = await import('/netplay/shmupx-netplay.js');
      const opts = {};
      // Dev overrides, so a local SpacetimeDB can be pointed at without
      // touching the built defaults.
      const uri = qs('netplayUri');
      if (uri) opts.uri = uri;
      const db = qs('netplayDb');
      if (db) opts.moduleName = db;
      // No gameId filter: the launcher wants every game's runs at once.
      netplayApi = await mod.netplay(opts);
      if (!netplayApi) return;
      netplayApi.onSessions((rows) => {
        const next = {};
        let total = null;
        for (const r of rows) {
          const cur = next[r.gameId] || { count: 0, joinable: false };
          cur.count += 1;
          cur.joinable = cur.joinable || r.joinable;
          next[r.gameId] = cur;
          total = total || { count: 0, joinable: false };
          total.count += 1;
          total.joinable = total.joinable || r.joinable;
        }
        liveRuns = next;
        liveTotal = total;
      });
    } catch (err) {
      // No bundle (offline export), no network, no database — all the same.
      console.warn('[netplay] presence unavailable:', err && err.message ? err.message : err);
    }
  }

  function qs(name) {
    try {
      return new URLSearchParams(location.search).get(name);
    } catch (e) {
      return null;
    }
  }
  let isTouch = $state(false);
  let padHadConnection = $state(false);
  let padConnected = $state(false);
  // ── Lenovo Legion Go ──────────────────────────────────────────────────────
  // Two things tell the launcher it is on a Legion Go: the desktop/dev server's
  // /api/host (the machine's DMI strings — the only tell on Windows, where the
  // built-in pad is XInput's anonymous "Xbox 360 Controller"), and a pad whose
  // id names itself (Linux, see LEGION_PAD_RE). A Legion whose controller
  // comes apart defaults Split Controller mode on (initSplitPads).
  let hostDevice = $state(null);        // /api/host answer, or null
  let legionPadSeen = $state(false);    // a detachable Legion pad has connected this session
  // A host answer that recognised the machine outranks the pad id: the Legion
  // Go S's built-in pad names itself "Legion" too, and its halves do not
  // come off.
  let legionDetected = $derived(hostDevice?.legionGo ? !!hostDevice.detachable : legionPadSeen);
  // FPS mode: the Legion Go's right half becomes a mouse and its left half a
  // keyboard (stick → WASD), and the gamepad vanishes. Detected as a Legion's
  // pad going away followed by the keyboard speaking up — see onPadDisconnect
  // and noteKeyActivity. While it holds, WASD steers the launcher, nothing is
  // split, and the game frame is told over cmg-legion-fps-set.
  let legionFpsMode = $state(false);
  let legionPadLostAt = 0;
  // FPS mode is read from the keyboard: stick-shaped keys (WASD / arrows)
  // arriving while the pad is gone or has been quiet this long. Two such keys
  // within LEGION_FPS_KEY_SPAN_MS make the call; any pad activity ends it.
  const LEGION_FPS_QUIET_MS = 3000;
  const LEGION_FPS_KEY_SPAN_MS = 2000;
  let padActivityAt = 0;
  let legionKeyHits = 0;
  let legionKeyLastAt = 0;
  // ?paddebug=1 diagnostics for the split view: what the frame was last
  // handed, and the game's acknowledgement of the two-player gate.
  const splitDiag = { source: '', pads: 0, halves: '', error: '', at: 0 };
  let splitAck = null;
  // Which device last drove the UI — 'mouse' | 'touch' | 'key' | 'pad'. Only
  // consumed by the cursor policy (see the no-cursor effect), so it is a plain
  // let, not $state: nothing renders off it. Defaults to 'pad' because a
  // couch session starts on the controller.
  let lastInput = 'pad';
  // An editor runs in the game frame but is a button-dense editor UI: the
  // transparent .osd-corner hit-zones would swallow taps on its toolbar corners
  // (enemy/item pickers top-left, save/menu top-right) and on grid cells in the
  // bottom corners. While one is the active frame the overlay zones are
  // suppressed and the same gestures are detected by listeners injected into
  // the (guaranteed same-origin) frame instead — see injectEditorCornerGesture.
  //
  // The frame can also navigate itself away from the editor (the SAVED GAMES
  // shelf's player mode swaps it for /games/…), so the live location — read on
  // each frame load, null for cross-origin frames — outranks gameSrc here:
  // once the editor frame becomes a game, the corner zones and the Guide's
  // Sound section come back.
  let frameUrl = $state(null);
  let editorFrameActive = $derived.by(() => {
    const src = typeof frameUrl === 'string' ? frameUrl : gameSrc;
    return typeof src === 'string' && /^\/editor(\/|\?|$)/.test(src);
  });
  // Same-origin games get the launcher's Gamepad API patch (Twin-Stick /
  // touch virtual pad); cross-origin games run their own touch analogs off
  // cmg-twinstick-touch-set instead, so the launcher's zones must stand down.
  let gameFramePatchable = $derived.by(() => {
    if (typeof gameSrc !== 'string' || !gameSrc) return false;
    try { return new URL(gameSrc, window.location.href).origin === window.location.origin; }
    catch (_) { return false; }
  });
  // First touch in-game dismisses transient chrome (kept for the tg16 message
  // path). The upper-right close button is gone — Exit Game in the OSD replaces it.
  let chromeDismissed = $state(false);

  // ─── In-game OSD ("Guide") ───────────────────────────────────────────────
  // Opened by SELECT + Down (gamepad) or a two-finger bottom-left + top-right
  // tap (touch). Game section = Exit Game + Controller Settings; Look section =
  // the design's tweaks (persisted to localStorage, applied to the dashboard).
  let osdOpen = $state(false);
  let osdSel = $state(0);
  // The Guide is a two-level menu: the root list ('main') and the Cheats
  // sub-page ('cheats'). osdItems is derived off this so gamepad/keyboard nav,
  // which indexes into osdItems, transparently follows whichever page is shown.
  let osdView = $state('main');
  const osdNav = { vDir: 0, hDir: 0 }; // edge-latch for gamepad nav while open
  // Per-section collapse state (keyed by section name). A collapsed section
  // renders only its header row; its child rows are filtered out of osdItems.
  // 'Look' starts collapsed so the Guide opens compact — expand to reveal tweaks.
  // Persisted to localStorage (like the Look tweaks) so a chosen collapse/expand
  // sticks across reloads; the defaults only seed first-run / cleared storage.
  const OSD_COLLAPSE_KEY = 'cmg-osd-collapsed';
  const OSD_COLLAPSE_DEFAULTS = { Look: true };
  function loadCollapsed() {
    try { return { ...OSD_COLLAPSE_DEFAULTS, ...JSON.parse(localStorage.getItem(OSD_COLLAPSE_KEY) || '{}') }; }
    catch (_) { return { ...OSD_COLLAPSE_DEFAULTS }; }
  }
  let osdCollapsed = $state(loadCollapsed());

  // ── Sound: BGM/SFX master volumes ─────────────────────────────────────────
  // Percent sliders in the Guide's Sound section. Persisted to localStorage
  // under the same keys the 2028-ai runtime reads at boot (same origin), and
  // posted live into the running frame as 0..1 factors over cmg-volume — so
  // launcher-hosted and standalone play stay in sync. Defaults: BGM full,
  // SFX at an eighth (the effects are tuned loud relative to the music, and a
  // Dezaemon save's chiptune-voiced hits are louder still).
  const VOL_BGM_KEY = 'cmg-vol-bgm';
  const VOL_SFX_KEY = 'cmg-vol-sfx';
  function loadVolPct(key, dflt) {
    try {
      // parseFloat, not Number: a missing key reads back null, and
      // Number(null) is 0 — which would silently mute instead of defaulting.
      const v = parseFloat(localStorage.getItem(key));
      return Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v) : dflt;
    } catch (_) { return dflt; }
  }
  let volBgm = $state(loadVolPct(VOL_BGM_KEY, 100));
  let volSfx = $state(loadVolPct(VOL_SFX_KEY, 13));

  // ── Sound: the background-music pick ──────────────────────────────────────
  // The Guide's Sound → BGM track row picks one of static/osd-bgm.js's tracks
  // to play in place of the running game's own music; "Game" picks none. The
  // launcher plays it — one looping <audio> up here, at the BGM slider's
  // volume — while a game is on, and holds the game's BGM at zero over
  // cmg-volume for as long as it sounds. Three things can be the music, in
  // this order: the docked deck while it plays, then this pick, then the game.
  // A pick that cannot play (the page not yet tapped, the file out of reach)
  // holds nothing, so the game is never left silent waiting on it.
  //
  // bgmChoice is '' for the game's own music, else an id out of
  // static/osd-bgm.js; bgmHolding is true while that pick is sounding or on
  // its way to. The effect below is declared ahead of postVolume's on
  // purpose: when the deck stops, the pick is already holding again by the
  // time the game is told its volume, so the game's music never blips back.
  let bgmChoice = $state(loadBgmChoice());
  let bgmHolding = $state(false);
  // The locked tracks a game has unlocked (2028.Ai's loop 2 unlocks bgm.mp3):
  // ids out of static/osd-bgm.js, kept under cmg-bgm-unlocked, and offered
  // by the row from then on.
  let bgmUnlocked = $state(loadBgmUnlocks());
  const bgmPlayer = createBgmPlayer({
    onstate: () => { bgmHolding = bgmPlayer.holding; },
  });
  function syncBgm() {
    const track = bgmTrack(bgmChoice);
    const wanted = !!track && gameOn && !editorFrameActive && !musicDucked;
    bgmPlayer.set(wanted ? track.url : null, volBgm / 100);
  }
  $effect(() => {
    void bgmChoice; void gameOn; void editorFrameActive; void musicDucked; void volBgm;
    untrack(syncBgm);
  });
  function setBgmChoice(id) {
    bgmChoice = saveBgmChoice(id, undefined, bgmUnlocked);
    // Now, not on the effect's turn: the tap that picked the track is the
    // gesture some browsers want play() called inside.
    syncBgm();
  }
  // A phone that backgrounds the tab pauses the track; coming back resumes it.
  function onBgmVisibility() { if (!document.hidden) syncBgm(); }

  // targetOrigin '*' for the same reason as setPlugin: the payload is benign
  // numbers and a volume-capable game could load cross-origin.
  // While the docked music player plays, the game's BGM factor goes out as 0 —
  // the deck is the music then — and the stored volume is left alone, so it
  // comes straight back when the deck pauses or stops (musicDucked). The
  // Guide's own BGM pick holds it the same way (bgmHolding).
  function postVolume() {
    const iframe = document.getElementById('gameframe');
    try { iframe?.contentWindow?.postMessage({ type: 'cmg-volume', bgm: (musicDucked || bgmHolding ? 0 : volBgm) / 100, sfx: volSfx / 100 }, '*'); }
    catch (_) { /* ignore */ }
  }
  $effect(() => {
    void musicDucked;
    void bgmHolding;
    untrack(postVolume);
  });
  function setVolume(key, pct) {
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    if (key === 'vol-bgm') volBgm = pct; else volSfx = pct;
    try { localStorage.setItem(key === 'vol-bgm' ? VOL_BGM_KEY : VOL_SFX_KEY, String(pct)); } catch (_) {}
    postVolume();
  }
  // While the Guide is up over a running game, hold the game paused. The frame
  // acknowledges cmg-pause by sleeping its loop and suspending audio (the
  // 2028-ai runtime); frames without a listener (e.g. the editor) ignore it.
  $effect(() => {
    const paused = osdOpen;
    if (!gameOn) return;
    const iframe = document.getElementById('gameframe');
    try { iframe?.contentWindow?.postMessage({ type: 'cmg-pause', paused }, '*'); } catch (_) { /* ignore */ }
  });

  // ── Turbo: the game's world at 2× ─────────────────────────────────────────
  // A game that can run its world clock double-speed says so with a boot-time
  // postMessage { type: 'cmg-turbo' } (the 2028-ai runtime does, embedded);
  // the Guide's Game section then shows a Turbo toggle, pushed into the frame
  // as { type: 'cmg-turbo-set', value }. It is a session choice, never saved:
  // every game starts at 1×, and closeGame drops it with the rest of the
  // game's advertised capabilities. A frame that reloads under it (a cheat,
  // the editor's PLAY) re-advertises and is told again.
  let turboAvail = $state(false);
  let turboOn = $state(false);
  function setTurbo(v) {
    turboOn = !!v;
    applyTurbo();
  }
  // '*' targetOrigin for the same reason as setPlugin: the payload is a
  // benign boolean and a Turbo-capable game could load cross-origin.
  function applyTurbo() {
    const iframe = document.getElementById('gameframe');
    try { iframe?.contentWindow?.postMessage({ type: 'cmg-turbo-set', value: turboOn }, '*'); } catch (_) { /* ignore */ }
  }

  // ── Haptics: rumble and vibration, on or off ──────────────────────────────
  // One switch for all of it. The choice is the player's, so unlike Turbo it
  // is kept: under cmg-haptics in localStorage, which a game on this origin
  // reads when it boots (the 2028-ai runtime does), and which the touch
  // controller (static/virtual-pad) checks before each tap. A game that has
  // haptics of its own says so with a boot-time postMessage
  // { type: 'cmg-haptics', value, explicit } (the 2028-ai runtime does,
  // embedded) and is answered with { type: 'cmg-haptics-set', value }, again
  // every time it asks, so a frame that reloads (a cheat toggle, the editor's
  // PLAY) comes back with the choice. `explicit` means a ?vibrate= in the
  // game's URL set its state: that stands for the session, unsaved, instead
  // of being overruled by the stored choice. Turning it off makes the game
  // silence the motors at once. closeGame drops hapticsAvail with the rest of
  // the game's advertised capabilities.
  //
  // A game with no haptics of its own — an eShop build the runtime did not
  // write, an arcade board, an emulator — gets them from the launcher: on a
  // same-origin frame's load, injectFrameHaptics puts static/frame-haptics.js
  // into it, which rumbles with the game's sounds and which this same switch
  // governs (setEnabled, below), the game's own vibrate and rumble calls
  // included. The Guide's row is shown for such a game, as for a native one.
  //
  // The launcher's own part is the Guide: while it is open, moving through it
  // ticks, a press thumps, and closing it settles — through the pad that is
  // driving it, or the phone's motor under a finger. The game is held paused
  // behind the Guide and has stopped its motors, so the two never overlap.
  const HAPTICS_KEY = 'cmg-haptics';
  function loadHaptics() {
    try { return localStorage.getItem(HAPTICS_KEY) !== '0'; } catch (_) { return true; }
  }
  let hapticsOn = $state(loadHaptics());
  let hapticsAvail = $state(false);
  // The generic haptics in the running frame (static/frame-haptics.js), or null
  // for a game with its own, a cross-origin frame, or the editor.
  let frameHaptics = null;
  // Whether a connected pad can rumble, looked up when the Guide opens (pads
  // come and go; this is not polled).
  let osdPadRumble = $state(false);
  function setHaptics(v) {
    hapticsOn = !!v;
    try { localStorage.setItem(HAPTICS_KEY, hapticsOn ? '1' : '0'); } catch (_) { /* ignore */ }
    applyHaptics();
    // Let the player feel what they just turned on.
    if (hapticsOn) buzz('enter');
  }
  function applyHaptics() {
    const iframe = document.getElementById('gameframe');
    try { iframe?.contentWindow?.postMessage({ type: 'cmg-haptics-set', value: hapticsOn }, '*'); } catch (_) { /* ignore */ }
    try { frameHaptics?.setEnabled(hapticsOn); } catch (_) { /* the frame is gone */ }
  }
  // A game frame has loaded: give a same-origin game with no haptics of its own
  // the generic ones. A native game (the 2028-ai runtime and the eShop builds
  // of it) is recognised by the module and left alone — it has told the Guide
  // itself (cmg-haptics) — and so is the level editor, which has no game to
  // feel. A frame that reloads is a new window, so the last one is let go.
  function injectFrameHaptics(e) {
    frameHaptics = null;
    const iframe = e?.currentTarget || document.getElementById('gameframe');
    if (!iframe || editorFrameActive || !frameIsSameOrigin(iframe)) return;
    try {
      frameHaptics = installFrameHaptics(iframe.contentWindow, { enabled: hapticsOn, paused: osdOpen });
      if (frameHaptics) hapticsAvail = true;
    } catch (_) { frameHaptics = null; /* cross-origin after all, or gone mid-load */ }
  }
  // The Guide held open over the game: nothing may run under it.
  $effect(() => {
    const open = osdOpen;
    untrack(() => { try { frameHaptics?.setPaused(open); } catch (_) { /* the frame is gone */ } });
  });
  function dropFrameHaptics() {
    try { frameHaptics?.dispose(); } catch (_) { /* the frame is gone */ }
    frameHaptics = null;
  }
  function padsThatRumble() {
    try {
      return Array.from(navigator.getGamepads?.() || []).filter(
        (g) => g && g.connected && (g.vibrationActuator || (g.hapticActuators && g.hapticActuators.length))
      );
    } catch (_) { return []; }
  }
  // ms is for a phone's motor; weak/strong (0..1) for a pad's two.
  const BUZZ = {
    nav:   { ms: 8,  weak: 0.12, strong: 0.04 },
    enter: { ms: 16, weak: 0.32, strong: 0.14 },
    back:  { ms: 12, weak: 0.2,  strong: 0.08 },
  };
  let buzzAt = 0;
  function buzz(kind) {
    if (!hapticsOn) return;
    const b = BUZZ[kind];
    if (!b) return;
    const now = performance.now();
    if (now - buzzAt < 40) return; // a held D-pad repeats; do not smear it
    buzzAt = now;
    if (lastInput === 'pad') {
      for (const g of padsThatRumble()) {
        const act = g.vibrationActuator;
        try {
          const r = act?.playEffect?.(act.type || 'dual-rumble', {
            startDelay: 0, duration: b.ms, weakMagnitude: b.weak, strongMagnitude: b.strong,
          });
          r?.catch?.(() => {});
        } catch (_) { /* ignore */ }
      }
    } else if (lastInput === 'touch') {
      // Chrome refuses (and logs an intervention) before the first tap.
      try { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(b.ms); } catch (_) { /* ignore */ }
    }
  }
  // The launcher's UI sounds double as its feel, but only inside the Guide:
  // the dashboard's own menus stay as they were.
  function guideBuzz(kind) { if (osdOpen) buzz(kind); }

  // Cheats are boot-time URL params on the running game's iframe. A game
  // advertises which ones it supports by postMessage'ing
  // { type: 'cmg-cheats', cheats: [...] } on boot (handled in onWindowMessage);
  // the OSD shows the Cheats submenu only while a game has broadcast a set, so
  // it's automatically scoped to the games that opt in. Toggling a cheat
  // rewrites gameSrc's query string and the iframe reloads with it applied.
  let osdCheats = $state([]);
  // Plugins are the live-toggle sibling of cheats. A game advertises which ones
  // it supports by postMessage'ing { type: 'cmg-plugins', plugins: [...] } on
  // boot (handled in onWindowMessage). Unlike cheats (boot-time URL params that
  // reload the iframe), a plugin toggle is applied live: flipping it posts
  // { type: 'cmg-plugin-set', id, value } back into the running frame, which the
  // game acts on without a reload (e.g. the Vertical Shooter demo's TATE Mode
  // CRT shader). The dashboard holds the last-known value; the game is only the
  // source of truth at boot, after which the OSD is the sole place it changes.
  let osdPlugins = $state([]);
  // Actions are momentary OSD buttons a game advertises by postMessage'ing
  // { type: 'cmg-actions', actions: [{ id, label }] } on boot (handled in
  // onWindowMessage). Activating one posts { type: 'cmg-action', id } back into
  // the running frame, which the game turns into an in-game action — e.g.
  // shmup-party advertises "Controls" and opens its own remapping UI. Like
  // cheats/plugins this is opt-in per game, so the rows only exist while a game
  // has broadcast a set.
  let osdActions = $state([]);
  // A game can advertise "extra" playable builds living next to it — e.g.
  // 2019-turbo's unlocked super-scaler 3D build (ex.html) — by postMessage'ing
  // { type: 'cmg-ex', url, label } on boot or the moment one is earned. Each
  // gets a launch row in the Guide's Game section that swaps the iframe to it.
  // (Level editors go through osdLevelEditor / cmg-level-editor instead.) Keyed
  // by url so re-adverts update in place; capped to keep the Guide sane.
  let osdExtras = $state([]);
  // Harden the game-supplied payload before it drives the menu: whitelist kind,
  // clamp counts/lengths, coerce slider bounds. Each item keeps a stable `key`
  // for the keyed {#each}. Returns [] on anything malformed.
  function sanitizeCheats(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const c of raw.slice(0, 12)) {
      if (!c || typeof c.param !== 'string' || !c.param) continue;
      const param = c.param.slice(0, 32);
      // One row per param: the keyed {#each} keys on 'cheat-'+param, and Svelte
      // throws at runtime on a duplicate key — so collapse repeats defensively.
      if (seen.has(param)) continue;
      seen.add(param);
      const label = (typeof c.label === 'string' && c.label) ? c.label.slice(0, 40) : param;
      const kind = c.kind === 'slider' ? 'slider' : 'toggle';
      if (kind === 'slider') {
        const min = Number.isFinite(c.min) ? c.min : 0;
        const max = Number.isFinite(c.max) ? Math.max(min, c.max) : Math.max(min, 9);
        const step = Number.isFinite(c.step) && c.step > 0 ? c.step : 1;
        const unit = typeof c.unit === 'string' ? c.unit.slice(0, 4) : '';
        // commit:true → the OSD applies the value (rewriting gameSrc, which
        // reloads the game) on the slider's change event, not on every oninput,
        // so dragging the slider doesn't reboot the game on each intermediate step.
        out.push({ key: 'cheat-' + param, param, kind, label, min, max, step, unit, commit: true });
      } else {
        // Optional `on` is the param value that means "enabled" (e.g. the
        // Akuma cheat's ?boss=goki); defaults to '1'.
        const on = (typeof c.on === 'string' && c.on) ? c.on.slice(0, 32) : '1';
        out.push({ key: 'cheat-' + param, param, kind, label, on });
      }
    }
    return out;
  }
  // Harden the game-supplied EX advert. The URL may be absolute http(s) — the
  // game resolves ex.html against its own location, which the launcher can't
  // see for a cross-origin frame — or relative (resolved against gameSrc at
  // launch). Other schemes and protocol-relative URLs are rejected. Accepting
  // this from the frame grants no new capability: an iframe can already
  // navigate itself anywhere; the Guide row just does it on the player's cue.
  function sanitizeEx(raw) {
    if (!raw || typeof raw.url !== 'string' || !raw.url) return null;
    const url = raw.url.slice(0, 512);
    if (url.startsWith('//')) return null;
    if (/^(?!https?:)[a-z][a-z0-9+.-]*:/i.test(url)) return null;
    const label = (typeof raw.label === 'string' && raw.label) ? raw.label.slice(0, 40) : 'EX Version';
    return { url, label };
  }
  // Swap the running iframe to an advertised extra. Relative URLs resolve
  // against the current game URL; keep gameSrc's absolute/relative shape so
  // same-origin games stay same-origin (as setCheat does).
  function launchEx(url) {
    if (!url || !gameSrc) return;
    const base = cheatUrl();
    let target;
    try { target = base ? new URL(url, base) : new URL(url); }
    catch (_) { return; }
    const relative = target.origin === window.location.origin;
    gameSrc = relative ? target.pathname + target.search + target.hash : target.href;
  }
  // Which URL a cheat applies to. A frame can navigate itself away from what we
  // launched — the .sav shelf hands the editor /editor/?play=<slug> and the
  // editor swaps itself for /games/2028-ai?editorPlay=1 — and the cheats belong
  // to the page that is actually running, not to the one that opened it. So the
  // live location wins (frameUrl, root-relative and same-origin-only) and
  // gameSrc is the fallback for cross-origin frames we can't read.
  function cheatSrc() {
    return (typeof frameUrl === 'string' && frameUrl) ? frameUrl : gameSrc;
  }
  // Parse that (absolute https://… for external games, root-relative /…/ for
  // in-repo ones) into a URL so we can read/rewrite a single query param.
  function cheatUrl() {
    const src = cheatSrc();
    if (!src) return null;
    try { return new URL(src, src.startsWith('/') ? window.location.origin : undefined); }
    catch (_) { return null; }
  }
  function cheatParam(param) {
    const u = cheatUrl(); return u ? u.searchParams.get(param) : null;
  }
  // value === null deletes the param; otherwise it is set. Re-serialize keeping
  // the original absolute/relative shape so same-origin games stay same-origin.
  function setCheat(param, value) {
    const src = cheatSrc();
    const u = cheatUrl(); if (!u || !src) return;
    if (value === null) u.searchParams.delete(param);
    else u.searchParams.set(param, String(value));
    const relative = src.startsWith('/') && u.origin === window.location.origin;
    gameSrc = relative ? u.pathname + u.search + u.hash : u.href;
  }
  // Harden a game-advertised plugin set (mirrors sanitizeCheats). Each plugin is
  // a live toggle keyed on a stable id; malformed entries are dropped. Returns
  // [] on anything not an array. Plugins are currently toggle-only.
  function sanitizePlugins(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const p of raw.slice(0, 8)) {
      if (!p || typeof p.id !== 'string' || !p.id) continue;
      const id = p.id.slice(0, 32);
      if (seen.has(id)) continue;
      seen.add(id);
      const label = (typeof p.label === 'string' && p.label) ? p.label.slice(0, 40) : id;
      out.push({ key: 'plugin-' + id, id, kind: 'toggle', label, value: !!p.value });
    }
    return out;
  }
  // Toggle a plugin: record the new value locally (so the OSD reflects it) and
  // tell the running game to apply it live.
  function setPlugin(id, value) {
    osdPlugins = osdPlugins.map((p) => (p.id === id ? { ...p, value: !!value } : p));
    const iframe = document.getElementById('gameframe');
    // targetOrigin '*' is deliberate here: a plugin-capable game could load
    // cross-origin, where a strict origin would silently drop the toggle. The
    // payload is a benign boolean, so '*' is safe — do not tighten it to
    // window.location.origin or cross-origin games break.
    try { iframe?.contentWindow?.postMessage({ type: 'cmg-plugin-set', id, value: !!value }, '*'); }
    catch (_) { /* ignore */ }
  }
  // Harden a game-advertised action set (mirrors sanitizePlugins). Each action is
  // a momentary button keyed on a stable id; malformed entries are dropped.
  function sanitizeActions(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const a of raw.slice(0, 8)) {
      if (!a || typeof a.id !== 'string' || !a.id) continue;
      const id = a.id.slice(0, 32);
      if (seen.has(id)) continue;
      seen.add(id);
      const label = (typeof a.label === 'string' && a.label) ? a.label.slice(0, 40) : id;
      out.push({ key: 'action-' + id, id, label });
    }
    return out;
  }
  // Tell the running game an OSD action button was activated. '*' targetOrigin
  // for the same reason as setPlugin: action-capable games can load
  // cross-origin. The payload is a benign id, so '*' is safe.
  function sendGameAction(id) {
    const iframe = document.getElementById('gameframe');
    try { iframe?.contentWindow?.postMessage({ type: 'cmg-action', id }, '*'); }
    catch (_) { /* ignore */ }
  }

  // ── Level Editor capability ───────────────────────────────────────────────
  // A game can advertise that it ships a level editor two ways, mirroring the
  // cmg-cheats/cmg-actions pattern:
  //   - a `levelEditor` field on its catalog/manifest entry (resolved at launch,
  //     works for external games that can't postMessage), or
  //   - a boot-time postMessage { type: 'cmg-level-editor', game?, url? }.
  // Either yields an OSD "Edit Levels" button that swaps the frame to the ported
  // level editor (/editor/), which authors custom "Game" records in Firebase.
  // Only a SAME-ORIGIN /editor… path is ever honored — the editor is same-origin
  // by construction, and refusing off-origin URLs keeps a hostile game from
  // pointing the button at an arbitrary site.
  let osdLevelEditor = $state(null); // { url } | null
  function sanitizeLevelEditor(raw, fallbackGameId) {
    // Explicit same-origin path wins; otherwise derive /editor/?game=<id>.
    let url = null;
    if (raw && typeof raw === 'object' && typeof raw.url === 'string') url = raw.url;
    else if (typeof raw === 'string' && raw.startsWith('/')) url = raw;
    if (!url) {
      // Prefer an explicit editor game id, else the launched game id with any
      // "games/" manifest prefix stripped (2028-ai's catalog id is "games/2028-ai",
      // but its assets live at /games/2028-ai/, so the editor game id is "2028-ai").
      let g = (raw && typeof raw === 'object' && raw.game) ? String(raw.game) : String(fallbackGameId || '');
      g = g.replace(/^games\//, '').replace(/[^a-zA-Z0-9_-]/g, '');
      url = '/editor/' + (g ? ('?game=' + encodeURIComponent(g)) : '');
    }
    // Hard guard: only a root-relative /editor… path (never an absolute URL to
    // another origin, and no ".." — raw or percent-encoded — that could resolve
    // back out of /editor to the launcher root and nest a launcher in the frame)
    // is allowed through.
    if (url.includes('..') || /%2e/i.test(url) || !/^\/editor(\/|\?|$)/.test(url)) return null;
    return { url };
  }
  // Swap the running frame to the level editor. Treated like launching a new
  // in-frame view: reset the prior game's advertised OSD capabilities so none
  // of its cheats/plugins/actions linger over the editor.
  function openLevelEditor() {
    const le = osdLevelEditor;
    if (!le || !le.url) return;
    sfx.enter();
    osdOpen = false; osdView = 'main';
    osdCheats = []; osdPlugins = []; osdActions = [];
    // Clear the editor's own capability too, so the "Edit Levels" button doesn't
    // linger in the OSD while the editor is the active frame.
    osdLevelEditor = null;
    turboAvail = false; turboOn = false;
    hapticsAvail = false;
    dropFrameHaptics();
    twinStickAvail = false; twinStickOn = false;
    resetSplitPads();
    touchCtlAvail = false; touchCtlOn = false;
    // Deliberately root-relative (NOT resolved against manifestOrigin like games):
    // the editor must stay on the launcher's own origin so its /api/build-apk
    // call and Firebase writes run against the local dev/desktop host, not the
    // read-only deploy.
    frameUrl = null;
    gameSrc = le.url;
    setTimeout(() => { gameOn = true; }, 30);
  }

  // ── Twin-Stick mode ───────────────────────────────────────────────────────
  // Re-expresses the pad as a dual-analog controller for twin-stick shooters:
  // D-pad → left stick (move), face buttons → right stick (aim; top=up,
  // right=right, bottom=down, left=left). The Guide shows the toggle when a
  // game opts in, three ways:
  //   - built-in default list (TWIN_STICK_DEFAULT_IDS — defaults ON),
  //   - a `twinStick` flag on its catalog/manifest entry
  //     (true, or { default: true }),
  //   - a boot-time postMessage { type: 'cmg-twinstick', default?: bool },
  //     same pattern as cmg-cheats/cmg-plugins.
  // Same-origin games get it applied by patching
  // the frame's navigator.getGamepads with CMGGamepadCompat.twinStick over the
  // launcher's own (SNES-normalized) pads — zero game changes needed.
  // Cross-origin games can't be patched; they receive
  // { type: 'cmg-twinstick-set', value } (sent in both cases) and apply it
  // themselves. The choice persists per game in localStorage.
  const TWIN_STICK_DEFAULT_IDS = new Set(['shmup-party-phaser3', 'shmup-party-ps2']);
  let twinStickAvail = $state(false);
  let twinStickOn = $state(false);
  let twinTouchOn = $state(false);
  let osdOpenedByTouch = $state(false);
  let twinGameId = null;
  let twinStickUserSet = false;

  function twinStickKey(id) { return 'cmg-twinstick:' + id; }
  function twinTouchKey(id) { return 'cmg-twinstick-touch:' + id; }

  function initTwinStick(id, item) {
    twinGameId = id || null;
    twinStickUserSet = false;
    osdOpenedByTouch = false;
    const flag = item ? item.twinStick : undefined;
    const catalogAvail = flag === true || (!!flag && typeof flag === 'object');
    const catalogDefault = flag === true || !!(flag && flag.default);
    const builtin = !!id && TWIN_STICK_DEFAULT_IDS.has(id);
    twinStickAvail = builtin || catalogAvail;
    let on = builtin || catalogDefault;
    try {
      const saved = id ? localStorage.getItem(twinStickKey(id)) : null;
      if (saved !== null) on = saved === '1';
    } catch (_) { /* ignore */ }
    twinStickOn = twinStickAvail && on;
    let touchOn = false;
    try {
      const savedTouch = id ? localStorage.getItem(twinTouchKey(id)) : null;
      touchOn = savedTouch === '1';
    } catch (_) { /* ignore */ }
    twinTouchOn = twinStickAvail && touchOn;
    resetTwinTouch();
  }

  function setTwinStick(v) {
    twinStickOn = !!v;
    twinStickUserSet = true;
    if (twinGameId) {
      try { localStorage.setItem(twinStickKey(twinGameId), twinStickOn ? '1' : '0'); } catch (_) { /* ignore */ }
    }
    applyTwinStick();
  }

  function setTwinTouch(v) {
    twinTouchOn = twinStickAvail && !!v;
    if (twinGameId) {
      try { localStorage.setItem(twinTouchKey(twinGameId), twinTouchOn ? '1' : '0'); } catch (_) { /* ignore */ }
    }
    if (!twinTouchOn) resetTwinTouch();
    applyTwinStick();
  }

  // ── Split Controller mode (Lenovo Legion Go) ──────────────────────────────
  // The Legion Go's controller detaches into two halves that keep reporting
  // as ONE pad, so two players holding a half each look to a game like one
  // player. Split Controller mode re-expresses that pad, inside the game
  // frame, as two standard pads — left half (left stick, D-pad, LB, LT) and
  // right half (right stick as its movement stick, ABXY, RB, RT, Menu) —
  // by patching the frame's navigator.getGamepads with
  // CMGGamepadCompat.splitPads, the same seam Twin-Stick Mode uses. Twin-Stick
  // Mode's own D-pad/face re-expression stands down while the pad is split:
  // the halves already are that expression, and its faces→aim rewrite would
  // turn the halves' buttons into aim. The right half exists only once View
  // (Select) has been tapped instead of Menu — the two-player gesture, which
  // also presses a button on the players' behalf, Start or A by profile (the
  // tap is the release, so the launcher's own View + Down Guide chord is
  // never mistaken for it);
  // until then the left pad is the whole controller, so a solo player on a
  // Legion — where the mode is the default, attached or not, since nothing
  // can tell — loses nothing, and Menu alone is single-player as ever.
  //
  // 2028-ai: player 1 flies the left stick and bombs with LB, player 2 flies
  // the right stick, bombs with RB or A, and A/Menu return either player to
  // the title from the results. The claim presses A on the new right half —
  // the game's title starts on any pad's face button, and its run then opens
  // with player 2 seated because the right half is there (a hand edit in the
  // bundle); mid-run that A press is the game's own join-in. The game's
  // two-player gate (?players=2, or a save's 2P bit) is opened for it over
  // cmg-splitpads-set. Sh'M↑ Party (a
  // Twin-Stick game) gets the "twinstick" profile: dash on LB/RB, weapon
  // cycle on LT/Y, and auto-aim-and-fire held for each half while its player
  // is at the controls, since a half has no stick left to aim with.
  //
  // gamepad-support.js is told too (setSplitPadsActive), so the keys it
  // synthesizes for the right half's buttons — player 1's Space, C, E, T, G,
  // and Start's synthetic tap — stay home while the mode is on.
  //
  // Offered the way Twin-Stick Mode is: a built-in list, a `splitPads` flag
  // on the catalog/manifest entry (true, or { default: bool }), or a boot-time
  // postMessage { type: 'cmg-splitpads', default?: bool }. A game that reads
  // only the keys this launcher synthesizes has no use for a split view and
  // would just lose player 1's face buttons, so nothing is split elsewhere.
  // The default is ON on a Legion Go whose controller comes apart
  // (legionDetected — followed as /api/host answers or the pad shows up), the
  // choice persists per game, and cross-origin games receive
  // { type: 'cmg-splitpads-set', value, profile } to apply themselves.
  const SPLIT_PADS_DEFAULT_IDS = new Set(['shmupx', 'games/2028-ai', 'shmup-party-phaser3', 'shmup-party-ps2']);
  let splitPadsAvail = $state(false);
  let splitPadsOn = $state(false);
  let splitGameId = null;
  let splitPadsUserSet = false;
  // What the list/catalog/broadcast said the default should be, and the saved
  // per-game choice if any — the re-default effect below needs both.
  let splitDefaultWanted = false;
  let splitSaved = null;

  function splitPadsKey(id) { return 'cmg-splitpads:' + id; }

  function initSplitPads(id, item) {
    splitGameId = id || null;
    splitPadsUserSet = false;
    const flag = item ? item.splitPads : undefined;
    const catalogAvail = flag === true || (!!flag && typeof flag === 'object');
    const builtin = !!id && SPLIT_PADS_DEFAULT_IDS.has(id);
    splitPadsAvail = builtin || catalogAvail;
    splitDefaultWanted = builtin || flag === true || !!(flag && flag.default);
    splitSaved = null;
    try { splitSaved = id ? localStorage.getItem(splitPadsKey(id)) : null; } catch (_) { /* ignore */ }
    splitPadsOn = splitPadsAvail &&
      (splitSaved !== null ? splitSaved === '1' : (splitDefaultWanted && legionDetected));
    // A fresh game starts with no right half claimed.
    try { window.CMGGamepadCompat?.splitReset?.(); } catch (_) { /* ignore */ }
  }

  // Legion detection can land after a launch — /api/host answers
  // asynchronously, and Chrome withholds a pad until it is touched — so the
  // default follows it until the player, or a saved choice, has spoken.
  $effect(() => {
    const want = splitPadsAvail && splitDefaultWanted && legionDetected;
    if (!splitPadsAvail || splitPadsUserSet || splitSaved !== null) return;
    if (splitPadsOn === want) return;
    splitPadsOn = want;
    if (gameOn) applySplitPads();
  });

  function setSplitPads(v) {
    splitPadsOn = !!v;
    splitPadsUserSet = true;
    splitSaved = splitPadsOn ? '1' : '0';
    if (splitGameId) {
      try { localStorage.setItem(splitPadsKey(splitGameId), splitSaved); } catch (_) { /* ignore */ }
    }
    if (!splitPadsOn) {
      try { window.CMGGamepadCompat?.splitReset?.(); } catch (_) { /* ignore */ }
    }
    applySplitPads();
  }

  function resetSplitPads() {
    splitPadsAvail = false;
    splitPadsOn = false;
    splitGameId = null;
    splitPadsUserSet = false;
    splitDefaultWanted = false;
    splitSaved = null;
    splitAck = null;
    splitDiag.source = ''; splitDiag.pads = 0; splitDiag.halves = ''; splitDiag.error = ''; splitDiag.at = 0;
    try { window.CMGGamepadCompat?.splitReset?.(); } catch (_) { /* ignore */ }
  }

  // Is the split view in force right now: the mode on, the frame a game
  // rather than the level editor (whose own UI reads the one pad), and the
  // Legion's pad not away in FPS mode.
  function splitPadsLive() {
    return splitPadsOn && !legionFpsMode && !editorFrameActive;
  }

  // Patch (same-origin) and/or notify (any origin) the running game frame —
  // the same shape as applyTwinStick, sharing its one-time patch.
  function applySplitPads() {
    const iframe = document.getElementById('gameframe') ||
      document.querySelector('.game-iframe iframe');
    const w = iframe && iframe.contentWindow;
    if (!w) return;
    patchFrameGamepads(iframe);
    const value = splitPadsLive();
    const profile = twinStickAvail ? 'twinstick' : 'generic';
    try { w.postMessage({ type: 'cmg-splitpads-set', value, profile }, '*'); } catch (_) { /* ignore */ }
    applyTwoPlayers();
  }

  // Keep gamepad-support.js's right-half hold-back in step with the mode.
  $effect(() => {
    const on = gameOn && splitPadsLive();
    const gm = typeof window !== 'undefined' ? window.gamepadManager : null;
    if (gm && typeof gm.setSplitPadsActive === 'function') {
      try { gm.setSplitPadsActive(on); } catch (_) { /* ignore */ }
    }
  });

  // ── Backbone controls ─────────────────────────────────────────────────────
  // A Backbone clamps the phone in landscape; a vertical shooter wants it
  // upright. Stood up — a quarter turn clockwise, the phone's port being in
  // the right grip — the right stick sits under the left thumb with ABXY
  // beside it. With the mode on, the game frame is handed each pad as that
  // hold has it (CMGGamepadCompat.backbone): the right stick steers player 1
  // from the left stick's slot, and every direction turns with the
  // controller, so the stick's own up/down is the screen's right/left. The
  // D-pad turns too, and so do the arrow keys gamepad-support.js sends for
  // it (setBackboneActive). The Guide and its open chord read the turned pad
  // as well, so the stick in hand is the one that moves the selection.
  //
  // It rides the same getGamepads patch as Twin-Stick and Split Controller
  // (applied first, to the real pads), and a frame that cannot be patched is
  // told { type: 'cmg-backbone-set', value }, which any game page loading
  // gamepad-compatibility-plugin.js applies to its own pads. One setting for
  // every game: it describes how the controller is held, not the game.
  const BACKBONE_KEY = 'cmg-backbone';
  let backboneOn = $state(readBoolPref(BACKBONE_KEY, false));

  // In force right now: the mode on, and the frame a game rather than the
  // level editor (whose own UI reads the pad as it is).
  function backboneLive() {
    return backboneOn && !editorFrameActive;
  }

  // The pad the launcher's own in-game reads go by — the Guide's navigation
  // and its open chord — turned while the mode is in force. The turn is
  // taken up (or dropped) only once the pad is centred: flipping the toggle
  // with a direction still held would otherwise re-read that same press as
  // another direction and move the selection.
  let backboneNavTurned = false;
  function backboneNavPad(pad) {
    if (!pad) return pad;
    const want = backboneLive();
    if (want !== backboneNavTurned) {
      const ax = pad.axes || [];
      const centred = ![12, 13, 14, 15].some((i) => pad.buttons[i]?.pressed) &&
        [0, 1, 2, 3].every((i) => Math.abs(ax[i] ?? 0) <= PAD_DEADZONE);
      if (centred) backboneNavTurned = want;
    }
    if (!backboneNavTurned) return pad;
    try { return window.CMGGamepadCompat?.backbone?.([pad])?.[0] || pad; }
    catch (_) { return pad; }
  }

  function setBackbone(v) {
    backboneOn = !!v;
    try { localStorage.setItem(BACKBONE_KEY, backboneOn ? '1' : '0'); } catch (_) { /* ignore */ }
    applyBackbone();
  }

  // Patch (same-origin) and/or notify (any origin) the running game frame —
  // the same shape as applyTwinStick, sharing its one-time patch.
  function applyBackbone() {
    const iframe = document.getElementById('gameframe') ||
      document.querySelector('.game-iframe iframe');
    const w = iframe && iframe.contentWindow;
    if (!w) return;
    patchFrameGamepads(iframe);
    try { w.postMessage({ type: 'cmg-backbone-set', value: backboneLive() }, '*'); } catch (_) { /* ignore */ }
  }

  // Keep gamepad-support.js's D-pad keys turned with the pad.
  $effect(() => {
    const on = gameOn && backboneLive();
    const gm = typeof window !== 'undefined' ? window.gamepadManager : null;
    if (gm && typeof gm.setBackboneActive === 'function') {
      try { gm.setBackboneActive(on); } catch (_) { /* ignore */ }
    }
  });

  // What machine this is, from the desktop/dev server (routes/api/host.ts).
  // The answer describes the machine SERVING the launcher, so the route only
  // gives it to that machine's own browser — a phone on the dev tunnel or a
  // second PC on the LAN address is told "not available", as is the hosted
  // deploy — and hostDevice stays null everywhere else.
  const HOST_URL = '/api/host';
  async function initHostDevice() {
    try {
      const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined;
      const r = await fetch(HOST_URL, { cache: 'no-store', signal });
      if (!r.ok) return;
      const d = await r.json();
      hostDevice = d && d.available ? d : null;
    } catch (_) { hostDevice = null; }
  }

  // ─── The Mobile shelf: this machine's Android builds ───────────────────────
  // Drawn from /api/android (routes/api/android.ts over lib/android-host.ts):
  // the APKs this machine has built — by the BUILD row here, the editor's
  // EXPORT, a queued export it picked up, or `deno task build:android` — and
  // what it can run them on: Waydroid, the Windows Subsystem for Android, a
  // phone or emulator on adb, a Tailscale peer to Taildrop them to. Like
  // /api/host it answers only this machine's own browser, so androidHost
  // stays null on the hosted site and on a phone looking in over the tunnel,
  // and the section exists only where it is not null.
  //
  // A remote desktop session passes that gate — it is this machine's browser,
  // driven from afar — and the body says so (remoteDesktop). On such a
  // machine the APK just built is for the device in the player's hand, not
  // for this screen, so the install-elsewhere targets lead the chooser and A
  // on a fresh build opens it.
  const ANDROID_URL = '/api/android';
  let androidHost = $state(null);       // the GET body, or null
  let androidJobs = $state({});         // job id → job, while one runs
  let androidPick = $state(null);       // the BUILD picker: { rows } while open
  let androidChoose = $state(null);     // the target chooser: its build, while open
  let mobileSel = $state(0);
  async function refreshAndroid() {
    try {
      const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined;
      const r = await fetch(ANDROID_URL, { cache: 'no-store', signal });
      if (!r.ok) { androidHost = null; return; }
      const d = await r.json();
      androidHost = d && d.available ? d : null;
      // A job still running when the page loaded — a build another tab
      // started — is picked up again rather than lost.
      for (const j of (androidHost?.jobs || [])) {
        if (j.status === 'running' && !androidJobs[j.id]) watchAndroidJob(j);
      }
    } catch (_) { androidHost = null; }
  }
  async function androidPost(body) {
    const r = await fetch(ANDROID_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
    return d;
  }
  // Poll a job to its end. Its last log line is the row's subtitle meanwhile;
  // the toast says how it ended, unless the caller wants to.
  function watchAndroidJob(job, onDone) {
    androidJobs = { ...androidJobs, [job.id]: job };
    const tick = async () => {
      let j = null;
      try {
        const r = await fetch(ANDROID_URL + '?job=' + encodeURIComponent(job.id), { cache: 'no-store' });
        const d = await r.json();
        j = d.job || null;
      } catch (_) { j = null; }
      if (!j) { setTimeout(tick, 2500); return; }
      androidJobs = { ...androidJobs, [job.id]: j };
      if (j.status === 'running') { setTimeout(tick, 1500); return; }
      const next = { ...androidJobs };
      delete next[j.id];
      androidJobs = next;
      await refreshAndroid();
      if (onDone) onDone(j);
      else if (j.status === 'done') showToast(androidJobDoneText(j));
      else showToast(androidJobVerb(j) + ' failed: ' + (j.error || 'see the server log'));
    };
    setTimeout(tick, 1200);
  }
  function androidJobVerb(j) {
    return j.kind === 'build' ? 'Build' : j.kind === 'install' ? 'Install' : 'Launch';
  }
  function androidJobDoneText(j) {
    if (j.kind === 'build') return (j.build?.name || j.name) + ' built — it is on the Mobile shelf.';
    return (j.log || []).slice(-1)[0] || (androidJobVerb(j) + ' done.');
  }
  function androidJobFor(buildId) {
    return Object.values(androidJobs).find((j) => j.buildId === buildId && j.status === 'running') || null;
  }
  function androidBuildJob() {
    return Object.values(androidJobs).find((j) => j.kind === 'build' && j.status === 'running') || null;
  }
  // What this machine can run an APK on, as the strip's credits line.
  let androidRuntimeLabel = $derived.by(() => {
    const r = androidHost?.runtimes;
    if (!r) return '';
    const parts = [];
    if (r.waydroid?.found && r.waydroid.initialized) parts.push('waydroid' + (r.waydroid.sessionRunning ? ' // up' : ''));
    if (r.wsa?.found) parts.push('wsa' + (r.wsa.running ? ' // up' : ''));
    const devs = (r.adb?.devices || []).filter((d) => d.state === 'device');
    if (devs.length) parts.push(devs.length === 1 ? (devs[0].model || devs[0].serial).toLowerCase() + ' // adb' : devs.length + ' adb devices');
    const phones = (r.tailscale?.peers || []).filter((p) => p.online && p.os === 'android');
    if (phones.length) parts.push(phones.map((p) => p.name.toLowerCase()).join(', ') + ' // tailscale');
    return parts.join(' · ');
  });
  // The section shows where there is something to run an APK on or a device
  // to reach — or already a build to show, or the toolchain to make one.
  let androidShown = $derived(
    !!androidHost && (androidRuntimeLabel !== '' || (androidHost.builds || []).length > 0 || !!androidHost.canBuild)
  );
  let androidRemote = $derived(!!androidHost?.remoteDesktop?.detected);
  // Every place a build can go, in the order A would pick: what runs on this
  // screen first — unless this screen is a remote desktop, when the device in
  // the player's hand leads.
  function androidTargets() {
    const r = androidHost?.runtimes;
    if (!r) return [];
    const local = [];
    if (r.waydroid?.found && r.waydroid.initialized) {
      local.push({ id: 'waydroid', title: 'WAYDROID', sub: 'install and play on this machine' + (r.waydroid.sessionRunning ? ' · session up' : ''), remote: false });
    }
    if (r.wsa?.found) {
      local.push({ id: 'wsa', title: 'WINDOWS SUBSYSTEM FOR ANDROID', sub: 'install and play on this machine', remote: false });
    }
    const away = [];
    for (const d of (r.adb?.devices || [])) {
      const ok = d.state === 'device';
      away.push({
        id: 'adb:' + d.serial, title: (d.model || d.serial).toUpperCase(),
        sub: ok ? 'install over adb · ' + d.serial : 'adb · ' + d.serial + ' · ' + d.state + (d.state === 'unauthorized' ? ' — allow this computer on the phone' : ''),
        remote: true, dead: !ok,
      });
    }
    for (const p of (r.tailscale?.peers || [])) {
      if (!p.online || p.os !== 'android') continue;
      away.push({ id: 'taildrop:' + p.id, title: p.name.toUpperCase(), sub: 'send the APK with Tailscale · ' + p.ip, remote: true });
    }
    return androidRemote ? [...away, ...local] : [...local, ...away];
  }
  const androidMb = (n) => (n / 1048576).toFixed(1) + ' MB';
  function androidDate(ms) {
    try { return new Date(ms).toISOString().slice(0, 10); } catch (_) { return '—'; }
  }
  // A build's row art: the app's own icon off its build tree (served by
  // /api/build-artifact, which allows the build roots), else the catalog's.
  function androidIcon(b) {
    if (b.icon) return '/api/build-artifact?path=' + encodeURIComponent(b.icon);
    const g = GAMES.find((x) => x.id === b.slug || x.id === b.id);
    return g?.icon || null;
  }
  function androidTargetName(t) {
    const r = androidHost?.runtimes;
    if (t === 'waydroid') return 'WAYDROID';
    if (t === 'wsa') return 'WSA';
    if (String(t).startsWith('adb:')) {
      const d = (r?.adb?.devices || []).find((x) => x.serial === t.slice(4));
      return (d?.model || t.slice(4)).toUpperCase();
    }
    if (String(t).startsWith('taildrop:')) {
      const p = (r?.tailscale?.peers || []).find((x) => x.id === t.slice(9));
      return (p?.name || t.slice(9)).toUpperCase();
    }
    return String(t).toUpperCase();
  }
  function androidSub(b) {
    const job = androidJobFor(b.id);
    if (job) return (job.log || []).slice(-1)[0] || (androidJobVerb(job).toUpperCase() + 'ING…');
    const on = Object.keys(b.installed || {});
    return b.packageId + ' · ' + (on.length ? 'ON ' + on.map(androidTargetName).join(', ') : 'not installed yet');
  }
  // The section's rows: the chooser or the picker while one is open; else a
  // build in progress, the builds, and the way to start one.
  let mobileRows = $derived.by(() => {
    if (!androidHost) return [];
    if (androidChoose) {
      const b = androidChoose;
      return [
        {
          key: 'mobile-back', name: 'Back', title: '◀ ' + String(b.name).toUpperCase(), sub: 'back to the shelf',
          icon: androidIcon(b), size: androidMb(b.size), date: androidDate(b.builtAt), type: 'ANDROID / APK',
          kind: 'apk-back',
        },
        ...androidTargets().map((t) => ({
          key: 'target:' + t.id, name: t.title, title: t.title, sub: t.sub, icon: null,
          size: androidMb(b.size), date: t.remote ? 'REMOTE' : 'LOCAL',
          type: t.id.startsWith('taildrop:') ? 'SEND / TAILSCALE' : 'INSTALL / ' + (t.id === 'waydroid' ? 'WAYDROID' : t.id === 'wsa' ? 'WSA' : 'ADB'),
          kind: 'apk-target', apk: b, target: t,
        })),
        {
          key: 'target:connect', name: 'Connect', title: 'CONNECT A DEVICE…',
          sub: 'adb connect host:port — a phone\u2019s wireless debugging, over any network', icon: null,
          size: '—', date: 'ADB', type: 'ADB / CONNECT', kind: 'apk-connect', apk: b,
        },
        {
          key: 'target:forget', name: 'Forget', title: 'OFF THE SHELF', sub: 'forget it here — the APK stays at ' + b.apk, icon: null,
          size: androidMb(b.size), date: androidDate(b.builtAt), type: 'ANDROID / APK', kind: 'apk-forget', apk: b,
        },
      ];
    }
    if (androidPick) {
      return [
        {
          key: 'mobile-back', name: 'Back', title: '◀ BACK', sub: 'back to the shelf', icon: null,
          size: '—', date: '—', type: 'BUILD / ANDROID', submenu: true, kind: 'apk-back',
        },
        ...androidPick.rows,
      ];
    }
    const rows = (androidHost.builds || []).map((b) => ({
      key: 'apk:' + b.id, name: b.name, title: String(b.name).toUpperCase(),
      sub: androidSub(b), icon: androidIcon(b),
      size: androidMb(b.size), date: androidDate(b.builtAt),
      type: 'ANDROID / APK', kind: 'apk', apk: b,
    }));
    const building = androidBuildJob();
    if (building) {
      rows.unshift({
        key: 'job:' + building.id, name: building.name, title: 'BUILDING ' + String(building.name).toUpperCase(),
        sub: (building.log || []).slice(-1)[0] || 'starting…', icon: null,
        size: '—', date: 'NOW', type: 'BUILD / ANDROID', kind: 'apk-job', job: building,
      });
    }
    rows.push({
      key: 'mobile-build', name: 'Build', title: 'BUILD A GAME',
      sub: androidHost.canBuild
        ? 'pick a game from the shelf → an APK on this shelf'
        : 'needs cordova and the Android SDK on this machine',
      icon: null, size: '—', date: 'LOCAL', type: 'BUILD / ANDROID', submenu: true, kind: 'apk-build-menu',
    });
    return rows;
  });
  function activateMobileRow(i) {
    const r = mobileRows[i];
    if (!r) return;
    if (r.kind === 'apk-back') { closeMobileMenus(); return; }
    if (r.kind === 'apk-build-menu') { sfx.enter(); openAndroidPicker(); return; }
    if (r.kind === 'apk-pick') { startAndroidBuild(r.pick); return; }
    if (r.kind === 'apk-job') { sfx.enter(); showToast((r.job.log || []).slice(-3).join(' · ') || 'building…'); return; }
    if (r.kind === 'apk-target') { installAndroidTo(r.apk, r.target.id, true); return; }
    if (r.kind === 'apk-connect') { connectAndroidDevice(); return; }
    if (r.kind === 'apk-forget') { forgetAndroidBuild(r.apk); return; }
    if (r.kind === 'apk') playAndroidBuild(r.apk);
  }
  function closeMobileMenus() {
    sfx.back();
    androidPick = null;
    androidChoose = null;
    mobileSel = 0;
  }
  // What A does on the Mobile section's rows, for the button bar.
  function mobileActionLabel(r) {
    if (!r) return 'Select';
    switch (r.kind) {
      case 'apk-back': return 'Back';
      case 'apk-build-menu': return 'Open';
      case 'apk-pick': return 'Build';
      case 'apk-job': return 'Log';
      case 'apk-target': return String(r.target.id).startsWith('taildrop:') ? 'Send' : 'Install';
      case 'apk-connect': return 'Connect';
      case 'apk-forget': return 'Remove';
      case 'apk': {
        const t = String(androidHost?.defaultTarget || '');
        return !t ? 'Choose' : t.startsWith('taildrop:') ? 'Send' : t.startsWith('adb:') ? 'Install' : 'Play';
      }
      default: return 'Launch';
    }
  }
  // A on a build: the default target — this machine's runtime, or the device
  // in hand when this is a remote desktop. Y, a hold or a right-click choose.
  function playAndroidBuild(b) {
    if (androidJobFor(b.id)) { showToast('Still working on ' + b.name + '…'); return; }
    const t = androidHost?.defaultTarget || null;
    if (!t) {
      sfx.enter();
      openAndroidChooser(b);
      showToast('Nowhere to run it from here yet — connect a device over adb, or send it with Tailscale.');
      return;
    }
    installAndroidTo(b, t, true);
  }
  async function installAndroidTo(b, target, launch) {
    sfx.enter();
    androidChoose = null;
    mobileSel = 0;
    const send = String(target).startsWith('taildrop:');
    try {
      const d = await androidPost({ action: launch && !send ? 'launch' : 'install', id: b.id, target });
      showToast((send ? 'Sending ' : launch ? 'Starting ' : 'Installing ') + b.name + ' → ' + androidTargetName(target) + '…');
      watchAndroidJob(d.job);
    } catch (e) {
      showToast('Mobile: ' + (e?.message || e));
    }
  }
  function openAndroidChooser(b) {
    if (!b) return;
    androidPick = null;
    androidChoose = b;
    mobileSel = 0;
  }
  // The BUILD picker: what the host can build (/api/android?shelf=1 — this
  // repo's games, the cloud levels, the eShop's carts) plus what only this
  // browser holds: the LIBRARY's carts, which go up as bytes.
  async function openAndroidPicker() {
    if (!androidHost?.canBuild) {
      showToast('This machine cannot build an APK: ' + ((androidHost?.buildNotes || []).join('; ') || 'cordova and the Android SDK are needed'));
      return;
    }
    androidChoose = null;
    androidPick = { rows: [{
      key: 'pick-loading', name: 'Loading', title: 'READING THE SHELF…', sub: 'this repo, the cloud, the eShop, the library',
      icon: null, size: '—', date: '—', type: 'BUILD / ANDROID', kind: 'apk-job', job: { log: [] },
    }] };
    mobileSel = 0;
    let cands = [];
    try {
      const r = await fetch(ANDROID_URL + '?shelf=1', { cache: 'no-store' });
      const d = await r.json();
      cands = d.candidates || [];
    } catch (_) { cands = []; }
    const rows = [];
    const seen = new Set();
    for (const c of cands) {
      if (!c || !c.name || seen.has(c.name)) continue;
      seen.add(c.name);
      const g = GAMES.find((x) => c.name === 'game:' + x.id);
      rows.push({
        key: 'pick:' + c.name, name: c.title, title: String(g?.title || c.title).toUpperCase(),
        sub: c.section + ' // ' + c.name, icon: g?.icon || null,
        size: '—', date: c.section, type: 'BUILD / ' + c.section, kind: 'apk-pick', pick: c,
      });
    }
    for (const c of library.cards) {
      rows.push({
        key: 'pick:shelf:' + c.id, name: c.title, title: String(c.title).toUpperCase(),
        sub: 'LIBRARY // ' + (c.kind === 'eshop' ? 'from the eShop' : c.isMod ? 'mod' : 'your cart'),
        icon: c.cover || null, size: '—', date: 'LIBRARY', type: 'BUILD / LIBRARY', kind: 'apk-pick',
        pick: { shelfId: c.id, title: c.title, name: '', section: 'LIBRARY' },
      });
    }
    if (!rows.length) {
      rows.push({
        key: 'pick-none', name: 'Nothing', title: 'NOTHING TO BUILD', sub: 'no game answered — is this machine online?',
        icon: null, size: '—', date: '—', type: 'BUILD / ANDROID', kind: 'apk-job', job: { log: [] },
      });
    }
    if (!androidPick) return; // closed while the shelf was loading
    androidPick = { rows };
  }
  async function startAndroidBuild(pick) {
    if (!pick) return;
    if (androidBuildJob()) { showToast('A build is already running — one at a time.'); return; }
    sfx.enter();
    androidPick = null;
    mobileSel = 0;
    try {
      const body = { action: 'build', name: pick.name || '', title: pick.title || null };
      if (pick.shelfId) {
        const rec = await getDezaShelfEntry(pick.shelfId);
        if (!rec?.bytes) throw new Error('that cart is no longer on the shelf');
        body.sav = bytesToBase64(rec.bytes);
      }
      const d = await androidPost(body);
      showToast('Building ' + (pick.title || pick.name) + ' for Android…');
      watchAndroidJob(d.job, (j) => {
        if (j.status !== 'done') { showToast('Build failed: ' + (j.error || 'see the server log')); return; }
        showToast((j.build?.name || j.name) + ' built — it is on the Mobile shelf.');
        // On a remote desktop the APK is for the device in hand, not this
        // screen: open the chooser on it straight away.
        if (androidRemote && j.build && screen === 'games' && curSection?.id === 'mobile') openAndroidChooser(j.build);
      });
    } catch (e) {
      showToast('Build: ' + (e?.message || e));
    }
  }
  function bytesToBase64(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(out);
  }
  async function forgetAndroidBuild(b) {
    closeMobileMenus();
    try {
      await androidPost({ action: 'forget', id: b.id });
      await refreshAndroid();
      showToast(b.name + ' is off the shelf — the APK stays where it was.');
    } catch (e) { showToast('Mobile: ' + (e?.message || e)); }
  }
  // adb over the network: a phone's wireless debugging reached by address —
  // its tailnet IP, say. Pairing is a one-time step the phone's own dialog
  // gives the address and code for.
  async function connectAndroidDevice() {
    const addr = prompt('adb connect — the phone\u2019s wireless-debugging address (host:port). Over Tailscale its tailnet IP works.');
    if (!addr) return;
    try {
      const d = await androidPost({ action: 'connect', address: addr.trim() });
      if (d.ok) {
        showToast(d.text || 'Connected.');
      } else {
        const pair = confirm((d.text || 'Not connected.') + '\n\nPair first? On the phone open Wireless debugging → Pair device with pairing code, then enter that address and code here.');
        if (pair) {
          const paddr = prompt('Pairing address (host:port):');
          if (!paddr) return;
          const code = prompt('Pairing code (6 digits):');
          if (!code) return;
          const p = await androidPost({ action: 'pair', address: paddr.trim(), code: code.trim() });
          showToast(p.text || (p.ok ? 'Paired.' : 'Pairing failed.'));
          if (p.ok) await androidPost({ action: 'connect', address: addr.trim() });
        }
      }
      await refreshAndroid();
    } catch (e) { showToast('adb: ' + (e?.message || e)); }
  }
  // The Mobile shelf's row for a queued export, when the desktop that built
  // it is this one: its APK landed in this machine's build tree, where the
  // shelf finds it by itself.
  function androidBuildForExport(job) {
    if (!androidHost || job.platform !== 'android') return null;
    const want = String(job.level || '').toLowerCase();
    const slug = want.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return (androidHost.builds || []).find((b) => String(b.name).toLowerCase() === want || b.id === slug) || null;
  }

  function setLegionFpsMode(on) {
    on = !!on;
    if (legionFpsMode === on) return;
    legionFpsMode = on;
    if (on) showToast('LEGION FPS MODE · left half is the keyboard, right half the mouse');
    const iframe = document.getElementById('gameframe') ||
      document.querySelector('.game-iframe iframe');
    try { iframe?.contentWindow?.postMessage({ type: 'cmg-legion-fps-set', value: on }, '*'); } catch (_) { /* ignore */ }
    if (gameOn) applySplitPads();
  }

  // In FPS mode the left half types its stick as WASD. So on a Legion, stick-
  // shaped keys arriving while the pad is gone — or connected but quiet for
  // LEGION_FPS_QUIET_MS, since the switch need not re-enumerate the pad at
  // all — are the left half talking: two of them within LEGION_FPS_KEY_SPAN_MS
  // make the call. A real keyboard on a docked Legion reads the same and gets
  // the same, which is harmless (keyboard steering, a hint, nothing split),
  // and the pad's first press ends it (pollPad).
  const STICK_KEY_RE = /^(w|a|s|d|arrowup|arrowdown|arrowleft|arrowright)$/i;
  function noteKeyActivity(key) {
    if (legionFpsMode || !legionDetected) return;
    if (typeof key !== 'string' || !STICK_KEY_RE.test(key)) return;
    const now = performance.now();
    if (padConnected && now - padActivityAt < LEGION_FPS_QUIET_MS) return;
    legionKeyHits = now - legionKeyLastAt < LEGION_FPS_KEY_SPAN_MS ? legionKeyHits + 1 : 1;
    legionKeyLastAt = now;
    if (legionKeyHits >= 2) setLegionFpsMode(true);
  }

  // A same-origin game frame holds keyboard focus, so the launcher's own
  // window never hears the keys the left half types in FPS mode: a passive
  // capture-phase listener inside the frame reports them instead. Nothing is
  // consumed — the game still gets every key.
  function injectKeyActivityProbe(e) {
    const iframe = e?.currentTarget || document.getElementById('gameframe');
    if (!iframe || !frameIsSameOrigin(iframe)) return;
    try {
      const w = iframe.contentWindow;
      if (!w || w.__cmgKeyProbe) return;
      w.__cmgKeyProbe = true;
      w.addEventListener('keydown', (ev) => noteKeyActivity(ev && ev.key), { capture: true, passive: true });
    } catch (_) { /* cross-origin frame — the launcher's own onKey still covers the menus */ }
  }

  // ── Touch Controls ────────────────────────────────────────────────────────
  // On-screen touch pad rendered by the game itself.
  // Availability mirrors twin-stick: a `touchControls`
  // flag on the catalog/manifest entry (true, or { default: true }),
  // or a boot-time postMessage
  // { type: 'cmg-touchcontrols', default?: bool }. The launcher only brokers
  // the option — the choice persists per game in localStorage and is pushed
  // into the frame as { type: 'cmg-touchcontrols-set', value }; the game
  // renders/hides its own overlay. The launcher theme rides along as
  // { type: 'cmg-theme', theme } so the pad can match the skin (Nintendo red
  // → Nintendo-gray buttons).
  let touchCtlAvail = $state(false);
  let touchCtlOn = $state(false);
  let touchCtlGameId = null;
  let touchCtlUserSet = false;

  function touchCtlKey(id) { return 'cmg-touchcontrols:' + id; }

  function initTouchControls(id, item) {
    touchCtlGameId = id || null;
    touchCtlUserSet = false;
    const flag = item ? item.touchControls : undefined;
    touchCtlAvail = flag === true || (!!flag && typeof flag === 'object');
    let on = flag === true || !!(flag && flag.default);
    try {
      const saved = id ? localStorage.getItem(touchCtlKey(id)) : null;
      if (saved !== null) on = saved === '1';
    } catch (_) { /* ignore */ }
    touchCtlOn = touchCtlAvail && on;
  }

  function setTouchControls(v) {
    touchCtlOn = !!v;
    touchCtlUserSet = true;
    if (touchCtlGameId) {
      try { localStorage.setItem(touchCtlKey(touchCtlGameId), touchCtlOn ? '1' : '0'); } catch (_) { /* ignore */ }
    }
    applyTouchControls();
  }

  function applyTouchControls() {
    const iframe = document.getElementById('gameframe') ||
      document.querySelector('.game-iframe iframe');
    try { iframe?.contentWindow?.postMessage({ type: 'cmg-touchcontrols-set', value: touchCtlOn }, '*'); } catch (_) { /* ignore */ }
  }

  // Push the launcher skin into the running game so its own chrome (touch
  // pad colors, etc.) can match — cross-origin games can't read cmg-theme
  // from localStorage, so it travels by postMessage.
  function applyGameTheme() {
    const iframe = document.getElementById('gameframe') ||
      document.querySelector('.game-iframe iframe');
    try { iframe?.contentWindow?.postMessage({ type: 'cmg-theme', theme: tweaks.theme }, '*'); } catch (_) { /* ignore */ }
  }

  // ── Touch Controller (no pad in hand) ─────────────────────────────────────
  // A machine with a touchscreen and no pad connected — a Legion Go with its
  // controller off or in a bag, a tablet — gets an on-screen pad over the game:
  // two floating sticks for a twin-stick game, a stick + ABXY for the rest
  // (static/virtual-pad/virtual-pad.js). What it reads goes into the game frame
  // as one more standard Gamepad (touchPadGamepads, through the same
  // getGamepads patch Twin-Stick and Split Controller use), so a game needs no
  // change. A real pad connecting takes the overlay away; disconnecting brings
  // it back. Settings → TOUCH CONTROLLER (and the Guide) switch it off.
  //
  // CONTROLLER SCREEN: with a monitor connected, the game stays on the monitor
  // and the controller goes to the machine's OWN panel instead — the desktop
  // launcher turns the built-in screen on beside the monitor (a Legion set to
  // use only the external display while one is connected has it dark), opens
  // the controller page there (/api/second-screen, lib/second-screen.ts), and
  // puts the displays back when the game ends. The controller page and this one
  // share an origin, so its state arrives on a BroadcastChannel.
  const TOUCH_PAD_KEY = 'cmg-touch-controller';
  const TOUCH_PAD_SCREEN_KEY = 'cmg-touch-controller-screen';
  const SECOND_SCREEN_URL = '/api/second-screen';
  // The controller page resends every 250 ms; this long without a word means
  // its window is gone.
  const TOUCH_PAD_REMOTE_STALE_MS = 4000;
  function readBoolPref(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : v === '1';
    } catch (_) { return fallback; }
  }
  let touchPadPref = $state(readBoolPref(TOUCH_PAD_KEY, true));
  let touchPadScreenPref = $state(readBoolPref(TOUCH_PAD_SCREEN_KEY, true));
  let touchPadTitle = '';
  let touchPadLayout = $derived(twinStickAvail ? 'twin' : 'classic');
  // Same-origin frames only: the pad goes in through the frame's getGamepads.
  // (A cross-origin twin-stick game is told to run its own touch analogs
  // instead — see applyTwinStick.)
  let touchPadWanted = $derived(
    gameOn && touchPadPref && !padConnected && !legionFpsMode && !editorFrameActive && gameFramePatchable
  );
  let secondScreen = $state(null);          // GET /api/second-screen, or null
  let secondScreenOpen = $state(false);
  // PLAY HERE on the controller page: this game stays on one screen from now on.
  let secondScreenDismissed = $state(false);
  let secondScreenBusy = false;
  let secondScreenWanted = $derived(
    touchPadWanted && touchPadScreenPref && !secondScreenDismissed &&
      !!secondScreen?.available && !!secondScreen?.external
  );
  // Not while the controller screen is being asked for: that would flash the
  // pad up on the monitor for the second it takes.
  let touchPadOverlay = $derived(touchPadWanted && isTouch && !secondScreenOpen && !secondScreenWanted && !osdOpen);
  // Whether the frame is being handed the touch pad at all (the overlay can be
  // hidden under the Guide while the pad stays connected).
  let touchPadPresent = $derived(touchPadWanted && (secondScreenOpen || isTouch));
  // Read on every poll of the frame's getGamepads, so plain objects, not $state.
  const touchPadLocal = { axes: [0, 0, 0, 0], bits: 0 };
  const touchPadRemote = { axes: [0, 0, 0, 0], bits: 0, at: 0 };
  let touchPadIndex = -1;
  let touchPadChannel = null;

  function touchPadLive() {
    if (!touchPadWanted) return false;
    if (secondScreenOpen) return performance.now() - touchPadRemote.at < TOUCH_PAD_REMOTE_STALE_MS;
    return isTouch;
  }

  // The touch pad as one more pad in the frame's list: in the first free slot
  // (slot 0 in the usual case, nothing else being connected), kept there while
  // it stays live.
  function touchPadGamepads(pads) {
    if (!touchPadLive()) { touchPadIndex = -1; return pads; }
    const out = Array.prototype.slice.call(pads || []);
    if (touchPadIndex < 0 || out[touchPadIndex]) {
      touchPadIndex = out.findIndex((p) => !p);
      if (touchPadIndex < 0) touchPadIndex = out.length;
    }
    while (out.length <= touchPadIndex) out.push(null);
    const src = secondScreenOpen ? touchPadRemote : touchPadLocal;
    out[touchPadIndex] = gamepadFromState(src, { layout: touchPadLayout, index: touchPadIndex });
    return out;
  }

  // gamepad-support.js reads the pad as well, for the games whose fire buttons
  // only exist as the keys it sends: arcade boards (see processTouchPad there).
  function touchPadForKeys() {
    if (!touchPadLive()) return null;
    return gamepadFromState(secondScreenOpen ? touchPadRemote : touchPadLocal, { layout: touchPadLayout });
  }
  $effect(() => {
    // Read first: at mount the manager's module has not run yet, and an effect
    // that skipped this read would have nothing to re-run it when a game starts.
    const wanted = touchPadWanted;
    const gm = typeof window !== 'undefined' ? window.gamepadManager : null;
    if (gm) gm.touchPadSource = wanted ? touchPadForKeys : null;
  });

  // Tell the frame a pad arrived (or left) the way a real one's first press
  // would: some engines only start polling on gamepadconnected.
  function announceTouchPad(type) {
    const iframe = document.getElementById('gameframe') || document.querySelector('.game-iframe iframe');
    const w = iframe && iframe.contentWindow;
    if (!w || !frameIsSameOrigin(iframe)) return;
    try {
      const ev = new w.Event(type);
      Object.defineProperty(ev, 'gamepad', {
        value: gamepadFromState(secondScreenOpen ? touchPadRemote : touchPadLocal, { layout: touchPadLayout, index: Math.max(0, touchPadIndex) }),
      });
      w.dispatchEvent(ev);
    } catch (_) { /* frame mid-navigation */ }
  }

  function setTouchPadPref(v) {
    touchPadPref = !!v;
    try { localStorage.setItem(TOUCH_PAD_KEY, touchPadPref ? '1' : '0'); } catch (_) { /* ignore */ }
    applyTwinStick();
  }
  function setTouchPadScreenPref(v) {
    touchPadScreenPref = !!v;
    try { localStorage.setItem(TOUCH_PAD_SCREEN_KEY, touchPadScreenPref ? '1' : '0'); } catch (_) { /* ignore */ }
  }

  // Svelte action: the overlay over the game frame.
  function touchPadOverlayAction(node, layout) {
    const pad = mountVirtualPad(node, {
      layout,
      overlay: true,
      acceptMouse: false,
      onChange(state) {
        touchPadLocal.axes = state.axes;
        touchPadLocal.bits = state.bits;
      },
    });
    return {
      update(next) { pad.setLayout(next); },
      destroy() {
        pad.destroy();
        touchPadLocal.axes = [0, 0, 0, 0];
        touchPadLocal.bits = 0;
      },
    };
  }

  function onTouchPadMessage(e) {
    const d = e && e.data;
    if (!d) return;
    if (d.t === 'close') {
      // PLAY HERE on the controller: back to one screen for this game.
      secondScreenDismissed = true;
      return;
    }
    const st = decodePadState(d);
    if (!st) return;
    touchPadRemote.axes = st.axes;
    touchPadRemote.bits = st.bits;
    touchPadRemote.at = performance.now();
  }
  function openTouchPadChannel() {
    try {
      touchPadChannel = new BroadcastChannel(PAD_CHANNEL);
      touchPadChannel.onmessage = onTouchPadMessage;
    } catch (_) { touchPadChannel = null; }
  }

  async function refreshSecondScreen() {
    try {
      const r = await fetch(SECOND_SCREEN_URL, { cache: 'no-store' });
      if (!r.ok) { secondScreen = null; return; }
      const d = await r.json();
      secondScreen = d && typeof d === 'object' ? d : null;
      // The window was closed by hand (or a reload lost track of it): the
      // server has already put the screens back.
      if (secondScreenOpen && d && d.open === false) {
        secondScreenOpen = false;
        secondScreenDismissed = true;
      } else if (!secondScreenOpen && d && d.open === true && !secondScreenWanted) {
        // Left open by a launcher page that reloaded mid-game.
        postSecondScreen({ action: 'close' });
      }
    } catch (_) { secondScreen = null; }
  }

  async function postSecondScreen(body) {
    try {
      const r = await fetch(SECOND_SCREEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return await r.json();
    } catch (e) {
      return { ok: false, reason: String((e && e.message) || e) };
    }
  }

  async function syncSecondScreen(want) {
    if (secondScreenBusy) return;
    if (want && !secondScreenOpen) {
      secondScreenBusy = true;
      const r = await postSecondScreen({
        action: 'open',
        layout: touchPadLayout,
        title: touchPadTitle,
        origin: location.origin,
      });
      secondScreenBusy = false;
      if (r && r.ok) {
        // A grace period: the controller page needs a moment to load and
        // speak, and the game should see its pad from the start.
        touchPadRemote.at = performance.now();
        secondScreenOpen = true;
      } else {
        // Do not keep asking for the rest of this game; the overlay stands in.
        secondScreenDismissed = true;
        if (r && r.reason) showToast('Controller screen: ' + r.reason);
      }
      // The answer may have changed while it was in flight.
      if (!untrack(() => secondScreenWanted) && secondScreenOpen) syncSecondScreen(false);
    } else if (!want && secondScreenOpen) {
      secondScreenBusy = true;
      secondScreenOpen = false;
      await postSecondScreen({ action: 'close' });
      secondScreenBusy = false;
      if (untrack(() => secondScreenWanted)) syncSecondScreen(true);
    }
  }

  $effect(() => {
    const want = secondScreenWanted;
    untrack(() => syncSecondScreen(want));
  });
  // A twin-stick game replaced by a classic one while the screen is up.
  $effect(() => {
    const layout = touchPadLayout;
    if (!untrack(() => secondScreenOpen)) return;
    try { touchPadChannel?.postMessage({ t: 'layout', l: layout }); } catch (_) { /* closed */ }
  });
  // The touch pad arriving or leaving is a pad connecting or disconnecting.
  // Only on a change: a game that pauses on a disconnect must not hear one at
  // boot, or for the Guide coming up over the overlay.
  let touchPadAnnounced = false;
  $effect(() => {
    const on = touchPadPresent;
    if (on === touchPadAnnounced) return;
    touchPadAnnounced = on;
    untrack(() => announceTouchPad(on ? 'gamepadconnected' : 'gamepaddisconnected'));
  });
  // A monitor plugged in mid-game is noticed within a few seconds.
  $effect(() => {
    if (!(gameOn && touchPadPref && touchPadScreenPref && !padConnected && secondScreen?.available)) return;
    const timer = setInterval(refreshSecondScreen, 4000);
    return () => clearInterval(timer);
  });
  // A cross-origin twin-stick game runs its own touch analogs; tell it when
  // the pad situation changes, not only when the frame loads.
  $effect(() => {
    if (!gameOn) return;
    void padConnected; void touchPadPref;
    untrack(() => { if (!gameFramePatchable) applyTwinStick(); });
  });

  let twinTouch = $state({
    left: { id: null, ox: 0, oy: 0, x: 0, y: 0, active: false },
    right: { id: null, ox: 0, oy: 0, x: 0, y: 0, active: false },
  });
  const TWIN_TOUCH_RADIUS = 60;
  const TWIN_TOUCH_DEAD = 10;
  function resetTwinTouch() {
    for (const side of ['left', 'right']) {
      const st = twinTouch[side];
      st.id = null; st.active = false; st.x = 0; st.y = 0;
    }
  }
  function twinTouchGamepad(pads) {
    if (!twinTouchOn || !twinStickAvail) return pads;
    const axes = [0, 0, 0, 0];
    if (twinTouch.left.active) { axes[0] = twinTouch.left.x; axes[1] = twinTouch.left.y; }
    if (twinTouch.right.active) { axes[2] = twinTouch.right.x; axes[3] = twinTouch.right.y; }
    const active = twinTouch.left.active || twinTouch.right.active;
    if (!active) return pads;
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 }));
    const base = pads && pads[0];
    const virtualPad = base ? {
      id: base.id || 'CMG Touch Twin-Stick',
      index: 0,
      connected: true,
      mapping: 'standard',
      timestamp: Date.now(),
      axes: [
        twinTouch.left.active ? axes[0] : (base.axes?.[0] || 0),
        twinTouch.left.active ? axes[1] : (base.axes?.[1] || 0),
        twinTouch.right.active ? axes[2] : (base.axes?.[2] || 0),
        twinTouch.right.active ? axes[3] : (base.axes?.[3] || 0),
      ],
      buttons: base.buttons || buttons,
      vibrationActuator: base.vibrationActuator || null,
    } : {
      id: 'CMG Touch Twin-Stick', index: 0, connected: true, mapping: 'standard',
      timestamp: Date.now(), axes, buttons, vibrationActuator: null,
    };
    const out = Array.prototype.slice.call(pads || []);
    out[0] = virtualPad;
    return out;
  }

  // A game frame is patchable only when same-origin. Decide from the frame's
  // src URL rather than probing contentWindow.document: the probe throws a
  // catchable SecurityError, but Chrome still logs a "Blocked a frame …"
  // console error at the access point even when it's caught — pure noise on
  // every cross-origin game load.
  function frameIsSameOrigin(iframe) {
    try {
      const src = iframe?.getAttribute('src') || '';
      if (!src) return false;
      return new URL(src, window.location.href).origin === window.location.origin;
    } catch (_) { return false; }
  }

  // Patch a same-origin game frame's navigator.getGamepads. The patched
  // function reads twinStickOn, splitPadsOn and backboneOn live, so it
  // installs once per frame document and any toggle takes effect without a
  // reload. Shared by applyTwinStick, applySplitPads and applyBackbone.
  function patchFrameGamepads(iframe) {
    const w = iframe && iframe.contentWindow;
    if (!w || !frameIsSameOrigin(iframe)) return;
    try {
      if (w.__cmgTwinStickWrapped) return;
      w.__cmgTwinStickWrapped = true;
      const orig = typeof w.navigator.getGamepads === 'function'
        ? w.navigator.getGamepads.bind(w.navigator)
        : () => [];
      // The frame's own view, for frameGamepads's fallback and the
      // ?paddebug=1 overlay.
      w.__cmgOrigGetGamepads = orig;
      w.navigator.getGamepads = () => {
        if (!twinStickOn && !splitPadsOn && !backboneLive() && !touchPadLive()) return orig();
        try { return frameGamepads(orig); }
        catch (err) {
          splitDiag.error = String((err && err.message) || err);
          return orig();
        }
      };
    } catch (_) { /* frame navigated mid-flight — the postMessages still land */ }
  }

  // The launcher's (SNES-normalized) pads as the game frame should see them:
  // split into halves first (Split Controller mode), then re-expressed as
  // twin-stick pads, then the touch analogs laid over pad 0.
  function frameGamepads(orig) {
    const compat = window.CMGGamepadCompat;
    const anyConnected = (list) => { for (const p of list) if (p && p.connected) return true; return false; };
    // The launcher's own view first (SNES-normalized, wizard profiles applied).
    // Some engines hand gamepad data only to the focused document, which
    // in-game is the frame, not this window — then the frame's own view is
    // the one that has the pads, and it is used as-is.
    let pads = navigator.getGamepads() || [];
    let source = 'launcher';
    if (!anyConnected(pads) && typeof orig === 'function') {
      const own = orig() || [];
      if (anyConnected(own)) { pads = own; source = 'frame'; }
    }
    splitDiag.source = source;
    splitDiag.pads = Array.prototype.filter.call(pads, (p) => p && p.connected).length;
    // Backbone controls first, on the real pads: the controller is turned
    // before anything else is made of it. (A pad the frame's own plugin
    // already turned — the fallback above — passes through as it is.)
    if (backboneLive() && typeof compat?.backbone === 'function') pads = compat.backbone(pads);
    if (splitPadsLive()) {
      // View is the two-player tap in the split view — and this launcher's
      // own chord button (View + Down opens the Guide in-game, View alone
      // backs out of it), so while the Guide is up View is spoken for, and
      // so is a View the Guide closed on until it is released (pollPad
      // runs before this frame's poll, so the Guide is already down by the
      // time the frame sees that press).
      pads = compat.splitPads(pads, { profile: twinStickAvail ? 'twinstick' : 'generic', viewTaken: osdOpen || padState.viewOwned });
      const halves = [];
      for (const p of pads) if (p && p.__cmgSplitHalf) halves.push('#' + p.index + p.__cmgSplitHalf);
      splitDiag.halves = halves.join(' ');
    } else {
      splitDiag.halves = '';
    }
    splitDiag.at = performance.now();
    // The halves pass through twinStick untouched (they already are the
    // twin-stick expression); any other pad still gets its D-pad/faces
    // re-expressed as sticks.
    if (twinStickOn) pads = compat.twinStick(pads);
    // The touch controller last, as a pad of its own: it already is a
    // twin-stick (or plain) pad and needs no re-expressing.
    return touchPadGamepads(twinTouchGamepad(pads));
  }

  // Patch (same-origin) and/or notify (any origin) the running game frame.
  function applyTwinStick() {
    // Fall back to the class selector: on the iframe's own load event the
    // gameOn-gated id may not be applied yet.
    const iframe = document.getElementById('gameframe') ||
      document.querySelector('.game-iframe iframe');
    const w = iframe && iframe.contentWindow;
    if (!w) return;
    if (frameIsSameOrigin(iframe)) {
      patchFrameGamepads(iframe);
    } else {
      // Cross-origin frames can't be patched, so the launcher's own touch
      // zones/virtual pad never reach them. Tell the game to run its own
      // Touch Twin-Stick analogs (shmup-party's touch-controls.ts). Sent to
      // cross-origin frames ONLY — a same-origin game also listening would
      // double up input and visuals with the launcher's zones. Send the
      // EFFECTIVE state (same gate as the same-origin overlay), not the raw
      // saved toggle: turning Twin-Stick Mode off must also stop the game's
      // touch analogs even though twinTouchOn stays saved for later.
      // The Touch Controller setting asks for the same thing when no pad is
      // in hand on a touchscreen.
      const touchEffective = twinStickAvail && (
        (twinStickOn && twinTouchOn) ||
        (touchPadPref && isTouch && !padConnected && !legionFpsMode)
      );
      try { w.postMessage({ type: 'cmg-twinstick-touch-set', value: touchEffective }, '*'); } catch (_) { /* ignore */ }
    }
    // Cross-origin games apply the toggle themselves off this message.
    try { w.postMessage({ type: 'cmg-twinstick-set', value: twinStickOn }, '*'); } catch (_) { /* ignore */ }
  }
  const HUE_SWATCHES = [
    { hex: '#7CFF4F', hue: 130 }, // green (default)
    { hex: '#4FB8FF', hue: 235 }, // blue
    { hex: '#FF6FB1', hue: 350 }, // pink
    { hex: '#FFB13D', hue: 60 },  // amber
    { hex: '#C18BFF', hue: 290 }, // violet
    { hex: '#56F0E2', hue: 190 }, // cyan
  ];
  const TWEAK_KEY = 'cmg-tweaks';
  const TWEAK_DEFAULTS = { hue: 130, breatheSpeed: 1, scanlines: true, discoMode: false, theme: 'xbox', avatar: '🐵' };
  function loadTweaks() {
    try { return { ...TWEAK_DEFAULTS, ...JSON.parse(localStorage.getItem(TWEAK_KEY) || '{}') }; }
    catch (_) { return { ...TWEAK_DEFAULTS }; }
  }
  let tweaks = $state(loadTweaks());
  function setTweak(key, value) {
    tweaks = { ...tweaks, [key]: value };
    try {
      localStorage.setItem(TWEAK_KEY, JSON.stringify(tweaks));
      // Mirror theme/scanlines to the standalone keys the level editor reads,
      // so an editor opened later boots with the launcher's current look.
      if (key === 'theme') { localStorage.setItem('cmg-theme', value); applyGameTheme(); }
      if (key === 'scanlines') localStorage.setItem('cmg-scanlines', value ? '1' : '0');
    } catch (_) {}
  }

  // ─── Avatar ───────────────────────────────────────────────────────────────
  // The glyph in the dashboard's orb and the boot flash — the player's, not
  // the monkey's, if they say so. The presets cycle on the Settings row (A,
  // or ◀ ▶); the row's field takes any emoji, kept to one or two grapheme
  // clusters so a skin tone + ZWJ sequence like 👩🏼‍💻 counts as one glyph and
  // a pasted paragraph does not become the orb.
  const AVATARS = ['🐵', '👩🏼‍💻', '👨🏻‍💻', '🧑🏾‍💻', '👾', '🤖', '🎮', '🕹️', '👽', '🐱', '🦊', '🐸', '🦄', '🍄', '⭐', '🔥'];
  function sanitizeAvatar(v) {
    const s = String(v || '').trim();
    if (!s) return TWEAK_DEFAULTS.avatar;
    try {
      if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        const parts = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((x) => x.segment);
        return parts.slice(0, 2).join('');
      }
    } catch (_) { /* no segmenter — fall through to a code-unit cap */ }
    return s.slice(0, 16);
  }
  let avatar = $derived(sanitizeAvatar(tweaks.avatar));
  function setAvatar(v) { setTweak('avatar', sanitizeAvatar(v)); }
  function cycleAvatar(dir) {
    const i = AVATARS.indexOf(avatar);
    const n = AVATARS.length;
    setAvatar(i === -1 ? AVATARS[dir < 0 ? n - 1 : 0] : AVATARS[(i + dir + n) % n]);
  }
  // ◀ ▶ on a Settings row turns its value: the theme, or the avatar.
  function settingsMoveH(dir) {
    const it = SETTINGS_ITEMS[settingsSel];
    if (!it) return;
    if (it.id === 'theme') {
      const cur = THEMES.findIndex((t) => t.id === tweaks.theme);
      setTweak('theme', THEMES[(cur + dir + THEMES.length) % THEMES.length].id);
      sfx.nav();
    } else if (it.id === 'avatar') {
      cycleAvatar(dir);
      sfx.nav();
    }
  }

  // Flat, ordered list the OSD renders and gamepad/keyboard nav indexes into.
  // Each section is introduced by a navigable header row (kind:'section'); when
  // that section is collapsed only the header is emitted, so nav and rendering
  // both transparently skip the hidden children.
  let osdItems = $derived.by(() => {
    const out = [];
    const addSection = (name, children) => {
      if (!children.length) return;
      out.push({ key: `sect-${name}`, kind: 'section', section: name, label: name, collapsed: !!osdCollapsed[name] });
      if (!osdCollapsed[name]) out.push(...children);
    };

    // Cheats sub-page: a Back row plus one control per URL-param cheat, each
    // reflecting the param's current state on the running game's iframe.
    if (osdView === 'cheats') {
      addSection('Cheats', [
        { key: 'cheats-back', kind: 'button', label: '‹ Back' },
        ...osdCheats.map((c) =>
          c.kind === 'toggle'
            ? { ...c, value: cheatParam(c.param) === (c.on || '1') }
            : { ...c, value: Number(cheatParam(c.param)) || 0 }
        ),
      ]);
      return out;
    }

    const game = [
      ...(gameOn ? [{ key: 'exit', kind: 'button', label: 'Exit Game' }] : []),
      { key: 'controller', kind: 'button', label: 'Controller Settings' },
      // R3 is the only pad shortcut to fullscreen and SNES-class pads have no
      // stick clicks — this row is their (and touch/mouse users') path to it.
      { key: 'fullscreen', kind: 'button', label: 'Fullscreen' },
    ];
    // Game-advertised OSD action buttons (opt-in per game over cmg-actions).
    // Activating one posts { type:'cmg-action', id } back into the frame.
    for (const a of osdActions) game.push({ key: a.key, kind: 'button', label: a.label, action: a.id });
    // Turbo appears only for games that advertise it (cmg-turbo).
    if (turboAvail) {
      game.push({ key: 'turbo', kind: 'toggle', label: 'Turbo · 2×', value: turboOn });
    }
    // Haptics: for a game that has some of its own (cmg-haptics), and wherever
    // the Guide's and the touch controller's have something to reach — a
    // touchscreen, or a pad that rumbles. Not over the level editor.
    if (gameOn && !editorFrameActive && (hapticsAvail || isTouch || osdPadRumble)) {
      game.push({ key: 'haptics', kind: 'toggle', label: 'Haptics', value: hapticsOn });
    }
    // Backbone controls: the controller stood upright, right stick steering.
    // Offered everywhere but over the level editor (which reads the pad as it
    // is), and its label is the Backbone's status either way: connected, some
    // other controller in hand, or nothing seen yet — which on every browser
    // means no button pressed since the page opened.
    if (!editorFrameActive) {
      const status = backbonePad ? 'connected' : padSeenName ? 'not detected' : 'press any button';
      game.push({ key: 'backbone', kind: 'toggle', label: 'Backbone · ' + status, value: backboneOn });
    }
    // Twin-Stick mode appears only for games that opt in (built-in list,
    // catalog `twinStick` flag, or a cmg-twinstick broadcast).
    // Split Controller (Lenovo Legion Go): each half of one pad as its own
    // player. Offered for every game the launcher itself runs; defaults ON on
    // a Legion Go whose controller comes apart (initSplitPads).
    if (splitPadsAvail) {
      game.push({ key: 'splitpads', kind: 'toggle', label: 'Split Controller · 2P', value: splitPadsOn });
    }
    if (twinStickAvail) {
      game.push({ key: 'twinstick', kind: 'toggle', label: 'Twin-Stick Mode', value: twinStickOn });
      // Gate on device capability, not on how THIS Guide was opened — a hybrid
      // (touchscreen + pad) device that opened the Guide with the pad chord
      // still wants the touch analogs reachable.
      if (isTouch) {
        game.push({ key: 'twinstick-touch', kind: 'toggle', label: 'Touch Twin-Stick', value: twinTouchOn });
      }
    }
    // The Touch Controller (no pad in hand) — for any game the launcher can
    // feed a pad into, on a machine with a touchscreen or a controller screen.
    if ((isTouch || secondScreen?.available) && gameFramePatchable && !editorFrameActive) {
      game.push({ key: 'touchpad', kind: 'toggle', label: 'Touch Controller', value: touchPadPref });
      if (secondScreen?.available) {
        game.push({ key: 'touchpad-screen', kind: 'toggle', label: 'Controller on Built-in Screen', value: touchPadScreenPref });
      }
    }
    // Touch Controls appears only for games that opt in (catalog
    // `touchControls` flag or a cmg-touchcontrols broadcast).
    if (touchCtlAvail) {
      game.push({ key: 'touchcontrols', kind: 'toggle', label: 'Touch Controls', value: touchCtlOn });
    }
    // The Cheats submenu appears only when the running game has advertised a
    // cheat set over postMessage (osdCheats) — opt-in, per game.
    if (osdCheats.length) {
      game.push({ key: 'cheats', kind: 'button', label: 'Cheats' });
    }
    // "Edit Levels" appears only for games that ship a level editor (catalog
    // `levelEditor` flag or a cmg-level-editor broadcast) — opt-in, per game.
    if (osdLevelEditor) {
      game.push({ key: 'leveleditor', kind: 'button', label: 'Edit Levels' });
    }
    // Game-advertised extra builds (e.g. an unlocked EX super-scaler 3D
    // version) each get a launch row; like Cheats, they exist only while the
    // running game has broadcast them (cmg-ex → osdExtras).
    for (const ex of osdExtras) {
      game.push({ key: 'ex:' + ex.url, kind: 'button', label: ex.label, exUrl: ex.url });
    }
    addSection('Game', game);

    // Game-advertised live plugins render as toggles under a "Plugins" header.
    // Like Cheats, this is opt-in per game — the section only exists while the
    // running game has broadcast a plugin set.
    addSection('Plugins', osdPlugins.map((p) => (
      { key: p.key, kind: 'toggle', label: p.label, value: p.value, plugin: p.id }
    )));

    // Master volume for the running game (relayed over cmg-volume). The editor
    // frame plays no audio, so the section hides while it is the active frame.
    if (gameOn && !editorFrameActive) {
      addSection('Sound', [
        // What the BGM is: the game's own, or a track picked here to play in
        // its place (static/osd-bgm.js).
        { key: 'bgm-track', kind: 'select', label: 'BGM track', value: bgmChoice, options: bgmOptions(bgmUnlocked) },
        { key: 'vol-bgm', kind: 'slider', label: 'BGM', value: volBgm, min: 0, max: 100, step: 5, unit: '%' },
        { key: 'vol-sfx', kind: 'slider', label: 'SFX', value: volSfx, min: 0, max: 100, step: 5, unit: '%' },
      ]);
    }

    // The music player docked beside the game, and the watch remote that
    // drives it (see "The music player" below). The remote's row is where the
    // pairing code to type on the watch is shown.
    addSection('Music', [
      { key: 'music-player', kind: 'toggle', label: 'Music Player', value: musicOpen },
      { key: 'watch-music', kind: 'toggle', label: watchMusicOn ? 'Watch remote · ' + formatWatchCode(watchMusicCode) : 'Watch remote', value: watchMusicOn },
    ]);

    addSection('Look', [
      { key: 'hue', kind: 'color', label: 'Glow color', value: tweaks.hue, options: HUE_SWATCHES },
      { key: 'breathe', kind: 'slider', label: 'Breathe speed', value: tweaks.breatheSpeed, min: 0.4, max: 2.2, step: 0.1, unit: '×' },
      { key: 'scanlines', kind: 'toggle', label: 'Scanlines', value: tweaks.scanlines },
      { key: 'disco', kind: 'toggle', label: 'Disco mode', value: tweaks.discoMode },
    ]);
    return out;
  });

  // Keep the selection in range when the list shrinks under it — e.g. a game
  // re-advertises a smaller cheat/plugin set while the Guide is open. The nav
  // handlers also clamp on keypress, but this self-heals the highlight the
  // instant the derived list changes. (osdItems doesn't read osdSel, so no loop.)
  $effect(() => {
    if (osdSel > osdItems.length - 1) osdSel = Math.max(0, osdItems.length - 1);
  });

  // Index of the first non-header row, so resetting the selection lands on an
  // actionable item rather than a section header (which would only collapse it).
  function firstSelectable(items) {
    const i = items.findIndex((it) => it.kind !== 'section');
    return i < 0 ? 0 : i;
  }
  function toggleSection(name) {
    osdCollapsed = { ...osdCollapsed, [name]: !osdCollapsed[name] };
    try { localStorage.setItem(OSD_COLLAPSE_KEY, JSON.stringify(osdCollapsed)); } catch (_) {}
    sfx.nav();
  }
  function openOsd() {
    osdPadRumble = padsThatRumble().length > 0;
    osdView = 'main'; osdSel = firstSelectable(osdItems); osdNav.vDir = 0; osdNav.hDir = 0; osdOpen = true; sfx.enter();
    // Pull keyboard focus out of the game frame so the launcher's own onKey
    // handler drives OSD navigation. A focus-stealing game — especially a
    // cross-origin one, whose keys the launcher can neither read nor forward
    // into — otherwise swallows every arrow/Enter/Esc while the Guide is up.
    if (gameOn) { try { document.getElementById('gameframe')?.blur(); window.focus(); } catch (_) { /* ignore */ } }
  }
  // FBTN_RIGHT / Esc backs out of the Cheats sub-page to the root before it
  // closes the whole Guide; the ✕ button and tap-out always close outright.
  function osdBack() {
    if (osdView === 'cheats') { osdView = 'main'; osdSel = firstSelectable(osdItems); sfx.back(); return; }
    // The back gesture dismisses the topmost overlay first: if the music
    // player is docked open over the game, close it and stay in the Guide — a
    // second press then closes the Guide. This is the primary close path for
    // the docked deck, whose ✕ sits under the in-game two-corner gesture zone.
    if (musicOpen) { closeMusic(); return; }
    closeOsd();
  }
  function closeOsd() {
    // sfx.back() would find the Guide already shut, so settle it by hand.
    buzz('back');
    osdOpen = false; osdView = 'main'; sfx.back();
    // Hand focus back so the game resumes receiving input.
    if (gameOn) { try { document.getElementById('gameframe')?.focus(); } catch (_) { /* ignore */ } }
  }
  function setOsdValue(i, v) {
    const it = osdItems[i]; if (!it) return;
    // Cheat rows carry a `param`: toggles add/remove ?param=<on> (default '1',
    // e.g. ?boss=goki), the stage slider sets ?stage=N (0 kept — it is a valid
    // first stage). Reloads the iframe.
    if (it.param) { setCheat(it.param, it.kind === 'toggle' ? (v ? (it.on || '1') : null) : v); return; }
    // Plugin rows carry a `plugin` id — flip it live in the running game.
    if (it.plugin) { setPlugin(it.plugin, !!v); return; }
    if (it.key === 'vol-bgm' || it.key === 'vol-sfx') { setVolume(it.key, v); return; }
    if (it.key === 'bgm-track') { setBgmChoice(v); return; }
    if (it.key === 'hue') setTweak('hue', v);
    else if (it.key === 'breathe') setTweak('breatheSpeed', Math.round(v * 10) / 10);
    else if (it.key === 'scanlines') setTweak('scanlines', !!v);
    else if (it.key === 'disco') setTweak('discoMode', !!v);
    else if (it.key === 'turbo') setTurbo(!!v);
    else if (it.key === 'haptics') setHaptics(!!v);
    else if (it.key === 'backbone') setBackbone(!!v);
    else if (it.key === 'splitpads') setSplitPads(!!v);
    else if (it.key === 'twinstick') setTwinStick(!!v);
    else if (it.key === 'twinstick-touch') setTwinTouch(!!v);
    else if (it.key === 'touchcontrols') setTouchControls(!!v);
    else if (it.key === 'touchpad') setTouchPadPref(!!v);
    else if (it.key === 'touchpad-screen') setTouchPadScreenPref(!!v);
    // The Music rows: slide the deck in or out over the game, and the watch
    // remote on or off.
    else if (it.key === 'music-player') { if (v) openMusic(); else closeMusic(); }
    else if (it.key === 'watch-music') setWatchMusic(!!v);
  }
  function adjustOsd(i, dir) {
    const it = osdItems[i]; if (!it) return;
    if (it.kind === 'section') {
      // Left collapses, right expands — only act when it changes state.
      if ((dir < 0) !== !!osdCollapsed[it.section]) toggleSection(it.section);
    } else if (it.kind === 'slider') {
      const v = Math.max(it.min, Math.min(it.max, Math.round((it.value + dir * it.step) * 10) / 10));
      setOsdValue(i, v); sfx.nav();
    } else if (it.kind === 'color') {
      const idx = Math.max(0, it.options.findIndex((o) => o.hue === it.value));
      setOsdValue(i, it.options[(idx + dir + it.options.length) % it.options.length].hue); sfx.nav();
    } else if (it.kind === 'select') {
      // Steps through the options and wraps, like the color chips.
      const idx = Math.max(0, it.options.findIndex((o) => o.value === it.value));
      setOsdValue(i, it.options[(idx + dir + it.options.length) % it.options.length].value); sfx.nav();
    } else if (it.kind === 'toggle') {
      setOsdValue(i, dir > 0); sfx.nav();
    }
  }
  function activateOsd(i) {
    const it = osdItems[i]; if (!it) return;
    if (it.kind === 'section') { toggleSection(it.section); return; }
    if (it.kind === 'toggle') { setOsdValue(i, !it.value); sfx.nav(); return; }
    if (it.kind === 'color' || it.kind === 'slider' || it.kind === 'select') { adjustOsd(i, 1); return; }
    // Game-advertised action button: relay it into the frame and hand focus back
    // so the game's own UI (e.g. shmup's Controls remapper) receives input.
    if (it.action) {
      sfx.enter();
      osdOpen = false; osdView = 'main';
      sendGameAction(it.action);
      if (gameOn) { try { document.getElementById('gameframe')?.focus(); } catch (_) {} }
      return;
    }
    if (it.key === 'exit') { sfx.enter(); osdOpen = false; closeGame(); }
    // Same deferred-activation semantics as R3: a mouse/touch/key activation
    // grants fullscreen immediately; a pad press records the intent and the
    // next real gesture cashes it in (see requestFullscreenFromPad).
    else if (it.key === 'fullscreen') { sfx.enter(); requestFullscreenFromPad(); }
    // byMouse decides whether the Controller Layout un-hides the pointer: the
    // panel is mouse-only, so a player who reached it with a click needs the
    // cursor back, while one who reached it on the pad should not get one.
    else if (it.key === 'controller') { sfx.enter(); osdOpen = false; try { window.openControllerConfigurator?.({ byMouse: lastInput === 'mouse' }); } catch (_) {} }
    else if (it.key === 'leveleditor') { openLevelEditor(); }
    else if (it.key === 'cheats') { sfx.enter(); osdView = 'cheats'; osdSel = firstSelectable(osdItems); }
    else if (it.key === 'cheats-back') { osdView = 'main'; osdSel = firstSelectable(osdItems); sfx.back(); }
    else if (it.exUrl) { sfx.enter(); osdOpen = false; launchEx(it.exUrl); }
  }

  // Two-finger corner gesture (bottom-left + top-right at once) opens the OSD on
  // touch, where the SELECT + Down chord isn't available.
  const cornerState = { bl: false, tr: false };
  function cornerDown(c, e) {
    cornerState[c] = true;
    if (cornerState.bl && cornerState.tr) {
      cornerState.bl = false; cornerState.tr = false;
      osdOpenedByTouch = !e || e.pointerType === 'touch';
      openOsd();
    }
  }
  function cornerUp(c) { cornerState[c] = false; }

  function twinTouchStart(e, side) {
    if (!twinTouchOn || !twinStickAvail || osdOpen || (e.pointerType && e.pointerType !== 'touch')) return;
    const st = twinTouch[side];
    if (st.id !== null) return;
    st.id = e.pointerId; st.ox = e.clientX; st.oy = e.clientY; st.x = 0; st.y = 0; st.active = true;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault();
  }
  function twinTouchMove(e, side) {
    const st = twinTouch[side];
    if (st.id !== e.pointerId) return;
    const dx = e.clientX - st.ox, dy = e.clientY - st.oy;
    const mag = Math.sqrt(dx * dx + dy * dy);
    if (mag < TWIN_TOUCH_DEAD) { st.x = 0; st.y = 0; }
    else { st.x = Math.max(-1, Math.min(1, dx / TWIN_TOUCH_RADIUS)); st.y = Math.max(-1, Math.min(1, dy / TWIN_TOUCH_RADIUS)); }
    e.preventDefault();
  }
  function twinTouchEnd(e, side) {
    const st = twinTouch[side];
    if (st.id !== e.pointerId) return;
    st.id = null; st.active = false; st.x = 0; st.y = 0;
    e.preventDefault();
  }

  // Keep the cursor on screen in whichever half of the games screen owns it —
  // the row list, or the strip. Both halves scroll independently, and both nudge
  // by the minimum rather than centring: the shelf you are reading stays put
  // until the cursor actually reaches an edge. Each keeps a lead-in past the
  // cursor so there is always context beyond it — 18% of the list's height for
  // the rows, a flat 24px for the tiles. Assigning scrollTop/scrollLeft still
  // animates; both containers carry scroll-behavior: smooth.
  $effect(() => {
    if (screen !== 'games' || stripOn) return;
    const el = gameRowEls[curSel];
    const list = gameListEl;
    if (!el || !list) return;
    // .games-list is positioned, so it IS the rows' offsetParent and offsetTop is
    // already relative to it.
    const top = el.offsetTop;
    const pad = list.clientHeight * 0.18;
    if (top - pad < list.scrollTop) list.scrollTop = Math.max(0, top - pad);
    else if (top + el.offsetHeight + pad > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + el.offsetHeight + pad - list.clientHeight;
    }
  });

  $effect(() => {
    if (screen !== 'games') return;
    const el = tileEls[secSel];
    const strip = stripEl;
    if (!el || !strip) return;
    // The strip is NOT positioned, so tiles measure against a shared ancestor and
    // the strip's own offset has to come back out.
    const pad = 24;
    const left = el.offsetLeft - strip.offsetLeft;
    if (left - pad < strip.scrollLeft) strip.scrollLeft = Math.max(0, left - pad);
    else if (left + el.offsetWidth + pad > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = left + el.offsetWidth + pad - strip.clientWidth;
    }
  });

  $effect(() => {
    if (screen !== 'settings') return;
    const el = settingsRowEls[settingsSel];
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });

  // Keep the selection in range if the Games list shrinks under it.
  $effect(() => {
    if (gameSel > gamesRows.length - 1) gameSel = Math.max(gamesRows.length - 1, 0);
  });

  // eShop screen: keep the cursor on screen, and in range when the catalog
  // re-reads shorter than it was.
  $effect(() => {
    if (screen !== 'eshop') return;
    const el = eshopRowEls[eshopSel];
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  $effect(() => {
    if (eshopSel > eshopRows.length - 1) eshopSel = Math.max(eshopRows.length - 1, 0);
  });

  // LIBRARY screen: the same two rules.
  $effect(() => {
    if (screen !== 'library') return;
    const el = libCardEls[libSel];
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  $effect(() => {
    if (libSel > library.cards.length - 1) libSel = Math.max(library.cards.length - 1, 0);
  });

  // Auto-focus the BYOD button when landing on an empty console section so
  // gamepad FBTN_BOTTOM can click it. Note: browsers require a *user* gesture to
  // open the native file picker — gamepad input doesn't count. Focusing means a
  // real Enter on a USB keyboard will trigger the picker; programmatic .click()
  // from gamepad polling will be silently denied in some browsers.
  // Not while the .sav picker is up: this re-runs on unrelated reactivity and
  // would rip focus out of the picker's search field mid-word.
  $effect(() => {
    if (screen !== 'games' || !sectionEmpty || !curSection.picker || savPickerOpen) return;
    queueMicrotask(() => { try { byodBtnEl?.focus(); } catch (_) {} });
  });

  // A section whose list shrank under the cursor (a ROM list arrives, a network
  // install graduates) must not leave the selection dangling past the end.
  $effect(() => {
    const max = Math.max(curRows.length - 1, 0);
    if (curSection.sel() > max) curSection.setSel(max);
  });

  // A whole section can vanish under the cursor (a core is uninstalled), taking
  // the strip with it when the catalog is the last one standing. Clamp the tile
  // index and never leave the focus flag parked on a rail that isn't rendered —
  // stripOn already masks it for consumers, this keeps the state itself honest.
  $effect(() => {
    if (secSel > SECTIONS.length - 1) secSel = Math.max(SECTIONS.length - 1, 0);
    if (!stripShown && stripFocus) stripFocus = false;
  });

  // Emulators screen: keep the cursor on screen, same as Settings.
  $effect(() => {
    if (screen !== 'emulators') return;
    const el = emuRowEls[emuSel];
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  $effect(() => {
    if (screen !== 'exports') return;
    const el = exportsRowEls[exportsSel];
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });

  // ─── Strip sections ────────────────────────────────────────────────────────
  // One descriptor per strip tile. shmupX ships a single section — the games
  // catalog — and every INSTALLED emulator core appends one built straight from
  // its catalogue entry, which is what makes the strip appear at all.
  //
  //   name/mark/icon      — the strip tile (mark is the type-mark in the glass
  //                         disc; a section with an icon shows that instead)
  //   title/metaType/date — section header + the disc panel's readout
  //   coreA/coreB         — the credits line in the strip's header
  //   rows                — normalized row descriptors (see romRows)
  //   sel/setSel/activate — cursor + what FBTN_BOTTOM does on a row
  //   byod                — shelf note when rows is empty
  function romRows(list, core) {
    return (list || []).map((g) => ({
      key: g.file || g.url, name: g.name, title: String(g.name).toUpperCase(), sub: g.size,
      icon: null, size: g.size, date: g.date, type: core.metaType,
      file: g.file, url: g.url, kind: g.kind, bios: g.bios,
    }));
  }
  // The same shape for a disc that never came off the mirror. `local` carries
  // the record (blob included) straight through to launchEmuRow, so the row is
  // the only thing that has to know where the game came from.
  function localRows(core) {
    if (core.id === 'ps2') {
      // The disc, then its web build: the same level as a browser game, so the
      // row that can actually play here sits directly under the one Play!
      // cannot run yet (README: AthenaEnv stalls in init_taskman). A disc filed
      // before records carried `web` has no second row — re-exporting adds it.
      return ps2Local.flatMap((g) => {
        const disc = {
          key: 'local:' + g.id, name: g.name, title: String(g.name).toUpperCase(),
          sub: g.source || 'built here', icon: null,
          size: (g.size / 1048576).toFixed(1) + ' MB',
          date: 'LOCAL', type: 'PS2 / BUILT HERE',
          kind: 'local', local: g,
        };
        const url = ps2WebUrl(g.web);
        if (!url) return [disc];
        return [disc, {
          key: 'local-web:' + g.id, name: g.name, title: String(g.name).toUpperCase(),
          sub: 'WEB BUILD // plays here, in the browser', icon: null,
          size: 'WEB', date: 'LOCAL', type: 'PS2 / WEB BUILD',
          kind: 'ps2-web', url, local: g,
        }];
      });
    }
    // This browser's own Super Famicom dumps. Every one of them is local —
    // there is no mirror shelf for this console — so unlike the PS2's these are
    // not a prefix to a hosted list but the whole section.
    //
    // The cartridge leads, when this machine has one, the way the Dezaemon 2
    // disc leads the Saturn section below: it is a game in its own right (the
    // editor every cart on this shelf was drawn in), it is the one row that
    // needs no shelf at all, and a section whose every other row says "no
    // cartridge" should be able to say what a cartridge would be.
    if (core.id === SNES_CORE_ID) {
      const carts = snesRom?.available
        ? [{
          key: 'snes-rom', kind: 'snes-rom',
          name: snesRom.title || 'Dezaemon', title: 'DEZAEMON',
          sub: 'the cartridge · ' + (snesRom.name || 'Dezaemon.sfc') +
            (snesRom.source === 'staged' ? ' · staged' : ' · dev-fixtures') +
            // $DEZAEMON_SFC_SRAM: the save the cartridge boots with, when the
            // operator put one under it (routes/api/dezaemon-sfc.ts).
            (snesRom.sramTitle ? ' · with save ' + snesRom.sramTitle : ''),
          icon: null,
          size: snesRom.size ? (snesRom.size / 1024).toFixed(0) + ' KB' : '—',
          date: 'LOCAL', type: 'SFC / CARTRIDGE',
        }]
        : [];
      return carts.concat(snesLocal.map((g) => ({
        key: 'snes:' + g.id,
        name: g.title,
        title: String(g.title).toUpperCase(),
        sub: (g.developer ? g.developer + ' · ' : '') +
          (g.source === 'library' ? 'SNES LIBRARY' : 'imported') +
          (snesRom?.available ? '' : ' · no cartridge'),
        // The cover is a PNG data URL composed from the cart's own scenery
        // (composeSfcCover), so it goes in as the row's icon and letterboxes
        // in the glass like any other. A dump with a blank graphics bank has
        // none, and falls back to the initials every iconless row wears.
        icon: g.cover || null,
        size: (g.size / 1024).toFixed(0) + ' KB',
        date: g.dumpedAt || 'LOCAL',
        type: 'SFC / ' + (g.source === 'library' ? 'LIBRARY' : 'IMPORTED'),
        kind: 'snes', local: g,
      })));
    }
    // The Dezaemon 2 disc found in dev-fixtures/ (see initDezaemonDisc): the
    // browser core's bring-your-own-disc row, and the desktop Mednafen when the
    // route found one — its cartridge save is where the editor's bigger
    // exports go.
    if (core.id === SATURN_CORE_ID && dezaDisc) {
      const rows = [{
        key: 'local-saturn', kind: 'local-saturn', name: 'Dezaemon 2', title: 'DEZAEMON 2',
        sub: 'dev-fixtures · ' + dezaDiscFiles, icon: null,
        size: dezaDiscSize, date: 'LOCAL', type: 'SATURN / LOCAL DISC',
      }];
      if (dezaDisc.mednafen?.available) {
        rows.push({
          key: 'local-mednafen', kind: 'mednafen', name: 'Dezaemon 2 · Mednafen', title: 'DEZAEMON 2 · MEDNAFEN',
          sub: 'cartridge saves · desktop emulator', icon: null,
          size: dezaDiscSize, date: 'LOCAL', type: 'SATURN / MEDNAFEN',
        });
      }
      return rows;
    }
    // The PlayStation Dezaemons found in dev-fixtures/ (see initDezaemonPsx):
    // one bring-your-own-disc row each, then ONE row per game for the memory
    // cards beside them. One row per card would be 165 rows you cannot press A
    // on; they become worth listing individually when something can load one.
    //
    // These lead the psx mirror shelf rather than replacing it — the psx core
    // carries /PlayStation/manifest.json and that shelf is real, which is what
    // makes this different from the Saturn's branch above. Returning rows is
    // what leads it: coreRows just below spreads romRows in after whatever
    // localRows hands back, so the shelf is appended here for free and
    // concatenating it in as well would list every mirrored title twice.
    if (core.id === PSX_CORE_ID && psxMedia) {
      const rows = (psxMedia.discs || []).map((d) => ({
        key: 'local-psx:' + d.id, kind: 'local-psx',
        name: d.title, title: String(d.title).toUpperCase(),
        sub: 'dev-fixtures · ' + d.code + ' · ' + psxDiscFiles(d) +
          (d.cueFrom === 'generated' ? ' · cue written here, any audio tracks are lost' : '') +
          (psxBiosCaveat(d) ? ' · ' + psxBiosCaveat(d) : ''),
        icon: null,
        size: psxDiscSize(d), date: 'LOCAL', type: 'PSX / LOCAL DISC',
        local: d,
      }));
      for (const g of psxCardGroups) {
        rows.push({
          key: 'local-psx-cards:' + g.game, kind: 'psx-cards',
          name: g.title + ' · memory cards', title: String(g.title).toUpperCase() + ' · MEMORY CARDS',
          sub: g.count + ' ' + (g.count === 1 ? 'card' : 'cards') + ' · read only, nothing writes them yet',
          icon: null,
          size: g.count + (g.count === 1 ? ' CARD' : ' CARDS'), date: 'LOCAL', type: 'PSX / MEMORY CARDS',
          count: g.count, gameTitle: g.title, game: g.game,
        });
      }
      return rows;
    }
    // Arcade boards installed from the eShop. Keyed on the core the record
    // names rather than on a hardcoded id, so a second arcade-ish core costs
    // nothing here. The bytes stay on this origin; the row carries the romset
    // URL and launchEmuRow hands it to the player.
    const boards = arcadeLocal.filter((g) => g.core === core.id);
    if (boards.length) {
      return boards.map((g) => ({
        key: 'arcade:' + g.id,
        name: g.name,
        title: g.title || String(g.name).toUpperCase(),
        sub: g.sub || 'installed here',
        icon: null,
        size: g.size || '—',
        date: g.date || 'LOCAL',
        type: core.metaType,
        kind: 'arcade-local', local: g,
      }));
    }
    return [];
  }
  // The eShop builds shelved on a console (eshopShelfGames), as rows. The
  // same shape the Games list gives an installed build, and the same launch:
  // a browser build served from Cache Storage runs in the frame like any
  // other web game and never touches the core, which only has to be
  // installed for the section to exist.
  function eshopShelfRows(core) {
    return eshopShelfGames(core.id).map((g) => ({
      key: 'eshop:' + g.id, name: g.name, title: g.title || String(g.name).toUpperCase(),
      sub: 'ESHOP // ' + eshopSourceLabel(g) + (eshopStatusOf(g) ? ' · ' + statusLabel(eshopStatusOf(g)) : ''),
      icon: g.icon || null, size: g.size || '— MB', date: g.date || '—',
      type: core.mark + ' / ESHOP', kind: 'eshop-web',
      g,
    }));
  }
  // Rows for an installed core: what this machine built first, then what the
  // eShop filed on it, then the mirror's shelf. A build you just made is the
  // one you came here to play.
  function coreRows(core) {
    return [...localRows(core), ...eshopShelfRows(core), ...romRows(emuManifests[core.id], core)];
  }
  // Empty-shelf copy for an installed core. The three states are distinct on
  // purpose: a manifest that has not arrived is not the same as one that failed,
  // and neither is the same as a console that genuinely deploys no titles.
  function emuNote(core) {
    // The Super Famicom section has no mirror shelf to read — every row on it
    // is a dump this browser holds, plus the cartridge itself — so the manifest
    // states below say nothing about it.
    //
    // The first of the two is barely reachable now. A machine with the
    // cartridge always has at least the cartridge row (see localRows), so the
    // section is empty there only for as long as the ROM probe is in flight;
    // after that an empty section means no cartridge, which is the state that
    // needs explaining.
    if (core.id === SNES_CORE_ID) {
      return snesRom?.available
        ? {
          title: 'NO CARTS YET',
          pre: 'Open a Dezaemon .srm from the level editor\u2019s ',
          path: 'IMPORT → DEZAEMON',
          post: ' sheet, or install one from the published library. The cartridge is here: ' +
            (snesRom.name || 'Dezaemon.sfc') + '.',
          hint: [],
        }
        : {
          title: 'NO CARTRIDGE',
          pre: 'A Super Famicom save needs the game it was saved by. Put the Dezaemon ROM in ',
          path: 'dev-fixtures/',
          post: ' (or name one in $DEZAEMON_SFC_ROM) and reopen this section; ' +
            'a packaged launcher reads the copy `deno task sfc:stage` leaves ' +
            'under static/ instead. Carts can be shelved and exported without it.',
          hint: [],
        };
    }
    // The PlayStation 2 section is built here or installed from the eShop,
    // never read off the mirror: its catalogue entry carries no manifest (see
    // static/emulators.json — cmg's own PS2 shelf is three AthenaEnv discs
    // that come up black under Play!'s HLE kernel, beside browser builds of
    // the same games), so installing the core, from Settings or with the
    // first export, puts nothing on the shelf by itself. The manifest states
    // below would read "fetching undefined" here.
    if (core.id === 'ps2') {
      return {
        title: 'NO GAMES YET',
        pre: 'Build a level for it from the level editor\u2019s ',
        path: 'TARGET → PS2',
        post: ' sheet and add the disc here, or install a PlayStation 2 build from the eShop.',
        hint: [],
      };
    }
    // The Nintendo 64DD section has nothing to list at all: its catalogue
    // entry carries no manifest (the core is served from this origin, like
    // the Super Famicom's), nothing is filed on it, and the one thing it
    // plays — a disk the level editor built, beside the operator's own
    // Dezaemon 3D cartridge and 64DD IPL — is opened from the editor's row,
    // which also installs the core (ensureN64ddCore). Without this branch the
    // tile would read "fetching undefined" for ever.
    if (core.id === 'n64dd') {
      return {
        title: 'NO SHELF',
        pre: 'A 64DD disk is built and opened from the level editor\u2019s ',
        path: 'CONSOLE → N64 → PLAY 64DD',
        post: ' row, with the Dezaemon 3D cartridge and the 64DD IPL found on this machine ' +
          '(dev-fixtures/, or $DEZAEMON_N64_ROM and $N64DD_IPL); nothing is listed here.',
        hint: [],
      };
    }
    // The PlayStation section has a real mirror shelf, so the manifest states
    // below are not nonsense here the way they were for the Super Famicom —
    // they just never mention dev-fixtures/, which is where this section's own
    // rows come from. One branch, for the one state the default cannot explain:
    // the core is installed and this machine has no disc.
    // The guard is Array.isArray and not `!== undefined` because loadEmuManifest
    // writes null for a shelf that could not be read, and null !== undefined —
    // so the looser test would answer a failed mirror read with NO LOCAL DISC
    // and send the user to dev-fixtures/ over a network error. undefined still
    // reaches READING SHELF…, null still reaches the two SHELF UNAVAILABLE arms
    // below, and a shelf that arrived — empty or not — reaches this.
    if (core.id === PSX_CORE_ID && !psxMedia && Array.isArray(emuManifests[core.id])) {
      return {
        title: 'NO LOCAL DISC',
        pre: 'Put a Dezaemon Kids! (SLPS-01503) or Dezaemon+ (SLPS-00335 / SLPS-01504) image in ',
        path: 'dev-fixtures/',
        post: ' (or name one in $DEZAEMON_PSX_DISC) and reopen this section. ' +
          'A .cue beside the image is used as it is; a bare .bin gets a ' +
          'one-track cue written for it, which loses any audio tracks.',
        hint: [],
      };
    }
    const m = emuManifests[core.id];
    if (m === undefined) return { title: 'READING SHELF…', pre: 'Fetching ', path: core.manifest, post: ' from the mirror.', hint: [] };
    if (m === null) {
      // Registration is not control. A hard reload, and DevTools' "Bypass for
      // network", leave this page outside the worker while the registration
      // stays active, and then every mirrored path 404s however sound the
      // install is. Reinstalling cannot fix that — the warm's own fetches would
      // bypass the worker too — so point at the reload instead.
      if (!emuControlled) {
        return {
          title: 'SHELF UNAVAILABLE',
          pre: 'The mirror is not in front of this page, so ',
          path: core.manifest,
          post: ' cannot be read. Reload the page: a hard reload loads it outside the mirror, and so does DevTools’ “Bypass for network”.',
          hint: [],
        };
      }
      return { title: 'SHELF UNAVAILABLE', pre: 'Could not read ', path: core.manifest, post: '. Press A on the row in Settings → Emulators to retry.', hint: [] };
    }
    return { title: 'NO GAMES', pre: 'The mirror lists nothing in ', path: core.manifest, post: ' yet.', hint: [] };
  }
  let SECTIONS = $derived([
    {
      // The strip's one non-console tile: this section is the web — shmupX's
      // own catalog and the eShop's browser builds — so it wears a globe
      // (Lucide's, inline in the template) rather than a console mark.
      id: 'games', name: 'Games', mark: 'SX', icon: null, glyph: 'globe',
      title: 'GAMES', metaType: 'SHMUPX / CATALOG', date: 'SX',
      coreA: 'boot.0728', coreB: 'signal // ok',
      sel: () => gameSel, setSel: (v) => (gameSel = v),
      activate: (i) => activateGamesRow(i),
      rows: gamesRows,
    },
    // Android: the APKs this machine built, run in Waydroid or WSA here or
    // sent to a device (see refreshAndroid). Lucide carries no Android mark
    // (it dropped its brand icons), so the tile wears its "smartphone".
    ...(androidShown ? [{
      id: 'mobile', name: 'Mobile', mark: 'AP', icon: null, glyph: 'smartphone',
      title: 'MOBILE', metaType: 'ANDROID / APK', date: 'AP',
      coreA: androidRuntimeLabel || 'no runtime // build only',
      coreB: androidRemote ? 'remote desktop // ' + (androidHost.remoteDesktop.via || []).join(', ') : 'signal // ok',
      sel: () => mobileSel, setSel: (v) => (mobileSel = v),
      activate: (i) => activateMobileRow(i),
      rows: mobileRows,
      byod: { title: 'NO BUILDS YET', pre: 'Press A on ', path: 'BUILD A GAME', post: ' to make an APK.', hint: [] },
    }] : []),
    // A console a member pack provides takes its tile from the pack's section
    // below rather than from the catalogue: the pack is what makes it playable
    // here, and its section is the one that knows the pack's picker and note.
    ...installedCores.filter((c) => !packSectionFor(c.id)).map((c) => ({
      id: 'emu-' + c.id, name: c.name, mark: c.mark, icon: c.icon || null,
      title: c.title, metaType: c.metaType, date: c.date,
      coreA: c.coreA, coreB: c.coreB,
      sel: () => emuSecSel[c.id] || 0,
      setSel: (v) => (emuSecSel = { ...emuSecSel, [c.id]: v }),
      activate: (i) => launchEmuRow(c, coreRows(c)[i]),
      rows: coreRows(c),
      byod: emuNote(c),
    })),
    // The sections member packs add (packSections): a tile each, shelved and
    // opened like an installed core's — the section object IS a core to
    // coreRows and launchEmuRow — plus the bring-your-own picker and the
    // empty-shelf note the pack wrote for itself.
    ...packSections.map((s) => ({
      id: 'pack-' + s.id, name: s.name, mark: s.mark, icon: s.icon || null,
      title: s.title, metaType: s.metaType, date: s.date,
      coreA: s.coreA, coreB: s.coreB,
      sel: () => emuSecSel[s.id] || 0,
      setSel: (v) => (emuSecSel = { ...emuSecSel, [s.id]: v }),
      activate: (i) => launchEmuRow(s, coreRows(s)[i]),
      rows: coreRows(s),
      ...(s.picker ? {
        picker: { accept: s.picker.accept, multiple: !!s.picker.multiple, onchange: (ev) => onPackPickerChange(ev, s) },
        add: { icon: '⬆', label: s.picker.label || 'Add', run: openSectionPicker },
      } : {}),
      byod: s.byod || packNote(s),
      err: packPickerError[s.id] || '',
    })),
  ]);

  let curSection = $derived(SECTIONS[secSel] || SECTIONS[0]);
  let curRows = $derived(curSection.rows);
  let curSel = $derived(Math.min(curSection.sel(), Math.max(curRows.length - 1, 0)));
  let curRow = $derived(curRows[curSel]);
  let sectionEmpty = $derived(curRows.length === 0);
  // With one section the strip has nothing to switch between, so it is not
  // rendered and the panel falls back to the single-row grid every other screen
  // uses. Installing a core brings both back. Every read of "is the cursor in
  // the strip" goes through stripOn, so a hidden strip can never hold it.
  let stripShown = $derived(SECTIONS.length > 1);
  let stripOn = $derived(stripShown && stripFocus);
  let stripCounter = $derived(
    String(secSel + 1).padStart(2, '0') + ' / ' + String(SECTIONS.length).padStart(2, '0')
  );
  // Second half of the strip's header line. With the cursor up here it advertises
  // the gesture; once the rail collapses it names the shelf you are looking at
  // (the collapsed tiles have dropped their labels) and how to get back to it.
  let stripHint = $derived(stripOn ? 'swipe ↔' : curSection.name + ' · ↑ expand');

  // The catalog entry under the Games cursor (an installed eShop build counts;
  // the trailing ESHOP row has none).
  let currentGame = $derived(gamesRows[gameSel]?.g || null);
  // Section header counter. A pinned BYO row labels itself (BYOB / BYOC) rather
  // than claiming an index in the ROM count it isn't part of.
  let counterText = $derived(
    sectionEmpty
      ? '00 / 00'
      : curRow?.counterLabel
        ? curRow.counterLabel
        : String(curSel + 1).padStart(2, '0') + ' / ' + String(curRows.length).padStart(2, '0')
  );
  // The disc panel reads the section while the cursor is on the strip, and the
  // selected row once it drops into the list.
  let metaName = $derived(stripOn ? curSection.name : (curRow ? curRow.name : '—'));
  let metaSize = $derived(stripOn ? '— MB' : (curRow ? curRow.size : '—'));
  let metaType = $derived(stripOn ? curSection.metaType : (curRow?.type || curSection.metaType));
  let metaDate = $derived(stripOn ? curSection.date : (curRow ? curRow.date : '—'));
  // An installed eShop build's state, the shop screen's eshopStateLabel for
  // the row it lists on a console section — where a failed update otherwise
  // had nowhere to say why. Blank for every other row, and the panel line
  // goes with it.
  let metaState = $derived.by(() => {
    if (stripOn) return '';
    // A Mobile build: what is happening to it, else where it already is.
    if (curRow?.kind === 'apk') {
      const j = androidJobFor(curRow.apk.id);
      if (j) return androidJobVerb(j).toUpperCase() + 'ING · ' + ((j.log || []).slice(-1)[0] || '…');
      const on = Object.keys(curRow.apk.installed || {});
      return on.length ? 'ON ' + on.map(androidTargetName).join(', ') : 'NOT INSTALLED YET';
    }
    if (curRow?.kind !== 'eshop-web') return '';
    const st = eshopStatus[curRow.g?.id];
    if (st?.busy) return 'INSTALLING ' + (st.pct || 0) + '%' + (st.label ? ' · ' + st.label : '');
    if (st?.err) return st.err;
    return st?.updateAvailable ? 'UPDATE AVAILABLE' : 'INSTALLED';
  });
  // What A does from here: open the section (or its file picker, when the
  // section is empty and A goes straight to the dialog), or launch a row.
  let gamesActionLabel = $derived(
    stripOn
      ? (sectionEmpty ? (curSection.picker ? 'Browse' : 'Open') : 'Open')
      : (curRow?.pinned ? 'Browse'
        : (curRow?.kind === 'eshop-menu' || curRow?.kind === 'library-menu') ? 'Open'
        : curSection.id === 'mobile' ? mobileActionLabel(curRow)
        : 'Launch')
  );
  // WebAudio blips
  let ac = null;
  function getAc() {
    if (!ac) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      ac = new Ctor();
    }
    return ac;
  }
  function blip(freq = 440, dur = 0.07, type = 'square', vol = 0.06) {
    try {
      const a = getAc(); if (!a) return;
      if (a.state === 'suspended') a.resume();
      const o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.value = 0; o.connect(g); g.connect(a.destination);
      const t = a.currentTime;
      g.gain.linearRampToValueAtTime(vol, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* ignore */ }
  }
  const sfx = {
    nav:   () => { blip(540, 0.05, 'square', 0.05); guideBuzz('nav'); },
    enter: () => { blip(660, 0.07, 'square', 0.06); setTimeout(() => blip(990, 0.10, 'square', 0.05), 60); guideBuzz('enter'); },
    back:  () => { blip(440, 0.06, 'square', 0.05); setTimeout(() => blip(330, 0.08, 'square', 0.05), 50); guideBuzz('back'); },
    boot:  () => { blip(220, 0.12, 'sawtooth', 0.04); setTimeout(() => blip(440, 0.15, 'sawtooth', 0.04), 120); setTimeout(() => blip(880, 0.25, 'sawtooth', 0.04), 280); },
  };

  function initial(name) {
    const s = name.replace(/[^A-Z0-9]/gi, '').slice(0, 2).toUpperCase();
    return s || '··';
  }

  function pickMenu(idx) {
    const m = MAIN_MENU[idx];
    sfx.enter();
    menuSel = idx;
    if (m.id === 'games') {
      screen = 'games';
    } else if (m.id === 'eshop') {
      openEshop('dashboard');
    } else if (m.id === 'settings') {
      screen = 'settings';
      settingsSel = 0;
      // A pack dropped into the members folder by hand is found by the next
      // read; opening the screen that lists them is the natural one.
      refreshMembers();
    } else if (m.id === 'desktop') {
      // Switch to Desktop mode — the windowed workstation at /desktop/.
      // Root-relative on purpose, same convention as the level editor.
      location.href = '/desktop/';
    }
  }

  function goBack() {
    // The Mobile section's picker and chooser are lists inside the list: B
    // closes them before it leaves the screen.
    if (screen === 'games' && curSection?.id === 'mobile' && (androidPick || androidChoose)) {
      closeMobileMenus();
      return;
    }
    sfx.back();
    // A screen reached from another screen names its parent in SCREEN_DEFS
    // (Emulators → Settings; the eShop, which has two doors, answers with a
    // function); everything else returns to the dashboard.
    const back = SCREEN_DEFS[screen]?.back;
    screen = (typeof back === 'function' ? back() : back) || 'dashboard';
  }

  // ─── Strip navigation ──────────────────────────────────────────────────────
  // The strip and the list under it are one cursor: Down off the strip enters
  // the list, Up from row 0 comes back. A section with no rows keeps the cursor
  // on the strip — there is nothing under it to land on but the empty state,
  // which the A button reaches directly (see SCREEN_DEFS.games.activate).
  function pickSection(i) {
    const next = Math.max(0, Math.min(SECTIONS.length - 1, i));
    if (next !== secSel) {
      // The list under the strip is a different library now — start it at the
      // top, cursor included. Resetting the scroll but keeping the row the
      // section was last left on would only smooth-scroll straight back down
      // the moment Down drops the cursor into it.
      SECTIONS[next].setSel(0);
      secSel = next;
      if (gameListEl) gameListEl.scrollTop = 0;
      sfx.nav();
    }
    stripFocus = stripShown;
  }
  function enterList() {
    if (sectionEmpty) return false;
    stripFocus = false;
    curSection.setSel(Math.min(curSection.sel(), curRows.length - 1));
    return true;
  }
  // Vertical move for the games screen, wired in as SCREEN_DEFS.games.move so
  // keyboard and gamepad share it. `fresh` (a deliberate new press) wraps at the
  // list's bottom; a held repeat clamps — same contract as navMove.
  function gamesMove(dir, fresh = false) {
    if (stripOn) {
      if (dir > 0) enterList();
      return;
    }
    const max = Math.max(curRows.length - 1, 0);
    const next = curSection.sel() + dir;
    // Up off row 0 returns to the strip — unless there isn't one, in which case
    // the list is the whole screen and Up follows navMove's contract instead
    // (a fresh press wraps to the bottom, a held repeat clamps).
    if (next < 0) {
      if (stripShown) { stripFocus = true; return; }
      curSection.setSel(fresh && max > 0 ? max : 0);
      return;
    }
    curSection.setSel(next > max ? (fresh && max > 0 ? 0 : max) : next);
  }
  // Horizontal move — the strip, from either half of the screen. Coming from the
  // list it also pulls focus back up to the strip, so ← / → always means "change
  // section" no matter where the cursor was.
  function gamesMoveH(dir) {
    const next = secSel + dir;
    if (next < 0 || next > SECTIONS.length - 1) return;
    pickSection(next);
  }

  // The current section's file picker. Click the VISIBLE button rather than the
  // hidden input where there is one, so the activation context is anchored to a
  // user-visible element; sections whose picker is a pinned row (Arcade, NES)
  // have no button and fall through to the input, as they always did.
  function openSectionPicker() {
    if (!curSection.picker) return;
    try { if (byodBtnEl) { byodBtnEl.click(); pickerGestureHint(); return; } } catch (_) { /* ignore */ }
    try { byodInputEl?.click(); } catch (_) { /* ignore */ }
    pickerGestureHint();
  }

  // ─── Strip pointer / wheel scrolling ───────────────────────────────────────
  // The strip slides under the finger, and a drag past a few pixels swallows the
  // click so a swipe never launches an emulator.
  let stripDrag = null;
  let stripDragMove = null;
  let stripDragUp = null;
  let stripDragged = false;
  function onStripDown(e) {
    if (!stripEl) return;
    stripDrag = { x: e.clientX, left: stripEl.scrollLeft, moved: false };
    stripEl.style.scrollBehavior = 'auto';
    stripDragMove = (ev) => {
      if (!stripDrag) return;
      const dx = ev.clientX - stripDrag.x;
      if (Math.abs(dx) > 4) stripDrag.moved = true;
      stripEl.scrollLeft = stripDrag.left - dx;
    };
    stripDragUp = () => { stripDragged = !!(stripDrag && stripDrag.moved); endStripDrag(); };
    window.addEventListener('pointermove', stripDragMove);
    window.addEventListener('pointerup', stripDragUp);
    window.addEventListener('pointercancel', stripDragUp);
  }
  function endStripDrag() {
    if (stripEl) stripEl.style.scrollBehavior = 'smooth';
    stripDrag = null;
    if (stripDragMove) window.removeEventListener('pointermove', stripDragMove);
    if (stripDragUp) {
      window.removeEventListener('pointerup', stripDragUp);
      window.removeEventListener('pointercancel', stripDragUp);
    }
    stripDragMove = stripDragUp = null;
  }
  function onStripWheel(e) {
    if (!stripEl) return;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (!d) return;
    e.preventDefault();
    stripEl.style.scrollBehavior = 'auto';
    stripEl.scrollLeft += d;
    stripEl.style.scrollBehavior = 'smooth';
  }
  function onTileClick(i) {
    if (stripDragged) { stripDragged = false; return; }
    if (i === secSel && !stripOn) { stripFocus = true; sfx.nav(); return; }
    pickSection(i);
    sfx.enter();
  }

  // Footer A/B are <div>s, not <button>s, so a touchscreen tap doesn't reliably
  // produce a synthesized click — the onclick never fires on the Steam Deck
  // touchscreen. Bind pointerup instead (fires uniformly for touch, pen, and
  // mouse) and call preventDefault so no late synthesized click double-fires
  // the handler. Returns a handler bound to the given action.
  function tapHandler(action) {
    return (e) => {
      e.preventDefault();
      action();
    };
  }
  // Keyboard twin of tapHandler for every role="button"/role="menuitem" div in
  // here (footer chips, menu items, strip tiles, list rows) — non-native buttons
  // don't synthesize a click on Enter/Space, so without this they were focusable
  // but inert on a keyboard (and for assistive tech).
  function chipKeyHandler(action) {
    return (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        // stopPropagation too: the window-level onKey would otherwise ALSO
        // handle this Enter and activate the (possibly just-changed) screen's
        // selected row — one keystroke, two dispatches.
        e.preventDefault();
        e.stopPropagation();
        action();
      }
    };
  }

  // ── Transient toast ────────────────────────────────────────────────────────
  // Small self-dismissing notice for actions the browser can't honor from
  // gamepad input (file pickers, typing) — surfacing the working alternative
  // beats failing silently.
  let toastMsg = $state('');
  let toastTimer = null;
  function showToast(msg) {
    toastMsg = msg;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastMsg = ''; }, 3600);
  }

  // Browsers only open the native file picker inside a real user gesture — a
  // gamepad press doesn't qualify (same rule as fullscreen; see
  // requestFullscreenFromPad). When the click is about to be silently dropped,
  // tell the player what will work instead.
  function pickerGestureHint() {
    try {
      if (navigator.userActivation && !navigator.userActivation.isActive) {
        showToast('The file picker needs a key press, tap, or click — press ENTER on a keyboard or tap BROWSE.');
      }
    } catch (_) { /* ignore */ }
  }

  let settingsCounterText = $derived(
    String(settingsSel + 1).padStart(2, '0') + ' / ' + String(SETTINGS_ITEMS.length).padStart(2, '0')
  );

  function activateSettings(i) {
    const it = SETTINGS_ITEMS[i];
    if (!it) return;
    settingsSel = i;
    sfx.enter();
    if (it.id === 'theme') {
      const cur = THEMES.findIndex((t) => t.id === tweaks.theme);
      setTweak('theme', THEMES[(cur + 1) % THEMES.length].id);
    } else if (it.id === 'avatar') {
      cycleAvatar(1);
    } else if (it.id === 'emulators') {
      screen = 'emulators';
      emuSel = 0;
    } else if (it.id === 'exports') {
      screen = 'exports';
      exportsSel = 0;
    } else if (it.id === 'touchpad') {
      setTouchPadPref(!touchPadPref);
    } else if (it.id === 'touchpad-screen') {
      if (secondScreen?.available) setTouchPadScreenPref(!touchPadScreenPref);
      else showToast(secondScreen?.reason || 'Not available here');
    } else if (it.id === 'watch-music') {
      setWatchMusic(!watchMusicOn);
    } else if (it.id === 'builder') {
      builderAction(builder?.running ? 'stop' : 'start');
    } else if (it.id === 'steam') {
      addToSteam();
    } else if (it.id === 'steam-favs') {
      setSteamFavs(!steamFavs?.enabled);
    } else if (it.id === 'members') {
      memberInputEl?.click();
    } else if (it.id === 'updates') {
      // Nothing to press: re-read, and say the whole line, which the row itself
      // may have had to cut short.
      refreshUpdates().then(() => showToast('Updates: ' + (updatesSummary || 'off')));
    } else if (it.id === 'version') {
      // Also nothing to press — but refetching the manifest is how this copy
      // learns it has been redeployed under it, so the press is a check for new
      // content as much as it is a way to read the whole line.
      Promise.all([loadManifest(), refreshUpdates()])
        .then(() => showToast('Version: ' + (versionSummary || 'unknown')));
    }
  }

  // urlOverride launches the entry at a different URL than its catalog one —
  // the .sav coverflow's &play=<slug> hand-off — while keeping every per-game
  // capability (twin-stick, touch controls, level editor) keyed to the entry.
  function launchGame(id, urlOverride) {
    sfx.enter();
    chromeDismissed = false;
    frameUrl = null;
    // A long-press pending on a row must not survive into the game and pop
    // the picker over it (openSavPicker's gameOn guard is the second belt).
    rowPressCancel();
    const item = GAMES.find((g) => g.id === id);
    if (!item || !(urlOverride || item.url)) return;
    initTwinStick(id, item);
    initTouchControls(id, item);
    initSplitPads(id, item);
    touchPadTitle = item.name || item.title || '';
    secondScreenDismissed = false;
    // Level-editor availability from the catalog entry (games that broadcast
    // cmg-level-editor on boot override this in onWindowMessage).
    osdLevelEditor = (item && item.levelEditor)
      ? sanitizeLevelEditor(item.levelEditor, id)
      : null;
    // Resolve against the origin the manifest came from — same-origin here
    // ('' → root-relative url), which is what lets gamepad-support.js
    // synthesize mapped keyboard events into the frame.
    let url = urlOverride || item.url;
    // Somebody is already playing this one: bring the game up with its own
    // live-runs panel armed, so the row's LIVE badge leads somewhere.
    if (liveFor({ key: item.id, g: item }) && url.indexOf('online=') === -1) {
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'online=1';
    }
    // Debug flags ride into the game: ?debug=1 on the launcher turns the
    // game page's engine comparison on, and ?builder=CODE names the desktop
    // that runs it (static/phaser-plugins/engine-compare.js).
    const lq = new URLSearchParams(location.search);
    if (lq.get('debug') === '1' && url.indexOf('debug=') === -1) {
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'debug=1';
    }
    // ?turbo=1 on the launcher starts every game that has Turbo at 2×.
    if (lq.get('turbo') === '1' && url.indexOf('turbo=') === -1) {
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'turbo=1';
    }
    const builderCode = lq.get('builder') || '';
    if (builderCode && url.indexOf('builder=') === -1) {
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'builder=' + encodeURIComponent(builderCode);
    }
    gameSrc = manifestOrigin ? new URL(url, manifestOrigin).href : url;
    setTimeout(() => { gameOn = true; }, 30);
  }

  // One launcher for every installed core. All eight players take ?rom=<file>
  // off their own page (core.player), so the only per-core knowledge left is the
  // BIOS list arcade rows carry — everything else is the catalogue entry.
  //
  // Root-relative and therefore same-origin: the worker mirrors the player from
  // the cmg origin, which is exactly what lets gamepad-support.js synthesize
  // mapped keyboard events into the frame. (The PS2 and Switch players also want
  // cross-origin isolation for SharedArrayBuffer; the worker stamps COOP/COEP on
  // their responses, but an iframe only isolates when the embedder does too, so
  // a disc for either of those two is opened as a top-level navigation instead.)
  function launchEmuRow(core, row) {
    if (!core || !row) return;
    // A disc's web build (ps2-library.js `web`): the same level as a browser
    // game, in the frame, with the shmupX entry's capabilities the way every
    // other shmupX hand-off gets them. launchGame blips on its own, so this
    // sits ahead of sfx.enter(). The disc row above it stays top-level.
    if (row.kind === 'ps2-web' && row.url) { launchGame('shmupx', row.url); return; }
    // The disc row itself plays the same web build: A on a disc built here
    // used to hand it to Play! at the top level, which came up black every
    // time (playPs2Record says why), so the disc defaults to the version
    // that runs and the row under it is the same thing spelled out.
    if (row.kind === 'local' && row.local) { playPs2Record(row.local); return; }
    sfx.enter();
    chromeDismissed = false;
    // The local Dezaemon 2 disc: the browser core takes it as a File posted
    // into its frame, the desktop Mednafen is started by the server.
    if (row.kind === 'local-saturn') { launchLocalSaturn(); return; }
    // A SNES row is a save; launchLocalSnes is what finds it a cartridge. The
    // cartridge row itself is the same launch with nothing to put under it.
    if (row.kind === 'snes' && row.local) { launchLocalSnes(row.local); return; }
    if (row.kind === 'snes-rom') { launchLocalSnes(null); return; }
    // The local PlayStation discs, handed to the mirrored player as one zip.
    if (row.kind === 'local-psx') { launchLocalPsx(row.local); return; }
    // A memory-card row is deliberately here and deliberately not a launch: a
    // kind that falls off this ladder reaches the row.file branch below and
    // does nothing at all, and a dead row is worse than one that says why.
    if (row.kind === 'psx-cards') { explainPsxCards(row); return; }
    // An arcade board installed from the eShop: the romset is ours, the player
    // is the core's (mirrored under this origin), so it goes in through the
    // player's bring-your-own-board mode rather than by filename.
    if (row.kind === 'arcade-local') { launchArcadeBoard(row.local, core); return; }
    // An eShop build shelved on this console (eshopShelfRows): a browser
    // build out of Cache Storage, so it runs in the frame like any other web
    // game and the core is never asked for.
    if (row.kind === 'eshop-web') { launchEshopWeb(row.g); return; }
    if (row.kind === 'mednafen') { launchMednafen(); return; }
    // A ps2 "web" row is a browser build living beside the ISOs, not a disc —
    // launch its own url rather than handing the filename to the emulator.
    if (row.kind === 'web' && row.url) {
      gameSrc = row.url;
    } else {
      if (!row.file) return;
      let q = 'rom=' + encodeURIComponent(row.file);
      if (Array.isArray(row.bios) && row.bios.length) {
        const params = new URLSearchParams({ rom: row.file });
        params.set('bios', row.bios.join(','));
        q = params.toString();
      }
      // A disc for an isolated core leaves the frame, as a local one does
      // above and for the same reason: the player refuses to start unless its
      // document is cross-origin isolated, and in this frame it never is —
      // the row opened onto "PS2 needs cross-origin isolation" instead of a
      // game. cmg's own launcher has always gone top-level for these two.
      if (core.isolated) {
        location.href = core.player + '?' + q;
        return;
      }
      gameSrc = core.player + '?' + q;
    }
    setTimeout(() => { gameOn = true; }, 30);
  }

  // ─── ShmupX context menu — .sav coverflow picker ──────────────────────────
  // Right-click, the gamepad's top face button (Y / triangle), the row's
  // shelf badge, or tap-and-hold on the highlighted
  // ShmupX row opens a coverflow over the Dezaemon .sav shelf — the same
  // library the editor's SAVED GAMES drawer reads: the database index first
  // (the only source a deployed build has), the static manifest for offline
  // checkouts. Picking a cover launches the row's own editor URL with
  // &play=<slug> appended — the editor's instant-play hand-off, which imports
  // the cart silently and swaps the frame for the running game.
  const SAV_DB_URL = 'https://evil-invaders-default-rtdb.firebaseio.com';
  const SAV_STATIC_MANIFEST = '/editor/dezaemon/saves.manifest.json';
  // The database index was written before the community table carried a game's
  // page and gameplay video, so those two come off games-db.json instead — the
  // same title join the editor's shelf does. The video is what the coverflow
  // previews on hover / tap-and-hold.
  const SAV_GAMES_DB = '/editor/dezaemon/games-db.json';
  // Catalog entries that own a .sav shelf. A manifest entry can also opt in
  // with `savLibrary: true` — same pattern as twinStick/touchControls.
  const SAV_PICKER_IDS = new Set(['shmupx']);
  // The player's pinned games. One localStorage key shared with the editor's
  // SAVED GAMES drawer, so a game starred on either surface leads both. Ids
  // are the database slugs — static-manifest rows compute the identical slug
  // (savSlugOf mirrors the upload script), so the two sources agree.
  const SAV_FAVS_KEY = 'cmg-deza-favs';
  function readSavFavs() {
    try {
      const raw = JSON.parse(localStorage.getItem(SAV_FAVS_KEY) || '[]');
      if (Array.isArray(raw)) return new Set(raw.filter((v) => typeof v === 'string'));
    } catch (_) { /* unreadable pref — start unpinned */ }
    return new Set();
  }
  let savFavs = $state(readSavFavs());
  function savFavId(item) { return item.slug || savSlugOf(item.title); }
  let savPickerOpen = $state(false);
  let savPickerSel = $state(0);
  let savQuery = $state('');          // the live search filter; '' = the whole shelf
  let savFindOpen = $state(false);    // is the search field on screen
  let savScrubbing = $state(false);   // a finger is on the alpha rail right now
  // The game savPickerSel is MEANT to be on, by identity rather than by index.
  // A plain let, not $state: the follow effect below reads it but must not
  // re-run on it, or writing the selection would retrigger the effect that
  // wrote it. Every write to savPickerSel goes through setSavSel so this
  // cannot drift.
  let savAnchorId = '';
  let savLibrary = $state(null);      // null until first open; [] = nothing reachable
  let savLibraryLoading = $state(false);
  let savLibraryErr = $state('');
  let savCovers = $state({});         // slug -> data URL | null (fetch failed)
  let savPickerGame = $state(null);   // the catalog entry the picker was opened for
  const savCoverPending = new Set();  // in-flight cover fetches; nothing renders off it
  let savLibraryPending = false;

  function rowHasSavPicker(row) {
    const g = row?.g;
    return !!g && (g.savLibrary === true || SAV_PICKER_IDS.has(g.id));
  }

  // Warm the shelf the moment a shelf-owning row is highlighted: the badge
  // gets its game count and the picker opens instantly instead of loading.
  $effect(() => {
    if (screen === 'games' && rowHasSavPicker(curRow)) loadSavLibrary();
  });

  // The upload script's slug algorithm (slugOf in scripts/upload-deza-saves.ts),
  // so static-manifest rows agree with the database keys.
  function savSlugOf(title) {
    const s = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return s || 'save';
  }

  // The editor's matcher (dezaNormTitle in static/editor/index.html).
  function savNormTitle(title) {
    return String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  // Search folding. NFKD splits the accents off "Sōkyūgurentai" and the
  // combining marks are then dropped, so an ASCII keyboard still finds it; it
  // also folds the full-width Latin some of the scraped titles carry. Kana and
  // kanji survive untouched — those match by paste or by an IME, which is what
  // the titleJa column is there for.
  function savFold(s) {
    return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }
  // Built once per row at load, NEVER lazily inside the filter: savLibrary is
  // $state, so its rows are proxies, and writing a field on one from inside a
  // $derived is a mutation during derivation — Svelte 5 throws for that.
  function savBuildHaystacks(rows) {
    for (const r of rows) {
      r._hay = savFold(
        [r.title, r.titleJa, r.developer, r.developerJa, r.genre, r.slug].filter(Boolean).join(' ')
      );
    }
    return rows;
  }

  // Rows in, same rows out — with `url` / `video` filled in where the table
  // knows the game. A missing or unreadable table just means no previews.
  async function savAttachLinks(rows) {
    try {
      const r = await fetch(SAV_GAMES_DB);
      if (!r.ok) return rows;
      const db = await r.json();
      const byTitle = new Map();
      for (const g of db.games || []) byTitle.set(savNormTitle(g[0]), g);
      for (const [from, to] of Object.entries(db.aliases || {})) {
        const target = byTitle.get(to);
        if (target && !byTitle.has(from)) byTitle.set(from, target);
      }
      for (const row of rows) {
        const g = byTitle.get(savNormTitle(row.title));
        if (!g) continue;
        row.url = g[5] || '';
        row.video = g[6] || '';
      }
    } catch (_) { /* no links — the shelf itself is unaffected */ }
    return rows;
  }

  async function loadSavLibrary() {
    if (savLibraryPending || savLibrary) return;
    savLibraryPending = true;
    savLibraryLoading = true;
    savLibraryErr = '';
    try {
      let rows = null;
      try {
        const r = await fetch(SAV_DB_URL + '/dezaemon/index.json');
        if (r.ok) {
          const index = await r.json();
          if (index && typeof index === 'object') {
            rows = Object.keys(index).map((slug) => {
              const e = index[slug] || {};
              return {
                slug,
                file: e.file || slug + '.sav',
                title: e.titleEn || e.fileTitle || slug,
                titleJa: e.titleJa || '',
                developer: e.developerEn || '',
                developerJa: e.developerJa || '',
                genre: e.genre || '',
                hasCover: !!e.hasCover,
              };
            }).filter((s) => s.file);
            if (!rows.length) rows = null;
          }
        }
      } catch (_) { rows = null; }
      if (!rows) {
        // Offline checkout: the static manifest beside the .sav files. Covers
        // live only in the database, so these rows wear the placeholder art.
        const r = await fetch(SAV_STATIC_MANIFEST);
        const data = r.ok ? await r.json() : { saves: [] };
        rows = (data.saves || []).map((s) => ({
          slug: savSlugOf(s.title), file: s.file, title: s.title,
          titleJa: '', developer: '', developerJa: '', genre: '', hasCover: false,
        }));
      }
      await savAttachLinks(rows);
      rows.sort((a, b) => a.title.localeCompare(b.title));
      savBuildHaystacks(rows);
      savLibrary = rows;
    } catch (err) {
      savLibrary = [];
      savLibraryErr = 'COULD NOT READ THE SHELF: ' + (err?.message || err);
    } finally {
      savLibraryPending = false;
      savLibraryLoading = false;
    }
  }

  // The FAVORITES block leads, everything behind it keeps A-Z order (the block
  // itself stays A-Z too, being a stable partition of a sorted list). Rows in,
  // same rows out when nothing is pinned, so the caller keeps its array
  // identity — savShelf leans on that to hand savLibrary back by reference.
  function savHoistFavs(rows) {
    if (!rows?.length || !savFavs.size) return rows;
    const favs = [], rest = [];
    for (const r of rows) (savFavs.has(savFavId(r)) ? favs : rest).push(r);
    return favs.length ? favs.concat(rest) : rows;
  }

  // What the coverflow actually shows: the search filter, then the favorites
  // hoist. Derived, so a toggle or a keystroke re-shelves without refetching,
  // and every picker index — sel, launch, cover prefetch, the alpha rail —
  // reads this order, never savLibrary's.
  //
  // null = not read yet, [] = nothing reachable OR nothing matched; SavPicker
  // tells those two apart by the query it was given, not by the length.
  //
  // This browser's own games lead the whole shelf — the eShop's installed
  // Dezaemon games and the editor's .sav exports (dezaShelfRows), in their own
  // "⬇" bucket ahead of the favorites. They are filtered by the same query but
  // never hoisted: a pin on a local row would only move it within a bucket it
  // already heads.
  let savShelf = $derived.by(() => {
    const locals = dezaShelfRows;
    if (!savLibrary?.length && !locals.length) return savLibrary;
    const terms = savFold(savQuery).split(/\s+/).filter(Boolean);
    const filt = (rows) => (terms.length ? rows.filter((r) => terms.every((t) => r._hay.includes(t))) : rows);
    // The filter runs BEFORE the hoist and never reads savFavs. A predicate
    // that consulted pin state would drop a game out of the shelf on the very
    // toggle that pinned it, and toggleSavFav's findIndex below would then
    // strand the cursor on an index that no longer exists.
    const rows = savHoistFavs(filt(savLibrary || []));
    return locals.length ? [...filt(locals), ...rows] : rows;
  });
  // Everything the badge counts: the database shelf plus the local rows.
  let savShelfTotal = $derived((savLibrary?.length || 0) + dezaShelfRows.length);

  // The alpha rail's rows, derived from the shelf so every `at` is a real,
  // in-range index by construction: a letter with no games simply has no band,
  // which is why the rail needs no skip logic and no disabled state. Keyed by
  // first appearance rather than by a fixed A-Z, because localeCompare files
  // the four punctuation-led titles ("-Devil Dimension- KAKUKAI 2") ahead of A
  // rather than under their first letter — a fixed alphabet would point # at
  // the wrong end of the shelf. Letters bucket from the end of the FAVORITES
  // block so a pinned S hoisted to the front never becomes the S the rail
  // jumps to.
  // The local rows lead everything as their own "⬇" band, so the favorites
  // block — and the letters after it — count from where they end.
  let savBands = $derived.by(() => {
    const rows = savShelf;
    if (!rows?.length) return [];
    let local = 0;
    while (local < rows.length && rows[local].local) local++;
    let from = local;
    while (from < rows.length && savFavs.has(savFavId(rows[from]))) from++;
    const seen = new Map();
    for (let i = from; i < rows.length; i++) {
      const c = String(rows[i].title || '').charAt(0).toUpperCase();
      const key = c >= 'A' && c <= 'Z' ? c : '#';
      const band = seen.get(key);
      if (band) band.n++;
      else seen.set(key, { key, at: i, n: 1 });
    }
    const out = [...seen.values()].sort((a, b) => a.at - b.at);
    if (from > local) out.unshift({ key: '★', at: local, n: from - local });
    if (local > 0) out.unshift({ key: '⬇', at: 0, n: local });
    return out;
  });

  // The single writer of savPickerSel. It stamps the anchor at the same time,
  // so the follow effect below always knows which game the cursor was on
  // before the shelf reshuffled under it.
  function setSavSel(i) {
    savPickerSel = i;
    const item = savShelf?.[i];
    savAnchorId = item ? savFavId(item) : '';
  }

  function toggleSavFav(i) {
    const item = savShelf?.[i];
    if (!item) return;
    // A local row already leads the shelf; pinning it would only write a shelf
    // id into a favorites list the editor's drawer keys by database slug.
    if (item.local) return;
    const id = savFavId(item);
    const next = new Set(savFavs);
    if (next.has(id)) next.delete(id); else next.add(id);
    savFavs = next;
    try { localStorage.setItem(SAV_FAVS_KEY, JSON.stringify([...next])); } catch (_) { /* session-only pin */ }
    // The cover just moved into (or out of) the leading favorites block —
    // follow it, so the fan stays centred on the game that was just starred.
    // The effect below would land the same index a frame later; doing it here
    // too keeps the fan from visibly jumping through the old position first.
    savAnchorId = id;
    const at = savShelf ? savShelf.findIndex((r) => savFavId(r) === id) : -1;
    if (at >= 0 && at !== savPickerSel) savPickerSel = at;
    sfx.nav();
  }

  function fetchSavCover(item) {
    // A local row carries its own art (item.cover); nothing to fetch.
    if (!item || item.local || !item.slug || !item.hasCover) return;
    if (item.slug in savCovers || savCoverPending.has(item.slug)) return;
    savCoverPending.add(item.slug);
    (async () => {
      try {
        const r = await fetch(SAV_DB_URL + '/dezaemon/covers/' + encodeURIComponent(item.slug) + '.json');
        const rec = r.ok ? await r.json() : null;
        savCovers = { ...savCovers, [item.slug]: rec && rec.png ? rec.png : null };
      } catch (_) {
        savCovers = { ...savCovers, [item.slug]: null };
      } finally {
        savCoverPending.delete(item.slug);
      }
    })();
  }

  // Fetch art for the covers in and just beyond the rendered fan as the
  // cursor moves — the full shelf is 258 × ~9KB, far more than a browse needs.
  // Held off entirely while a finger is on the alpha rail: one sweep crosses
  // every band, and 13 fetches per band is the whole library in flight.
  $effect(() => {
    if (!savPickerOpen || savScrubbing || !savShelf?.length) return;
    const lo = Math.max(0, savPickerSel - 6);
    const hi = Math.min(savShelf.length - 1, savPickerSel + 6);
    for (let i = lo; i <= hi; i++) fetchSavCover(savShelf[i]);
  });

  // The cursor follows the GAME, not the index. A search keystroke, a favorite
  // toggle and a shelf that shrank under the cursor all reshuffle savShelf, and
  // this is the one owner that re-points the selection afterwards: find the
  // anchored game again, else clamp where we are into the new range. Reading
  // savShelf is what makes a keystroke re-run it — the clamp this replaced read
  // neither the shelf nor the query, so it could never have fired on one.
  $effect(() => {
    const shelf = savShelf;
    if (!savLibrary) return;
    const n = shelf?.length || 0;
    // untrack so the effect's only dependency is the shelf: reading the value
    // it also writes would make it retrigger itself.
    untrack(() => {
      const at = savAnchorId && n ? shelf.findIndex((r) => savFavId(r) === savAnchorId) : -1;
      const target = at >= 0 ? at : Math.min(Math.max(0, savPickerSel), Math.max(0, n - 1));
      if (savPickerSel !== target) savPickerSel = target;
    });
  });

  function openSavPicker(g) {
    // The gameOn guard covers async entries — a long-press timer that fires
    // after another input already launched a game must not stack the picker
    // over the running frame.
    if (savPickerOpen || gameOn) return;
    if (g) savPickerGame = g;
    savNav.hDir = 0; savNav.hSeenAt = 0; savNav.hHeldSince = 0; savNav.hLastNav = 0;
    savNav.vDir = 0; savNav.vSeenAt = 0; savNav.vHeldSince = 0; savNav.vLastNav = 0;
    // A filter is a browse, not a preference: it never survives a close. The
    // cursor deliberately does — the anchor puts it back on the same game once
    // clearing the query restores the full shelf.
    savQuery = ''; savFindOpen = false; savScrubbing = false;
    // Pins toggled in the editor's drawer (a same-origin iframe away) land
    // between opens — re-read, so both surfaces shelve the same games first.
    savFavs = readSavFavs();
    // Same for the local rows: the editor files exports and the shop files
    // installs between opens too.
    refreshDezaShelf();
    savPickerOpen = true;
    sfx.enter();
    // A shelf that came up empty (offline at the time, fetch error) retries
    // on the next open instead of caching the failure for the session.
    if (savLibrary && !savLibrary.length) savLibrary = null;
    loadSavLibrary();
  }
  function closeSavPicker() {
    if (!savPickerOpen) return;
    savPickerOpen = false;
    savScrubbing = false;
    sfx.back();
  }
  // Esc / the ✕ on the field walk one rung at a time: a live query clears
  // first, then the field goes away, and only then does Esc reach the picker.
  function savFindEscape() {
    if (savQuery) savQuery = '';
    else if (savFindOpen) { savFindOpen = false; sfx.back(); }
    else closeSavPicker();
  }
  function savToggleFind() {
    savFindOpen = !savFindOpen;
    if (!savFindOpen) savQuery = '';
    sfx.nav();
  }
  // The gamepad entry (FBTN_TOP): only while a shelf-owning row is the
  // highlighted row of the games screen.
  function openSavPickerForRow() {
    if (gameOn || screen !== 'games' || stripOn) return false;
    // On a Mobile build the same button opens its target chooser.
    if (curRow?.kind === 'apk') { sfx.enter(); openAndroidChooser(curRow.apk); return true; }
    if (!rowHasSavPicker(curRow)) return false;
    openSavPicker(curRow.g);
    return true;
  }
  // Bounded on the SHELF, not the library: under a search filter the shelf is
  // the shorter of the two, and every keyboard, gamepad and pointer move on
  // the picker funnels through here.
  function savPickerJump(i) {
    if (!savShelf?.length) return;
    const next = Math.max(0, Math.min(savShelf.length - 1, i));
    if (next !== savPickerSel) { setSavSel(next); sfx.nav(); }
  }
  function savPickerMove(dir) { savPickerJump(savPickerSel + dir); }
  // The alpha rail hands back a band index; the band's `at` is already a valid
  // shelf index (savBands is derived from savShelf), so there is nothing to
  // resolve here beyond the shared bounds check.
  function savBandJump(b) {
    const band = savBands[b];
    if (band) savPickerJump(band.at);
  }
  // Gamepad/keyboard stepping between bands: which band the cursor is inside
  // right now, then one along. Bands are ordered by `at`, so the containing
  // band is the last one that starts at or before the cursor.
  function savBandAt(i) {
    let at = 0;
    for (let b = 0; b < savBands.length; b++) {
      if (savBands[b].at <= i) at = b; else break;
    }
    return at;
  }
  function savBandStep(dir) {
    if (!savBands.length) return;
    const here = savBandAt(savPickerSel);
    // Stepping back from inside a band lands on its own first game first —
    // the same "go to the top of this letter, then the previous letter" feel
    // a scrollbar's page-up has.
    const next = dir < 0 && savBands[here].at < savPickerSel ? here : here + dir;
    // Off either end is a no-op, never a clamp: clamping a forward step back
    // onto the final band would re-jump to that band's FIRST game, scrubbing
    // the fan backwards on an input that means "next letter".
    if (next < 0 || next >= savBands.length) return;
    savBandJump(next);
  }
  function launchSavGame(i) {
    const item = savShelf?.[i];
    const g = savPickerGame;
    if (!item || !g || !g.url) return;
    savPickerOpen = false;
    let url;
    try {
      const u = new URL(g.url, window.location.origin);
      // A local row lives on this browser's shelf, not in the database: the
      // editor's hand-off reads it by shelf id instead of by slug.
      if (item.local) u.searchParams.set('playExport', item.shelfId);
      else u.searchParams.set('play', item.slug || savSlugOf(item.title));
      url = u.pathname + u.search + u.hash;
    } catch (_) { return; }
    launchGame(g.id, url);
  }

  // ── Row context gestures ──────────────────────────────────────────────────
  // Right-click and tap-and-hold on a shelf-owning row open the coverflow.
  // The long-press stamps rowPressFiredAt so the click that follows its
  // release is swallowed (consumeRowPress in the row's onclick) instead of
  // ALSO launching the row, and a drag past a few pixels cancels it so list
  // scrolling stays a scroll.
  let rowPress = null;          // { id, x, y, timer }
  let rowPressFiredAt = 0;
  const ROW_PRESS_MS = 550;
  const ROW_PRESS_SLOP = 12;
  function rowPressStart(e, r, i) {
    // A Mobile build's hold opens its target chooser, the way a shelf row's
    // opens the coverflow.
    const apk = r.kind === 'apk' ? r.apk : null;
    if ((!apk && !rowHasSavPicker(r)) || savPickerOpen) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    rowPressCancel();
    rowPress = {
      id: e.pointerId, x: e.clientX, y: e.clientY,
      timer: setTimeout(() => {
        rowPress = null;
        rowPressFiredAt = performance.now();
        stripFocus = false;
        curSection.setSel(i);
        if (apk) openAndroidChooser(apk); else openSavPicker(r.g);
      }, ROW_PRESS_MS),
    };
  }
  function rowPressMove(e) {
    if (!rowPress || rowPress.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - rowPress.x, e.clientY - rowPress.y) > ROW_PRESS_SLOP) rowPressCancel();
  }
  function rowPressEnd(e) {
    if (rowPress && rowPress.id === e.pointerId) rowPressCancel();
  }
  function rowPressCancel() {
    if (rowPress) { clearTimeout(rowPress.timer); rowPress = null; }
  }
  // Self-expiring: a hold whose release never produces a click (the finger
  // lifted over the picker's scrim) must not swallow the NEXT genuine click.
  function consumeRowPress() {
    return performance.now() - rowPressFiredAt < 800;
  }
  function onRowContextMenu(e, r, i) {
    if (r.kind === 'apk') {
      e.preventDefault();
      stripFocus = false;
      curSection.setSel(i);
      openAndroidChooser(r.apk);
      return;
    }
    if (!rowHasSavPicker(r)) return; // other rows keep the native menu
    e.preventDefault();
    if (savPickerOpen) return;
    stripFocus = false;
    curSection.setSel(i);
    openSavPicker(r.g);
  }

  // Gamepad nav state for the picker (edge latch + hold-to-repeat, the same
  // feel as the launcher lists). Plain object — nothing renders off it.
  const savNav = {
    hDir: 0, hSeenAt: 0, hHeldSince: 0, hLastNav: 0,
    // The alpha channel, on the right stick. Kept as its own latch so a
    // diagonal never fires both axes.
    vDir: 0, vSeenAt: 0, vHeldSince: 0, vLastNav: 0,
  };
  function pollSavPickerPad(pad) {
    padState.axisDir = 0; padState.hAxisDir = 0;
    const pressedNow = new Set();
    pad.buttons.forEach((btn, i) => { if (btn?.pressed) pressedNow.add(i); });
    const justPressed = (i) => pressedNow.has(i) && !padState.btn.has(i);
    const dirs = readPadDirs(pad);
    const now = performance.now();
    const isSnes = SNES_PAD_RE.test(pad?.id || '');
    // Ignore direction input while SELECT is held — the still-held SELECT+Up
    // OPEN chord would otherwise feed straight into nav on the picker's first
    // frame (same guard, and same reason, as the OSD branch's selHeld).
    const selHeld = !!pad.buttons[8]?.pressed;
    // The fan is the only thing on screen, so Up/Down fold into prev/next too.
    let h = 0;
    if (!selHeld) {
      if (dirs.left || dirs.up) h = -1;
      else if (dirs.right || dirs.down) h = 1;
      else {
        // Sticks — capped at 1.05 like every other axis read: idle axes on
        // some pads rest at "no input" sentinels like 1.28. SNES pads have no
        // sticks, and their raw slots must not be read as analog at all.
        for (const i of isSnes ? [] : [0, 1]) {
          const v = pad.axes[i];
          if (typeof v !== 'number' || Math.abs(v) > 1.05) continue;
          if (v < -PAD_DEADZONE) { h = -1; break; }
          if (v > PAD_DEADZONE) { h = 1; break; }
        }
      }
    }
    const hReal = h;
    if (h === 0 && savNav.hDir !== 0 && now - savNav.hSeenAt < 80) h = savNav.hDir;
    if (hReal !== 0) savNav.hSeenAt = now;
    if (h !== 0 && h !== savNav.hDir) {
      // Fresh edges are rate-limited like the launcher lists: bounce trains
      // with gaps past the dropout window land as several edges per tap.
      if (now - savNav.hLastNav >= 150 || savNav.hLastNav === 0) {
        savPickerMove(h);
        savNav.hLastNav = now;
      }
      savNav.hHeldSince = now;
    } else if (h !== 0 && h === savNav.hDir) {
      if (now - savNav.hHeldSince >= padState.initialDelayMs && now - savNav.hLastNav >= padState.repeatMs) {
        savPickerMove(h);
        savNav.hLastNav = now;
      }
    }
    savNav.hDir = h;

    // Alpha stepping on the RIGHT stick's Y axis (axes[3]) — the only input
    // the picker does not already spend, so nothing existing changes meaning:
    // the d-pad and the left stick keep folding Up/Down into prev/next. Same
    // five-step edge/dropout/repeat filter as the horizontal channel above.
    // Dead on Android+SNES by construction (no analog slots to read there,
    // which is the same reason that branch hijacks L/L2 for prev/next) — the
    // rail and the keyboard cover that case.
    let v = 0;
    if (!selHeld && !isSnes) {
      const raw = pad.axes[3];
      if (typeof raw === 'number' && Math.abs(raw) <= 1.05) {
        if (raw < -PAD_DEADZONE) v = -1;
        else if (raw > PAD_DEADZONE) v = 1;
      }
    }
    const vReal = v;
    if (v === 0 && savNav.vDir !== 0 && now - savNav.vSeenAt < 80) v = savNav.vDir;
    if (vReal !== 0) savNav.vSeenAt = now;
    if (v !== 0 && v !== savNav.vDir) {
      if (now - savNav.vLastNav >= 150 || savNav.vLastNav === 0) {
        savBandStep(v);
        savNav.vLastNav = now;
      }
      savNav.vHeldSince = now;
    } else if (v !== 0 && v === savNav.vDir) {
      if (now - savNav.vHeldSince >= padState.initialDelayMs && now - savNav.vLastNav >= padState.repeatMs) {
        savBandStep(v);
        savNav.vLastNav = now;
      }
    }
    savNav.vDir = v;

    if (IS_ANDROID && isSnes) {
      // Android Chrome + SNES: the D-pad doesn't report and physical R
      // arrives remapped to the L2 slot — L/L2 are the primary prev/next
      // there, exactly as they are the launcher lists' primary up/down.
      if (justPressed(4)) savPickerMove(-1);
      if (justPressed(6)) savPickerMove(1);
    } else {
      // Shoulders page, triggers jump to the ends — the shelf is 258 long.
      if (justPressed(4)) savPickerJump(savPickerSel - 10);
      if (justPressed(5)) savPickerJump(savPickerSel + 10);
      if (justPressed(6)) savPickerJump(0);
      if (justPressed(7)) savPickerJump(savShelf ? savShelf.length - 1 : 0);
    }
    // FBTN_LEFT (X / square) pins the centred cover to the favorites block.
    if (justPressed(2)) toggleSavFav(savPickerSel);
    if (justPressed(0) || justPressed(9)) { lastInput = 'pad'; launchSavGame(savPickerSel); }
    else if (justPressed(1) || justPressed(8)) closeSavPicker();
    // The SELECT still held from the opening chord must not read as Back once
    // it is finally released back in the launcher branch.
    if (!pressedNow.has(8)) { padState.selChordFired = false; padState.selArmed = false; }
    padState.btn = pressedNow;
  }

  // Gamepad nav for the first-run offer. Two rows on one axis, so it needs one
  // latch where pollSavPickerPad needs four — but the same edge-then-repeat
  // feel, so a held stick does not flick between the rows.
  const nudgeNav = { vDir: 0, vSeenAt: 0, vHeldSince: 0, vLastNav: 0 };
  function pollSteamNudgePad(pad) {
    padState.axisDir = 0; padState.hAxisDir = 0;
    const pressedNow = new Set();
    pad.buttons.forEach((btn, i) => { if (btn?.pressed) pressedNow.add(i); });
    const justPressed = (i) => pressedNow.has(i) && !padState.btn.has(i);
    const dirs = readPadDirs(pad);
    const now = performance.now();
    const isSnes = SNES_PAD_RE.test(pad?.id || '');
    let v = 0;
    if (dirs.up || dirs.left) v = -1;
    else if (dirs.down || dirs.right) v = 1;
    else {
      // Capped at 1.05 like every other axis read here: idle axes on some pads
      // rest at "no input" sentinels like 1.28. SNES pads have no sticks, and
      // their raw slots must not be read as analog at all.
      for (const i of isSnes ? [] : [1]) {
        const a = pad.axes[i];
        if (typeof a !== 'number' || Math.abs(a) > 1.05) continue;
        if (a < -PAD_DEADZONE) { v = -1; break; }
        if (a > PAD_DEADZONE) { v = 1; break; }
      }
    }
    const vReal = v;
    if (v === 0 && nudgeNav.vDir !== 0 && now - nudgeNav.vSeenAt < 80) v = nudgeNav.vDir;
    if (vReal !== 0) nudgeNav.vSeenAt = now;
    if (v !== 0 && v !== nudgeNav.vDir) {
      if (now - nudgeNav.vLastNav >= 150 || nudgeNav.vLastNav === 0) {
        lastInput = 'pad';
        steamNudgeMove(v);
        nudgeNav.vLastNav = now;
      }
      nudgeNav.vHeldSince = now;
    } else if (v !== 0 && v === nudgeNav.vDir) {
      if (now - nudgeNav.vHeldSince >= padState.initialDelayMs && now - nudgeNav.vLastNav >= padState.repeatMs) {
        lastInput = 'pad';
        steamNudgeMove(v);
        nudgeNav.vLastNav = now;
      }
    }
    nudgeNav.vDir = v;
    if (justPressed(0) || justPressed(9)) { lastInput = 'pad'; steamNudgeActivate(); }
    else if (justPressed(1) || justPressed(8)) { lastInput = 'pad'; dismissSteamNudge(); }
    // A SELECT still held from somewhere else must not read as Back once it is
    // finally released back in the launcher branch.
    if (!pressedNow.has(8)) { padState.selChordFired = false; padState.selArmed = false; }
    padState.btn = pressedNow;
  }

  async function loadManifest() {
    // Launcher content, fetched SAME-ORIGIN only (/games.manifest.json), else
    // keep the baked seeds. Same-origin keeps every game url root-relative,
    // which is what allows mapped gamepad→keyboard input injection into the
    // game frame.
    const asList = (v) => (Array.isArray(v) ? v : null);
    const tryFetch = async (base) => {
      const r = await fetch(base + '/games.manifest.json?ts=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const data = await r.json();
      // Accept { games, eshop } or a bare games array (older manifest shape).
      // The eShop half is read by loadEshopCatalog (static/eshop-library.js),
      // not here.
      const games = asList(data) || asList(data && data.games);
      if (!games || !games.length) throw new Error('empty manifest');
      // The stamp rides along with the games rather than being fetched again:
      // it describes THIS response, and a second GET could land on a different
      // deploy. A bare-array manifest (the older shape) carries none, which
      // reads as "unknown" rather than as a failure.
      return { games, base, stamp: data && !Array.isArray(data) && data.version
        ? {
          version: String(data.version),
          source: data.versionSource ? String(data.versionSource) : null,
          generatedAt: data.generatedAt ?? null,
        }
        : null };
    };
    let res = null;
    try {
      res = await tryFetch('');
    } catch (_e) {
      return; // fetch failed — keep the baked-in seeds
    }
    manifestOrigin = res.base;
    // Write the backing $state; GAMES is a $derived over it.
    manifestGames = res.games;
    manifestStamp = res.stamp;
    if (gameSel >= GAMES.length) gameSel = 0;
  }

  // ─── Started for one game ───────────────────────────────────────────────────
  // A favorite's own Steam entry starts the launcher with --game <section>:<row>
  // or --play <shelf slug> (lib/steam-favorites.ts). /api/launch hands that
  // back; the effect below opens it as soon as its row has loaded (a console's
  // shelf arrives after the strip), and closing that game quits the launcher,
  // so Steam sees the game it started end. Once per tab: a reload mid-game must
  // not stack a second launch, and a launcher that could not quit stays the
  // whole launcher.
  const LAUNCH_DONE_KEY = 'shmupx-launch-done';
  const LAUNCH_WAIT_MS = 20000;
  let launchPending = $state(null);   // { game, play } still to open
  let launchSingle = false;           // quit when the game it opened closes
  async function readLaunchTarget() {
    try { if (sessionStorage.getItem(LAUNCH_DONE_KEY)) return; } catch (_) { /* no session storage: launch anyway */ }
    let t = null;
    try {
      const r = await fetch('/api/launch', { cache: 'no-store' });
      t = r.ok ? await r.json() : null;
    } catch (_) { return; } // the hosted site has no such route
    if (!t || !t.ok || !t.single) return;
    launchSingle = true;
    launchPending = { game: t.game || '', play: t.play || '' };
    setTimeout(() => {
      if (!launchPending) return;
      launchPending = null;
      launchSingle = false;
      showToast('Could not find ' + (t.play || t.game) + ' — here is the whole launcher');
    }, LAUNCH_WAIT_MS);
  }
  function launchDone() {
    launchPending = null;
    try { sessionStorage.setItem(LAUNCH_DONE_KEY, '1'); } catch (_) { /* once per launch is enough */ }
  }
  // Re-runs as the catalogue and the console shelves load, until the row is
  // there. The launch itself is untracked: it reads half the dashboard, none
  // of which should make this run again.
  $effect(() => {
    const t = launchPending;
    if (!t || !bootGone || gameOn) return;
    if (t.play) {
      const g = GAMES.find((x) => SAV_PICKER_IDS.has(x.id));
      const url = g ? shelfPlayUrl(g.url, t.play, window.location.origin) : '';
      if (!url) return;
      untrack(() => {
        launchDone();
        screen = 'games';
        launchGame(g.id, url);
      });
      return;
    }
    const at = launchTarget(SECTIONS, t.game);
    if (!at) return;
    untrack(() => {
      const section = SECTIONS[at.section];
      launchDone();
      screen = 'games';
      stripFocus = false;
      secSel = at.section;
      section.setSel(at.row);
      section.activate(at.row);
    });
  });
  function quitLauncher() {
    fetch('/api/launch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'quit' }),
    }).then((r) => r.json()).then((d) => {
      // Nothing to quit (a launcher that is not ours to end): stay up as the
      // whole launcher from here on.
      if (!d || !d.quitting) launchSingle = false;
    }).catch(() => { launchSingle = false; });
  }

  function closeGame() {
    // A launcher started for this one game ends with it.
    if (launchSingle) quitLauncher();
    // Keep gameSrc set through the fade-out so the iframe unmounts after the
    // transition plays.
    let unmounted = false;
    const unmount = () => { if (!unmounted) { unmounted = true; gameSrc = null; } };
    setTimeout(unmount, 500);
    gameOn = false;
    frameUrl = null;
    chromeDismissed = false;
    // Drop the prior game's advertised cheats; the next game re-broadcasts its
    // own on boot. closeGame is the single chokepoint between games (the list
    // is only reachable when no game is on), so this alone prevents stale carry-over.
    osdCheats = [];
    osdPlugins = [];
    osdActions = [];
    osdExtras = [];
    osdLevelEditor = null;
    turboAvail = false;
    turboOn = false;
    hapticsAvail = false;
    dropFrameHaptics();
    twinStickAvail = false;
    twinStickOn = false;
    twinGameId = null;
    twinStickUserSet = false;
    resetSplitPads();
    touchCtlAvail = false;
    touchCtlOn = false;
    touchCtlGameId = null;
    touchCtlUserSet = false;
    sfx.back();
  }

  function onIconError(e, name) {
    const img = e.currentTarget;
    const parent = img.parentNode;
    if (parent) parent.innerHTML = '<span class="ph">' + initial(name) + '</span>';
  }

  let clockTimer;
  let bootTimer;
  let padRaf = null;
  const padSeenBtns = new Set();
  const padSeenAxes = new Set();

  // ?paddebug=1 — on-screen gamepad monitor for devices without devtools
  // (handhelds, TVs). Shows the browser's RAW pad state alongside the
  // compat-plugin-normalized view, so quirky button/axis layouts can be
  // reported from the couch.
  const padDebugOn = typeof location !== 'undefined' && /[?&]paddebug=1/.test(location.search);
  let padDebugText = $state('');

  // Backbone detection. When one connects, a short notice says so (once per
  // tab, so a reload doesn't repeat it), and the Guide's Backbone Controls
  // row reads "connected" while it is in. Players without one never see
  // either. Matched on the pad's id: Android's WebView/Chrome puts the
  // device name and "Vendor: 358a" (Backbone Labs) in it, iOS the
  // GameController name. Polled rather than left to gamepadconnected, so a
  // Backbone already in the port at launch counts as soon as the browser
  // exposes it (which, on every browser, is its first button press).
  const BACKBONE_TOLD_KEY = 'cmg-backbone-told';
  const isBackbonePad = (p) =>
    !!p && p.connected !== false &&
    (/backbone/i.test(p.id || '') || /vendor:\s*358a/i.test(p.id || '') || /(^|[^0-9a-f])358a-/i.test(p.id || ''));
  // The controller's own name, as the browser reports it, without the
  // "(STANDARD GAMEPAD Vendor: … Product: …)" tail.
  const padName = (p) => String(p?.id || '').replace(/\s*\(.*$/, '').replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').trim() || 'Controller';
  let backbonePad = $state(false);
  let padSeenName = $state('');
  const PAD_TOLD_KEY = 'cmg-pad-told';
  function backboneTick(pads) {
    let on = false;
    let first = null;
    try {
      on = Array.prototype.some.call(pads || [], isBackbonePad);
      first = Array.prototype.find.call(pads || [], (p) => p && p.connected !== false) || null;
    } catch (_) { /* ignore */ }
    const seen = first ? padName(first) : '';
    if (seen !== padSeenName) {
      padSeenName = seen;
      // Some other controller: say once per tab what the browser calls it, so
      // a Backbone that reports under another name still shows up somewhere.
      if (seen && !on) {
        let toldPad = false;
        try { toldPad = sessionStorage.getItem(PAD_TOLD_KEY) === '1'; } catch (_) { /* ignore */ }
        if (!toldPad) {
          try { sessionStorage.setItem(PAD_TOLD_KEY, '1'); } catch (_) { /* ignore */ }
          showToast('🎮 ' + seen + ' connected');
        }
      }
    }
    if (on === backbonePad) return;
    backbonePad = on;
    if (!on) return;
    let told = false;
    try { told = sessionStorage.getItem(BACKBONE_TOLD_KEY) === '1'; } catch (_) { /* ignore */ }
    if (told) return;
    try { sessionStorage.setItem(BACKBONE_TOLD_KEY, '1'); } catch (_) { /* ignore */ }
    showToast('Backbone 🎮 connected');
  }

  function padDebugTick() {
    if (!padDebugOn) return;
    const fmt = (p, tag) => {
      if (!p) return null;
      const btns = [];
      for (let i = 0; i < p.buttons.length; i++) if (p.buttons[i]?.pressed) btns.push(i);
      const axs = [];
      for (let i = 0; i < p.axes.length; i++) {
        const v = p.axes[i];
        if (typeof v === 'number' && Math.abs(v) > 0.2) axs.push(`${i}:${v.toFixed(2)}`);
      }
      return `${tag} #${p.index} map:${p.mapping || '""'} b:${p.buttons.length} a:${p.axes.length}\n` +
        `  pressed:[${btns.join(',')}] axes:[${axs.join(' ')}]\n  ${(p.id || '').slice(0, 48)}`;
    };
    const lines = [];
    try {
      for (const p of (window.CMGGamepadCompat?.raw?.() || [])) {
        const s = fmt(p, 'RAW ');
        if (s) lines.push(s);
      }
    } catch (_) { /* ignore */ }
    try {
      for (const p of ((navigator.getGamepads && navigator.getGamepads()) || [])) {
        const s = fmt(p, 'NORM');
        if (s) lines.push(s);
      }
    } catch (_) { /* ignore */ }
    // Two players is not a Legion matter alone — two pads say it anywhere.
    if (legionDetected || splitPadsOn || legionFpsMode || twoPlayers.pads > 1 || eshopFilter === '2P') {
      lines.push(`two players: ${twoPlayers.two ? 'yes' : 'no'} · pads used: ${twoPlayers.pads} · halves: ${twoPlayers.halves ? 'both' : 'no'} · 2P filter: ${eshopFilter === '2P' ? 'on' : 'off'}${eshopChipsTucked ? ' (chips tucked)' : ''}`);
    }
    if (legionDetected || splitPadsOn || legionFpsMode) {
      let targets = '';
      let claimed = '';
      try { targets = (window.CMGGamepadCompat?.splitTargets?.(navigator.getGamepads?.() || []) || []).join(','); } catch (_) { /* ignore */ }
      try { claimed = (window.CMGGamepadCompat?.splitStatus?.() || []).map((s) => s.key.split(':')[0] + (s.claimed ? ':R' : ':-')).join(' '); } catch (_) { /* ignore */ }
      const why = !splitPadsOn ? 'off' : legionFpsMode ? 'fps' : editorFrameActive ? 'editor' : 'yes';
      lines.push(`legion: ${hostDevice?.model || (legionPadSeen ? 'pad id' : 'no')} · split: ${splitPadsOn ? 'on' : 'off'} · live: ${why} · fps mode: ${legionFpsMode ? 'on' : 'off'}`);
      lines.push(`targets: [${targets}] · claimed: [${claimed}] · pad quiet: ${padActivityAt ? ((performance.now() - padActivityAt) / 1000).toFixed(0) + 's' : 'never used'}`);
      if (gameOn) {
        const iframe = document.getElementById('gameframe') || document.querySelector('.game-iframe iframe');
        let patched = '?', own = '?';
        try {
          const w = iframe?.contentWindow;
          patched = w?.__cmgTwinStickWrapped ? 'yes' : 'no';
          const list = typeof w?.__cmgOrigGetGamepads === 'function' ? (w.__cmgOrigGetGamepads() || []) : null;
          own = list ? String(Array.prototype.filter.call(list, (p) => p && p.connected).length) : '?';
        } catch (_) { patched = 'x-origin'; }
        const age = splitDiag.at ? ((performance.now() - splitDiag.at) / 1000).toFixed(1) + 's ago' : 'never';
        lines.push(`frame: ${frameUrl || gameSrc || '?'} · patched: ${patched} · pads: launcher ${Array.prototype.filter.call(navigator.getGamepads?.() || [], (p) => p && p.connected).length} / frame ${own}`);
        lines.push(`frame read: ${age} · from: ${splitDiag.source || '—'} (${splitDiag.pads}) · halves: [${splitDiag.halves}] · gate: ${splitAck ? (splitAck.value ? 'open' : 'closed') : 'no ack'}${splitDiag.error ? ' · error: ' + splitDiag.error : ''}`);
      }
    }
    padDebugText = lines.join('\n') || 'no pads detected';
  }
  const padState = {
    btn: new Set(),
    axisDir: 0,
    lastNavAt: 0,
    // Hold-to-repeat feel: long enough that a deliberate single tap (which
    // often lasts 300ms+) never auto-repeats, then a steady scroll.
    initialDelayMs: 600,
    repeatMs: 150,
    holdingSince: 0,
    comboLatched: false,
    // SELECT chord bookkeeping for the launcher branch: selArmed marks a
    // SELECT press that began there (so a release edge inherited from another
    // branch can't fire Back), selChordFired marks that SELECT + Up consumed
    // the hold (so its release doesn't ALSO fire Back).
    selArmed: false,
    selChordFired: false,
    // View is the split view's two-player tap (see frameGamepads). A View
    // that closed the Guide is this launcher's until it is released — the
    // frame polls after this document in a frame, so it would otherwise
    // see a hold the Guide had already let go of as a clean tap.
    viewOwned: false,
    rawDirPrev: 0,
    r3Latched: false,
    // Rising edge of "any button" while a boot-time fullscreen request is
    // pending (see requestLauncherFullscreen), so one press asks once.
    anyBtnLatched: false,
    dirSeenAt: 0,
    lastPollAt: 0,
    // Horizontal twins of axisDir/lastNavAt/holdingSince/dirSeenAt, for the
    // emulator strip. Kept separate so a diagonal never fires both axes.
    hAxisDir: 0,
    hLastNavAt: 0,
    hHoldingSince: 0,
    hDirSeenAt: 0,
    // Index of the controller currently driving the menu. Any controller the
    // user picks up takes over (see pickActivePad); this remembers the last one
    // so an idle pad keeps control until another is actually used.
    lastActiveIndex: null,
  };
  const PAD_DEADZONE = 0.55;
  const SNES_PAD_RE = /SNES Controller|Nintendo.*SNES|057e.{0,8}2017/i;
  // What kind of pad is currently driving the menus — feeds the Guide footer
  // hint so the open-chord it advertises is the one that actually works on
  // this pad/platform (the hardcoded 'SELECT + ↓' was wrong on Android+SNES,
  // where the D-pad doesn't report and the real chord is SELECT + L2).
  let activePadKind = $state('none'); // 'none' | 'pad' | 'snes' | 'snes-android' | 'stadia'
  let osdHint = $derived(
    legionFpsMode
      ? 'LEGION FPS MODE · Esc or ` · two-corner tap'
      : activePadKind === 'snes-android'
      ? 'SELECT + L2 (R) · two-corner tap'
      : activePadKind === 'snes'
        ? 'SELECT + ↓ or R · two-corner tap'
        : activePadKind === 'stadia'
          ? 'ASSISTANT, or OPTIONS (⋯) + ↓ · two-corner tap'
          : 'SELECT + ↓ · two-corner tap'
  );
  // Chrome on Android: the compat plugin remaps the SNES pad's R shoulder to
  // the L2 slot there, and the launcher pairs it with L/L2 nav + SELECT+L2.
  // userAgentData first — "Request desktop site" strips Android from the UA
  // string, which would silently disable those accommodations.
  const IS_ANDROID = typeof navigator !== 'undefined' &&
    (navigator.userAgentData?.platform === 'Android' || /Android/i.test(navigator.userAgent || ''));
  // "Legion" (not just "Legion Go") — the built-in pad is "Lenovo Legion
  // Controller for Windows" on Linux; "X-Box" is the xpad driver's spelling.
  // Same regex as the compat plugin and gamepad-support.js.
  const XBOX_PAD_RE = /Xbox|X-Box|XInput|Microsoft|Legion/i;
  // Lenovo Legion Go built-in controller, vendor 17ef product 6182 (XInput
  // mode): Chrome "… (STANDARD GAMEPAD Vendor: 17ef Product: 6182)", Firefox
  // "17ef-6182-…". Pinned to the plugin's copy by tests/gamepad_pads_test.ts.
  const LEGION_PAD_RE = /Legion|Vendor:\s*17ef\s+Product:\s*61[0-9a-f]{2}|\b17ef-61[0-9a-f]{2}-/i;
  // ...of which the Legion Go S (product 61eb, "Lenovo Legion Go S") has a
  // fixed controller: never a split-mode tell. Note the Linux distros built
  // around Handheld Daemon (Bazzite, ChimeraOS) hide the raw pad behind an
  // emulated Xbox/DualSense one, where only /api/host can tell.
  const LEGION_FIXED_PAD_RE = /Legion Go S|17ef.{0,12}61eb|\b17ef-61eb-/i;
  // FPS mode's own product id (6185). Should the halves keep enumerating as
  // a gamepad in that mode, this is the direct tell; the usual one is the pad
  // vanishing followed by keystrokes (see onPadDisconnect).
  const LEGION_FPS_PAD_RE = /17ef.{0,12}6185|\b17ef-6185-/i;
  // Google Stadia controller (Chrome: "Stadia Controller rev. A (STANDARD
  // GAMEPAD Vendor: 18d1 Product: 9400)"). Standard mapping; its SELECT slot
  // is the Options (⋯) button and its Assistant button rides slot 18.
  const STADIA_PAD_RE = /Stadia|18d1.{0,8}9400/i;
  // Chrome appends the Stadia pad's extra buttons after the standard 17:
  // 17 = Capture, 18 = Assistant.
  const STADIA_ASSISTANT_BTN = 18;
  // Nintendo Switch Pro Controller (Chrome: "Pro Controller (STANDARD GAMEPAD
  // Vendor: 057e Product: 2009)"; Firefox "57e-2009-Pro Controller").
  // Standard mapping: its SELECT slot is −, Home is 16 and Capture 17. Pinned
  // to the plugin's copy by tests/gamepad_pads_test.ts.
  const SWITCH_PRO_PAD_RE = /Pro Controller|Vendor:\s*057e\s+Product:\s*2009|\b0?57e-2009-/i;

  function padPriority(p) {
    const id = p?.id || '';
    if (SNES_PAD_RE.test(id)) return 3;
    // A Legion pad ranks with Xbox pads under every spelling (LEGION_PAD_RE),
    // and the Switch Pro with the Stadia, so neither one hides the other.
    if (XBOX_PAD_RE.test(id) || STADIA_PAD_RE.test(id) || SWITCH_PRO_PAD_RE.test(id) || LEGION_PAD_RE.test(id)) return 2;
    return 1;
  }

  function pickPrimaryPad(pads) {
    let best = null;
    let bestScore = -1;
    for (const p of pads) {
      if (!p?.connected) continue;
      const score = padPriority(p);
      if (score > bestScore) {
        best = p;
        bestScore = score;
      }
    }
    return best;
  }

  // Is this pad providing live input right now? Buttons + sticks (axes 0-3) +
  // hat only — trigger axes rest at an extreme on some pads, so counting all
  // axes would flag an idle controller as "active" and fight for control.
  function padHasActivity(pad) {
    if (!pad) return false;
    for (let i = 0; i < pad.buttons.length; i++) {
      if (pad.buttons[i]?.pressed) return true;
    }
    for (const i of [0, 1, 2, 3]) {
      const v = pad.axes[i];
      if (typeof v === 'number' && Math.abs(v) > PAD_DEADZONE && Math.abs(v) <= 1.05) return true;
    }
    // Hat on axes[9] counts as activity (grid-validated decode rejects analog
    // values), but raw axes 6/7 deliberately do NOT: trigger axes rest at ±1
    // on some pads, and counting them here would let a completely idle device
    // permanently seize menu control in multi-pad sessions. A pad whose D-pad
    // lives on 6/7 still navigates fine whenever it is the primary/last-used
    // pad — it just can't steal control with its first D-pad press alone.
    const hat = decodePadHat(pad.axes[9]);
    return hat.up || hat.down || hat.left || hat.right;
  }

  // Which controller drives the menu. Unlike pickPrimaryPad (single highest-
  // priority pad), this lets ANY connected controller take over the moment it's
  // used, so a second/guest pad works without being unplugged-and-swapped:
  //   1. a pad with live input this frame wins (the one still holding control
  //      keeps it if it's also active, to avoid thrashing between two);
  //   2. otherwise the last pad that was used keeps control while idle;
  //   3. otherwise fall back to the priority pick.
  function pickActivePad(pads) {
    let active = null;
    for (const p of pads) {
      if (!p?.connected || !padHasActivity(p)) continue;
      if (p.index === padState.lastActiveIndex) return p;
      if (!active) active = p;
    }
    if (active) { padState.lastActiveIndex = active.index; return active; }
    if (padState.lastActiveIndex != null) {
      for (const p of pads) {
        if (p?.connected && p.index === padState.lastActiveIndex) return p;
      }
    }
    const primary = pickPrimaryPad(pads);
    padState.lastActiveIndex = primary ? primary.index : null;
    return primary;
  }

  function decodePadHat(v) {
    const none = { up: false, down: false, left: false, right: false };
    if (typeof v !== 'number' || v < -1.05 || v > 1.05) return none;
    // Only accept values on the hat's 8-step grid — 0 (an untouched axis on
    // some stacks) sits between steps and would decode as a phantom "down".
    const scaled = (v + 1) * 3.5;
    if (Math.abs(scaled - Math.round(scaled)) > 0.25) return none;
    const pos = Math.round(scaled);
    const labels = ['up', 'upright', 'right', 'downright', 'down', 'downleft', 'left', 'upleft'];
    const d = labels[pos] || '';
    return {
      up: d === 'up' || d === 'upright' || d === 'upleft',
      down: d === 'down' || d === 'downright' || d === 'downleft',
      left: d === 'left' || d === 'downleft' || d === 'upleft',
      right: d === 'right' || d === 'upright' || d === 'downright',
    };
  }

  function readPadDirs(pad) {
    const dirs = { up: false, down: false, left: false, right: false };
    if (!pad) return dirs;
    const btn = (i) => !!pad.buttons[i]?.pressed;
    dirs.up = btn(12);
    dirs.down = btn(13);
    dirs.left = btn(14);
    dirs.right = btn(15);
    // A pad the browser normalized to the standard mapping is DONE here:
    // 12-15 ARE its D-pad, the raw slots past 15 are extra hardware (on a
    // DualShock 4, 16 = the PS button and 17 = the touchpad click — read as
    // "up"/"down" they navigated the launcher), and its axes past 3 are
    // whatever the driver felt like (a resting trigger reads as a held
    // direction). Only non-standard layouts need the fallback sweeps.
    if (pad.mapping === 'standard') return dirs;
    // SNES pads: the compat plugin rebuilds 12-15 from the hat, and the raw
    // slots past 15 can hold Select/Start on some platforms — reading them as
    // a D-pad turns Select/Start into phantom up/down presses.
    const isSnes = SNES_PAD_RE.test(pad?.id || '');
    if (!isSnes) {
      dirs.up ||= btn(16) || btn(18) || btn(20);
      dirs.down ||= btn(17) || btn(19) || btn(21);
    }
    const ax = pad.axes || [];
    if (typeof ax[6] === 'number' && Math.abs(ax[6]) <= 1.05) {
      if (ax[6] <= -PAD_DEADZONE) dirs.left = true;
      else if (ax[6] >= PAD_DEADZONE) dirs.right = true;
    }
    if (typeof ax[7] === 'number' && Math.abs(ax[7]) <= 1.05) {
      if (ax[7] <= -PAD_DEADZONE) dirs.up = true;
      else if (ax[7] >= PAD_DEADZONE) dirs.down = true;
    }
    const hat = decodePadHat(ax[9]);
    dirs.up ||= hat.up; dirs.down ||= hat.down; dirs.left ||= hat.left; dirs.right ||= hat.right;
    return dirs;
  }

  // ─── Screen registry ─────────────────────────────────────────────────────
  // One descriptor per screen replaces the per-screen if/else chains that were
  // duplicated across navUp/navDown/navTop/navBottom/actFbtnBottom and onKey —
  // every screen registered here is uniformly navigable by gamepad AND
  // keyboard, current and future. Each entry:
  //   sel()/setSel(v) — accessors around the screen's selection $state;
  //   len()           — row count (arcade/nes include their pinned BYO row);
  //   activate(i)     — FBTN_BOTTOM / Enter / Space on row i;
  //   move/top/bottom — optional overrides for non-uniform rows (oeimport
  //                     skips its header rows).
  const SCREEN_DEFS = {
    dashboard: { sel: () => menuSel, setSel: (v) => (menuSel = v), len: () => MAIN_MENU.length, activate: (i) => pickMenu(i) },
    // One entry for the whole catalog: the strip picks the section, the section
    // owns its own cursor (see SECTIONS). `moveH` is the horizontal channel —
    // only screens that declare it get left/right nav at all.
    games: {
      // Clamped: a section's cursor can outlive a list that shrank under it, and
      // the clamp lands before the $effect that writes the correction back.
      sel: () => curSel,
      setSel: (v) => curSection.setSel(v),
      len: () => curRows.length,
      move: (dir, fresh) => gamesMove(dir, fresh),
      moveH: (dir) => gamesMoveH(dir),
      // L2/R2 jump between the two halves: to the strip, or to the last row.
      // With no strip rendered, "top" is just the top of the list.
      top: () => { if (stripShown) stripFocus = true; else curSection.setSel(0); },
      bottom: () => { if (enterList()) curSection.setSel(Math.max(curRows.length - 1, 0)); },
      // On the strip, A drops into the list — or opens the picker outright when
      // the section is empty, so an empty console is one press from a file
      // dialog instead of a dead end.
      activate: (i) => {
        if (stripOn) { if (!enterList()) openSectionPicker(); return; }
        if (sectionEmpty) { openSectionPicker(); return; }
        curSection.activate(i);
      },
    },
    // ◀ ▶ turns the highlighted row's value (theme, avatar).
    settings: { sel: () => settingsSel, setSel: (v) => (settingsSel = v), len: () => SETTINGS_ITEMS.length, activate: (i) => activateSettings(i), moveH: (dir) => settingsMoveH(dir) },
    // Reached from Settings, so B goes back there rather than to the dashboard.
    emulators: { sel: () => emuSel, setSel: (v) => (emuSel = v), len: () => emuCores.length, activate: (i) => activateEmulator(i), back: 'settings' },
    exports: { sel: () => exportsSel, setSel: (v) => (exportsSel = v), len: () => exportJobs.length, activate: (i) => activateExport(i), back: 'settings' },
    // Reached from the main menu OR the Games list's trailing row; B returns
    // to whichever it was (openEshop records it).
    // ◀ ▶ cycles the release-status filter (see eshopCycleFilter).
    eshop: { sel: () => eshopSel, setSel: (v) => (eshopSel = v), len: () => eshopRows.length, activate: (i) => activateEshop(i), moveH: (dir) => eshopCycleFilter(dir), back: () => eshopFrom },
    // Reached from the Games list. The cards are a grid: ▲ ▼ move a row,
    // ◀ ▶ a card (see libMove / libMoveH). X turns the highlighted card's
    // VERSION, A plays that version, Y opens it in the editor.
    library: {
      sel: () => libSel, setSel: (v) => (libSel = v), len: () => library.cards.length,
      activate: (i) => playLibraryCard(i),
      move: (dir, fresh) => libMove(dir, fresh),
      moveH: (dir) => libMoveH(dir),
      back: 'games',
    },
  };

  // Shared vertical nav. `fresh` marks a deliberate new press (gamepad edge /
  // non-repeat keydown): those wrap at the list ends — SNES-class pads have no
  // L2/R2 to jump with, so wrapping is their fast path to the far end — while
  // hold-to-repeat clamps, so autoscroll parks at the edge instead of cycling.
  function navMove(dir, fresh = false) {
    const s = SCREEN_DEFS[screen];
    if (!s) return;
    if (s.move) s.move(dir, fresh);
    else {
      const max = Math.max(s.len() - 1, 0);
      let next = s.sel() + dir;
      if (next < 0) next = fresh && max > 0 ? max : 0;
      else if (next > max) next = fresh && max > 0 ? 0 : max;
      s.setSel(next);
    }
    sfx.nav();
  }
  function navUp(fresh = false) { navMove(-1, fresh); }
  function navDown(fresh = false) { navMove(1, fresh); }
  // Horizontal nav — only the games screen declares `moveH` (the emulator
  // strip); everywhere else left/right stay free for their existing meanings.
  function navHasH() { return !!SCREEN_DEFS[screen]?.moveH; }
  function navMoveH(dir) {
    const s = SCREEN_DEFS[screen];
    if (!s?.moveH) return;
    s.moveH(dir);
  }
  function navTop() {
    const s = SCREEN_DEFS[screen];
    if (!s) return;
    if (s.top) s.top(); else s.setSel(0);
    sfx.nav();
  }
  function navBottom() {
    const s = SCREEN_DEFS[screen];
    if (!s) return;
    if (s.bottom) s.bottom(); else s.setSel(Math.max(s.len() - 1, 0));
    sfx.nav();
  }
  function actFbtnBottom() {
    if (gameOn) return;
    const s = SCREEN_DEFS[screen];
    if (s) s.activate(s.sel());
  }
  function actFbtnRight() {
    if (gameOn) closeGame();
    else if (screen !== 'dashboard') goBack();
    else if (!osdOpen) openOsd();
  }

  // Custom gamepad polling drives dashboard nav (vertical). When a game iframe
  // is active, body.playing is set and the launcher's gamepad-support.js takes
  // over and dispatches keys into iframe#gameframe — we yield to it.
  function pollPad() {
    padRaf = requestAnimationFrame(pollPad);
    padDebugTick();
    const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
    backboneTick(pads);
    let pad = pickActivePad(pads);
    noteTwoPlayers(pads, performance.now());
    // Any pad being used: the last time a hand was on a controller (the FPS
    // mode heuristic's quiet clock), and the end of FPS mode if it was on.
    for (const p of pads) {
      if (p && p.connected && padHasActivity(p)) {
        padActivityAt = performance.now();
        if (legionFpsMode) setLegionFpsMode(false);
        break;
      }
    }
    const kindNow = !pad
      ? 'none'
      : SNES_PAD_RE.test(pad.id || '')
        ? (IS_ANDROID ? 'snes-android' : 'snes')
        : STADIA_PAD_RE.test(pad.id || '')
          ? 'stadia'
          : 'pad';
    if (kindNow !== activePadKind) activePadKind = kindNow;
    // R3 anywhere — launcher or mid-game — asks for fullscreen. Latched on its
    // own so the early returns below (and the OSD branch) can't swallow it.
    if (pad) {
      const r3 = !!pad.buttons[11]?.pressed;
      if (r3 && !padState.r3Latched) requestFullscreenFromPad();
      padState.r3Latched = r3;
      // In the packaged desktop launcher the fullscreen asked for at boot
      // (requestLauncherFullscreen) is usually refused for want of a gesture,
      // and on a pad the first button press IS the first gesture there is —
      // so any button cashes it in there, not just R3. Rising edge, like R3,
      // so a held button asks once. Only the launcher: in a browser tab a pad
      // press is not activation (see requestFullscreenFromPad), and the
      // hosted site must not go fullscreen because somebody pressed A.
      const anyBtn = launcherFullscreenPending && fullscreenWanted &&
        pad.buttons.some((b) => b && b.pressed);
      if (anyBtn && !padState.anyBtnLatched) requestFullscreenFromPad();
      padState.anyBtnLatched = anyBtn;
    } else { padState.r3Latched = false; padState.anyBtnLatched = false; }
    // While the controller configurator or the mapping wizard is open, that
    // panel owns pad input (driven from gamepad-support.js's poll hook) — the
    // launcher must not also navigate/launch/open the Guide underneath it.
    // Keep latching pressed buttons so the press that closes the panel doesn't
    // read as a fresh edge (and, say, fire Back) the frame after it closes.
    const gm = typeof window !== 'undefined' ? window.gamepadManager : null;
    if (gm && ((gm.isConfiguratorOpen && gm.isConfiguratorOpen()) || gm.wizardActive)) {
      const pressedNow = new Set();
      if (pad) pad.buttons.forEach((btn, i) => { if (btn?.pressed) pressedNow.add(i); });
      padState.btn = pressedNow;
      padState.axisDir = 0; padState.hAxisDir = 0; padState.comboLatched = false;
      if (!pressedNow.has(8)) { padState.selArmed = false; padState.selChordFired = false; }
      osdNav.vDir = 0; osdNav.hDir = 0;
      return;
    }
    if (gameOn) {
      // While a game is up we yield input to gamepad-support.js (it dispatches
      // keys into #gameframe). Here we only watch for the OSD open-chord, and
      // drive OSD navigation while it's open — body.osd-open makes
      // gamepad-support yield, so these presses don't leak into the game.
      padState.axisDir = 0; padState.hAxisDir = 0;
      if (!pad) { padState.btn.clear(); padState.comboLatched = false; padState.selArmed = false; padState.selChordFired = false; padState.viewOwned = false; osdNav.vDir = 0; osdNav.hDir = 0; return; }
      const pressedNow = new Set();
      pad.buttons.forEach((btn, i) => { if (btn?.pressed) pressedNow.add(i); });
      const justPressed = (i) => pressedNow.has(i) && !padState.btn.has(i);
      // A SELECT released while a game runs must not leave the launcher's
      // chord latches armed — they'd eat (or forge) the next launcher Back.
      if (!pressedNow.has(8)) { padState.selArmed = false; padState.selChordFired = false; padState.viewOwned = false; }
      // ...and a SELECT held while the Guide is up is the Guide's (it closes
      // on it) for as long as it stays down, so the split view's two-player
      // tap cannot fire off the release.
      else if (osdOpen) padState.viewOwned = true;

      // Stadia: the Assistant button opens the Guide by itself. The pad has
      // no button labelled SELECT to chord with (slot 8 is Options ⋯), and a
      // dedicated key beside the sticks is what the Guide button is for.
      if (!osdOpen && STADIA_PAD_RE.test(pad.id || '') && justPressed(STADIA_ASSISTANT_BTN)) {
        padState.btn = pressedNow;
        openOsd();
        return;
      }

      // Directions are read off the pad as it is held: turned while Backbone
      // Controls is on (see backboneNavPad), the pad itself otherwise.
      const navPad = backboneNavPad(pad);

      if (osdOpen) {
        // Vertical: D-pad 12/13 or left-stick Y → move selection (edge-latched).
        // Ignored while SELECT is held — SELECT has no vertical-nav role in the
        // Guide, and without this the still-held SELECT+Down OPEN chord feeds
        // straight into nav (worse now that hold-to-repeat exists: holding the
        // chord a beat too long would race the selection down the list).
        const dirs = readPadDirs(navPad);
        const nowOsd = performance.now();
        const selHeld = !!pad.buttons[8]?.pressed;
        let v = 0;
        if (!selHeld) {
          if (dirs.up) v = -1;
          else if (dirs.down) v = 1;
          else { const ay = navPad.axes[1] ?? 0; if (ay < -PAD_DEADZONE) v = -1; else if (ay > PAD_DEADZONE) v = 1; }
        }
        // Shoulders mirror the launcher-list nav (L up, R/L2 down) — on
        // Android Chrome the SNES pad's D-pad doesn't report, so these are
        // the only way to move through the Guide there. Ignored while SELECT
        // is held so the SELECT+L2 open-chord doesn't nudge the selection on
        // its opening frame.
        if (v === 0 && !pad.buttons[8]?.pressed) {
          if (pad.buttons[4]?.pressed) v = -1;
          else if (pad.buttons[5]?.pressed || pad.buttons[6]?.pressed) v = 1;
        }
        // Same bounce/dropout filter as the launcher-list nav: hold the last
        // direction through sub-80ms neutral blips so a bouncy D-pad doesn't
        // move the selection several rows per tap. Only a REAL read re-arms the
        // window — refreshing it from the synthesized hold latched the
        // direction and stopped the D-pad responding until the opposite was
        // pressed.
        const vReal = v;
        if (v === 0 && osdNav.vDir !== 0 && nowOsd - (osdNav.vSeenAt || 0) < 80) v = osdNav.vDir;
        if (vReal !== 0) { osdNav.vSeenAt = nowOsd; lastInput = 'pad'; } // the Guide's haptics follow the hand that is on it
        if (v !== 0 && v !== osdNav.vDir) {
          osdSel = Math.max(0, Math.min(osdItems.length - 1, osdSel + v));
          sfx.nav();
          osdNav.vHeldSince = nowOsd;
          osdNav.vLastNav = nowOsd;
        } else if (v !== 0 && v === osdNav.vDir) {
          // Hold-to-repeat, mirroring the launcher lists — without it a long
          // Guide (many cheats/plugins) is a one-tap-per-row crawl.
          if (
            nowOsd - (osdNav.vHeldSince || 0) >= padState.initialDelayMs &&
            nowOsd - (osdNav.vLastNav || 0) >= padState.repeatMs
          ) {
            osdSel = Math.max(0, Math.min(osdItems.length - 1, osdSel + v));
            sfx.nav();
            osdNav.vLastNav = nowOsd;
          }
        }
        osdNav.vDir = v;
        // Horizontal: D-pad 14/15 or left-stick X → adjust the focused control.
        let h = 0;
        if (dirs.left) h = -1;
        else if (dirs.right) h = 1;
        else { const ax = navPad.axes[0] ?? 0; if (ax < -PAD_DEADZONE) h = -1; else if (ax > PAD_DEADZONE) h = 1; }
        const hReal = h;
        if (h === 0 && osdNav.hDir !== 0 && nowOsd - (osdNav.hSeenAt || 0) < 80) h = osdNav.hDir;
        if (hReal !== 0) { osdNav.hSeenAt = nowOsd; lastInput = 'pad'; }
        if (h !== 0 && h !== osdNav.hDir) adjustOsd(osdSel, h);
        osdNav.hDir = h;
        if (justPressed(0)) { lastInput = 'pad'; activateOsd(osdSel); }  // FBTN_BOTTOM
        else if (justPressed(1) || justPressed(8)) osdBack(); // FBTN_RIGHT or Select (Cheats → root → close)
        // FBTN_LEFT / FBTN_TOP (X/Y) adjust the focused slider/color/select row down/up.
        // On Android Chrome + SNES the D-pad doesn't report and axes[0] is dead,
        // so without these a slider could only ever increase (A clamps at max).
        // X/Y exist on every SNES-class pad and are otherwise unused in the Guide.
        if (justPressed(2) || justPressed(3)) {
          const it = osdItems[osdSel];
          if (it && (it.kind === 'slider' || it.kind === 'color' || it.kind === 'select')) {
            adjustOsd(osdSel, justPressed(2) ? -1 : 1);
          }
        }
        padState.btn = pressedNow;
        return;
      }

      // OSD closed: SELECT + Down opens it (SELECT + R is the SNES-adapter
      // fallback for pads whose D-pad isn't recognized; SELECT + L2 is the
      // Android chord, where R is remapped to L2 by the compat plugin).
      const dirs = readPadDirs(navPad);
      const selectBtn = !!pad.buttons[8]?.pressed;
      const rShoulder = !!pad.buttons[5]?.pressed || !!pad.buttons[6]?.pressed;
      const dpadDown = dirs.down;
      const ayDown = (navPad.axes[1] ?? 0) > PAD_DEADZONE;
      const combo = selectBtn && (dpadDown || ayDown || rShoulder);
      if (combo && !padState.comboLatched) { padState.comboLatched = true; openOsd(); }
      else if (!combo) padState.comboLatched = false;
      osdNav.vDir = 0; osdNav.hDir = 0;
      padState.btn = pressedNow;
      return;
    }
    if (!pad) { padState.btn.clear(); padState.axisDir = 0; padState.hAxisDir = 0; padState.rawDirPrev = 0; padState.selArmed = false; padState.selChordFired = false; if (padConnected) padConnected = false; return; }
    if (!padConnected) padConnected = true;
    // The first-run offer owns the pad while it is up — same shape, and same
    // reason, as the coverflow branch under it.
    if (steamNudgeOpen) { pollSteamNudgePad(pad); return; }
    // The .sav coverflow owns the pad while it is up — nothing may navigate
    // or launch underneath it. Same shape as the OSD branch above.
    if (savPickerOpen) { pollSavPickerPad(pad); return; }
    if (!padHadConnection) {
      padHadConnection = true;
      try { getAc()?.resume(); } catch (_) {}
      // One-shot diagnostic: log mapping/axes/button counts so non-standard
      // controllers (SNES → USB adapters, etc.) can be debugged remotely.
      try {
        console.log('[pad] connected:', pad.id, 'mapping:', pad.mapping,
          'axes:', pad.axes.length, 'buttons:', pad.buttons.length);
      } catch (_) {}
    }

    // Diagnostic: log the first time each individual button is pressed and
    // each individual axis crosses out of neutral, so we can see exactly which
    // indices a quirky browser/controller is using for D-pad. Capped per index
    // so a held button doesn't spam the console.
    for (let i = 0; i < pad.buttons.length; i++) {
      if (pad.buttons[i]?.pressed && !padSeenBtns.has(i)) {
        padSeenBtns.add(i);
        try { console.log(`[pad] button ${i} pressed`); } catch (_) {}
      }
    }
    for (let i = 0; i < pad.axes.length; i++) {
      const v = pad.axes[i];
      if (typeof v !== 'number') continue;
      // 0.4 * deadzone catches mild analog drift / partial D-pad pushes.
      // Cap at 1.05 to ignore "no input" sentinels like 1.28.
      if (Math.abs(v) > PAD_DEADZONE * 0.4 && Math.abs(v) <= 1.05 && !padSeenAxes.has(i)) {
        padSeenAxes.add(i);
        try { console.log(`[pad] axes[${i}] active, value=${v.toFixed(3)}`); } catch (_) {}
      }
    }

    const now = performance.now();
    // Detect vertical input across as many layouts as we've seen:
    //   - Standard mapping: D-pad on buttons 12 / 13.
    //   - Firefox non-standard: D-pad often shifts past the face buttons
    //     (button indices 16-19, or different ordering).
    //   - Analog stick Y on axes[1] (or axes[3] / axes[5] on some pads).
    //   - axes[7]: digital -1/0/+1 D-pad Y on some adapters.
    //   - axes[9]: encoded hat switch on others.
    // SNES pads: trust only the plugin-normalized 12/13 — the raw slots past
    // 15 can hold Select/Start on some platforms, which made Select/Start
    // scroll the launcher.
    const isSnesPad = SNES_PAD_RE.test(pad?.id || '');
    // Standard-mapping pads end at 12/13: on a DualShock 4 the raw slots 16
    // and 17 are the PS button and the touchpad click, which read here as
    // phantom up/down (and doubled D-pad presses when a driver mirrors them).
    const trustRawSlots = pad.mapping !== 'standard' && !isSnesPad;
    const upButtonIdxs = trustRawSlots ? [12, 16, 18, 20] : [12];
    const downButtonIdxs = trustRawSlots ? [13, 17, 19, 21] : [13];
    const dpadUp = upButtonIdxs.some((i) => !!pad.buttons[i]?.pressed);
    const dpadDown = downButtonIdxs.some((i) => !!pad.buttons[i]?.pressed);
    let dir = 0;
    if (dpadUp) dir = -1;
    else if (dpadDown) dir = 1;
    if (dir === 0) {
      // Iterate candidate Y axes — bail on the first one that's clearly off-neutral.
      const yAxes = [1, 3, 5, 7];
      for (const i of yAxes) {
        const v = pad.axes[i];
        if (typeof v !== 'number') continue;
        if (Math.abs(v) > 1.05) continue; // neutral sentinel (e.g. 1.28)
        if (v < -PAD_DEADZONE) { dir = -1; break; }
        if (v > PAD_DEADZONE) { dir = 1; break; }
      }
    }
    if (dir === 0) {
      // Hat-switch decode via the shared grid-validated decoder — a raw
      // angle read here decoded an untouched axes[9] of exactly 0 as a
      // constant "down".
      const hat = decodePadHat(pad.axes[9]);
      if (hat.up) dir = -1;
      else if (hat.down) dir = 1;
    }
    // Nintendo theme: the catalog lists are a horizontal coverflow row, so
    // D-pad / stick left/right navigate them as prev/next too. Not on the games
    // screen — there left/right belongs to the emulator strip in every theme
    // (see the horizontal block below), and the coverflow keeps up/down.
    if (dir === 0 && !gameOn && tweaks.theme === 'nintendo' && screen !== 'dashboard' && !navHasH()) {
      if (pad.buttons[14]?.pressed) dir = -1;       // standard-mapping D-pad left
      else if (pad.buttons[15]?.pressed) dir = 1;   // standard-mapping D-pad right
      if (dir === 0 && !isSnesPad) {
        for (const i of [0, 2, 4, 6]) {             // candidate X axes
          const v = pad.axes[i];
          if (typeof v !== 'number' || Math.abs(v) > 1.05) continue;
          if (v < -PAD_DEADZONE) { dir = -1; break; }
          if (v > PAD_DEADZONE) { dir = 1; break; }
        }
      }
      if (dir === 0) {
        const hat = decodePadHat(pad.axes[9]);
        if (hat.left) dir = -1;
        else if (hat.right) dir = 1;
      }
    }

    // While SELECT is held the D-pad must not navigate, and SELECT's own
    // Back action lives on its release edge (below) — the OSD open-chord
    // (SELECT + Down, in-game) and the historical launcher chords depend on
    // the hold being inert. The .sav shelf now opens on FBTN_TOP (Y /
    // triangle) instead of the old SELECT + Up chord.
    const selHeld = !!pad.buttons[8]?.pressed;
    if (selHeld) {
      padState.rawDirPrev = dir;
      dir = 0;
      // Neutralize the direction latches too: the bounce filter below would
      // otherwise resurrect a pre-chord press from them for up to 80ms and
      // navigate under the held SELECT.
      padState.axisDir = 0;
      padState.hAxisDir = 0;
    } else {
      padState.rawDirPrev = dir;
    }

    // Bounce/dropout filter: a one-or-two-frame neutral blip in the middle of
    // a press (contact bounce, or duplicate pad entries alternating state)
    // re-fires the edge nav, which reads as several presses per tap. Hold the
    // last direction through sub-80ms dropouts so only a real release
    // re-arms the edge.
    const realDir = dir; // pre-filter read — only a real direction re-arms the window
    if (dir === 0 && padState.axisDir !== 0 && now - padState.dirSeenAt < 80) {
      dir = padState.axisDir;
    }
    // Re-arm the dropout window from a REAL read only. Refreshing it from the
    // synthesized hold kept every release inside the 80ms window frame after
    // frame, so a single tap latched the direction and hold-repeat fired
    // forever — until another direction replaced it. (SNES / Switch Pro pads.)
    if (realDir !== 0) padState.dirSeenAt = now;

    // A stalled frame (heavy re-render, tab jank) can make one tap look like a
    // long hold: the next poll arrives with heldFor already past the repeat
    // threshold and fires a phantom repeat. Restart hold timing after any gap
    // long enough that the intervening pad state was unobserved.
    const frameGap = now - (padState.lastPollAt || now);
    padState.lastPollAt = now;
    if (frameGap > 200) padState.holdingSince = now;

    if (dir !== 0 && dir !== padState.axisDir) {
      // Edge-triggered nav, rate-limited: bounce trains with gaps past the
      // dropout window otherwise land as several distinct edges per tap.
      // A fresh edge wraps at the list ends (see navMove).
      if (now - padState.lastNavAt >= 150 || padState.lastNavAt === 0) {
        if (dir < 0) navUp(true); else navDown(true);
        padState.lastNavAt = now;
      }
      padState.holdingSince = now;
    } else if (dir !== 0 && dir === padState.axisDir) {
      const heldFor = now - padState.holdingSince;
      const sinceLast = now - padState.lastNavAt;
      if (heldFor >= padState.initialDelayMs && sinceLast >= padState.repeatMs) {
        if (dir < 0) navUp(); else navDown();
        padState.lastNavAt = now;
      }
    }
    padState.axisDir = dir;

    // ── Horizontal axis (emulator strip) ─────────────────────────────────
    // Its own edge + hold-repeat state so a diagonal press can't cross-fire
    // between the strip and the row list. Only polled on a screen that
    // declares moveH, so nothing else pays for it.
    let hdir = 0;
    if (!gameOn && navHasH() && !selHeld) {
      if (pad.buttons[14]?.pressed) hdir = -1;      // standard-mapping D-pad left
      else if (pad.buttons[15]?.pressed) hdir = 1;  // standard-mapping D-pad right
      if (hdir === 0 && !isSnesPad) {
        for (const i of [0, 2, 4, 6]) {             // candidate X axes
          const v = pad.axes[i];
          if (typeof v !== 'number' || Math.abs(v) > 1.05) continue;
          if (v < -PAD_DEADZONE) { hdir = -1; break; }
          if (v > PAD_DEADZONE) { hdir = 1; break; }
        }
      }
      if (hdir === 0) {
        const hat = decodePadHat(pad.axes[9]);
        if (hat.left) hdir = -1;
        else if (hat.right) hdir = 1;
      }
    }
    const realHdir = hdir;
    if (hdir === 0 && padState.hAxisDir !== 0 && now - padState.hDirSeenAt < 80) {
      hdir = padState.hAxisDir;
    }
    if (realHdir !== 0) padState.hDirSeenAt = now;
    if (frameGap > 200) padState.hHoldingSince = now;
    if (hdir !== 0 && hdir !== padState.hAxisDir) {
      if (now - padState.hLastNavAt >= 150 || padState.hLastNavAt === 0) {
        navMoveH(hdir);
        padState.hLastNavAt = now;
      }
      padState.hHoldingSince = now;
    } else if (hdir !== 0 && hdir === padState.hAxisDir) {
      const heldFor = now - padState.hHoldingSince;
      const sinceLast = now - padState.hLastNavAt;
      if (heldFor >= padState.initialDelayMs && sinceLast >= padState.repeatMs) {
        navMoveH(hdir);
        padState.hLastNavAt = now;
      }
    }
    padState.hAxisDir = hdir;

    const pressedNow = new Set();
    pad.buttons.forEach((btn, i) => { if (btn?.pressed) pressedNow.add(i); });
    const justPressed = (i) => pressedNow.has(i) && !padState.btn.has(i);
    // SELECT + START is a chord of its own: home, back to the main menu. It
    // must never read as START (activate whatever the cursor is on — the
    // Desktop tile, on the dashboard) plus a SELECT-release Back, and while
    // SELECT is down the shoulders and triggers stay quiet too, so the chord
    // cannot shove the cursor around on pads that report Select/Start
    // elsewhere. selChordFired keeps the release from firing Back.
    const startHeld = pressedNow.has(9);
    if (justPressed(8)) padState.selArmed = true;
    if (selHeld && startHeld) {
      if (!padState.selChordFired) {
        padState.selChordFired = true;
        if (screen !== 'dashboard') { screen = 'dashboard'; sfx.back(); }
      }
      padState.btn = pressedNow;
      return;
    }
    if (selHeld) { padState.btn = pressedNow; return; }
    if (justPressed(0) || justPressed(9)) actFbtnBottom(); // FBTN_BOTTOM or Start
    if (justPressed(1)) actFbtnRight();                    // FBTN_RIGHT
    // FBTN_LEFT (X / square) uninstalls the eShop game under the cursor — on
    // the shop screen, or an installed build's row in Games. Confirm-free,
    // like the ✕ on the row; nowhere else does X mean anything.
    if (justPressed(2)) {
      if (screen === 'library') libToggleVersion();
      else actEshopUninstall();
    }
    // FBTN_TOP (Y / triangle) opens the highlighted row's .sav shelf — the
    // one-button replacement for the old SELECT + Up chord — and, on a row
    // with no shelf, pulls a waiting eShop update.
    // On the LIBRARY it is the card's own Y: open that game in the editor.
    if (justPressed(3)) {
      if (screen === 'library') editLibraryCard(libSel);
      else if (openSavPickerForRow()) lastInput = 'pad';
      else actEshopUpdate();
    }
    // L3 stars the row under the cursor: a favorite is a game of its own in
    // Steam (static/steam-favorites.js). Nothing else on these screens uses it.
    if (justPressed(10) && screen === 'games' && !stripOn) toggleRowFav(curSection, curRow);
    // SELECT backs out on its RELEASE edge, so SELECT + Up can chord (above)
    // without Back firing the moment SELECT goes down. Only a press that
    // began in this branch arms it — a release inherited from the in-game or
    // picker branches must not fire a stray Back.
    if (padState.btn.has(8) && !pressedNow.has(8)) {
      // A SELECT let go while START is still down is the chord ending, not
      // a Back — the START release that follows is swallowed by its own
      // latch (it was never a fresh press).
      if (padState.selArmed && !padState.selChordFired && !startHeld) actFbtnRight();
      padState.selArmed = false;
      padState.selChordFired = false;
    }
    // Shoulder/trigger navigation — fallback when D-pad isn't recognized
    // (e.g. Firefox + non-standard SNES adapters). Safe for SNES pads too:
    // the compat plugin guarantees normalized 6/7 are either real L2/R2
    // triggers or cleared (the joydev layout's Select/Start move to 8/9).
    // On Android Chrome the SNES pad's R arrives remapped to L2 (see the
    // compat plugin), and the D-pad doesn't report — so there L/L2 are the
    // primary up/down navigation rather than L2 jumping to the top.
    if (justPressed(5)) navDown();                  // R shoulder
    if (justPressed(4)) navUp();                    // L shoulder
    if (justPressed(7)) navBottom();                // R2 — jump to bottom
    if (justPressed(6)) {                           // L2
      if (IS_ANDROID && isSnesPad) navDown();
      else navTop();
    }
    padState.btn = pressedNow;
  }

  function unlockAudio() { try { getAc()?.resume(); } catch (e) { /* ignore */ } }

  function onKey(e) {
    lastInput = 'key';
    // The picker's search field is the only place in the app that wants raw
    // keystrokes, and the branch below spends Space, f, b, Backspace, the
    // arrows and Home/End on picker nav — inside a text field every one of
    // those is a character or a caret move. Bail before completePendingFullscreen
    // too, or the first letter typed cashes in a pad's pending R3 and throws the
    // browser into fullscreen. SavPicker's own onkeydown answers the keys the
    // field needs (Escape, Enter, ArrowDown).
    // An ALLOW-list of text-entry types, not a deny-list of the rest: the OSD's
    // volume rows are <input type="range"> and the BYOD button an <input
    // type="file">, and a focused one of those must keep driving the launcher —
    // a deny-list would have to name every such type, and miss the next one.
    const t = e.target;
    const typing = !!t && (t.isContentEditable || t.tagName === 'TEXTAREA' ||
      (t.tagName === 'INPUT' && /^(text|search|url|tel|email|password|number)$/.test(t.type)));
    if (typing) return;
    noteKeyActivity(e.key);
    completePendingFullscreen();
    // Legion Go FPS mode: the left half is now a keyboard whose stick types
    // WASD, so those letters steer the launcher and the Guide like the arrows
    // (Space and Enter already select, Escape already backs out). Re-entered
    // as the arrow so the two paths cannot drift, like the Nintendo branch.
    if (legionFpsMode && typeof e.key === 'string' && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const arrow = { w: 'ArrowUp', s: 'ArrowDown', a: 'ArrowLeft', d: 'ArrowRight' }[e.key.toLowerCase()];
      if (arrow) {
        onKey({
          key: arrow,
          repeat: e.repeat,
          preventDefault: () => e.preventDefault(),
          stopImmediatePropagation: () => e.stopImmediatePropagation?.(),
        });
        return;
      }
    }
    // The first-run offer owns the keyboard while it is up. Ahead of the
    // coverflow's guard rather than after it: this one fires at boot, before a
    // shelf exists to open a picker over, so neither branch has to know about
    // the other.
    if (steamNudgeOpen) {
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); steamNudgeMove(-1); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); steamNudgeMove(1); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); steamNudgeActivate(); }
      else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'b' || e.key === 'B') { e.preventDefault(); dismissSteamNudge(); }
      return;
    }
    // The .sav coverflow owns the keyboard while it is up (launcher only —
    // it can never be open over a running game).
    if (savPickerOpen) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); savPickerMove(-1); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); savPickerMove(1); }
      else if (e.key === 'PageUp') { e.preventDefault(); savPickerJump(savPickerSel - 10); }
      else if (e.key === 'PageDown') { e.preventDefault(); savPickerJump(savPickerSel + 10); }
      else if (e.key === 'Home') { e.preventDefault(); savPickerJump(0); }
      else if (e.key === 'End') { e.preventDefault(); savPickerJump((savShelf?.length || 1) - 1); }
      // Ctrl/Cmd+F keeps f as favorite: the search field is opened deliberately
      // (/, ⌘F, the ⌕ button, or a tap), never by a stray letter — type-ahead
      // would have to steal f, Space, b and Backspace from the bindings below.
      else if (e.key === '/' || ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F'))) {
        e.preventDefault();
        if (!savFindOpen) savToggleFind();
      }
      else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); toggleSavFav(savPickerSel); }
      else if (e.key === '[') { e.preventDefault(); savBandStep(-1); }
      else if (e.key === ']') { e.preventDefault(); savBandStep(1); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); launchSavGame(savPickerSel); }
      else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'b' || e.key === 'B') { e.preventDefault(); savFindEscape(); }
      return;
    }
    // Nintendo theme lays the catalog lists out as a horizontal coverflow row,
    // so left/right arrows navigate them too (up/down keeps working). Skipped on
    // a screen that owns the horizontal axis itself — the games screen's strip
    // takes left/right in every theme.
    if (!gameOn && tweaks.theme === 'nintendo' && screen !== 'dashboard' && !navHasH() && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      onKey({
        key: e.key === 'ArrowLeft' ? 'ArrowUp' : 'ArrowDown',
        repeat: e.repeat, // preserved so held keys clamp instead of wrapping
        preventDefault: () => e.preventDefault(),
        stopImmediatePropagation: () => e.stopImmediatePropagation?.(),
      });
      return;
    }
    if (gameOn) {
      if (osdOpen) {
        // Keyboard nav of the OSD (mirrors the gamepad mapping).
        if (e.key === 'ArrowDown') { osdSel = Math.min(osdSel + 1, osdItems.length - 1); sfx.nav(); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { osdSel = Math.max(osdSel - 1, 0); sfx.nav(); e.preventDefault(); }
        else if (e.key === 'ArrowLeft') { adjustOsd(osdSel, -1); e.preventDefault(); }
        else if (e.key === 'ArrowRight') { adjustOsd(osdSel, 1); e.preventDefault(); }
        else if (e.key === 'Enter' || e.key === ' ') { activateOsd(osdSel); e.preventDefault(); }
        else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'b' || e.key === 'B' || e.code === 'Backquote' || e.key === '`' || e.key === '~') { osdBack(); e.preventDefault(); }
        return;
      }
      // The ` / ~ key (Backquote) and Escape open the OSD — a keyboard stand-in
      // for the SELECT + Down gamepad chord, usable when no gamepad is detected
      // (e.g. Flatpak Chrome under Steam). play.html posts tg16-toggle-controls
      // back when the game iframe holds focus instead.
      if (e.code === 'Backquote' || e.key === '`' || e.key === '~' || e.keyCode === 192 || e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        openOsd();
        return;
      }
      return;
    }
    // Keyboard and gamepad route through the same navUp/navDown/activate so
    // the two input paths cannot drift.
    const s = SCREEN_DEFS[screen];
    if (!s) return;
    // preventDefault on the vertical pair too (the horizontal branch below always
    // did): a focused control inside a scrolling list — an uninstall ✕, a net
    // badge — otherwise gets the browser's native scroll on top of the move.
    if (e.key === 'ArrowDown') { e.preventDefault(); navDown(!e.repeat); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); navUp(!e.repeat); }
    else if (s.moveH && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      navMoveH(e.key === 'ArrowLeft' ? -1 : 1);
    }
    else if (e.key === 'Enter' || e.key === ' ') s.activate(s.sel());
    else if (
      screen !== 'dashboard' &&
      (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'b' || e.key === 'B' || e.key === 'c' || e.key === 'C')
    ) goBack();
    // Keyboard twins of FBTN_LEFT / FBTN_TOP for the eShop rows.
    else if (e.key === 'Delete') actEshopUninstall();
    else if (e.key === 'u' || e.key === 'U') actEshopUpdate();
    // F steps the eShop's status filter, the way ◀ ▶ do.
    else if (screen === 'eshop' && (e.key === 'f' || e.key === 'F')) eshopCycleFilter(1);
    // ...and stars a row in Games and the consoles, the keyboard twin of L3.
    else if (screen === 'games' && !stripOn && (e.key === 'f' || e.key === 'F')) toggleRowFav(curSection, curRow);
    // Keyboard twin of FBTN_TOP on a LIBRARY card: Y (or E) edits.
    else if (screen === 'library' && (e.key === 'y' || e.key === 'Y' || e.key === 'e' || e.key === 'E')) editLibraryCard(libSel);
    // ...and on a Mobile build: Y opens where it can go.
    else if (screen === 'games' && !stripOn && curRow?.kind === 'apk' && (e.key === 'y' || e.key === 'Y')) { sfx.enter(); openAndroidChooser(curRow.apk); }
    // Keyboard twin of FBTN_LEFT on a LIBRARY card: X (or V) turns the VERSION.
    else if (screen === 'library' && (e.key === 'x' || e.key === 'X' || e.key === 'v' || e.key === 'V')) libToggleVersion();
  }

  // Inject a capture-phase OSD-trigger forwarder INTO a same-origin game frame.
  // Once a game grabs keyboard focus the launcher's own window listener goes
  // deaf, so a listener living inside the frame is the only thing that still
  // sees ` / ~ / Esc. Cross-origin frames throw on contentWindow access and
  // are skipped here; those forward the key by postMessage instead (see below).
  function injectOsdKeyForwarder(e) {
    const iframe = e?.currentTarget || document.getElementById('gameframe');
    if (!iframe) return;
    // Origin pre-check (see frameIsSameOrigin): probing a cross-origin frame
    // throws a catchable error but still logs a console "Blocked a frame …".
    if (!frameIsSameOrigin(iframe)) return;
    try {
      const w = iframe.contentWindow;
      if (!w || w.__cmgOsdForwarder) return;
      w.__cmgOsdForwarder = true;
      w.addEventListener('keydown', (ev) => {
        if (ev.code === 'Backquote' || ev.key === '`' || ev.key === '~' || ev.keyCode === 192 || ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          // osdBack (not closeOsd) so the in-frame ` / Esc gesture matches the
          // window + gamepad handlers: back out of Cheats / dismiss an open
          // music player before closing the Guide.
          if (osdOpen) osdBack(); else { osdOpenedByTouch = false; openOsd(); }
        }
      }, true);
    } catch (_) { /* cross-origin frame — can't inject; it must postMessage instead */ }
  }

  // Stamp the launcher-detection contract (ported from
  // codemonkey-games-launcher; see lib/launcher-inject.ts) into a same-origin
  // game frame: window.__CMG_LAUNCHER__ / window.__CMG__ globals, the
  // data-cmg-launcher attribute, and the "inLauncher" class on <html> and
  // <body>. Games hide their own standalone chrome with CSS like
  // `.inLauncher #info { display:none !important; }`. The primary stamp is
  // server-side: a middleware in main.ts injects the marker into every
  // /games/* and /demos/* HTML response, which also covers packaged launchers
  // that load built-ins from the deploy origin (cross-origin frames this
  // function can't reach). This client-side stamp is the belt-and-braces pass
  // for same-origin frames whose HTML skipped the middleware (e.g. a game
  // page cached before the marker shipped). All paths are idempotent, as is
  // a game's own self-detection (e.g. static/demos/akuma.js). Truly external
  // cross-origin games rely on their host serving the marker, or on the
  // cmg-in-launcher message below: an externally hosted build that can't be
  // stamped from here (pacman-halloween-2025's streamUrl copy, which hides its
  // logo off .inLauncher) adds the class itself when told.
  function injectLauncherMarkerIntoFrame(e) {
    const iframe = e?.currentTarget || document.getElementById('gameframe');
    if (!iframe) return;
    if (!frameIsSameOrigin(iframe)) {
      try {
        iframe.contentWindow?.postMessage({ type: 'cmg-in-launcher', value: true }, '*');
      } catch (_) { /* ignore */ }
      return;
    }
    try {
      const w = iframe.contentWindow;
      if (!w) return;
      w.__CMG_LAUNCHER__ = true;
      if (!w.__CMG__) {
        try { w.__CMG__ = Object.freeze({ launcher: true, name: 'cmg' }); } catch (_) { /* ignore */ }
      }
      const doc = w.document;
      doc.documentElement.setAttribute('data-cmg-launcher', '1');
      doc.documentElement.classList.add('inLauncher');
      if (doc.body) doc.body.classList.add('inLauncher');
    } catch (_) { /* cross-origin frame — can't stamp from here */ }
  }

  // The mirrored arcade player sizes its canvas for a CRT, not for the screen
  // it lands on: MAMELoader.scale(2) fixes the backing store at twice the
  // board's native resolution — 608x464 for Guardians' 304x232 — and its own
  // sheet only caps it (`max-width/max-height: 100%`), never grows it. So the
  // game sits at a postcard in the middle of the television with black all
  // around, whatever the board or the display.
  //
  // /arcade/play.html is the mirror's page, not ours, so the fix cannot go
  // where the problem is. It goes in from this side instead: the frame is
  // same-origin — that is the whole point of the mirror — so a stylesheet
  // appended to its document lets the canvas fill the frame.
  //
  // The box is sized to the board's own shape rather than simply set to
  // 100%/100%, because MAME does not letterbox inside its window: whatever
  // the canvas measures, it renders the screen across all of it. Stretched to
  // this pane it is a 4% squash nobody sees; stretched to 1600x620 the cast
  // goes visibly wide, and a 16:9 television is most of that. So we compute
  // the largest box of the board's aspect that fits and hand MAME that. What
  // is left over is the display disagreeing with the cabinet, not padding we
  // chose — and on a 4:3 panel there is none.
  //
  // The aspect has to be read off Emularity before we overrule it. It sizes
  // the canvas inline to nativeResolution x scale — `width: 608px;
  // height: 464px` for Guardians' 304x232 at scale 2 — and that inline
  // declaration is also why every rule below is !important: a plain one loses
  // to it however specific the selector. The inline values stay put once our
  // rule wins, so they remain a safe record of the board's shape, but we latch
  // the ratio on first sight regardless.
  //
  // The canvas does not exist at load and is re-sized as the core boots, so a
  // MutationObserver re-fits. It also sees our own write, hence the
  // no-op guard — without it the rule rewrites itself forever.
  function injectArcadeFill(e) {
    const iframe = e?.currentTarget || document.getElementById('gameframe');
    if (!iframe || !frameIsSameOrigin(iframe)) return;
    try {
      const src = iframe.getAttribute('src') || '';
      if (!new URL(src, window.location.href).pathname.startsWith('/arcade/')) return;
      const w = iframe.contentWindow;
      const doc = w?.document;
      if (!doc || w.__cmgArcadeFill) return;
      w.__cmgArcadeFill = true;

      const st = doc.createElement('style');
      st.id = 'cmg-arcade-fill';
      (doc.head || doc.documentElement).appendChild(st);

      let aspect = 0;
      const fit = () => {
        const c = doc.getElementById('canvas');
        if (!c) return;
        if (!aspect) {
          // Only Emularity's inline sizing counts. An un-sized canvas still
          // reports the 300x150 default, and latching that would lock the
          // board to 2:1 for the rest of the session.
          const iw = parseFloat(c.style.width);
          const ih = parseFloat(c.style.height);
          if (!(iw > 0 && ih > 0)) return;
          aspect = iw / ih;
        }
        const vw = w.innerWidth, vh = w.innerHeight;
        if (!(vw > 0 && vh > 0)) return;
        const bw = vw / vh > aspect ? Math.round(vh * aspect) : vw;
        const bh = vw / vh > aspect ? vh : Math.round(vw / aspect);
        const next = '#emu canvas{width:' + bw + 'px!important;height:' + bh +
          'px!important;max-width:none!important;max-height:none!important}';
        if (st.textContent !== next) st.textContent = next;
      };

      fit();
      w.addEventListener('resize', fit);
      new w.MutationObserver(fit).observe(doc.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'width', 'height'],
      });
    } catch (_) { /* cross-origin frame — the player keeps its own sizing */ }
  }

  // The level editor frame gets no .osd-corner overlay zones (they'd swallow
  // taps on its toolbar corners — see editorFrameActive), so the two-finger
  // corner gestures are detected from INSIDE the frame instead: passive
  // capture-phase pointer listeners on the frame's window map presses in the
  // corner regions (same min(13vmin, 104px) squares as the CSS zones) onto the
  // launcher's cornerDown/cornerUp state. Unlike the overlay zones these don't
  // eat the events, so the editor UI underneath keeps working. Editor URLs are
  // hard-guarded same-origin (sanitizeLevelEditor), so injection always works.
  function injectEditorCornerGesture(e) {
    if (!editorFrameActive) return;
    const iframe = e?.currentTarget || document.getElementById('gameframe');
    if (!iframe || !frameIsSameOrigin(iframe)) return;
    try {
      const w = iframe.contentWindow;
      if (!w || w.__cmgCornerGesture) return;
      w.__cmgCornerGesture = true;
      const cornersAt = (ev) => {
        const s = Math.min(0.13 * Math.min(w.innerWidth, w.innerHeight), 104);
        const L = ev.clientX <= s, R = ev.clientX >= w.innerWidth - s;
        const T = ev.clientY <= s, B = ev.clientY >= w.innerHeight - s;
        const c = [];
        if (B && L) c.push('bl');
        if (T && R) c.push('tr');
        return c;
      };
      const held = new Map(); // pointerId -> corners pressed by that pointer
      w.addEventListener('pointerdown', (ev) => {
        if (osdOpen) return;
        const c = cornersAt(ev);
        if (!c.length) return;
        held.set(ev.pointerId, c);
        for (const k of c) cornerDown(k, ev);
      }, true);
      const release = (ev) => {
        const c = held.get(ev.pointerId);
        if (!c) return;
        held.delete(ev.pointerId);
        for (const k of c) cornerUp(k);
      };
      w.addEventListener('pointerup', release, true);
      w.addEventListener('pointercancel', release, true);
    } catch (_) { /* frame navigated cross-origin — zones stay suppressed, gesture unavailable */ }
  }

  function onWindowMessage(e) {
    // Identify our own mounted game frame by window reference. That comparison
    // holds even for a cross-origin game (window identities compare across
    // origins) — unlike the origin string — which lets a cross-origin game
    // (e.g. monkey-kombat) forward its OSD key here. A page we didn't mount
    // can't be e.source, so this alone is a strong guard for benign signals.
    const iframe = document.querySelector('.game-iframe iframe');
    if (!iframe || e.source !== iframe.contentWindow) return;
    const sameOrigin = !e.origin || e.origin === window.location.origin;
    const d = e?.data || {};
    // Benign, idempotent UI signals — safe to honor from our own frame at any
    // origin (worst case the Guide menu just opens).
    if (d.type === 'tg16-toggle-controls') {
      // ` / ~ inside the focused game frame (see the snippet a cross-origin
      // game posts) — toggle the OSD so the in-game menu (incl. Exit) stays
      // reachable even when no gamepad is seen. osdBack (not closeOsd)
      // mirrors the window/gamepad back-gesture: Cheats-back before closing
      // the Guide.
      if (osdOpen) osdBack(); else openOsd();
      return;
    }
    if (d.type === 'tg16-first-touch') { chromeDismissed = true; return; }
    if (d.type === 'cmg-music-album') {
      // The running game hands over its BGM for the docked music player (the
      // 2028-ai runtime does once its level resolves). Benign from our own
      // frame at any origin — the album is checked (http(s) URLs only,
      // bounded) and only ever reaches the deck, which plays nothing until
      // asked.
      onGameMusicAlbum(d.album);
      return;
    }
    if (d.type === 'cmg-bgm-unlock') {
      // The running game has unlocked music for the Guide's BGM track row
      // (the 2028-ai runtime does on loop 2, and again each boot after).
      // Benign from our own frame at any origin: a URL only ever unlocks a
      // track of static/osd-bgm.js's own list, matched exactly, and nothing
      // plays until the player picks it.
      bgmUnlocked = unlockBgmTracks(d.urls);
      return;
    }
    if (d.type === 'cmg-music-autostart') {
      // A game that scores itself from the deck's analyser feed wants a track
      // running (startMusicForGame). Benign and idempotent from our own frame:
      // worst case the deck starts playing, which is the whole point.
      startMusicForGame();
      return;
    }
    if (d.type === 'cmg-cheats') {
      // The running game advertises the boot-time URL-param cheats it honours,
      // which the Guide turns into a Cheats submenu. Benign — worst case it
      // shows toggles that reload the same game — so accept it from our own
      // frame at any origin (like tg16-toggle-controls). Payload is sanitized.
      osdCheats = sanitizeCheats(d.cheats);
      // The game is listening now: repeat the split-mode toggle in case the
      // onload copy ran ahead of its listener.
      applySplitPads();
      return;
    }
    if (d.type === 'cmg-turbo') {
      // The running game advertises Turbo (see turboAvail). Benign — worst
      // case a toggle appears whose cmg-turbo-set the game ignores — so accept
      // it from our own frame at any origin, like cmg-cheats. A game booted
      // with ?turbo=1 says it is on, and the row follows. Then reply with the
      // choice: a frame that reloaded with Turbo on and no ?turbo=1 boots at 1×
      // until it is told.
      turboAvail = true;
      if (d.value === true) turboOn = true;
      applyTurbo();
      return;
    }
    if (d.type === 'cmg-haptics') {
      // The running game has haptics (see hapticsAvail). Benign — worst case a
      // toggle appears whose cmg-haptics-set the game ignores — so accept it
      // from our own frame at any origin, like cmg-turbo. A game booted with
      // an explicit ?vibrate=0|1 keeps that state for the session (unsaved);
      // otherwise reply with the stored choice.
      hapticsAvail = true;
      if (d.explicit === true) hapticsOn = !!d.value;
      applyHaptics();
      return;
    }
    if (d.type === 'cmg-splitpads-ack') {
      // The 2028-ai bundle confirming the two-player gate it was told
      // (?paddebug=1 shows it). Benign, from our own frame.
      splitAck = { value: !!d.value, at: performance.now() };
      return;
    }
    if (d.type === 'cmg-plugins') {
      // The running game advertises the live toggles it supports, which the
      // Guide renders inline as a Plugins section. Benign — worst case it shows
      // a toggle whose cmg-plugin-set reply the game ignores — so accept it from
      // our own frame at any origin (like cmg-cheats). Payload is sanitized.
      // Unlike cheats (whose value is re-derived from the iframe URL each render),
      // a plugin's value is held here, so the OSD is its source of truth after
      // boot. Preserve the current value for any id we already track and take the
      // game-advertised value only for new ids — that way a re-advertise (boot
      // re-broadcast, scene restart) can't silently revert a user's toggle.
      const prev = new Map(osdPlugins.map((p) => [p.id, p.value]));
      osdPlugins = sanitizePlugins(d.plugins).map((p) =>
        prev.has(p.id) ? { ...p, value: prev.get(p.id) } : p
      );
      return;
    }
    if (d.type === 'cmg-twinstick') {
      // The running game advertises Twin-Stick support (optionally with a
      // default). Benign — worst case a toggle appears whose effect the game
      // ignores — so accept it from our own frame at any origin, like
      // cmg-cheats. A saved per-game choice or an in-session user toggle
      // always wins over the advertised default.
      twinStickAvail = true;
      if (!twinStickUserSet) {
        let on = d.default !== false;
        try {
          const saved = twinGameId ? localStorage.getItem(twinStickKey(twinGameId)) : null;
          if (saved !== null) on = saved === '1';
        } catch (_) { /* ignore */ }
        twinStickOn = on;
      }
      applyTwinStick();
      // The split profile keys off twinStickAvail, which just changed.
      applySplitPads();
      return;
    }
    if (d.type === 'cmg-splitpads') {
      // The running game advertises that it reads pads per index and can
      // seat a second player from the split view (optionally with a
      // default). Same trust posture as cmg-twinstick — benign, worst case a
      // toggle appears whose split view the game ignores. A saved per-game
      // choice or an in-session toggle wins over the advertised default.
      splitPadsAvail = true;
      if (!splitPadsUserSet) {
        splitDefaultWanted = d.default !== false;
        splitPadsOn = splitSaved !== null ? splitSaved === '1' : (splitDefaultWanted && legionDetected);
      }
      applySplitPads();
      return;
    }
    if (d.type === 'cmg-touchcontrols') {
      // The running game advertises an on-screen touch pad (optionally with a
      // default). Same trust posture as cmg-twinstick — benign, worst case a
      // toggle appears whose cmg-touchcontrols-set reply the game ignores. A
      // saved per-game choice or an in-session user toggle wins over the
      // advertised default.
      touchCtlAvail = true;
      if (!touchCtlUserSet) {
        let on = d.default !== false;
        try {
          const saved = touchCtlGameId ? localStorage.getItem(touchCtlKey(touchCtlGameId)) : null;
          if (saved !== null) on = saved === '1';
        } catch (_) { /* ignore */ }
        touchCtlOn = on;
      }
      applyTouchControls();
      // reply with the skin too, so the game's pad can match it
      applyGameTheme();
      return;
    }
    if (d.type === 'cmg-actions') {
      // The running game advertises momentary OSD buttons (e.g. "Controls"),
      // which the Guide renders inline in the Game section. Benign — worst case
      // it shows a button whose cmg-action reply the game ignores — so accept it
      // from our own frame at any origin (like cmg-plugins). Payload is sanitized.
      osdActions = sanitizeActions(d.actions);
      return;
    }
    if (d.type === 'cmg-theme' || d.type === 'cmg-scanlines') {
      // The level editor's Display section syncs the launcher's look in real
      // time. Benign, idempotent UI tweaks — same trust posture as the other
      // cmg-* capability signals — and values are validated before applying.
      if (d.type === 'cmg-theme' && (d.theme === 'xbox' || d.theme === 'xbox360' || d.theme === 'nintendo')) setTweak('theme', d.theme);
      if (d.type === 'cmg-scanlines') setTweak('scanlines', !!d.value);
      return;
    }
    if (d.type === 'cmg-level-editor') {
      // The running game advertises that it ships a level editor. The Guide
      // shows an "Edit Levels" button that swaps the frame to /editor/. Benign
      // and same-origin-guarded in sanitizeLevelEditor (only a /editor… path is
      // ever honored), so accept it from our own frame at any origin like the
      // other cmg-* capability signals. `twinGameId` is the id of the launched
      // game, used to derive the editor's ?game= when none is given.
      osdLevelEditor = sanitizeLevelEditor(d, twinGameId);
      return;
    }
    if (d.type === 'cmg-ex') {
      // The running game advertises an extra playable build (see osdExtras).
      // Benign — worst case the Guide gains a row that swaps the iframe to a
      // page the frame could already have navigated itself to — so accept it
      // from our own frame at any origin (like cmg-cheats). Payload sanitized.
      const ex = sanitizeEx(d);
      if (ex) osdExtras = [...osdExtras.filter((x) => x.url !== ex.url), ex].slice(0, 4);
      return;
    }
    // Sensitive actions — closing the game — stay same-origin only; never
    // honor them from a cross-origin frame.
    if (!sameOrigin) return;
    if (d.type === 'tg16-exit') closeGame();
    // The Saturn player opened with ?byod=1 is asking for its disc (see
    // launchLocalSaturn). Same-origin by construction — the worker mirrors it
    // under our origin — and the answer is a File of the user's own disc.
    else if (d.type === 'saturn-byod-ready') deliverSaturnDisc(e.source);
    // The SNES player opened with ?byod=1 is asking for its cartridge and save
    // (see launchLocalSnes). Same-origin by construction, same as the Saturn.
    else if (d.type === SNES_BYOD_READY) deliverSnesCart(e.source);
    // The PlayStation player opened with ?byod=1 is asking for its disc (see
    // launchLocalPsx). Same-origin by construction, same as the two above —
    // and below the `if (!sameOrigin) return;` at the top of this chain.
    else if (d.type === PSX_BYOD_READY) deliverPsxDisc(e.source);
    // The arcade player opened with ?byob=1 is asking for its board (see
    // launchArcadeBoard). Same-origin by construction, same as the two above.
    else if (d.type === 'arcade-byob-ready') deliverArcadeBoard(e.source);
    // The level editor, in our frame, published or installed something
    // through static/eshop-library.js: the catalog, the installed set and the
    // shelf may all have moved.
    else if (d.type === 'cmg-eshop-changed') { refreshEshop(); refreshDezaShelf(); refreshArcadeLocal(); }
    // The editor's IMPORT sheet filed a .srm. The shelf's BroadcastChannel
    // already reaches this page while the editor is same-origin, which it is
    // today; this covers the case it stops being, and costs one re-read.
    else if (d.type === 'cmg-snes-shelf-changed') refreshSnesLocal();
  }

  // The eShop / shelf change subscriptions (static/eshop-library.js,
  // static/deza-shelf.js), kept for teardown.
  let unsubEshop = null;
  let unsubDezaShelf = null;
  let unsubSnesShelf = null;
  let unsubPs2Library = null;

  onMount(() => {
    // 12-hour wall clock, the way the phone's own status bar reads it — the
    // HUD is set dressing, not a mission timer.
    const tick = () => {
      const d = new Date();
      const h24 = d.getHours();
      const h = String(h24 % 12 || 12);
      const m = String(d.getMinutes()).padStart(2, '0');
      const s = String(d.getSeconds()).padStart(2, '0');
      const ap = h24 < 12 ? 'AM' : 'PM';
      clockStr = h + ':' + m + ':' + s + ' ' + ap;
      clockShort = h + ':' + m + ' ' + ap;
    };
    tick();
    clockTimer = setInterval(tick, 1000);

    isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;

    sfx.boot();
    document.addEventListener('click', unlockAudio, { once: true });
    document.addEventListener('visibilitychange', onBgmVisibility);
    bootTimer = setTimeout(() => { bootGone = true; }, 1600);

    window.addEventListener('keydown', onKey);
    // Capture phase so lastInput is already correct by the time the resulting
    // click reaches a row handler (Osd rows activate on click, not pointerdown).
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('message', onWindowMessage);
    window.addEventListener('message', onMusicPlayerMessage);
    window.addEventListener('gamepadconnected', onPadConnect);
    window.addEventListener('gamepaddisconnected', onPadDisconnect);
    refreshPadConnected();
    padRaf = requestAnimationFrame(pollPad);

    initHostDevice();
    openTouchPadChannel();
    refreshSecondScreen();
    refreshAndroid();
    refreshSteam();
    refreshSteamFavs();
    refreshMembers();
    readLaunchTarget();
    refreshUpdates();
    requestLauncherFullscreen();
    loadManifest();
    initNetplayPresence();
    // The disc check waits for the catalogue: auto-installing a core needs its
    // catalogue entry, and installCore looks the core up in it. All three
    // console probes wait for the same reason — each auto-installs a core when
    // this machine turns out to have its media. One read, then all three.
    initEmulators().then(() => {
      initDezaemonDisc();
      refreshSnesLocal();
      initSnesRom();
      initDezaemonPsx();
    });
    initExports();
    // The watch music remote comes back the way it was left; it is off until
    // switched on (static/watch-music.js).
    watchMusicOn = watchMusicEnabled();
    startWatchMusic();
    // A visit that named a playlist opens the deck on it.
    try {
      if (new URLSearchParams(location.search).get('m3u')) openMusic();
    } catch (_) { /* no URL to read */ }
    refreshEshop();
    refreshDezaShelf();
    // Other writers of the same stores — the editor in our frame, a second
    // tab — announce themselves on their channels; re-read rather than trust
    // this tab's copy. Each returns its unsubscribe.
    try { unsubEshop = onEshopChanged(() => { refreshEshop(); refreshDezaShelf(); refreshArcadeLocal(); }); } catch (_) { unsubEshop = null; }
    try { unsubDezaShelf = onDezaShelfChanged(() => { refreshDezaShelf(); refreshEshopInstalled(); }); } catch (_) { unsubDezaShelf = null; }
    try { unsubSnesShelf = onSnesShelfChanged(() => { refreshSnesLocal(); }); } catch (_) { unsubSnesShelf = null; }
    try { unsubPs2Library = onPs2LibraryChanged(() => { refreshPs2Shelf(); }); } catch (_) { unsubPs2Library = null; }
  });

  function refreshPadConnected() {
    const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
    let any = false;
    let fpsPad = false;
    for (const p of pads) {
      if (!p || !p.connected) continue;
      any = true;
      const id = p.id || '';
      if (LEGION_FPS_PAD_RE.test(id)) fpsPad = true;
      else if (LEGION_PAD_RE.test(id) && !LEGION_FIXED_PAD_RE.test(id)) legionPadSeen = true;
    }
    padConnected = any;
    if (fpsPad) {
      // The halves enumerate under FPS mode's own id: that IS the mode.
      setLegionFpsMode(true);
    } else if (any) {
      // A pad is back: whatever FPS mode the Legion was in is over.
      legionPadLostAt = 0;
      if (legionFpsMode) setLegionFpsMode(false);
    }
  }
  function onPadConnect() { padHadConnection = true; refreshPadConnected(); }
  function onPadDisconnect(e) {
    refreshPadConnected();
    // On a Legion Go the built-in pad vanishing is how FPS mode announces
    // itself (the halves re-enumerate as a keyboard and a mouse); the
    // keyboard speaking up next confirms it — see noteKeyActivity.
    const id = e?.gamepad?.id || '';
    if (!padConnected && (legionDetected || LEGION_PAD_RE.test(id))) legionPadLostAt = performance.now();
  }
  // A pen counts as a pointer the player is aiming by hand, like touch — only a
  // real mouse earns the cursor back in the Controller Layout.
  function onPointerDown(e) {
    lastInput = e.pointerType === 'mouse' ? 'mouse' : 'touch';
    completePendingFullscreen();
  }

  // ── R3 → fullscreen ──────────────────────────────────────────────────────
  // One-way on purpose: R3 also reaches games as a normal button, so letting it
  // toggle would drop players out of fullscreen mid-game.
  //
  // The shipped launchers (--kiosk) and the desktop shell already fill the
  // screen at the window-manager level, where the Fullscreen API reports
  // nothing — document.fullscreenElement is null even though there is nothing
  // to gain. Comparing the viewport against the screen catches that case too,
  // so R3 stays a no-op there instead of firing a doomed request every press.
  //
  // On a Mac with a camera notch a fullscreen window stops below it: the macOS
  // launcher (lib/macos-fullscreen.ts) measures 1470x923 on a 1470x956 screen,
  // which is exactly screen.availHeight. A window with a title bar never
  // reaches availHeight, so matching it is fullscreen too.
  function isEffectivelyFullscreen() {
    if (document.fullscreenElement) return true;
    const sw = window.screen?.width;
    const sh = window.screen?.height;
    const ah = window.screen?.availHeight || sh;
    return !!(sw && sh && window.innerWidth >= sw - 2 &&
      window.innerHeight >= Math.min(sh, ah) - 2);
  }

  // Chrome only grants fullscreen with transient user activation, and a gamepad
  // press does not count as one (verified: the promise rejects with
  // "Permissions check failed" and navigator.userActivation.isActive is false).
  // So the pad press records the intent and the next real gesture — a click, a
  // key — cashes it in. In kiosk/desktop builds none of this runs.
  let fullscreenWanted = false;

  function requestFullscreenFromPad() {
    if (isEffectivelyFullscreen()) { fullscreenWanted = false; return; }
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) return;
    try {
      const p = req.call(el);
      if (p && p.catch) p.catch(() => { fullscreenWanted = true; });
    } catch (_) { fullscreenWanted = true; }
  }

  function completePendingFullscreen() {
    if (!fullscreenWanted) return;
    fullscreenWanted = false;
    if (isEffectivelyFullscreen()) return;
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) return;
    try { const p = req.call(el); if (p && p.catch) p.catch(() => {}); } catch (_) {}
  }

  // ── Fullscreen on launch, in the packaged desktop launcher ───────────────
  // `deno desktop` (the Linux and macOS build, see desktop.ts) opens a plain
  // window: Deno.BrowserWindow has size, position and frameless options but
  // no fullscreen or kiosk one, so the player got a windowed launcher until
  // they found R3 or the OSD's Fullscreen row. The page asks instead, the
  // moment it is up. Without a gesture behind it the request is normally
  // refused, so it rides the same latch an R3 press does: the first real
  // input — a key, a click, or in pollPad any pad button — cashes it in.
  //
  // Launcher only. /api/desktop-window answers { available: true } exactly
  // when this process owns a Deno.BrowserWindow (a source checkout in a
  // browser tab and the hosted site both say false), and that is the one
  // place a first click should throw the page into fullscreen. The borrowed
  // --kiosk browsers already fill the screen and short-circuit in
  // isEffectivelyFullscreen.
  let launcherFullscreenPending = false;

  async function requestLauncherFullscreen() {
    let available = false;
    try {
      const r = await fetch('/api/desktop-window', { cache: 'no-store' });
      if (!r.ok) return;
      const data = await r.json();
      available = !!(data && data.available);
    } catch (_) { return; }
    if (!available || isEffectivelyFullscreen()) return;
    launcherFullscreenPending = true;
    requestFullscreenFromPad();
  }

  $effect(() => {
    if (padConnected) document.body.classList.add('pad-on');
    else document.body.classList.remove('pad-on');
  });

  // ── Cursor policy ────────────────────────────────────────────────────────
  // The pointer only belongs on a keyboard-and-mouse desk. A touchscreen or a
  // gamepad means it is dead weight parked over the game, so hide it. A pad
  // counts from the moment it is seen at all — pollPad sets padConnected on the
  // first frame a pad object appears, which in Chrome is the first button
  // press, since it withholds the pad until then.
  //
  // The exception lives in CSS: body.cfg-mouse, set while the Controller Layout
  // was reached by an actual mouse click. It is scoped to the no-pad case —
  // body.pad-on overrides it — so once a gamepad is connected the pointer stays
  // hidden even there, and that panel is driven by its own pad path instead.
  $effect(() => {
    document.body.classList.toggle('no-cursor', isTouch || padConnected);
  });

  $effect(() => {
    // While a game iframe is active, gamepad-support.js routes gamepad → keyboard
    // into iframe#gameframe. It only dispatches when body.playing is set.
    if (gameOn) document.body.classList.add('playing');
    else document.body.classList.remove('playing');
  });

  // Reflect OSD visibility on <body> so gamepad-support.js's isAnyOverlayOpen()
  // yields gamepad→key input to the game while the Guide is open.
  $effect(() => {
    if (osdOpen) document.body.classList.add('osd-open');
    else document.body.classList.remove('osd-open');
  });

  // Apply the Look tweaks to the dashboard chrome (and the OSD, via the shared
  // CSS vars). Persisted in setTweak(); re-applied whenever they change.
  $effect(() => {
    const root = document.documentElement;
    const nintendo = tweaks.theme === 'nintendo';
    const xbox360 = tweaks.theme === 'xbox360';
    document.body.classList.toggle('theme-nintendo', nintendo);
    document.body.classList.toggle('theme-xbox360', xbox360);
    if (nintendo || xbox360) {
      // The Nintendo and Xbox 360 skins are fixed palettes (body.theme-* in
      // house-style.css and dashboard.css) — drop the inline hue so the greens
      // those skins still show sit at the stock hue.
      root.style.removeProperty('--h');
    } else if (!tweaks.discoMode) {
      // Every green in the house style derives from --h (static/house-style.css),
      // so this one property recolors the whole launcher and the OSD.
      root.style.setProperty('--h', String(tweaks.hue));
    }
    root.style.setProperty('--breathe-mult', String(tweaks.breatheSpeed));
    document.body.classList.toggle('no-scan', !tweaks.scanlines);
  });

  // Disco mode — cycle the glow hue while enabled.
  $effect(() => {
    if (!tweaks.discoMode || tweaks.theme === 'nintendo' || tweaks.theme === 'xbox360') return;
    let h = tweaks.hue;
    const root = document.documentElement;
    const id = setInterval(() => {
      h = (h + 4) % 360;
      root.style.setProperty('--h', String(h));
    }, 120);
    return () => clearInterval(id);
  });

  onDestroy(() => {
    stopWatchChannel?.();
    stopWatchChannel = null;
    if (clockTimer) clearInterval(clockTimer);
    if (bootTimer) clearTimeout(bootTimer);
    if (toastTimer) clearTimeout(toastTimer);
    rowPressCancel();
    if (padRaf) cancelAnimationFrame(padRaf);
    document.removeEventListener('click', unlockAudio);
    document.removeEventListener('visibilitychange', onBgmVisibility);
    bgmPlayer.set(null);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('message', onWindowMessage);
    window.removeEventListener('message', onMusicPlayerMessage);
    stopWatchMusic?.();
    stopWatchMusic = null;
    clearTimeout(watchPendingTimer);
    endStripDrag();
    window.removeEventListener('gamepadconnected', onPadConnect);
    window.removeEventListener('gamepaddisconnected', onPadDisconnect);
    try { touchPadChannel?.close(); } catch (_) { /* already closed */ }
    try { unsubEshop?.(); } catch (_) { /* already closed */ }
    try { unsubDezaShelf?.(); } catch (_) { /* already closed */ }
    try { unsubSnesShelf?.(); } catch (_) { /* already closed */ }
    try { unsubPs2Library?.(); } catch (_) { /* already closed */ }
    if (stopExportWatch) stopExportWatch();
    if (builderTimer) clearInterval(builderTimer);
    document.body.classList.remove('playing');
    document.body.classList.remove('pad-on');
    document.body.classList.remove('osd-open');
  });
</script>

{#if !bootGone}
  <!-- Boot flash: the 🐵 glyph, centred in the same 30vmin box the voxel X
       used to fill (dashboard.css .boot / .b-glyph). -->
  <div class="boot"><div class="b-glyph" aria-hidden="true">{avatar}</div></div>
{/if}

<div class="field" aria-hidden="true">
  <svg class="mesh" viewBox="-500 -500 1000 1000" preserveAspectRatio="xMidYMid slice">
    <defs>
      <radialGradient id="fade" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="rgba(120,255,90,0.0)" />
        <stop offset="55%" stop-color="rgba(120,255,90,0.5)" />
        <stop offset="100%" stop-color="rgba(120,255,90,0.0)" />
      </radialGradient>
    </defs>
    <g stroke="url(#fade)" stroke-width="1" fill="none" opacity="0.6">
      <ellipse cx="0" cy="0" rx="120" ry="42" />
      <ellipse cx="0" cy="0" rx="180" ry="62" />
      <ellipse cx="0" cy="0" rx="240" ry="86" />
      <ellipse cx="0" cy="0" rx="310" ry="115" />
      <ellipse cx="0" cy="0" rx="380" ry="146" />
      <ellipse cx="0" cy="0" rx="450" ry="180" />
    </g>
    <g stroke="url(#fade)" stroke-width="0.6" fill="none" opacity="0.35">
      <line x1="-500" y1="0" x2="500" y2="0" />
      <line x1="0" y1="-200" x2="0" y2="200" />
      <line x1="-440" y1="-160" x2="440" y2="160" />
      <line x1="440" y1="-160" x2="-440" y2="160" />
      <line x1="-250" y1="-180" x2="250" y2="180" />
      <line x1="250" y1="-180" x2="-250" y2="180" />
    </g>
  </svg>
  <svg class="mesh2" viewBox="-500 -500 1000 1000" preserveAspectRatio="xMidYMid slice">
    <g stroke="rgba(120,255,90,0.16)" stroke-width="0.5" fill="none">
      <ellipse cx="0" cy="0" rx="150" ry="380" transform="rotate(20)" />
      <ellipse cx="0" cy="0" rx="150" ry="380" transform="rotate(70)" />
      <ellipse cx="0" cy="0" rx="150" ry="380" transform="rotate(120)" />
      <ellipse cx="0" cy="0" rx="150" ry="380" transform="rotate(170)" />
    </g>
  </svg>
</div>

<div class="noise"></div>
<div class="scan"></div>
<div class="vignette"></div>

<div class="stage">
  <div class="topbar">
    <div class="brand">
      <span class="dot"></span>
      <span>codemonkey.games</span>
    </div>
    <div class="right">
      <!-- Two clocks, one shown at a time by width: the HUD line is already
           crowded on a phone, and "10:27:18 PM" wrapping between the seconds
           and the meridiem looks broken. Narrow screens get the short one. -->
      <span class="clock full">{clockStr}</span>
      <span class="clock short">{clockShort}</span>
      <span>core stable</span>
      <span>sys ▮▮▮▮▮▮▮▱</span>
    </div>
  </div>

  <div class="dashboard {screen === 'dashboard' ? '' : 'gone'}">
    <div class="orb-wrap">
      <div class="orb">
        <div class="ring c"></div>
        <div class="ring b"></div>
        <div class="ring a"></div>
        <div class="core"></div>
        <div class="glyph">{avatar}</div>
      </div>
    </div>
    <div class="menu" role="menu" aria-label="Main menu">
      {#each MAIN_MENU as m, i (m.id)}
        <div
          class="item {i === menuSel ? 'sel' : ''}"
          role="menuitem"
          tabindex="-1"
          onmouseenter={() => { if (i !== menuSel) { menuSel = i; sfx.nav(); } }}
          onclick={() => pickMenu(i)}
          onkeydown={chipKeyHandler(() => pickMenu(i))}
        >
          <span class="tag">{m.tag}</span>
          <div class="node"></div>
          <div class="bar">
            <span>{m.label}</span>
            <span class="num">{m.num}</span>
          </div>
        </div>
      {/each}
    </div>
  </div>

  <!-- The catalog and every emulator library on one screen. The strip across
       the top selects a section (SECTIONS in the script); the disc panel and
       the row list under it follow it. Sections used to be separate screens
       reached through submenu rows — everything they rendered is now this one
       block driven by the section descriptor. -->
  <div class="games-screen games-screen-strip {screen === 'games' ? 'shown' : ''}">
    <div class="games-panel {stripShown ? 'with-strip' : ''}">
      {#if !stripShown}
        <!-- Nothing to switch between: the panel drops the strip's grid row and
             wears the same absolutely-positioned header line every other
             single-section screen uses. -->
        <div class="strip-top">
          <span>{curSection.coreA}</span>
          <span>{curSection.coreB}</span>
          <span>{clockStr}</span>
        </div>
      {:else}
      <div class="strip-block">
        <div class="strip-head">
          <span class="strip-label {stripFocus ? 'on' : ''}">library</span>
          <span>{stripCounter} · {stripHint}</span>
          <span class="strip-core push">{curSection.coreA}</span>
          <span class="strip-core">{curSection.coreB}</span>
          <span class="strip-core">{clockShort}</span>
        </div>

        <div
          class="cmg-strip {stripFocus ? 'on' : ''}"
          role="tablist"
          aria-label="Libraries"
          tabindex="-1"
          bind:this={stripEl}
          onwheel={onStripWheel}
          onpointerdown={onStripDown}
        >
          {#each SECTIONS as s, i (s.id)}
            <div
              bind:this={tileEls[i]}
              class="strip-tile {i === secSel ? 'active' : ''} {stripFocus && i === secSel ? 'sel' : ''}"
              style="animation-delay: {(i % 4) * -1.1}s"
              role="tab"
              aria-selected={i === secSel}
              tabindex="-1"
              onclick={() => onTileClick(i)}
              onkeydown={chipKeyHandler(() => onTileClick(i))}
              onmouseenter={() => { if (!(stripFocus && i === secSel)) pickSection(i); }}
            >
              <div class="strip-disc">
                <div class="glass">
                  {#if s.icon}
                    <img src={s.icon} alt={s.name} />
                  {:else if s.glyph === 'globe'}
                    <!-- Lucide "globe" (ISC), stroked in the glass's own green. -->
                    <svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label={s.name}>
                      <circle cx="12" cy="12" r="10" />
                      <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
                      <path d="M2 12h20" />
                    </svg>
                  {:else if s.glyph === 'smartphone'}
                    <!-- Lucide "smartphone" (ISC): the Mobile shelf's Android
                         tile — Lucide ships no Android brand mark. -->
                    <svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label={s.name}>
                      <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
                      <path d="M12 18h.01" />
                    </svg>
                  {:else}
                    <span class="mark {s.mark.length > 3 ? 'long' : ''}">{s.mark}</span>
                  {/if}
                </div>
              </div>
              <div class="strip-name">{s.name}</div>
            </div>
          {/each}
        </div>
      </div>
      {/if}

      <div class="disc-col">
        <div class="disc"></div>
        <div class="meta">
          <div><span class="k">name</span><b>{metaName}</b></div>
          <div><span class="k">size</span><b>{metaSize}</b></div>
          <div><span class="k">type</span><b>{metaType}</b></div>
          <div><span class="k">date</span><b>{metaDate}</b></div>
          {#if metaState}
            <div><span class="k">state</span><b>{metaState}</b></div>
          {/if}
        </div>
      </div>

      <div class="games-right">
        <div class="games-header">
          <div class="title-bar {stripOn ? 'dim' : ''}">{curSection.title}</div>
          <div class="counter">{counterText}</div>
          {#if curSection.add}
            <button type="button" class="add-btn" onclick={curSection.add.run}>
              <span class="add-btn-icon">{curSection.add.icon}</span>
              <span>{curSection.add.label}</span>
            </button>
          {/if}
        </div>
        <div class="games-list" bind:this={gameListEl}>
          <!-- One picker for whichever section is showing. Rendered outside the
               empty-state branch because the pinned-row sections (Arcade, NES)
               need it with a full list too. -->
          {#if curSection.picker}
            <input
              type="file"
              bind:this={byodInputEl}
              multiple={!!curSection.picker.multiple}
              accept={curSection.picker.accept}
              onchange={curSection.picker.onchange}
              class="byod-input"
            />
          {/if}

          {#if sectionEmpty && curSection.byod}
            <div class="byod">
              <div class="byod-title">{curSection.byod.title}</div>
              <div class="byod-sub">{curSection.byod.pre}<code>{curSection.byod.path}</code>{curSection.byod.post}</div>
              {#if curSection.picker}
                <button
                  type="button"
                  class="byod-btn"
                  bind:this={byodBtnEl}
                  onclick={() => { try { byodInputEl?.click(); } catch (_) {} }}
                >
                  <span class="byod-btn-icon">⬆</span>
                  <span>{curSection.byod.btn}</span>
                </button>
              {/if}
              <div class="byod-hint">
                {#each curSection.byod.hint as line}
                  <div>{#each line as tok}{#if typeof tok === 'string'}{tok}{:else}<code>{tok.code}</code>{/if}{/each}</div>
                {/each}
              </div>
              {#if curSection.err}
                <div class="byod-err">{curSection.err}</div>
              {/if}
            </div>
          {:else}
            <!-- The breathe stagger comes off the row index rather than the
                 :nth-child pairs .game-row carries for the other screens: the
                 hidden file picker above is child 1 on every console section
                 and would slide the whole pattern along by a row. -->
            {#each curRows as r, i (r.key)}
              <div
                bind:this={gameRowEls[i]}
                class="game-row {r.pinned ? 'byoc-row' : ''} {!stripOn && i === curSel ? 'sel' : ''}"
                style="animation-delay: {i % 3 === 0 ? -2.4 : i % 2 === 0 ? -1.2 : 0}s"
                role="button"
                tabindex="-1"
                onmouseenter={() => { if (stripOn || i !== curSel) { stripFocus = false; curSection.setSel(i); sfx.nav(); } }}
                onclick={() => { if (consumeRowPress()) return; stripFocus = false; curSection.setSel(i); curSection.activate(i); }}
                onkeydown={chipKeyHandler(() => { stripFocus = false; curSection.setSel(i); curSection.activate(i); })}
                oncontextmenu={(e) => onRowContextMenu(e, r, i)}
                onpointerdown={(e) => rowPressStart(e, r, i)}
                onpointermove={(e) => rowPressMove(e)}
                onpointerup={(e) => rowPressEnd(e)}
                onpointercancel={(e) => rowPressEnd(e)}
                onpointerleave={(e) => rowPressEnd(e)}
              >
                {#if r.submenu}
                  <!-- Category rows get a folder-of-discs instead of the single
                       glass disc, so "a collection of games" reads at a glance and
                       the leading submenu block is visually distinct from the game
                       rows under it. Purely decorative — the row's title carries
                       the name — hence aria-hidden. -->
                  <div class="submenu-icon" aria-hidden="true">
                    <span class="submenu-art">
                      <span class="folder"></span>
                      <span class="sub-disc sub-disc-back"></span>
                      <span class="sub-disc sub-disc-front"></span>
                    </span>
                  </div>
                {:else}
                  <div class="game-icon">
                    <div class="glass">
                      {#if r.icon}
                        <img src={r.icon} alt={r.name} onerror={(e) => onIconError(e, r.name)} />
                      {:else}
                        <span class="ph">{r.pinned ? '⬆' : initial(r.name)}</span>
                      {/if}
                    </div>
                  </div>
                {/if}
                <div class="game-bar">
                  <span class="name">{r.title}</span>
                  {#if rowHasSavPicker(r)}
                    <!-- The row owns a shelf of ready-to-play .sav games: in
                         place of the subtitle, a stack of cartridge spines
                         says so at a glance, and on the highlighted row it
                         grows the count plus the way in (Y on a pad,
                         tapping the badge otherwise). The badge is its own
                         click target — browsing the shelf and launching the
                         row stay separate gestures. -->
                    <div
                      class="shelf-badge {!stripOn && i === curSel ? 'lit' : ''}"
                      role="button"
                      tabindex="-1"
                      aria-label="Browse the game shelf"
                      onclick={(e) => { e.stopPropagation(); if (consumeRowPress()) return; stripFocus = false; curSection.setSel(i); openSavPicker(r.g); }}
                      onkeydown={chipKeyHandler(() => { stripFocus = false; curSection.setSel(i); openSavPicker(r.g); })}
                      onpointerdown={(e) => e.stopPropagation()}
                      oncontextmenu={(e) => { e.preventDefault(); e.stopPropagation(); if (!savPickerOpen) { stripFocus = false; curSection.setSel(i); openSavPicker(r.g); } }}
                    >
                      <span class="shelf-spines" aria-hidden="true"><i></i><i></i><i></i></span>
                      <span class="shelf-copy">
                        <b>SHELF</b>
                        <em>{savShelfTotal ? `${savShelfTotal} GAMES` : 'browse'}</em>
                      </span>
                      {#if !stripOn && i === curSel && padConnected}
                        <span class="shelf-key" aria-hidden="true">Y</span>
                      {/if}
                    </div>
                  {:else}
                    <span class="sub">{r.sub}</span>
                  {/if}
                  <!-- Outside the shelf/sub branches on purpose: the shmupX row
                       renders a shelf badge INSTEAD of a sub, and that is
                       precisely the row a live run belongs on. -->
                  {#if liveFor(r)}
                    <b class="live-chip" class:open={liveFor(r).joinable}>
                      {liveFor(r).joinable ? 'LIVE · OPEN' : 'LIVE'}
                    </b>
                  {/if}
                  <!-- The row's star: filled on a favorite, hollow on the
                       highlighted row where starring one means something
                       (a local install, where it becomes a Steam entry). Its
                       own click target, like the shelf badge. -->
                  {#if favRowId(curSection.id, r) && (isGameFav(gameFavs, curSection.id, r) || (steamFavs && !stripOn && i === curSel))}
                    <button
                      type="button"
                      class="row-fav {isGameFav(gameFavs, curSection.id, r) ? 'on' : ''}"
                      tabindex="-1"
                      aria-pressed={isGameFav(gameFavs, curSection.id, r)}
                      aria-label={isGameFav(gameFavs, curSection.id, r) ? 'Unstar' : 'Star: its own game in Steam'}
                      onclick={(e) => { e.stopPropagation(); if (consumeRowPress()) return; stripFocus = false; curSection.setSel(i); toggleRowFav(curSection, r); }}
                      onpointerdown={(e) => e.stopPropagation()}
                    >{isGameFav(gameFavs, curSection.id, r) ? '★' : '☆'}</button>
                  {/if}
                  {#if r.kind === 'eshop-web'}
                    <!-- A graduated eShop build: its kind, and its update
                         when one is known. The badge is its own click target
                         (stopPropagation) so pulling the update never launches
                         the row too. -->
                    <span class="eshop-kind">WEB</span>
                    {#if eshopStatus[r.g.id]?.busy}
                      <span class="net-badge dl">⬇ {eshopStatus[r.g.id].pct}%</span>
                    {:else if eshopStatus[r.g.id]?.err}
                      <!-- A failed update says so here as it does on the shop
                           screen, rather than falling back to ↻ UPDATE as if
                           nothing had been tried; the reason is the panel's
                           state line (metaState). The badge retries. -->
                      <span class="net-badge err" role="button" tabindex="0" title={eshopStatus[r.g.id].err}
                            onclick={(e) => { e.stopPropagation(); eshopUpdate(r.g); }}
                            onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); eshopUpdate(r.g); } }}>! RETRY</span>
                    {:else if eshopStatus[r.g.id]?.updateAvailable}
                      <span class="net-badge upd" role="button" tabindex="0"
                            onclick={(e) => { e.stopPropagation(); eshopUpdate(r.g); }}
                            onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); eshopUpdate(r.g); } }}>↻ UPDATE</span>
                    {/if}
                  {:else if r.kind === 'ps2-web'}
                    <!-- A local disc's web build (localRows): the same chip the
                         eShop's shelved builds wear, since it is one. -->
                    <span class="eshop-kind">WEB</span>
                  {:else if r.kind === 'apk'}
                    <!-- A Mobile build: its kind, and what is being done to it. -->
                    <span class="eshop-kind">APK</span>
                    {#if androidJobFor(r.apk.id)}
                      <span class="net-badge dl">{androidJobVerb(androidJobFor(r.apk.id)).toUpperCase()}ING…</span>
                    {:else if androidRemote && Object.keys(r.apk.installed || {}).length === 0}
                      <span class="net-badge upd">Y · INSTALL ELSEWHERE</span>
                    {/if}
                  {:else if r.kind === 'apk-job'}
                    <span class="net-badge dl">WORKING</span>
                  {:else if r.kind === 'apk-target'}
                    <span class="eshop-kind">{r.target.dead ? 'OFFLINE' : r.target.remote ? 'REMOTE' : 'HERE'}</span>
                  {:else if r.kind === 'apk-pick'}
                    <span class="eshop-kind">{r.pick.shelfId ? 'CART' : r.pick.section}</span>
                  {/if}
                </div>
                {#if r.kind === 'eshop-web'}
                  <!-- Same ✕ as the Emulators screen: stopPropagation keeps the
                       row's own click (launch) out of it. -->
                  <button
                    type="button"
                    class="uninstall-btn"
                    title="Uninstall {r.name}"
                    aria-label="Uninstall {r.name}"
                    onclick={(e) => { e.stopPropagation(); stripFocus = false; curSection.setSel(i); eshopUninstall(r.g); }}
                  >✕</button>
                  {#if eshopStatus[r.g.id]?.busy}
                    <div class="net-prog"><div class="net-prog-fill" style="width:{eshopStatus[r.g.id].pct}%"></div></div>
                  {/if}
                {/if}
              </div>
            {/each}
            {#if curSection.err}
              <div class="byod-err">{curSection.err}</div>
            {/if}
          {/if}
        </div>
      </div>
    </div>
  </div>

  <!-- eShop — the global game list, entered from the main menu or the Games
       list's trailing ESHOP row. Every catalog entry (the repo's data/eshop.json
       by way of the manifest, plus games published from the level editor) with
       the GET / ⬇ / INSTALLED / RETRY / UPDATE badge vocabulary of the
       Emulators screen and a kind chip: a WEB build installs into Cache Storage
       and graduates into Games, a DEZA game installs onto the shelf. -->
  <div class="games-screen {screen === 'eshop' ? 'shown' : ''}">
    <div class="games-panel">
      <div class="strip-top">
        <span>core // network</span>
        <span>eshop · {Object.keys(eshopInstalled).length} installed</span>
        <span>{clockShort}</span>
      </div>
      <div class="disc-col">
        <div class="disc net"></div>
        <div class="meta">
          <div><span class="k">name</span><b>{eshopCurrent?.name ?? '—'}</b></div>
          <div><span class="k">by</span><b>{eshopCurrent?.author || '—'}</b></div>
          <div><span class="k">kind</span><b>{eshopCurrent ? eshopTypeLabel(eshopCurrent) : '—'}</b></div>
          <div><span class="k">status</span><b>{eshopCurrent ? statusLabel(eshopStatusKey(eshopCurrent)) : '—'}</b></div>
          <div><span class="k">size</span><b>{eshopCurrent?.size ?? '—'}</b></div>
          <div><span class="k">date</span><b>{eshopCurrent?.date ?? '—'}</b></div>
          <div><span class="k">source</span><b>{eshopCurrent ? eshopSourceLabel(eshopCurrent) : '—'}</b></div>
          <div><span class="k">state</span><b>{eshopStateLabel}</b></div>
        </div>
      </div>
      <div class="games-right">
        <div class="games-header">
          <div class="title-bar">ESHOP</div>
          {#if eshopCatalogRows.length}
            <!-- The filter: ALL, 2P (games for two), then the release
                 statuses. ◀ ▶ (or F) cycles it, a chip picks one. ALL is the
                 default; 2P applies itself when two players are at the
                 launcher, and the chips tuck away once it has. -->
            <div class="eshop-filters {eshopChipsTucked ? 'tucked' : ''}" role="tablist" aria-label="Filter the catalog" aria-hidden={eshopChipsTucked}>
              {#each eshopFilters as f (f)}
                <span
                  class="eshop-filter {f === eshopFilter ? 'on' : ''}"
                  role="tab"
                  aria-selected={f === eshopFilter}
                  tabindex={eshopChipsTucked ? -1 : 0}
                  onclick={() => eshopSetFilter(f)}
                  onkeydown={chipKeyHandler(() => eshopSetFilter(f))}
                >{f === 'ALL' ? 'ALL' : statusLabel(f)}</span>
              {/each}
            </div>
          {/if}
          <div class="counter">{eshopCounterText}</div>
        </div>
        <div class="games-list">
          {#each eshopRows as g, i (g.id)}
            <div
              bind:this={eshopRowEls[i]}
              class="game-row {i === eshopSel ? 'sel' : ''}"
              role="button"
              tabindex="-1"
              onmouseenter={() => { if (i !== eshopSel) { eshopSel = i; sfx.nav(); } }}
              onclick={() => activateEshop(i)}
              onkeydown={chipKeyHandler(() => activateEshop(i))}
            >
              <div class="game-icon">
                <div class="glass">
                  {#if eshopIcon(g)}
                    <img src={eshopIcon(g)} alt={g.name} onerror={(e) => onIconError(e, g.name)} />
                  {:else}
                    <span class="ph">{initial(g.name || g.id)}</span>
                  {/if}
                </div>
              </div>
              <div class="game-bar">
                <span class="name">{g.title || String(g.name).toUpperCase()}</span>
                <span class="sub">{eshopRowSub(g)}</span>
                <span class="eshop-kind {g.kind === 'deza' ? 'deza' : 'web'}">{eshopKindLabel(g)}</span>
                {#if eshopStatusOf(g)}
                  <span class="eshop-kind status">{statusLabel(eshopStatusOf(g))}</span>
                {/if}
              </div>
              <!-- UPDATE is its own click target: A on the row launches the
                   build that is installed, the badge pulls the new one. -->
              {#if eshopBadge(g).cls === 'upd'}
                <span class="net-badge upd" role="button" tabindex="0"
                      onclick={(e) => { e.stopPropagation(); eshopSel = i; eshopUpdate(g); }}
                      onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); eshopSel = i; eshopUpdate(g); } }}>↻ UPDATE</span>
              {:else}
                <span class="net-badge {eshopBadge(g).cls}">{eshopBadge(g).text}</span>
              {/if}
              {#if eshopInstalled[g.id] && !eshopStatus[g.id]?.busy}
                <!-- stopPropagation: the row's own click launches, so without
                     it the ✕ would fire the row handler too. -->
                <button
                  type="button"
                  class="uninstall-btn"
                  title="Uninstall {g.name}"
                  aria-label="Uninstall {g.name}"
                  onclick={(e) => { e.stopPropagation(); eshopSel = i; eshopUninstall(g); }}
                >✕</button>
              {/if}
              {#if eshopStatus[g.id]?.busy}
                <div class="net-prog"><div class="net-prog-fill" style="width:{eshopStatus[g.id].pct}%"></div></div>
              {/if}
            </div>
          {/each}
          {#if !eshopRows.length}
            <div class="byod">
              {#if !eshopLoaded}
                <div class="byod-title">READING CATALOG…</div>
                <div class="byod-sub">Fetching <code>/games.manifest.json</code> and the published games.</div>
              {:else if eshopFilter !== 'ALL' && eshopCatalogRows.length}
                <!-- The catalog has games, just none with this status. -->
                <div class="byod-title">NO {statusLabel(eshopFilter)} GAMES</div>
                <div class="byod-sub">◀ ▶ picks another filter · ALL shows every game.</div>
              {:else if eshopOffline}
                <!-- Neither source answered — the same-origin manifest nor the
                     database. Each failure is listed so the fix is obvious. -->
                <div class="byod-title">CATALOG OFFLINE</div>
                <div class="byod-sub">No eShop catalog reachable. Reopen this screen to retry.</div>
                {#if eshopErrors.length}
                  <div class="byod-err">{eshopErrors.join(' · ')}</div>
                {/if}
              {:else}
                <!-- A source answered and listed nothing (a manifest built
                     without data/eshop.json, no game published yet). -->
                <div class="byod-title">NOTHING IN THE CATALOG YET</div>
                <div class="byod-sub">Add a game to <code>data/eshop.json</code> by pull request, or publish one from the level editor.</div>
                {#if eshopErrors.length}
                  <div class="byod-err">{eshopErrors.join(' · ')}</div>
                {/if}
              {/if}
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>

  <!-- LIBRARY — this browser's shelf as game cards, entered from the Games
       list's LIBRARY row. A card carries a VERSION switch (OG is the cart as
       the Saturn played it, MOD lets the web runtime's parts cross over), a
       chip per part that lights when the version plays it, and A PLAY / Y EDIT. A mod wears a ribbon naming
       the game it was forked from — press it to jump there — and that game's
       card counts its mods. One column on a phone; every control is 44px. -->
  <div class="games-screen library-screen {screen === 'library' ? 'shown' : ''}">
    <div class="lib-panel">
      <div class="lib-banner">
        <div class="lib-banner-title">LIBRARY</div>
        <div class="lib-banner-count">{libraryCountText}</div>
      </div>
      <div class="lib-scroll">
        <div class="lib-cards">
          {#each library.cards as c, i (c.id)}
            <div
              bind:this={libCardEls[i]}
              class="lib-card {c.isMod ? 'mod' : ''} {i === libSel ? 'sel' : ''}"
              role="group"
              aria-label={c.title}
              onmouseenter={() => { if (i !== libSel) { libSel = i; sfx.nav(); } }}
            >
              {#if c.isMod}
                <button type="button" class="lib-ribbon" title="Open the parent game" onclick={() => libJumpToParent(c)}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6" y1="3" x2="6" y2="15"></line><circle cx="18" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><path d="M18 9a9 9 0 0 1-9 9"></path></svg>
                  <span class="lib-ribbon-k">MOD OF</span>
                  <span class="lib-ribbon-parent">
                    {#if libParentCover(c)}<img src={libParentCover(c)} alt="" />{/if}
                    <span>{c.parentTitle || 'A GAME NO LONGER HERE'}</span>
                  </span>
                  {#if c.parentOnShelf}<span class="lib-ribbon-chev" aria-hidden="true">›</span>{/if}
                </button>
              {/if}

              <div class="lib-art">
                {#if c.cover}
                  <img src={c.cover} alt="" draggable="false" />
                {:else}
                  <span class="lib-art-ph">{initial(c.title)}</span>
                {/if}
                <div class="lib-art-scan"></div>
                <span class="lib-source">DEZAEMON 2 · SATURN</span>
                <span class="lib-tag">{LIB_KIND_TAG[c.kind] || 'GAME'}</span>
              </div>

              <div class="lib-head">
                <span class="lib-title">{c.title}</span>
                <div class="lib-meta">
                  <span>{libMeta(c)}</span>
                  {#if !c.isMod && c.mods > 0}
                    <span class="lib-mods"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6" y1="3" x2="6" y2="15"></line><circle cx="18" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><path d="M18 9a9 9 0 0 1-9 9"></path></svg>{c.mods} {c.mods === 1 ? 'MOD' : 'MODS'}</span>
                  {/if}
                </div>
              </div>

              <!-- VERSION: OG keeps the original rules; MOD lets every part cross over -->
              <div class="lib-version">
                <span class="lib-version-lbl"><span class="lib-orb x" aria-hidden="true">X</span>VERSION</span>
                <div class="lib-segs" role="group" aria-label="Version">
                  <button type="button" class="lib-seg {libVersionOf(c) === 'og' ? 'on' : ''}" aria-pressed={libVersionOf(c) === 'og'} onclick={() => { libSel = i; setLibVersion(c, 'og'); }}>OG</button>
                  <button type="button" class="lib-seg {libVersionOf(c) === 'mod' ? 'on' : ''}" aria-pressed={libVersionOf(c) === 'mod'} onclick={() => { libSel = i; setLibVersion(c, 'mod'); }}>MOD</button>
                </div>
              </div>
              <div class="lib-feats">
                {#each libFeats(c) as f (f.id)}
                  <span class="lib-feat {f.on ? 'on' : ''}"><span class="lib-feat-mark">{f.on ? '●' : '○'}</span>{f.label}</span>
                {/each}
              </div>
              <div class="lib-note">{libVersionNote(c)}</div>

              <div class="lib-actions">
                <button type="button" class="lib-act" onclick={() => playLibraryCard(i)}>
                  <span class="lib-orb a">A</span><span>PLAY {libVersionOf(c) === 'mod' ? 'MOD' : 'OG'}</span>
                </button>
                <button type="button" class="lib-act" title={c.isMod ? 'Open this mod in the editor' : 'Open in the editor — changes save as a new mod'} onclick={() => editLibraryCard(i)}>
                  <span class="lib-orb y">Y</span><span>EDIT</span>
                </button>
              </div>
            </div>
          {/each}
          {#if !library.cards.length}
            <div class="byod">
              <div class="byod-title">NOTHING ON THE SHELF YET</div>
              <div class="byod-sub">Open the level editor and IMPORT a Dezaemon save: it lands here in OG and MOD versions, and anything you change saves beside it as a mod.</div>
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>

  <!-- Settings — entered from the main menu. -->
  <div class="games-screen {screen === 'settings' ? 'shown' : ''}">
    <div class="games-panel">
      <div class="strip-top">
        <span>sys // config</span>
        <span>settings</span>
        <span>{clockStr}</span>
      </div>
      <div class="disc-col">
        <div class="disc"></div>
        <div class="meta">
          <div><span class="k">section</span><b>{SETTINGS_ITEMS[settingsSel]?.label ?? '—'}</b></div>
          <div><span class="k">state</span><b>READY</b></div>
          <div><span class="k">unit</span><b>SHMUPX DASHBOARD</b></div>
        </div>
      </div>
      <div class="games-right">
        <div class="games-header">
          <div class="title-bar">SETTINGS</div>
          <div class="counter">{settingsCounterText}</div>
        </div>
        <div class="games-list">
          {#each SETTINGS_ITEMS as it, i (it.id)}
            <div
              bind:this={settingsRowEls[i]}
              class="game-row {i === settingsSel ? 'sel' : ''}"
              role="button"
              tabindex="-1"
              onmouseenter={() => { if (i !== settingsSel) { settingsSel = i; sfx.nav(); } }}
              onclick={() => activateSettings(i)}
              onkeydown={chipKeyHandler(() => activateSettings(i))}
            >
              <div class="game-icon"><div class="glass"><span class="ph">{it.id === 'avatar' ? avatar : '◧'}</span></div></div>
              <div class="game-bar">
                <span class="name">{it.label}</span>
                <span class="sub">{it.sub}</span>
              </div>
              {#if it.id === 'builder' && builderQr}
                <!-- Scan instead of typing. Sits in the row beside the code so
                     both ways in are read at once; it appears only while the
                     build server is on, and goes when it is switched off. -->
                <div class="pair-qr" title="Scan to pair a phone with this build server">
                  {@html builderQr}
                </div>
              {/if}
              {#if it.id === 'avatar'}
                <!-- Any emoji. A text-entry input, so onKey's typing guard keeps
                     the launcher's shortcuts out of it; stopPropagation keeps a
                     click in the field from cycling the presets, and Enter /
                     Escape leave it instead of activating the row. -->
                <input
                  class="avatar-input"
                  type="text"
                  value={avatar}
                  maxlength="16"
                  aria-label="Avatar — type or paste any emoji"
                  title="Type or paste any emoji"
                  onclick={(e) => e.stopPropagation()}
                  onpointerup={(e) => e.stopPropagation()}
                  onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur(); } }}
                  onchange={(e) => { setAvatar(e.currentTarget.value); e.currentTarget.value = avatar; }}
                />
              {/if}
            </div>
          {/each}
        </div>
      </div>
    </div>
  </div>

  <!-- Emulators — opt-in downloads, reached from Settings. Installing a core
       appends its section to the strip on the catalog screen; until then
       nothing of it is fetched at all. -->
  <div class="games-screen {screen === 'emulators' ? 'shown' : ''}">
    <div class="games-panel">
      <div class="strip-top">
        <span>sys // emulators</span>
        <span>{installedCores.length} / {emuCores.length} installed</span>
        <span>{clockStr}</span>
      </div>
      <div class="disc-col">
        <div class="disc net"></div>
        <div class="meta">
          <div><span class="k">core</span><b>{emuCurrent?.name ?? '—'}</b></div>
          <div><span class="k">size</span><b>{emuCurrent?.size ?? '—'}</b></div>
          <div><span class="k">type</span><b>{emuCurrent?.metaType ?? '—'}</b></div>
          <div><span class="k">state</span><b>{emuStateLabel}</b></div>
        </div>
      </div>
      <div class="games-right">
        <div class="games-header">
          <div class="title-bar">EMULATORS</div>
          <div class="counter">{emuCounterText}</div>
        </div>
        <div class="games-list">
          {#each emuCores as c, i (c.id)}
            <div
              bind:this={emuRowEls[i]}
              class="game-row {i === emuSel ? 'sel' : ''}"
              role="button"
              tabindex="-1"
              onmouseenter={() => { if (i !== emuSel) { emuSel = i; sfx.nav(); } }}
              onclick={() => activateEmulator(i)}
              onkeydown={chipKeyHandler(() => activateEmulator(i))}
            >
              <div class="game-icon">
                <div class="glass">
                  <!-- A core's icon is mirrored with the rest of it, so an
                       uninstalled row has nothing to point at yet and wears its
                       type-mark instead. -->
                  {#if c.icon && emuInstalled.includes(c.id)}
                    <img src={c.icon} alt={c.name} onerror={(e) => onIconError(e, c.name)} />
                  {:else}
                    <span class="ph">{c.mark}</span>
                  {/if}
                </div>
              </div>
              <div class="game-bar">
                <span class="name">{c.name}</span>
                <span class="sub">{c.size} · {c.coreA}</span>
              </div>
              <span class="net-badge {emuBadge(c).cls}">{emuBadge(c).text}</span>
              {#if emuInstalled.includes(c.id)}
                <!-- stopPropagation: the row's own click installs/uninstalls, so
                     without it the ✕ would fire the row handler too. -->
                <button
                  type="button"
                  class="uninstall-btn"
                  title="Uninstall {c.name}"
                  onclick={(e) => { e.stopPropagation(); emuSel = i; sfx.back(); uninstallCore(c.id); }}
                >✕</button>
              {/if}
            </div>
          {/each}
          {#if !emuCores.length}
            <div class="byod">
              <div class="byod-title">CATALOGUE UNAVAILABLE</div>
              <div class="byod-sub">Could not read <code>{EMU_CATALOG}</code>. Check the connection and reopen this screen.</div>
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>

  <!-- Exports — builds queued for a desktop, reached from Settings. Rows are
       the jobs this browser asked for; A collects a finished one (a PS2 disc
       goes into the PlayStation 2 shelf, anything else downloads), ✕ drops it. -->
  <div class="games-screen {screen === 'exports' ? 'shown' : ''}">
    <div class="games-panel">
      <div class="strip-top">
        <span>sys // exports</span>
        <span>{exportJobs.length} listed</span>
        <span>{clockStr}</span>
      </div>
      <div class="disc-col">
        <div class="disc net"></div>
        <div class="meta">
          <div><span class="k">game</span><b>{exportCurrent?.level ?? '—'}</b></div>
          <div><span class="k">target</span><b>{exportCurrent ? exportJobArtifactLabel(exportCurrent).toUpperCase() : '—'}</b></div>
          <div><span class="k">desktop</span><b>{exportCurrent ? (exportCurrent.workerName || formatBuilderCode(exportCurrent.code)) : '—'}</b></div>
          <div><span class="k">state</span><b>{exportCurrent ? exportBadge(exportCurrent).text : '—'}</b></div>
        </div>
      </div>
      <div class="games-right">
        <div class="games-header">
          <div class="title-bar">EXPORTS</div>
          <div class="counter">{exportsCounterText}</div>
        </div>
        <div class="games-list">
          {#each exportJobs as job, i (job.code + '/' + job.id)}
            <div
              bind:this={exportsRowEls[i]}
              class="game-row {i === exportsSel ? 'sel' : ''}"
              role="button"
              tabindex="-1"
              onmouseenter={() => { if (i !== exportsSel) { exportsSel = i; sfx.nav(); } }}
              onclick={() => activateExport(i)}
              onkeydown={chipKeyHandler(() => activateExport(i))}
            >
              <div class="game-icon"><div class="glass"><span class="ph">{exportMark(job)}</span></div></div>
              <div class="game-bar">
                <span class="name">{exportJobTitle(job).toUpperCase()}</span>
                <span class="sub">{exportJobStatusText(job)}</span>
              </div>
              <span class="net-badge {exportBadge(job).cls}">{exportBadge(job).text}</span>
              {#if job.status !== 'building' && !exportBusy[job.id]}
                <button
                  type="button"
                  class="uninstall-btn"
                  title="Dismiss this export"
                  onclick={(e) => { e.stopPropagation(); exportsSel = i; sfx.back(); dismissExport(job); }}
                >✕</button>
              {/if}
            </div>
          {/each}
          {#if !exportJobs.length}
            <div class="byod">
              <div class="byod-title">NOTHING QUEUED</div>
              <div class="byod-sub">Open a game in the editor and press EXPORT. Where this launcher cannot build itself — the hosted site, the installed app on a phone — the export is queued for a desktop running shmupX, paired by the BUILD CODE that desktop shows under Settings → BUILD SERVER, and the finished build turns up here.</div>
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>

  <!-- B is always there: Back on every screen, and on the home screen, which
       has nothing to go back to, the Guide (where Backbone's status is). -->
  <div class="footer left tap" role="button" tabindex="0" onpointerup={tapHandler(actFbtnRight)} onkeydown={chipKeyHandler(actFbtnRight)}>
    <div class="btn-hint b">B</div>
    <span>{screen === 'dashboard' ? 'Guide' : 'Back'}</span>
  </div>
  <div class="footer tap" role="button" tabindex="0" onpointerup={tapHandler(actFbtnBottom)} onkeydown={chipKeyHandler(actFbtnBottom)}>
    <div class="btn-hint">A</div>
    <span>{screen === 'games' ? gamesActionLabel : screen === 'emulators' ? emuActionLabel : screen === 'exports' ? exportsActionLabel : screen === 'eshop' ? eshopActionLabel : screen === 'library' ? libraryActionLabel : 'Select'}</span>
  </div>
</div>

<!-- Only mount the overlay while a game is active. Leaving a navigated,
     full-screen iframe in the DOM (even hidden via opacity:0 + pointer-events:none)
     keeps a touch/scroll-capturing region over the games list on mobile WebKit,
     which kills swipe-scroll after returning to the menu. gameSrc stays set for
     500ms after closeGame() so the fade-out still plays before it unmounts. -->
{#if gameSrc}
  <div class="game-iframe {gameOn ? 'on' : ''}">
    <iframe
      id={gameOn ? 'gameframe' : undefined}
      src={gameSrc}
      title="game"
      allow="autoplay; fullscreen; gamepad; xr-spatial-tracking"
      onload={(e) => { try { const l = e.currentTarget.contentWindow.location; frameUrl = l.pathname + l.search; } catch (_) { frameUrl = null; } injectLauncherMarkerIntoFrame(e); injectOsdKeyForwarder(e); injectEditorCornerGesture(e); injectKeyActivityProbe(e); injectArcadeFill(e); injectFrameHaptics(e); applyTwinStick(); applySplitPads(); applyBackbone(); applyTouchControls(); applyGameTheme(); postVolume(); }}
    ></iframe>
  </div>
{/if}

<!-- The music player sidebar — the deck docked to the right edge, layered
     above a running game (z 101) but below the Guide (z 102/103) so the Guide
     can still open over it. No full-screen scrim: the game stays visible and
     interactive at the left and keeps running IN PARALLEL while the deck plays.
     Mounted while musicSrc is set; the iframe is dropped ~350ms after close
     (closeMusic) so its audio stops once the panel slides out. -->
{#if musicSrc}
  <div class="music-sidebar {musicOpen ? 'on' : ''} {!musicOpen && musicArmed ? 'armed' : ''}" role="dialog" aria-label="Music player">
    <div class="music-hd">
      <span class="music-dot" aria-hidden="true">♪</span>
      <span class="music-title">{MUSIC_TITLE}</span>
      <button type="button" class="music-x" aria-label="Close music" onclick={closeMusic}>✕</button>
    </div>
    <iframe
      id="musicframe"
      src={musicSrc}
      title="music player"
      allow="autoplay; encrypted-media"
    ></iframe>
  </div>
{/if}

{#if gameOn && twinStickAvail && twinStickOn && twinTouchOn && gameFramePatchable && !osdOpen && !touchPadOverlay}
  <div class="twin-touch-zone left" aria-hidden="true"
       onpointerdown={(e) => twinTouchStart(e, 'left')}
       onpointermove={(e) => twinTouchMove(e, 'left')}
       onpointerup={(e) => twinTouchEnd(e, 'left')}
       onpointercancel={(e) => twinTouchEnd(e, 'left')}>
    {#if twinTouch.left.active}
      <span class="twin-touch-base" style={`left:${twinTouch.left.ox}px;top:${twinTouch.left.oy}px`}></span>
      <span class="twin-touch-knob" style={`left:${twinTouch.left.ox + twinTouch.left.x * TWIN_TOUCH_RADIUS}px;top:${twinTouch.left.oy + twinTouch.left.y * TWIN_TOUCH_RADIUS}px`}></span>
    {/if}
  </div>
  <div class="twin-touch-zone right" aria-hidden="true"
       onpointerdown={(e) => twinTouchStart(e, 'right')}
       onpointermove={(e) => twinTouchMove(e, 'right')}
       onpointerup={(e) => twinTouchEnd(e, 'right')}
       onpointercancel={(e) => twinTouchEnd(e, 'right')}>
    {#if twinTouch.right.active}
      <span class="twin-touch-base" style={`left:${twinTouch.right.ox}px;top:${twinTouch.right.oy}px`}></span>
      <span class="twin-touch-knob" style={`left:${twinTouch.right.ox + twinTouch.right.x * TWIN_TOUCH_RADIUS}px;top:${twinTouch.right.oy + twinTouch.right.y * TWIN_TOUCH_RADIUS}px`}></span>
    {/if}
  </div>
{/if}

<!-- Touch Controller: the on-screen pad over the game when there is no pad in
     hand (see touchPadOverlay). Above the game frame, below the Guide's
     corner zones. -->
{#if touchPadOverlay}
  <div class="touch-pad-overlay" use:touchPadOverlayAction={touchPadLayout}></div>
{/if}

<!-- In-game OSD trigger: two-finger bottom-left + top-right tap. Small corner
     hit-zones layered above the game iframe, rendered only while a game is up
     and the OSD is closed. (Gamepad opens it with SELECT + Down; keyboard with
     ` or Esc.) Suppressed while the level editor is the active frame — its
     toolbar/grid has controls in all four corners the zones would swallow;
     the same gestures are detected in-frame instead (injectEditorCornerGesture). -->
{#if gameOn && !osdOpen && !editorFrameActive}
  <div class="osd-corner bl" aria-hidden="true"
       onpointerdown={(e) => cornerDown('bl', e)} onpointerup={() => cornerUp('bl')}
       onpointercancel={() => cornerUp('bl')} onpointerleave={() => cornerUp('bl')}></div>
  <div class="osd-corner tr" aria-hidden="true"
       onpointerdown={(e) => cornerDown('tr', e)} onpointerup={() => cornerUp('tr')}
       onpointercancel={() => cornerUp('tr')} onpointerleave={() => cornerUp('tr')}></div>
{/if}

<!-- Nintendo theme: NES-cabinet bottom bar, ported from
     codemonkey-games-launcher (gray console shell + logo + vent boxes).
     Pure chrome — hidden while a game is running. -->
{#if tweaks.theme === 'nintendo' && !gameOn}
  <div class="nes-bar" aria-hidden="true">
    <div class="nes-bar-top">
      <img class="nes-logo" src="/nes-logo.png" alt="" />
      <div class="nes-box"></div>
    </div>
    <div class="nes-bar-mid"><div class="nes-box"><div class="nes-line"></div></div></div>
    <div class="nes-bar-bottom"><div class="nes-box"><div class="nes-line"></div></div></div>
  </div>
{/if}

{#if padDebugOn}
  <pre class="pad-debug">{padDebugText}</pre>
{/if}

{#if toastMsg}
  <div class="cmg-toast" role="status">{toastMsg}</div>
{/if}

<!-- loading / error yield to a shelf that already has rows: the local ones are
     read from IndexedDB before the database answers, and stay when it does not. -->
<SavPicker open={savPickerOpen} items={savShelf || []} sel={savPickerSel}
     favs={savFavs} onfav={toggleSavFav}
     covers={savCovers} loading={savLibraryLoading && !savShelf?.length} error={savShelf?.length ? '' : savLibraryErr}
     bands={savBands} query={savQuery} findOpen={savFindOpen}
     onquery={(q) => { savQuery = q; }} onfind={savToggleFind} onescape={savFindEscape}
     onband={(b) => savBandJump(b)}
     onscrub={(on) => { savScrubbing = on; }}
     onselect={(i) => savPickerJump(i)} onlaunch={(i) => launchSavGame(i)}
     onclose={closeSavPicker} />

<!-- Shown once, on the launch where this copy turns out to be a Linux AppImage
     running where it sits — see static/steam-nudge.js. -->
<!-- Settings → MEMBER FILES opens this (the Steam build only). -->
<input
  class="member-input"
  type="file"
  accept=".zip,application/zip"
  multiple
  hidden
  bind:this={memberInputEl}
  onchange={importMemberFiles}
/>

<SteamNudge open={steamNudgeOpen} sel={steamNudgeSel} busy={steamBusy}
     headline={steamNudgeVerdict.headline} detail={steamNudgeVerdict.detail}
     restart={steamNudgeVerdict.restart}
     onselect={(i) => (steamNudgeSel = i)}
     onactivate={steamNudgeActivate} ondismiss={dismissSteamNudge} />

<Osd open={osdOpen} items={osdItems} sel={osdSel} theme={tweaks.theme}
     clock={clockStr} title={currentGame?.title || currentGame?.name || ''}
     hint={osdHint}
     onactivate={activateOsd} onsetvalue={setOsdValue}
     onselect={(i) => (osdSel = i)} onclose={closeOsd} />
