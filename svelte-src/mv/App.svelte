<script>
  // MV Creator: a timeline sequencer for music videos (mv.codemonkey.games).
  //
  // A track of audio, a beat grid, and lanes of clips: subtitles, pictures and
  // named events. It plays through every maker's Timeline (the one copy in
  // static/every-maker/timeline.js), so everything the stage shows here also
  // fires as ordinary events any page can listen for:
  //   window.mv.on("beat", ({ bar, beatInBar }) => …)
  //   document.addEventListener("em:drop", (e) => …)
  // and an export is a production `new Timeline(json)` plays as it is.
  //
  // The stage is worked out from the time (pictures and subtitles), so
  // scrubbing is exact; the timeline's one-shot events add the flashes.
  import { onDestroy, onMount, untrack } from "svelte";
  import Party from "./Party.svelte";
  import Kinetic from "./Kinetic.svelte";
  import Arcade from "./Arcade.svelte";
  import Visualizer from "./Visualizer.svelte";
  import Swarm from "./Swarm.svelte";
  import { SWARM_ARTIST, SWARM_TITLE } from "./swarm.js";
  import { DOUGH_ARTIST, DOUGH_TITLE, LIGHTER_ARTIST, LIGHTER_TITLE, THEMES as VIZ_THEMES, encodeWav, standInBeat } from "./viz.js";
  import WordCloud from "./WordCloud.svelte";
  import { Timeline, parseVTT } from "/every-maker/timeline.js";
  import { openInbox } from "./inbox.js";
  import { ON_MY_MIND_ID, ON_MY_MIND_JSON, BARAKA_ID, DOUGH_ID, LIGHTER_ID, SWARM_ID, whichDemo } from "./demos.js";
  import { wordCount, wordsToProject } from "./words.js";
  import { isScreenshot, kindOf, ocr, ocrDone, pdfText } from "./extract.js";
  import { listAssets, spriteURL } from "../every-maker/library.js";
  import {
    barBeat, barLen, beatLen, clipSrc, eventName, frameAt, fmtTime, fromJSON, imagesAt, KIND_GLYPH, KIND_LABEL,
    KINDS, newClip, newLane, newProject, normalize, normalizeAudio, RESERVED, round, SNAPS, snapStep, snapTime, toProduction, uid,
  } from "./project.js";
  import {
    currentProjectId, deleteMedia, deleteProject, getMedia, listProjects, loadProject, mediaDataURL,
    mediaURL, putMedia, saveProject,
  } from "./store.js";
  import {
    analyse, chunksToClips, newTrigger, parseLRC, partyAt, PICTURE_PRESETS, tempoAt, TRIGGER_KINDS, TRIGGER_LABEL, triggerEvents,
    triggerImagesAt, triggerPicture, pictureEvent, ruleHold,
  } from "./triggers.js";
  import { HIT_LABEL, HIT_TYPES, hitsToClips, stageCues } from "./hits.js";
  import { LiveEar, captureDeviceAudio, captureInput, listDevices, liveSupport, setOutput, stopStream } from "./live.js";
  import { cleanCode, hostRoom, joinRoom, stateTime } from "./remote.js";
  import { VIDEO_SIZES, defaultVideoSize, exportStageVideo, videoFileExt } from "./export-video.js";

  // Automatic subtitles: Whisper in a worker. BETTER hears sung words more
  // often; FAST downloads about half as much.
  const MODELS = [
    { id: "onnx-community/whisper-base.en", label: "BETTER (~80 MB)" },
    { id: "onnx-community/whisper-tiny.en", label: "FAST (~40 MB)" },
  ];

  const THEMES = ["xbox", "xbox360", "nintendo"];
  const THEME_NAME = { xbox: "XBOX", xbox360: "360", nintendo: "NINTENDO" };
  const ASPECTS = ["16:9", "9:16", "1:1", "256:480"];

  // ------------------------------------------------------------------ state
  let project = $state(newProject());
  let t = $state(0);
  let playing = $state(false);
  let pps = $state(80); // pixels per second
  let sel = $state(null); // { lane, clip } ids
  let dragging = $state(false);
  let audioDuration = $state(0);
  let peaks = $state(null);
  let audioState = $state(""); // "", "loading", error text
  let resolved = $state({}); // image src -> URL
  let toasts = $state([]);
  let log = $state([]);
  // The Track 12 demo (?demo=midas): plays Midas with the subtitles Whisper
  // heard, the two trigger rules, and a live count of every callback.
  const TRACK12 = "https://easierbycode.com/audio-party-vue/track-12.mp3";
  const DEMO_ID = "demo-midas";
  // The C2 demo (?demo=c2): Team Sleep's C2 on the ARCADE stage, read in
  // place from Daniel's site.
  const C2_TRACK = "https://easierbycode.com/C2.mp3";
  const C2_ID = "demo-c2";
  // The 2002 word cloud demo (?demo=2002): 2002's top 10 songs and games as a
  // WORD CLOUD, to Midas.
  const CLOUD_DEMO_ID = "demo-2002";
  const CLOUD_LIST = "/mv/demos/2002-top10.txt";
  const MIDAS = "https://easierbycode.com/midas.mp3";
  const SWARM_TRACK = "https://easierbycode.com/6.mp3";
  // The On My Mind demo (?demo=on my mind): Edwin Robinson II's SpriteX
  // project, opened from /mv/on-my-mind.json.
  // ?render=1: a recorder steps the time itself and films the stage (how midas.mp4 was made).
  const rendering = new URLSearchParams(location.search).has("render");
  // While rendering nothing plays, so the party's 16 bars come from the
  // track's loudness curve at the stage's time instead of a live analyser.
  const renderAnalyser = {
    frequencyBinCount: 16,
    getByteFrequencyData(d) {
      const lv = analysis?.level;
      const i = Math.floor(t * (analysis?.rate || 100));
      for (let b = 0; b < d.length; b++) {
        const v = lv ? lv[Math.max(0, Math.min(lv.length - 1, i - b))] || 0 : 0;
        d[b] = Math.round(255 * Math.min(1, v * (1.15 - b / 28)));
      }
    },
  };
  const CALL_TYPES = ["beat", "bar", "subtitle", "word", "fast", "party"];
  let demo = $state(false);
  let demoGate = $state(false); // the browser wants a tap before it plays sound
  // Pyramid swarm only: picture and clock are running without sound, and the next tap unmutes.
  let swarmMuted = $state(false);
  // Pyramid swarm only: even muted play was blocked, so the next tap starts it.
  let swarmTap = $state(false);
  // True while the swarm clock is running with the audio element detached.
  let swarmSilent = false;
  let calls = $state({});
  let lastCall = $state(null);
  let flash = $state(0);
  let metronome = $state(false);
  let saveState = $state("");
  let exportBusy = $state(false);
  let videoSize = $state(VIDEO_SIZES[0].id);
  let videoExport = $state(null); // { progress, label } while an MP4 is rendering
  let videoAbort = null;
  let menu = $state(""); // "", "open", "listen", "library"
  let saved = $state([]);
  let library = $state({ state: "idle", assets: [], filter: "" });
  let markName = $state("hit");
  let theme = $state("xbox");
  let notice = $state("");
  let addKind = $state("event");
  let analysis = $state.raw(null); // what the track sounds like (triggers.js analyse)
  let auto = $state({ state: "", stage: "", loaded: 0, total: 0, started: 0, model: MODELS[0].id });
  let autoNow = $state(0);

  /** @type {Timeline} */
  let tl;
  /** @type {HTMLElement} */
  let scroller;
  /** @type {HTMLElement} */
  let stageEl;
  const audio = globalThis.Audio ? new Audio() : null;
  let audioListening = false;
  let undoStack = [];
  let redoStack = [];
  let lastSnap = "";
  let saveTimer = 0;
  let noticeTimer = 0;
  let taps = [];
  let actx = null;
  const offs = [];
  let trackBuf = null; // the decoded track, for listening (not reactive: big)
  let worker = null;
  let autoTick = 0;
  // The track's sound, read 16 bars wide for the AUDIO PARTY visualizer.
  // Made once, on a tap (play), because a browser only lets sound through
  // an AudioContext after one.
  let analyser = $state.raw(null);

  // ------------------------------------------------------------ live + remote
  // LIVE: play from what the device hears (live.js). The playhead then runs
  // on the AudioContext's clock from the moment you go live, and the data on
  // the lanes (subtitles, events, word triggers) plays against it.
  const support = liveSupport();
  let live = $state.raw(null); // { stream, kind: "device"|"input", label, deviceId }
  let liveParty = $state.raw(null); // the live stream's 16-bar analyser
  let liveLevel = $state(0);
  let liveBpm = $state(0);
  let liveEnd = $state(0); // the live timeline grows ahead of the playhead
  let liveEvents = $state.raw([]); // live trigger fires, for the stage
  let liveFollow = $state(true); // the beat grid follows the live tempo
  let liveHits = $state(true); // kick / snare / hat events from live sound
  let liveHitCount = $state({ kick: 0, snare: 0, hat: 0 });
  let devices = $state({ inputs: [], outputs: [] });
  let inputId = $state("");
  let outputId = $state("");
  let urlDraft = $state("");
  let dataDraft = $state("");
  // Captions from a YouTube or Shorts link, read by the site's server
  // (/api/youtube-captions), since a page can't read them from YouTube.
  let ytDraft = $state("");
  let yt = $state({ busy: false, note: "", warn: false });
  let ear = null;
  let liveFrame = 0;
  const liveRules = new Map(); // rule id -> { last, over }
  // A track played straight from an address that won't let pages read it:
  // a second element, never routed through the AudioContext (that would
  // silence it).
  const plainAudio = globalThis.Audio ? new Audio() : null;
  let plainListening = false;
  let plain = $state(false);
  // REMOTE: host a room (remote.js) or, with ?remote=CODE, join one.
  const remoteCode = cleanCode(new URLSearchParams(location.search).get("remote") || new URLSearchParams(location.search).get("join") || "");
  const guestMode = !!remoteCode;
  let room = $state.raw(null); // hosting: { code, link, sendState, sendProject, close }
  let roomGuests = $state(0);
  let roomBusy = $state(false);
  let guest = $state.raw(null); // joined: { clock, send, close }
  let guestState = $state.raw(null);
  let guestStatus = $state("");
  let guestSound = $state(false);
  let guestFire = "";
  let stateTimer = 0;
  let stateBeat = 0;

  // ---------------------------------------------------------------- derived
  const duration = $derived(Math.max(1,
    guestMode && guestState?.duration > 0 ? guestState.duration
    : live ? Math.max(project.duration || 30, liveEnd)
    : audioDuration > 0 ? audioDuration : project.duration || 30));
  const resolveSrc = (s) => {
    const src = clipSrc(s);
    if (!src) return "";
    return resolved[src] ?? (src.startsWith("idb:") || src.startsWith("sprite:") ? "" : src);
  };
  // Trigger rules worked out into events (and pictures) on every change.
  // Live, the BPM and LOUD rules fire as the sound comes in (liveEvents);
  // word rules still place themselves from the subtitles.
  const autoEvents = $derived(triggerEvents(live || guestMode ? { ...project, triggers: project.triggers.filter((r) => r.kind === "word") } : project, analysis, duration));
  const stageEvents = $derived(liveEvents.length ? [...autoEvents, ...liveEvents] : autoEvents);
  // What the ARCADE fighters play: every KICK / SNARE / FLASH (and the rest
  // of hits.js MOVES) on an EVENTS lane or fired by a trigger.
  const arcadeCues = $derived(project.arcade?.on ? stageCues(project, autoEvents) : null);
  const production = $derived(toProduction(project, { duration, resolve: resolveSrc, extra: autoEvents }));
  const beatPx = $derived(beatLen(project) * pps);
  const barPx = $derived(barLen(project) * pps);
  const contentW = $derived(Math.ceil(duration * pps) + 48);
  const bars = $derived.by(() => {
    const n = Math.ceil((duration - (project.offset || 0)) / barLen(project)) + 1;
    const every = barPx >= 34 ? 1 : barPx >= 17 ? 2 : barPx >= 9 ? 4 : 8;
    const out = [];
    for (let i = 0; i < Math.min(n, 2000); i++) {
      const at = (project.offset || 0) + i * barLen(project);
      if (at > duration) break;
      out.push({ i, x: at * pps, label: i % every === 0 ? String(i + 1) : "" });
    }
    return out;
  });
  const selLane = $derived(sel ? project.lanes.find((l) => l.id === sel.lane) : null);
  const selClip = $derived(selLane ? selLane.clips.find((c) => c.id === sel.clip) : null);
  // Trigger pictures go under the lanes' pictures: the finish background is a background.
  const onStage = $derived([...triggerImagesAt(stageEvents, t), ...imagesAt(project, t)]);
  const lanePictures = $derived(project.lanes.flatMap((l) => (l.kind === "image" ? l.clips.filter((c) => clipSrc(c.src)) : [])));
  const autoFires = $derived(autoEvents.filter((e) => e.type !== "image" && !e.show));
  const autoSpans = $derived(autoEvents.filter((e) => e.type === "image" || e.show));
  const bpmNow = $derived(tempoAt(analysis, t));
  // A BPM OVER rule is past its threshold right now: the visualizer runs hot.
  const tempoHot = $derived(project.triggers.some((r) => r.on && r.kind === "bpm" && (live ? liveBpm : bpmNow) > (Number(r.over) || 0)));
  // How loud it is right now (0..1): live sound, or the loaded track's curve.
  const levelNow = $derived.by(() => {
    if (live) return liveLevel;
    const lv = analysis?.level;
    if (!lv?.length) return 0;
    return lv[Math.max(0, Math.min(lv.length - 1, Math.floor(t * (analysis.rate || 100))))] || 0;
  });
  // A remote's fire buttons: the project's LOUD / BPM rules, the drum
  // names the stage knows, and the event names on its lanes.
  const guestFires = $derived.by(() => {
    if (!guestMode) return [];
    const out = project.triggers.filter((r) => r.on && r.kind !== "word").map((r) => ({ id: r.id, label: String(triggerPicture(r)?.name || r.type || TRIGGER_LABEL[r.kind]).toUpperCase() }));
    const names = new Set(["flash", "kick", "snare"]);
    for (const l of project.lanes) if (l.kind === "event") for (const c of l.clips) if (names.size < 9) names.add(eventName(c.type));
    for (const n of names) out.push({ id: n, label: n.toUpperCase() });
    return out;
  });
  // INSTA subtitles: the line's words light up as they're sung (spread over
  // the line by length, since a subtitle only knows when the line starts and
  // ends), and the line pumps with the beat and the loudness.
  const instaWords = $derived.by(() => {
    if (project.subStyle !== "insta" || !subtitle) return null;
    const words = String(subtitle.text || "").split(/\s+/).filter(Boolean);
    const total = words.reduce((n, w) => n + w.length + 1, 0) || 1;
    const p = (t - subtitle.start) / Math.max(0.01, subtitle.end - subtitle.start);
    let acc = 0;
    return words.map((w, i) => {
      const a = acc / total;
      acc += w.length + 1;
      const b = acc / total;
      return { i, w, sung: p >= a, now: p >= a && p < b };
    });
  });
  const partyWanted = $derived(project.party || project.triggers.some((r) => r.on && r.picture === "party"));
  const demoOn = $derived(demo && (project.id === DEMO_ID || project.id === CLOUD_DEMO_ID));
  const partyOn = $derived(project.party || partyAt(stageEvents, t));
  const tempoRange = $derived.by(() => {
    const bpms = (analysis?.tempo ?? []).map((p) => p.bpm).filter(Boolean);
    return bpms.length ? [Math.min(...bpms), Math.max(...bpms)] : null;
  });
  const subtitle = $derived.by(() => {
    const live = production.cues.filter((c) => c.start <= t && t < c.end);
    return live[live.length - 1] ?? null;
  });
  const beatNow = $derived((t - (project.offset || 0)) / beatLen(project));
  const beatPhase = $derived(beatNow >= 0 ? beatNow - Math.floor(beatNow) : 0);
  const stageRatio = $derived(project.aspect.replace(":", " / "));
  const aspectNum = $derived.by(() => {
    const [w, h] = project.aspect.split(":").map(Number);
    return w > 0 && h > 0 ? w / h : 16 / 9;
  });
  const wavePath = $derived.by(() => {
    if (!peaks) return "";
    let d = "M0 50";
    for (let i = 0; i < peaks.length; i++) d += `L${i} ${50 - peaks[i] * 48}`;
    for (let i = peaks.length - 1; i >= 0; i--) d += `L${i} ${50 + peaks[i] * 48}`;
    return d + "Z";
  });

  // --------------------------------------------------------------- lifecycle
  onMount(() => {
    try {
      theme = THEMES.includes(localStorage.getItem("cmg-theme")) ? localStorage.getItem("cmg-theme") : "xbox";
    } catch { /* private mode */ }
    applyTheme(theme);

    tl = new Timeline(untrack(() => production), { root: stageEl });
    offs.push(
      tl.on("time", (d) => (t = d.time)),
      tl.on("play", () => ((playing = true), roomState())),
      tl.on("pause", () => ((playing = false), roomState())),
      tl.on("end", () => ((playing = false), roomState())),
      tl.on("seek", () => roomState()),
      tl.on("beat", (d) => {
        if (metronome && tl.playing) click(d.beatInBar === 0);
      }),
      tl.on("event", (e) => {
        pushLog(e.type, e.type === "image" ? e.name || "picture" : summary(e), e.time);
        if (e.type !== "image") {
          const id = uid("t");
          toasts = [...toasts.slice(-3), { id, type: e.type }];
          flash++;
          setTimeout(() => (toasts = toasts.filter((x) => x.id !== id)), 900);
        }
      }),
      tl.on("subtitle", (d) => d.text && pushLog("subtitle", (d.who ? d.who + ": " : "") + d.text, d.time)),
      ...["beat", "bar", "subtitle", "event"].map((name) =>
        tl.on(name, (d) => {
          if (!demoOn) return;
          const type = name === "event" ? d.type : name;
          if (name === "subtitle" && !d.text) return;
          calls[type] = (calls[type] || 0) + 1;
          lastCall = { type, text: callText(type, d) };
        }),
      ),
    );

    globalThis.mv = {
      timeline: tl,
      Timeline,
      /** Listen to the timeline: mv.on("beat", (detail) => …). Returns an unsubscribe. */
      on: (type, fn) => tl.on(type, fn),
      /** Fire a live event now, as if it were on the timeline. */
      emit: (type, detail) => tl.emit(type, detail),
      get production() {
        return toProduction(project, { duration, resolve: resolveSrc, extra: autoEvents });
      },
      get project() {
        return $state.snapshot(project);
      },
    };

    const params = new URLSearchParams(location.search);
    const id = currentProjectId();
    const stored = id ? loadProject(id) : null;
    const demoName = whichDemo(params.get("demo"), { present: params.has("demo") });
    let opening;
    if (guestMode) opening = joinAsGuest(remoteCode);
    else if (demoName === "midas") opening = openMidasDemo();
    else if (demoName === "c2") opening = openC2Demo();
    else if (demoName === "2002") opening = openCloudDemo();
    else if (demoName === "on-my-mind") opening = openOnMyMindDemo();
    else if (demoName === "baraka") opening = openBarakaDemo();
    else if (demoName === "dough") opening = openDoughDemo();
    else if (demoName === "lighter") opening = openLighterDemo();
    else if (demoName === "swarm") opening = openSwarmDemo();
    else if (params.has("demo")) opening = openDemo();
    else if (stored) opening = setProject(normalize(stored), { fresh: true });
    else opening = setProject(newProject(), { fresh: true });
    // ?shared=N: pictures shared to "To shmupX" (codemonkey.games/share) are
    // waiting in the share inbox. They go on once the project is open.
    if (params.has("shared")) {
      Promise.race([opening, new Promise((r) => setTimeout(r, 3000))]).catch(() => {}).then(takeShared);
    }
    // ?track=ADDRESS plays a track from anywhere; ?data=ADDRESS (as many as
    // you like) adds subtitles (.srt .vtt .lrc), timings or triggers (.json).
    if (!guestMode && (params.has("track") || params.has("data"))) {
      Promise.resolve(opening).catch(() => {}).then(async () => {
        if (params.get("track")) await loadAudioURL(params.get("track"));
        for (const d of params.getAll("data")) await loadDataURL(d);
      });
    }

    // The autosave waits half a second; leaving the page doesn't.
    const flush = () => saveTimer && saveNow();
    const hidden = () => document.visibilityState === "hidden" && flush();
    addEventListener("keydown", onKey);
    addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  });

  onDestroy(() => {
    stopLive({ reload: false });
    room?.close();
    guest?.close();
    worker?.terminate();
    clearInterval(autoTick);
    offs.forEach((off) => off?.());
    disarmSwarmGesture();
    tl?.pause();
    clearTimeout(saveTimer);
  });

  // Every edit replays into the timeline, keeping the time and play state.
  // While a clip is being dragged the timeline keeps the old version.
  $effect(() => {
    const prod = production;
    if (dragging || !tl) return;
    untrack(() => {
      const was = tl.playing;
      const at = tl.time;
      tl.load(prod);
      tl.seek(Math.min(at, prod.duration));
      if (was) tl.play();
    });
  });

  // Turn stored picture references (idb:, sprite:) into URLs as they appear.
  $effect(() => {
    for (const lane of project.lanes) {
      if (lane.kind !== "image") continue;
      for (const c of lane.clips) {
        const src = clipSrc(c.src);
        if (!src || src in untrack(() => resolved)) continue;
        if (!src.startsWith("idb:") && !src.startsWith("sprite:")) continue;
        resolved = { ...untrack(() => resolved), [src]: "" };
        const url = src.startsWith("sprite:") ? spriteURL(src.slice(7)) : mediaURL(src);
        url.then((u) => (resolved = { ...resolved, [src]: clipSrc(u) })).catch(() => {
          resolved = { ...resolved, [src]: "" };
        });
      }
    }
  });

  // Keep the playhead in view while playing.
  $effect(() => {
    if (!playing || !scroller || dragging) return;
    const x = t * pps;
    const view = scroller.clientWidth - headerW();
    if (x < scroller.scrollLeft || x > scroller.scrollLeft + view - 24) {
      scroller.scrollLeft = Math.max(0, x - view * 0.2);
    }
  });

  // --------------------------------------------------------------- project
  function setProject(p, { fresh = false } = {}) {
    tl?.pause();
    project = p;
    sel = null;
    lastSnap = JSON.stringify(p);
    if (fresh) {
      undoStack = [];
      redoStack = [];
    }
    tl?.seek(0);
    t = 0;
    if (guestMode) return;
    const loading = loadStoredAudio();
    saveNow();
    return loading;
  }

  /** Record an edit: undo history and an autosave. */
  function commit() {
    const now = JSON.stringify(project);
    if (now === lastSnap) return;
    undoStack.push(lastSnap);
    if (undoStack.length > 80) undoStack.shift();
    redoStack = [];
    lastSnap = now;
    saveState = "…";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 500);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    if (guestMode) return; // a remote screen shows the host's project, it doesn't keep it
    const err = saveProject($state.snapshot(project));
    saveState = err ? "NOT SAVED" : "SAVED";
    if (err) say(err + ". Export a JSON copy to keep this.");
  }

  function undo() {
    if (!undoStack.length) return;
    redoStack.push(lastSnap);
    lastSnap = undoStack.pop();
    project = JSON.parse(lastSnap);
    if (!selClip) sel = null;
    saveNow();
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(lastSnap);
    lastSnap = redoStack.pop();
    project = JSON.parse(lastSnap);
    if (!selClip) sel = null;
    saveNow();
  }

  function newProjectClick() {
    saveNow();
    setProject(newProject(), { fresh: true });
    resetAudio();
    menu = "";
    say("New project. Load a track, then tap + on a lane.");
  }

  function openMenu() {
    saved = listProjects();
    menu = menu === "open" ? "" : "open";
  }

  function openSaved(id) {
    const p = loadProject(id);
    if (!p) return say("That project isn't in this browser any more.");
    saveNow();
    resetAudio();
    setProject(normalize(p), { fresh: true });
    menu = "";
  }

  function removeSaved(id) {
    if (!confirm("Delete this project from this browser?")) return;
    deleteProject(id);
    deleteMedia("audio:" + id).catch(() => {});
    saved = listProjects();
    if (id === project.id) newProjectClick();
  }

  async function openDemo() {
    try {
      const res = await fetch("/every-maker/productions/s0.json");
      if (!res.ok) throw new Error(`demo answered ${res.status}`);
      const p = fromJSON(await res.json());
      p.title = "EVERY MAKER · S0 (DEMO)";
      for (const lane of p.lanes) {
        if (lane.kind === "image") {
          lane.clips.push({ id: uid(), start: 4, len: 30, src: "/every-maker/art/pink-bear.png", name: "PINK BEAR", x: 0.5, y: 0.55, scale: 0.3, frames: 4, fps: 7.7 });
        }
      }
      resetAudio();
      setProject(p, { fresh: true });
      menu = "";
      say("Demo loaded: every maker S0's subtitles and events.");
    } catch (err) {
      say(String(err?.message ?? err));
    }
  }

  async function openMidasDemo() {
    demo = true;
    demoGate = false;
    calls = {};
    lastCall = null;
    try {
      const res = await fetch("/mv/demos/track-12.vtt");
      if (!res.ok) throw new Error(`demo subtitles answered ${res.status}`);
      const p = newProject("MIDAS · TRACK 12 (DEMO)");
      p.id = DEMO_ID;
      const subs = p.lanes.find((l) => l.kind === "subtitle");
      subs.name = "AUTO SUBS";
      subs.clips = parseVTT(await res.text()).map((c) => ({ id: uid(), start: round(c.start), len: round(c.end - c.start), text: c.text, who: c.who || "" }));
      const word = newTrigger("word");
      word.word = "legend";
      word.picture = "super-finish";
      word.hold = 3;
      const fast = newTrigger("bpm");
      fast.over = 125;
      fast.picture = "party";
      p.triggers = [word, fast];
      // Every word with a spriteX sprite, on a phone-shaped stage.
      p.kinetic = true;
      p.aspect = "9:16";
      p.audio = { name: "track-12.mp3", duration: 0, url: TRACK12 };
      resetAudio();
      menu = matchMedia("(min-width: 900px)").matches ? "listen" : "";
      await setProject(p, { fresh: true });
      if (!audio?.src || audioState) throw new Error("Track 12 didn't load. Check the connection and reload.");
      // ?render=1: a recorder drives the time itself (scripts/render-mv.mjs), so don't start playing.
      if (rendering) return;
      await demoAutoplay();
    } catch (err) {
      say(String(err?.message ?? err));
    }
  }

  async function openC2Demo() {
    demo = true;
    demoGate = false;
    calls = {};
    lastCall = null;
    try {
      const p = newProject("TEAM SLEEP · C2 (DEMO)");
      p.id = C2_ID;
      p.arcade = { on: true, title: "C2", artist: "TEAM SLEEP", subtitle: "A SEASON IN BETWEEN" };
      // A small screen gets the Short's shape.
      p.aspect = matchMedia("(max-aspect-ratio: 3/4)").matches ? "9:16" : "16:9";
      p.audio = { name: "C2.mp3", duration: 0, url: C2_TRACK };
      resetAudio();
      menu = "";
      await setProject(p, { fresh: true });
      if (!audio?.src || audioState) throw new Error("C2 didn't load. Check the connection and reload.");
      if (rendering) return;
      await demoAutoplay();
    } catch (err) {
      say(String(err?.message ?? err));
    }
  }

  async function openOnMyMindDemo() {
    demo = true;
    demoGate = false;
    calls = {};
    lastCall = null;
    try {
      const res = await fetch(ON_MY_MIND_JSON);
      if (!res.ok) throw new Error(`demo answered ${res.status}`);
      const p = fromJSON(await res.json());
      p.id = ON_MY_MIND_ID;
      resetAudio();
      menu = "";
      await setProject(p, { fresh: true });
      say("Demo loaded: On My Mind.");
    } catch (err) {
      say(String(err?.message ?? err));
    }
  }


  async function openBarakaDemo() {
    demo = true;
    demoGate = false;
    calls = {};
    lastCall = null;
    try {
      const p = newProject("BARAKA · MK2 4.1 BLOOD (DEMO)");
      p.id = BARAKA_ID;
      // Only blood sprites and sound effects from MK2 4.1.
      // Images and hits restricted to blood assets; other sprites excluded.
      p.kinetic = true;
      p.aspect = "9:16";
      // Placeholder track; replace with MK2 4.1 blood SFX if available.
      p.audio = { name: "baraka.mp3", duration: 0, url: "" };
      // Blood-only image lane using available blood-like assets.
      const imgLane = p.lanes.find((l) => l.kind === "image") || newLane("image");
      if (!p.lanes.includes(imgLane)) p.lanes.push(imgLane);
      imgLane.clips = [{
        id: uid(),
        start: 0,
        len: 30,
        src: "sprite:contra-eye-blood", // only blood sprites
        name: "BLOOD",
        x: 0.5,
        y: 0.5,
        scale: 0.4,
        frames: 1,
        fps: 8
      }];
      resetAudio();
      menu = "";
      await setProject(p, { fresh: true });
      say("Baraka demo: blood sprites and MK2 4.1 sound effects only.");
    } catch (err) {
      say(String(err?.message ?? err));
    }
  }

  // The I Love the Dough demo (?demo=dough): the SPRITEX VISUALIZER with the
  // dough theme. The song isn't hosted anywhere, so it opens on a stand-in
  // 94 BPM grid as long as the track; ♪ LOAD TRACK with your own copy and the
  // visualizer follows the song's own kicks, snares, hats and loudness.
  async function openDoughDemo() {
    demo = true;
    demoGate = false;
    calls = {};
    lastCall = null;
    try {
      const p = newProject("I LOVE THE DOUGH · SPRITEX VISUALIZER (DEMO)");
      p.id = DOUGH_ID;
      p.viz = { on: true, theme: "dough", title: DOUGH_TITLE, artist: DOUGH_ARTIST };
      p.aspect = matchMedia("(max-aspect-ratio: 3/4)").matches ? "9:16" : "16:9";
      p.bpm = 94;
      p.duration = 312; // 5:12
      // The stand-in beat plays as the track (made here, never stored), so
      // play is never silent; loading the song replaces it.
      p.audio = { name: "STAND-IN BEAT · 94 BPM", duration: 312, standIn: true, bpm: 94 };
      resetAudio(false);
      menu = "";
      await setProject(p, { fresh: true });
      say("Playing a 94 BPM stand-in beat. Tap ♪ LOAD YOUR SONG to play your own copy of I Love the Dough, and the visualizer follows its drums.");
    } catch (err) {
      say(String(err?.message ?? err));
    }
  }

  // The Lighter Boss demo (?demo=lighter): the SPRITEX VISUALIZER with the
  // paintings theme (three canvas paintings and an original lighter boss that
  // throws fireballs on the snares). Opens on a 120 BPM stand-in beat; load a
  // track and it follows that track's drums instead.
  async function openLighterDemo() {
    demo = true;
    demoGate = false;
    calls = {};
    lastCall = null;
    try {
      const p = newProject("LIGHTER BOSS · SPRITEX VISUALIZER (DEMO)");
      p.id = LIGHTER_ID;
      p.viz = { on: true, theme: "paintings", title: LIGHTER_TITLE, artist: LIGHTER_ARTIST };
      p.aspect = matchMedia("(max-aspect-ratio: 3/4)").matches ? "9:16" : "16:9";
      p.bpm = 120;
      p.duration = 60;
      p.audio = { name: "STAND-IN BEAT · 120 BPM", duration: 60, standIn: true, bpm: 120 };
      resetAudio(false);
      menu = "";
      await setProject(p, { fresh: true });
      say("Playing a 120 BPM stand-in beat. Tap ♪ LOAD YOUR SONG to play your own track, and the lighter boss fights to its drums.");
    } catch (err) {
      say(String(err?.message ?? err));
    }
  }

  // The pyramid hero's swarm (?demo=pyramid): PYRAMID SWARM with 6.mp3.
  async function openSwarmDemo() {
    demo = true;
    demoGate = false;
    calls = {};
    lastCall = null;
    try {
      const p = newProject("PYRAMID SWARM · 6 (DEMO)");
      p.id = SWARM_ID;
      p.swarm = { on: true, title: SWARM_TITLE, artist: SWARM_ARTIST };
      // A small screen gets the Short's shape.
      p.aspect = matchMedia("(max-aspect-ratio: 3/4)").matches ? "9:16" : "16:9";
      p.audio = { name: "6.mp3", duration: 0, url: SWARM_TRACK };
      resetAudio();
      menu = "";
      await setProject(p, { fresh: true });
      const media = swarmMedia();
      if (!media?.src || audioState) throw new Error("6.mp3 didn't load. Check the connection and reload.");
      if (rendering) return;
      // Two frames so the swarm canvas is on the stage after the track lands.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await swarmAutoplay();
    } catch (err) {
      say(String(err?.message ?? err));
    }
  }

  async function openCloudDemo() {
    demo = true;
    demoGate = false;
    calls = {};
    lastCall = null;
    try {
      const res = await fetch(CLOUD_LIST);
      if (!res.ok) throw new Error(`demo list answered ${res.status}`);
      const p = newProject("2002 / TOP 10 WORD CLOUD (DEMO)");
      p.id = CLOUD_DEMO_ID;
      p.cloud = { on: true, text: await res.text() };
      p.aspect = "16:9";
      p.audio = { name: "midas.mp3", duration: 0, url: MIDAS };
      resetAudio();
      menu = matchMedia("(min-width: 900px)").matches ? "listen" : "";
      await setProject(p, { fresh: true });
      if (!audio?.src || audioState) throw new Error("Midas didn't load. Check the connection and reload.");
      if (rendering) return;
      await demoAutoplay();
    } catch (err) {
      say(String(err?.message ?? err));
    }
  }

  /** WORD CLOUD on or off; turning it on with no list starts from the 2002 one. */
  async function setCloud(on) {
    if (on && !project.cloud?.text) {
      const text = await fetch(CLOUD_LIST).then((r) => (r.ok ? r.text() : ""), () => "");
      project.cloud = { on: true, text: text || "= TOP\n# LIST\nFIRST | SOMEONE\nSECOND" };
    } else project.cloud = { text: "", ...project.cloud, on };
    commit();
  }

  /** Play straight away where the browser allows sound, else ask for one tap. */
  async function demoAutoplay() {
    const ctx = audioCtx();
    await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 400))]).catch(() => {});
    if (ctx.state !== "running") return (demoGate = true);
    ensureAnalyser();
    tl.seek(0);
    const ok = await audio.play().then(() => true, () => false);
    if (!ok) return (demoGate = true);
    tl.play();
  }

  function demoTap() {
    demoGate = false;
    tl.seek(0);
    toggle();
  }

  /**
   * Pyramid swarm: start as soon as the track is in, with sound when the
   * browser allows it. Sound autoplay needs a gesture, but muted media
   * autoplay does not, so a blocked page still runs the clock and the
   * swarm; the first tap, click or key then turns the sound on. Other
   * demos keep demoAutoplay and its tap-to-play gate.
   */
  function swarmMedia() {
    return plain && plainAudio?.src ? plainAudio : audio;
  }

  async function swarmAutoplay() {
    const media = swarmMedia();
    if (!media) return;
    swarmMuted = false;
    swarmTap = false;
    swarmSilent = false;
    media.muted = false;
    tl.seek(0);
    const heard = await media.play().then(() => true, () => false);
    if (heard) {
      tl.play();
      audioCtx();
      return;
    }
    media.muted = true;
    const silent = await media.play().then(() => true, () => false);
    if (silent) {
      swarmMuted = true;
      tl.play();
      armSwarmGesture();
      return;
    }
    // Headless Chrome and some embeds block even muted media. Run the
    // timeline on the wall clock so the swarm and the timestamp still move.
    media.muted = false;
    media.pause();
    swarmSilent = true;
    swarmMuted = true;
    tl._media = null;
    tl.seek(0);
    tl.play();
    armSwarmGesture();
  }

  function armSwarmGesture() {
    disarmSwarmGesture();
    addEventListener("pointerdown", swarmGesture, true);
    addEventListener("keydown", swarmGesture, true);
  }

  function disarmSwarmGesture() {
    removeEventListener("pointerdown", swarmGesture, true);
    removeEventListener("keydown", swarmGesture, true);
  }

  function swarmGesture(e) {
    if (e.type === "keydown") {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Space is handled in onKey so it does not unmute and then pause.
      if (e.code === "Space") return;
      if (swarmMuted || swarmTap) swarmUnmute();
      return;
    }
    if (swarmMuted) return swarmUnmute();
    if (!swarmTap) return disarmSwarmGesture();
    swarmUnmute();
    // The play button would otherwise start, then toggle back to pause.
    if (e.target?.closest?.("button.play")) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  async function swarmUnmute() {
    disarmSwarmGesture();
    const start = swarmTap;
    const silent = swarmSilent;
    swarmMuted = false;
    swarmTap = false;
    swarmSilent = false;
    const media = swarmMedia();
    if (media) media.muted = false;
    audioCtx();
    if ((start || silent) && media) {
      const at = silent ? tl.time : 0;
      if (!silent) tl.seek(0);
      media.currentTime = at;
      const ok = await media.play().then(() => true, () => false);
      if (ok) {
        tl._media = media;
        if (!tl.playing) tl.play();
        else tl.seek(at);
      } else if (silent) {
        swarmSilent = true;
        swarmMuted = true;
        armSwarmGesture();
      }
    }
  }

  function callText(type, d) {
    if (type === "beat") return `beat ${d.beatInBar + 1} of bar ${d.bar + 1}`;
    if (type === "bar") return `bar ${d.bar + 1}`;
    if (type === "subtitle") return String(d.text).slice(0, 40);
    if (type === "word") return `heard "${d.word ?? d.text ?? ""}"`;
    if (type === "fast") return `${Math.round(d.bpm ?? 0) || "over"} BPM`;
    if (type === "party") return "AUDIO PARTY";
    return d.name || "";
  }

  async function importFile(e) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    await importText(file.name, await file.text());
  }

  /** Subtitles, lyrics, timings or triggers from a file or an address. */
  async function importText(name, text, { merge = false } = {}) {
    const file = { name };
    try {
      let json = null;
      if (/\.json$/i.test(name) || /^\s*[[{]/.test(text)) {
        try {
          json = JSON.parse(text);
        } catch (err) {
          if (/\.json$/i.test(name)) throw err; // else it's lyrics ([00:12.00] …)
        }
      }
      if (json && (merge || (!json.lanes && !json.mv?.lanes)) && mergeData(json)) {
        menu = "";
        return;
      }
      if (/\.lrc$/i.test(file.name) || /^\s*\[\d+:\d+/.test(text)) {
        const clips = parseLRC(text, duration);
        if (!clips.length) throw new Error("No timed lyrics found in that file.");
        const lane = newLane("subtitle", "LYRICS");
        lane.clips = clips;
        project.lanes.unshift(lane);
        commit();
        say(`Added ${clips.length} lyric lines.`);
      } else if (/\.(vtt|srt)$/i.test(file.name) || text.trimStart().startsWith("WEBVTT")) {
        const cues = parseVTT(text.startsWith("WEBVTT") ? text : "WEBVTT\n\n" + text.replace(/(\d),(\d{3})/g, "$1.$2"));
        if (!cues.length) throw new Error("No subtitles found in that file.");
        let lane = project.lanes.find((l) => l.kind === "subtitle");
        if (!lane) project.lanes.push((lane = newLane("subtitle")));
        for (const c of cues) lane.clips.push({ id: uid(), start: round(c.start), len: round(c.end - c.start), text: c.text, who: c.who || "" });
        commit();
        say(`Added ${cues.length} subtitles to ${lane.name}.`);
      } else {
        const p = fromJSON(json ?? JSON.parse(text));
        p.id = uid("p");
        stopLive({ reload: false });
        resetAudio();
        setProject(p, { fresh: true });
        say(`Opened ${p.title}. Load its track again if it had one.`);
      }
      menu = "";
    } catch (err) {
      say(String(err?.message ?? err));
    }
  }

  // Android may read the blob after the tap, including from its "Download
  // file again?" sheet, so the object URL stays up for a minute.
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async function exportJSON() {
    if (exportBusy) return;
    exportBusy = true;
    try {
      const inline = async (src) => {
        const s = clipSrc(src);
        if (!s) return "";
        if (s.startsWith("idb:")) return mediaDataURL(s);
        if (s.startsWith("sprite:")) return clipSrc(await spriteURL(s.slice(7)));
        return s;
      };
      const snap = $state.snapshot(project);
      snap.duration = round(duration);
      if (snap.audio && audioDuration > 0) snap.audio = { ...snap.audio, duration: round(audioDuration) };
      const urls = {};
      for (const lane of snap.lanes) for (const c of lane.clips) if (lane.kind === "image" && clipSrc(c.src)) urls[clipSrc(c.src)] = await inline(c.src);
      // Trigger pictures are the site's own files: give them full addresses so
      // the export plays from anywhere.
      const extra = triggerEvents(snap, analysis, duration).map((e) =>
        clipSrc(e.src).startsWith("/") ? { ...e, src: new URL(clipSrc(e.src), location.href).href } : e
      );
      const prod = toProduction(snap, { duration, resolve: (s) => urls[s] ?? s, extra });
      const out = { ...prod, audio: snap.audio?.name ?? null, mv: snap };
      const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
      const filename = (snap.title || "mv").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".mv.json";
      downloadBlob(blob, filename);
      say(snap.audio ? "Exported. The audio file isn't inside it; keep that beside it." : "Exported.");
      menu = "";
    } catch (err) {
      say(String(err?.message ?? err));
    } finally {
      setTimeout(() => (exportBusy = false), 800);
    }
  }

  function exportSlug() {
    return (project.title || "mv").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "mv";
  }

  async function seekStage(time) {
    tl?.pause();
    tl?.seek(time);
    t = time;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }

  function cancelVideoExport() {
    videoAbort?.abort();
  }

  async function exportMP4() {
    if (videoExport) return;
    if (!project.audio) return say("Load a track first, then export the video.");
    const size = VIDEO_SIZES.find((s) => s.id === videoSize) || defaultVideoSize(project.aspect);
    const abort = new AbortController();
    videoAbort = abort;
    videoExport = { progress: 0, label: "Preparing…" };
    menu = "export";
    const wasMuted = swarmMuted;
    const media = swarmMedia();
    // Start playback in the tap itself so the browser lets the track run.
    if (media) {
      media.muted = false;
      media.play().catch(() => {});
    }
    try {
      if (swarmMuted || swarmTap || swarmSilent) await swarmUnmute();
      ensureAnalyser();
      const ctx = audioCtx();
      tl?.pause();
      tl?.seek(0);
      let captured = [];
      try { captured = media?.captureStream?.().getAudioTracks?.() || []; } catch { captured = []; }
      const blob = await exportStageVideo({
        stage: stageEl,
        audioBuffer: trackBuf,
        width: size.width,
        height: size.height,
        fps: 30,
        duration,
        signal: abort.signal,
        audioNode: analyser,
        audioContext: analyser ? ctx : null,
        audioTracks: captured,
        readTime: () => Math.max(swarmMedia()?.currentTime || 0, t || 0),
        seek: seekStage,
        startPlayback: async () => {
          const playing = swarmMedia();
          if (playing) playing.muted = false;
          ensureAnalyser();
          tl.seek(0);
          tl.play();
          if (playing?.paused) await playing.play().catch(() => {});
        },
        stopPlayback: () => tl?.pause(),
        onProgress: (progress, phase) => {
          videoExport = {
            progress,
            label: phase === "audio" ? "Encoding audio…" : phase === "video" ? "Rendering frames…" : "Recording the stage…",
          };
        },
      });
      const ext = videoFileExt(blob.type);
      downloadBlob(blob, `${exportSlug()}-${size.width}x${size.height}.${ext}`);
      say(ext === "mp4" ? "Exported the video." : "Exported a WebM video; this browser could not write MP4.");
      menu = "";
    } catch (err) {
      if (err?.name === "AbortError") say("Video export cancelled.");
      else say(String(err?.message ?? err));
    } finally {
      videoAbort = null;
      videoExport = null;
      tl?.pause();
      if (wasMuted && swarmMedia()) swarmMedia().muted = true;
    }
  }

  // ----------------------------------------------------------------- audio
  async function loadAudioFile(e) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    audioState = "loading";
    try {
      await putMedia("audio:" + project.id, file).catch(() => say("This browser won't keep the track; load it again next visit."));
      project.audio = { name: file.name, duration: 0 };
      await useAudio(file);
      project.audio.duration = round(audioDuration);
      commit();
    } catch (err) {
      audioState = String(err?.message ?? err);
    }
  }

  async function loadStoredAudio() {
    resetAudio(false);
    const track = normalizeAudio(project.audio);
    if (!track) return;
    project.audio = track;
    audioState = "loading";
    try {
      let blob = await getMedia("audio:" + project.id).catch(() => null);
      // A stand-in beat (the visualizer demo) is made again, not stored.
      if (!blob && track.standIn) blob = standInBlob(track.bpm, track.duration || project.duration);
      const url = clipSrc(track.url);
      // A demo's track is read in place from where it lives, never copied in.
      if (!blob && url) blob = await fetch(url).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
      if (blob) await useAudio(blob).catch((err) => (audioState = String(err?.message ?? err)));
      else if (url) await usePlainAudio(url).catch((err) => (audioState = String(err?.message ?? err)));
      else if (track.youtubeId) {
        // A YouTube id is not a file the page can decode; keep the project's
        // own duration so the timeline, subtitles and ARCADE stage still run.
        audioDuration = Number(track.duration) || project.duration || 0;
        audioState = "";
      } else audioState = `Load ${track.name || "the track"} again`;
    } catch (err) {
      audioState = String(err?.message ?? err);
    }
  }

  /** The visualizer's stand-in beat (viz.js) as a WAV file to play as the track. */
  function standInBlob(bpm, seconds) {
    return new Blob([encodeWav(standInBeat(Number(bpm) || 94, Math.max(4, Number(seconds) || 30)))], { type: "audio/wav" });
  }

  async function useAudio(blob) {
    if (!audio) return;
    if (audio.src) URL.revokeObjectURL(audio.src);
    audio.src = URL.createObjectURL(blob);
    await Promise.race([
      new Promise((resolve, reject) => {
        audio.onloadedmetadata = resolve;
        audio.onerror = () => reject(new Error("This browser can't play that file."));
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("The track didn't load.")), 15000)),
    ]);
    audioDuration = audio.duration || 0;
    // The Timeline's own attachMedia adds listeners each call, so attach
    // once and swap the element back in after a reset.
    if (!audioListening) {
      tl.attachMedia(audio);
      audioListening = true;
    } else tl._media = audio;
    audioState = "";
    try {
      const ctx = audioCtx();
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
      peaks = computePeaks(buf);
      trackBuf = buf;
      // Listen once for tempo and loudness (a second or so for a song).
      setTimeout(() => {
        if (trackBuf === buf) analysis = analyse(buf);
      }, 30);
    } catch {
      peaks = null; // plays, just no waveform
    }
  }

  function resetAudio(clearProject = true) {
    tl?.pause();
    if (tl) tl._media = null;
    if (plain && plainAudio) {
      plainAudio.pause();
      plainAudio.removeAttribute("src");
      plainAudio.load();
    }
    plain = false;
    if (audio?.src) {
      URL.revokeObjectURL(audio.src);
      audio.removeAttribute("src");
      audio.load();
    }
    audioDuration = 0;
    peaks = null;
    trackBuf = null;
    analysis = null;
    stopAuto();
    audioState = "";
    swarmMuted = false;
    swarmTap = false;
    swarmSilent = false;
    disarmSwarmGesture();
    if (audio) audio.muted = false;
    if (plainAudio) plainAudio.muted = false;
    if (clearProject && project.audio) project.audio = null;
  }

  function removeAudio() {
    deleteMedia("audio:" + project.id).catch(() => {});
    resetAudio();
    commit();
  }

  /**
   * Data for the project you have open, without replacing it: triggers,
   * timings (events with a time and a name), subtitles as cues. Returns
   * false when the JSON is none of these (then it opens as a project).
   */
  function mergeData(json) {
    const list = Array.isArray(json) ? json : null;
    const triggers = Array.isArray(json?.triggers) ? json.triggers : null;
    const events = list ?? (Array.isArray(json?.events) ? json.events : Array.isArray(json?.timings) ? json.timings : null);
    const cues = Array.isArray(json?.cues) ? json.cues : null;
    if (!triggers && !events && !cues) return false;
    const done = [];
    if (triggers) {
      let n = 0;
      for (const r of triggers) {
        if (!r || !TRIGGER_KINDS.includes(r.kind)) continue;
        project.triggers.push({ ...newTrigger(r.kind), ...r, id: uid("r") });
        n++;
      }
      if (n) done.push(`${n} trigger${n === 1 ? "" : "s"}`);
    }
    if (cues?.length) {
      const lane = newLane("subtitle", "DATA");
      lane.clips = cues
        .filter((c) => Number.isFinite(Number(c.start)))
        .map((c) => ({ id: uid(), start: round(c.start), len: round(Math.max(0.1, (Number(c.end) || Number(c.start) + 2) - c.start)), text: String(c.text ?? ""), who: String(c.who ?? "") }));
      project.lanes.unshift(lane);
      done.push(`${lane.clips.length} subtitles`);
    }
    if (events?.length) {
      const evLane = newLane("event", "TIMINGS");
      const picLane = newLane("image", "TIMED PICTURES");
      for (const e of events) {
        const at = Number(e.at ?? e.time ?? e.start ?? e.t);
        if (!Number.isFinite(at)) continue;
        const { at: _a, time: _t, start: _s, t: _tt, type, name, for: hold, len, id: _id, lane: _l, ...rest } = e;
        const kind = String(type || name || "hit");
        if (kind === "image") {
          picLane.clips.push({ ...newClip("image", round(at), round(hold || len || barLen(project))), ...rest, src: clipSrc(rest.src), id: uid() });
        } else {
          evLane.clips.push({ id: uid(), start: round(at), len: round(hold || len || 0), type: eventName(kind) || "hit", data: Object.keys(rest).length ? JSON.stringify(rest) : "" });
        }
      }
      if (evLane.clips.length) project.lanes.push(evLane);
      if (picLane.clips.length) project.lanes.push(picLane);
      if (evLane.clips.length) done.push(`${evLane.clips.length} timings`);
      if (picLane.clips.length) done.push(`${picLane.clips.length} pictures`);
    }
    if (!done.length) return false;
    // Room for the data when there's no track setting the length.
    const ends = project.lanes.flatMap((l) => l.clips.map((c) => (Number(c.start) || 0) + (Number(c.len) || 0)));
    if (!audioDuration && ends.length) project.duration = Math.max(project.duration || 30, Math.ceil(Math.max(...ends) + 2));
    commit();
    say(`Added ${done.join(", ")}.`);
    return true;
  }

  const YT_LINK = /^(?:https?:\/\/)?(?:[\w-]+\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\//i;

  /** A YouTube or Shorts video's captions, onto a YOUTUBE lane. */
  async function loadYouTube(raw) {
    const link = String(raw || "").trim();
    if (!link) return;
    yt = { busy: true, note: "Asking YouTube for the captions…", warn: false };
    try {
      const res = await fetch("/api/youtube-captions?url=" + encodeURIComponent(link));
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.vtt) throw new Error(body.error || `The server answered ${res.status}.`);
      const cues = parseVTT(body.vtt);
      if (!cues.length) throw new Error("That video's captions came back empty.");
      const lane = newLane("subtitle", "YOUTUBE");
      lane.clips = cues.map((c) => ({ id: uid(), start: round(c.start), len: round(c.end - c.start), text: c.text, who: "" }));
      project.lanes.unshift(lane);
      const ends = cues[cues.length - 1].end;
      if (!audioDuration) project.duration = Math.max(project.duration || 30, Math.ceil(ends + 2));
      commit();
      const kind = body.auto ? "automatic captions" : "captions";
      const note = `Added ${cues.length} lines of ${kind} (${String(body.label || body.lang).replace(/\s*\(auto-generated\)/i, "")}) from “${body.title || body.id}” on a YOUTUBE lane.`;
      yt = { busy: false, note, warn: false };
      ytDraft = "";
      say(note);
    } catch (err) {
      const msg = /fetch|network/i.test(String(err)) ? "Couldn't reach the server. Check the connection and try again." : String(err?.message ?? err);
      yt = { busy: false, note: msg, warn: true };
      say(msg);
    }
  }

  async function pasteYouTube() {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return (yt = { busy: false, note: "The clipboard is empty.", warn: true });
      ytDraft = text;
      if (YT_LINK.test(text)) loadYouTube(text);
      else yt = { busy: false, note: "That isn't a YouTube link. Copy the video's Share link and try again.", warn: true };
    } catch {
      yt = { busy: false, note: "This browser didn't let the page read the clipboard. Long-press the box and paste instead.", warn: true };
    }
  }

  async function loadDataURL(raw) {
    if (YT_LINK.test(String(raw || "").trim())) return loadYouTube(raw);
    const u = fullURL(raw);
    if (!u) return say("That isn't an address.");
    try {
      const res = await fetch(u);
      if (!res.ok) throw new Error(`That address answered ${res.status}.`);
      await importText(decodeURIComponent(new URL(u).pathname.split("/").pop() || "data"), await res.text(), { merge: true });
    } catch (err) {
      say(/fetch/i.test(String(err)) ? "That site doesn't let other pages read its files." : String(err?.message ?? err));
    }
  }

  function fullURL(raw) {
    try {
      const u = new URL(String(raw || "").trim(), location.href);
      return /^https?:$/.test(u.protocol) ? u.href : "";
    } catch {
      return "";
    }
  }

  /** A track from an address: read in, or played straight from it if the site won't share. */
  async function loadAudioURL(raw) {
    const u = fullURL(raw);
    if (!u) return say("That isn't an address.");
    stopLive({ reload: false });
    const name = decodeURIComponent(new URL(u).pathname.split("/").pop() || "track");
    audioState = "loading";
    try {
      const res = await fetch(u);
      if (!res.ok) throw new Error(`That address answered ${res.status}.`);
      const blob = await res.blob();
      deleteMedia("audio:" + project.id).catch(() => {});
      resetAudio(false);
      project.audio = { name, url: u, duration: 0 };
      await useAudio(blob);
      project.audio.duration = round(audioDuration);
      commit();
      menu = "";
      say(`Playing ${name} from its address.`);
    } catch (err) {
      if (!/fetch|network|cors/i.test(String(err))) {
        audioState = String(err?.message ?? err);
        return;
      }
      deleteMedia("audio:" + project.id).catch(() => {});
      resetAudio(false);
      project.audio = { name, url: u, duration: 0, plain: true };
      try {
        await usePlainAudio(u);
        project.audio.duration = round(audioDuration);
        commit();
        menu = "";
        say("That site doesn't let pages read its sound, so it plays without a waveform, AUDIO PARTY or loud and tempo triggers.");
      } catch (e2) {
        audioState = String(e2?.message ?? e2);
      }
    }
  }

  async function usePlainAudio(u) {
    if (!plainAudio) return;
    plainAudio.src = u;
    await Promise.race([
      new Promise((resolve, reject) => {
        plainAudio.onloadedmetadata = resolve;
        plainAudio.onerror = () => reject(new Error("That address didn't play."));
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("That address didn't play.")), 15000)),
    ]);
    audioDuration = plainAudio.duration || 0;
    if (!plainListening) {
      tl.attachMedia(plainAudio);
      plainListening = true;
    } else tl._media = plainAudio;
    plain = true;
    audioState = "";
  }

  // ------------------------------------------------------------------ live
  async function refreshDevices() {
    devices = await listDevices();
  }

  async function goLive(kind) {
    let got;
    try {
      const ctx = audioCtx(); // on this tap, so the browser lets it run
      got = kind === "device" ? await captureDeviceAudio() : await captureInput(inputId);
      stopLive({ reload: false });
      resetAudio(false); // the file stays on the project, it just stops playing
      tl.pause();
      tl.setClock(() => ctx.currentTime);
      live = got;
      liveEnd = Math.max(project.duration || 30, 60);
      liveHitCount = { kick: 0, snare: 0, hat: 0 };
      ear = new LiveEar(ctx, got.stream, { onHit: liveHit, onTempo: liveTempoFound });
      liveParty = ear.party;
      liveRules.clear();
      got.stream.getAudioTracks()[0]?.addEventListener("ended", () => {
        if (live === got) {
          stopLive();
          say("The shared sound stopped.");
        }
      });
      tl.seek(0);
      tl.play();
      cancelAnimationFrame(liveFrame);
      liveFrame = requestAnimationFrame(liveLoop);
      if (kind === "input") refreshDevices();
      say(`LIVE from ${got.label}.`);
      roomState();
    } catch (err) {
      stopStream(got?.stream);
      const msg = String(err?.message ?? err);
      if (err?.name === "NotAllowedError") say(kind === "device" ? "Sharing was cancelled." : "The browser wasn't allowed to use that input.");
      else say(msg);
    }
  }

  function stopLive({ reload = true } = {}) {
    if (!live && !ear) return;
    cancelAnimationFrame(liveFrame);
    ear?.close();
    ear = null;
    stopStream(live?.stream);
    live = null;
    liveParty = null;
    liveLevel = 0;
    liveBpm = 0;
    liveEvents = [];
    liveEnd = 0;
    tl?.pause();
    tl?.setClock(() => (globalThis.performance?.now() ?? Date.now()) / 1000);
    tl?.seek(0);
    if (reload && !guestMode && project.audio) loadStoredAudio();
    roomState();
  }

  function liveLoop() {
    if (!live && !(guestMode && ear)) return;
    const time = tl.time;
    ear?.tick(time);
    liveLevel = ear?.level ?? 0;
    if (live) {
      if (time > liveEnd - 20) liveEnd = Math.ceil(time + 60);
      runLiveRules(time);
    }
    liveFrame = requestAnimationFrame(liveLoop);
  }

  function liveHit(type, v) {
    if (!liveHits || !live) return;
    liveHitCount[type]++;
    try {
      tl.emit(type, { v, hit: true });
    } catch { /* a reserved name */ }
  }

  function liveTempoFound({ bpm, offset }) {
    liveBpm = bpm;
    if (!liveFollow || !live) return;
    const beat = 60 / bpm;
    project.bpm = bpm;
    project.offset = round(((offset % beat) + beat) % beat);
  }

  /** BPM OVER and LOUD OVER rules, on the live sound. */
  function runLiveRules(time) {
    for (const r of project.triggers) {
      if (!r.on || (r.kind !== "loud" && r.kind !== "bpm")) continue;
      const st = liveRules.get(r.id) ?? { last: -Infinity, over: false };
      const over = Number(r.over) || 0;
      const now = r.kind === "loud" ? liveLevel * 100 >= over : liveBpm > 0 && liveBpm > over;
      const rearm = r.kind === "loud" ? liveLevel * 100 < over * 0.85 : !now;
      const gap = r.kind === "loud" ? Math.max(0.05, Number(r.gap) || 1) : 0;
      if (now && !st.over && time - st.last >= gap) {
        st.last = time;
        st.over = true;
        fireLive(r, time);
      } else if (st.over && rearm) st.over = false;
      // A BPM rule's picture holds while the tempo stays over.
      if (r.kind === "bpm" && now) {
        const shown = liveEvents.find((e) => e.trigger === r.id && e.live && time < e.at + e.for);
        if (shown && shown.at + shown.for - time < 0.5) liveEvents = liveEvents.map((e) => (e === shown ? { ...e, for: round(time - e.at + 1) } : e));
      }
      liveRules.set(r.id, st);
    }
  }

  function fireLive(r, time, { quiet = false } = {}) {
    const type = eventName(String(r.type || r.kind).trim() || r.kind);
    try {
      tl.emit(type, { trigger: r.id, live: true, level: round(liveLevel), bpm: liveBpm });
    } catch { /* reserved */ }
    pushLog(type, `live ${r.kind === "loud" ? `${Math.round(liveLevel * 100)}%` : `${Math.round(liveBpm)} BPM`}`, time);
    const id = uid("t");
    toasts = [...toasts.slice(-3), { id, type }];
    flash++;
    setTimeout(() => (toasts = toasts.filter((x) => x.id !== id)), 900);
    const shown = pictureEvent(r, round(time), r.kind === "bpm" ? 1.5 : ruleHold(project, r.id), `${r.id}@live${time}`);
    const keep = liveEvents.filter((e) => time < e.at + e.for);
    liveEvents = shown ? [...keep.slice(-20), { ...shown, live: true }] : keep;
    if (!quiet && room) room.sendFire({ rule: r.id, n: id });
  }

  async function pickOutput(id) {
    try {
      outputId = await setOutput(plain ? plainAudio : audio, actx, id);
      if (plainAudio?.setSinkId && !plain) await plainAudio.setSinkId(outputId).catch(() => {});
      const name = devices.outputs.find((d) => d.id === outputId)?.label;
      say(name ? `Playing to ${name}.` : "Playing to the default output.");
    } catch (err) {
      say(err?.name === "NotAllowedError" ? "The browser wasn't allowed to change the output." : String(err?.message ?? err));
    }
  }

  // ---------------------------------------------------------------- remote
  /** What the room's guests need to follow: sent on play, pause, seek and every few seconds. */
  function roomState() {
    if (!room || stateTimer) return;
    stateTimer = setTimeout(() => {
      stateTimer = 0;
      if (!room || !tl) return;
      room.sendState({
        playing: tl.playing,
        time: round(tl.time),
        duration: round(duration),
        live: live ? live.kind : null,
        source: live ? { kind: live.kind, name: live.label } : project.audio ? { kind: clipSrc(project.audio.url) ? "url" : "file", name: project.audio.name, url: clipSrc(project.audio.url) } : null,
      });
    }, 120);
  }

  async function startRoom() {
    if (room || roomBusy) return;
    roomBusy = true;
    try {
      room = await hostRoom({ onCommand: roomCommand, onGuests: (n) => (roomGuests = n) });
      room.sendProject($state.snapshot(project));
      roomState();
      clearInterval(stateBeat);
      stateBeat = setInterval(() => tl?.playing && roomState(), 5000);
      say(`Room ${room.code} is open.`);
    } catch (err) {
      say(String(err?.message ?? err));
    } finally {
      roomBusy = false;
    }
  }

  function closeRoom() {
    clearInterval(stateBeat);
    room?.close();
    room = null;
    roomGuests = 0;
  }

  function roomCommand(cmd) {
    if (!tl) return;
    if (cmd.type === "play" && !tl.playing) toggle();
    else if (cmd.type === "pause" && tl.playing) toggle();
    else if (cmd.type === "seek" && Number.isFinite(cmd.time)) seekTo(cmd.time);
    else if (cmd.type === "nudge" && Number.isFinite(cmd.by)) seekTo(tl.time + cmd.by);
    else if (cmd.type === "fire" && cmd.name) {
      const r = project.triggers.find((x) => x.id === cmd.name);
      if (r) fireLive(r, tl.time);
      else {
        const type = eventName(String(cmd.name)) || "hit";
        try {
          tl.emit(type, { remote: true });
        } catch { /* reserved */ }
        pushLog(type, "from a remote", tl.time);
        const id = uid("t");
        toasts = [...toasts.slice(-3), { id, type }];
        flash++;
        setTimeout(() => (toasts = toasts.filter((x) => x.id !== id)), 900);
        room?.sendFire({ name: type, n: id });
      }
    }
  }

  function shareRoom() {
    if (!room) return;
    const data = { title: "MV Creator remote", text: `Join room ${room.code}`, url: room.link };
    if (navigator.share) navigator.share(data).catch(() => {});
    else navigator.clipboard?.writeText(room.link).then(() => say("Link copied."));
  }

  // A remote screen: follows the host's playhead on the server's clock.
  async function joinAsGuest(code) {
    guestStatus = "JOINING…";
    try {
      guest = await joinRoom(code, { onHost: hostChanged, onStatus: (s) => (guestStatus = s === "ok" ? "" : s === "refused" ? "ROOM CLOSED" : "RECONNECTING…") });
      tl.setClock(() => guest.clock.now() / 1000);
      setInterval(guestSync, 1000);
    } catch (err) {
      guestStatus = "COULDN'T JOIN";
      say(String(err?.message ?? err));
    }
  }

  function hostChanged(host) {
    if (host.project) {
      const json = JSON.stringify(host.project);
      if (json !== lastSnap) {
        const p = normalize({ ...host.project, id: "remote-" + remoteCode });
        const was = tl?.time ?? 0;
        project = p;
        lastSnap = json;
        if (tl) tl.seek(was);
      }
    }
    const f = host.fire;
    if (f?.n && f.n !== guestFire) {
      const first = guestFire === "";
      guestFire = f.n;
      if (!first) guestFired(f);
    } else if (!f && guestFire === "") guestFire = "-";
    if (host.state) {
      guestState = host.state;
      if (host.state.closed) guestStatus = "ROOM CLOSED";
    } else if (!host.project) guestStatus = "NO ROOM " + remoteCode;
    guestSync();
  }

  function guestFired(f) {
    const r = f.rule && project.triggers.find((x) => x.id === f.rule);
    if (r) fireLive(r, tl.time, { quiet: true });
    else if (f.name) {
      try {
        tl.emit(f.name, { remote: true });
      } catch { /* reserved */ }
      flash++;
    }
  }

  function guestSync() {
    if (!guest || !guestState || !tl) return;
    const want = stateTime(guestState, guest.clock.now());
    if (guestState.playing) {
      if (!tl.playing) {
        tl.seek(want);
        tl.play();
      } else if (Math.abs(tl.time - want) > 0.2) tl.seek(want);
    } else {
      if (tl.playing) tl.pause();
      if (Math.abs(tl.time - want) > 0.05) tl.seek(want);
    }
    // SOUND HERE: the same track, kept in step (not the clock: the host is).
    if (guestSound && plainAudio?.src) {
      if (guestState.playing) {
        if (plainAudio.paused) plainAudio.play().catch(() => {});
        if (Math.abs(plainAudio.currentTime - tl.time) > 0.25) plainAudio.currentTime = tl.time;
      } else if (!plainAudio.paused) plainAudio.pause();
    }
  }

  async function guestSoundToggle() {
    if (guestSound) {
      guestSound = false;
      plainAudio?.pause();
      return;
    }
    const src = guestState?.source;
    if (!src?.url) return say(src?.kind === "device" || src?.kind === "input" ? "The host is playing live sound; it stays on the host." : "The host's track is a file on their device, so it can't play here.");
    if (plainAudio.src !== src.url) plainAudio.src = src.url;
    plainAudio.currentTime = tl.time;
    try {
      if (guestState.playing) await plainAudio.play();
      guestSound = true;
      guestSync();
    } catch {
      say("The browser wouldn't play it. Tap again.");
    }
  }

  async function guestHear() {
    if (ear) {
      cancelAnimationFrame(liveFrame);
      ear.close();
      stopStream(ear.stream);
      ear = null;
      liveParty = null;
      liveLevel = 0;
      return;
    }
    try {
      const ctx = audioCtx();
      const got = await captureInput(inputId);
      ear = new LiveEar(ctx, got.stream, {});
      ear.stream = got.stream;
      liveParty = ear.party;
      liveFrame = requestAnimationFrame(liveLoop);
      say("Listening to the room for the visualizer.");
    } catch (err) {
      say(err?.name === "NotAllowedError" ? "The browser wasn't allowed to use the mic." : String(err?.message ?? err));
    }
  }

  function guestSend(cmd) {
    guest?.send(cmd).catch((err) => say(String(err?.message ?? err)));
  }

  // Guests see every edit (pictures kept only in this browser stay here).
  $effect(() => {
    const r = room;
    const snap = JSON.stringify(project);
    if (!r) return;
    untrack(() => r.sendProject(JSON.parse(snap)));
  });

  function computePeaks(buf) {
    const n = Math.max(200, Math.min(6000, Math.ceil(buf.duration * 40)));
    const data = buf.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / n));
    const out = new Array(n);
    let max = 0.0001;
    for (let i = 0; i < n; i++) {
      let peak = 0;
      const end = Math.min(data.length, (i + 1) * step);
      for (let j = i * step; j < end; j += 4) peak = Math.max(peak, Math.abs(data[j]));
      out[i] = peak;
      max = Math.max(max, peak);
    }
    return out.map((v) => v / max);
  }

  function audioCtx() {
    actx ??= new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    if (actx.state === "suspended") actx.resume();
    return actx;
  }

  function ensureAnalyser() {
    if (analyser || !audio?.src || plain) return;
    try {
      const ctx = audioCtx();
      const a = ctx.createAnalyser();
      a.fftSize = 32; // 16 bars, as audio-party-vue has it
      ctx.createMediaElementSource(audio).connect(a);
      a.connect(ctx.destination);
      analyser = a;
    } catch (err) {
      console.warn("MV Creator: no analyser for the party", err);
    }
  }

  function setParty(on) {
    project.party = on;
    if (on) ensureAnalyser();
    commit();
  }

  function click(accent) {
    const ctx = audioCtx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = accent ? 1760 : 1175;
    g.gain.setValueAtTime(0.25, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.06);
  }

  // -------------------------------------------------- automatic subtitles
  async function autoSubtitles() {
    if (!trackBuf) return say(project.audio ? "The track is still loading." : "Load a track first: ♪ LOAD TRACK.");
    stopAuto();
    auto.state = "run";
    auto.stage = "prepare";
    auto.loaded = auto.total = 0;
    auto.started = Date.now();
    autoNow = auto.started;
    autoTick = setInterval(() => (autoNow = Date.now()), 500);
    try {
      // Whisper hears 16 kHz mono.
      const len = Math.ceil(trackBuf.duration * 16000);
      const off = new OfflineAudioContext(1, len, 16000);
      const src = off.createBufferSource();
      src.buffer = trackBuf;
      src.connect(off.destination);
      src.start();
      const pcm = (await off.startRendering()).getChannelData(0);
      if (auto.state !== "run") return;
      worker = new Worker("/mv/transcribe-worker.js", { type: "module" });
      worker.onmessage = (e) => {
        const m = e.data;
        if (m.kind === "progress") {
          // Small files can still finish loading once listening has started.
          if (auto.stage !== "download" && auto.stage !== "prepare" && m.stage === "download") return;
          auto.stage = m.stage;
          if (m.total) {
            auto.loaded = m.loaded;
            auto.total = m.total;
          }
        } else if (m.kind === "done") {
          const clips = chunksToClips(m.chunks, duration);
          let lane = project.lanes.find((l) => l.kind === "subtitle" && l.name === "AUTO SUBS");
          if (!lane) {
            project.lanes.unshift(newLane("subtitle", "AUTO SUBS"));
            lane = project.lanes[0];
          }
          lane.clips = clips;
          commit();
          finishAuto();
          say(clips.length ? `Heard ${clips.length} lines: they're on AUTO SUBS. Fix any word by tapping its clip.` : "It didn't hear any words in this track.");
        } else if (m.kind === "error") {
          finishAuto(m.message);
        }
      };
      worker.onerror = (e) => finishAuto(e.message || "The listener couldn't start in this browser.");
      worker.postMessage({ audio: pcm, model: auto.model }, [pcm.buffer]);
    } catch (err) {
      finishAuto(String(err?.message ?? err));
    }
  }

  function finishAuto(error = "") {
    worker?.terminate();
    worker = null;
    clearInterval(autoTick);
    auto.state = error ? "error" : "";
    auto.stage = error;
  }

  function stopAuto() {
    if (auto.state === "run") finishAuto();
  }

  const autoLabel = $derived.by(() => {
    if (auto.state === "error") return "Couldn't listen: " + auto.stage;
    if (auto.state !== "run") return "";
    const secs = Math.max(0, Math.round((autoNow - auto.started) / 1000));
    if (auto.stage === "download" && auto.total) {
      return `DOWNLOADING THE LISTENER ${Math.round((100 * auto.loaded) / auto.total)}% · ${(auto.total / 1e6).toFixed(0)} MB`;
    }
    if (auto.stage === "listen") return `LISTENING… ${secs}s (a song takes a minute or two)`;
    if (auto.stage === "repair") return `LISTENING AGAIN TO A PART IT LOST… ${secs}s`;
    return `GETTING READY… ${secs}s`;
  });

  // ---------------------------------------------------------------- triggers
  function addTrigger(kind) {
    const r = newTrigger(kind);
    if (kind === "bpm" && analysis?.bpm) r.over = Math.round(analysis.bpm + 5);
    project.triggers.push(r);
    commit();
  }

  function removeTrigger(r) {
    project.triggers = project.triggers.filter((x) => x.id !== r.id);
    commit();
  }

  function setTriggerPicture(r, value) {
    if (!value) r.picture = null;
    else if (PICTURE_PRESETS[value]) r.picture = value;
    else {
      const c = project.lanes.flatMap((l) => (l.kind === "image" ? l.clips : [])).find((x) => x.id === value);
      if (c) r.picture = { src: resolveSrc(c.src) || clipSrc(c.src), name: c.name, x: c.x, y: c.y, scale: c.scale, frames: c.frames || 1, fps: c.fps || 8 };
    }
    commit();
  }

  function pictureValue(r) {
    if (!r.picture) return "";
    if (typeof r.picture === "string") return r.picture;
    return "own";
  }

  const firesOf = (r) => autoFires.filter((e) => e.trigger === r.id);

  // SYNC HITS: the drums the track was heard to play (hits.js), written onto
  // an EVENTS lane named HITS as markers you can move, mute or delete. Each
  // fires em:kick / em:snare / em:hat / em:flash, and the ARCADE fighters
  // stomp, punch, light up and flash on them.
  let hitKinds = $state({ kick: true, snare: true, hat: false, flash: true });

  function syncHits({ quiet = false } = {}) {
    const hits = analysis?.hits;
    if (!hits) return quiet || say("Load a track first, then this listens for its drums.");
    const kinds = HIT_TYPES.filter((k) => hitKinds[k]);
    if (!kinds.length) return quiet || say("Pick at least one of KICK, SNARE, HATS or FLASH.");
    let lane = project.lanes.find((l) => l.kind === "event" && l.name === "HITS");
    if (!lane) project.lanes.push((lane = newLane("event", "HITS")));
    lane.clips = hitsToClips(hits, kinds, () => uid());
    const grid = analysis.grid;
    if (grid?.bpm) {
      project.bpm = Math.round(grid.bpm * 10) / 10;
      project.offset = round(grid.offset);
    }
    commit();
    if (!quiet) say(`HITS lane: ${kinds.map((k) => `${hits[k].length} ${HIT_LABEL[k]}`).join(", ")}. BPM ${project.bpm}.`);
  }

  // The C2 demo fills its HITS lane once the track has been heard.
  $effect(() => {
    if (!analysis?.hits || project.id !== C2_ID) return;
    if (untrack(() => project.lanes.some((l) => l.kind === "event" && l.name === "HITS"))) return;
    untrack(() => syncHits({ quiet: true }));
  });

  function useDetectedTempo() {
    if (!analysis?.bpm) return say("Load a track first, then this sets the BPM from it.");
    project.bpm = Math.round(analysis.bpm * 10) / 10;
    project.offset = analysis.offset;
    commit();
    say(`BPM set to ${project.bpm} from the track; grid starts at ${fmtTime(analysis.offset)}.`);
  }

  // ------------------------------------------------------------- transport
  function toggle() {
    if (partyWanted) ensureAnalyser();
    // Once the track runs through the AudioContext it has to be awake to be heard.
    if (metronome || analyser) audioCtx();
    if (tl.playing) tl.pause();
    else {
      if (t >= duration - 0.01) tl.seek(0);
      tl.play();
    }
  }

  function rewind() {
    tl.seek(0);
    if (scroller) scroller.scrollLeft = 0;
  }

  function seekTo(time) {
    tl.seek(Math.max(0, Math.min(duration, time)));
  }

  function tapTempo() {
    const now = performance.now();
    taps = taps.filter((x) => now - x < 2500);
    taps.push(now);
    if (taps.length >= 3) {
      const gaps = taps.slice(1).map((x, i) => x - taps[i]);
      const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      project.bpm = Math.round((60000 / avg) * 10) / 10;
      commit();
    }
  }

  /** Set beat 1 of bar 1 to where the playhead is: lines the grid up with the track. */
  function setDownbeat() {
    project.offset = round(t % beatLen(project));
    commit();
    say(`Grid lined up: a beat lands at ${fmtTime(t)}.`);
  }

  function zoom(f) {
    const center = scroller ? (scroller.scrollLeft + (scroller.clientWidth - headerW()) / 2) / pps : t;
    pps = Math.max(8, Math.min(600, pps * f));
    if (scroller) requestAnimationFrame(() => (scroller.scrollLeft = center * pps - (scroller.clientWidth - headerW()) / 2));
  }

  function headerW() {
    return scroller?.querySelector(".lane-head")?.offsetWidth ?? 0;
  }

  // ----------------------------------------------------------------- lanes
  function addLane() {
    const n = project.lanes.filter((l) => l.kind === addKind).length;
    project.lanes.push(newLane(addKind, n ? `${KIND_LABEL[addKind]} ${n + 1}` : KIND_LABEL[addKind]));
    commit();
  }

  function removeLane(lane) {
    if (lane.clips.length && !confirm(`Delete ${lane.name} and its ${lane.clips.length} clip(s)?`)) return;
    project.lanes = project.lanes.filter((l) => l.id !== lane.id);
    if (sel?.lane === lane.id) sel = null;
    commit();
  }

  function moveLane(lane, d) {
    const i = project.lanes.findIndex((l) => l.id === lane.id);
    const j = i + d;
    if (j < 0 || j >= project.lanes.length) return;
    const lanes = [...project.lanes];
    [lanes[i], lanes[j]] = [lanes[j], lanes[i]];
    project.lanes = lanes;
    commit();
  }

  function addClip(lane, at = t) {
    const start = snapTime(project, at);
    const len = lane.kind === "subtitle" ? Math.max(barLen(project), 1) : barLen(project);
    const clip = newClip(lane.kind, start, len);
    if (lane.kind === "event") clip.type = markName.trim() || "hit";
    lane.clips.push(clip);
    sel = { lane: lane.id, clip: clip.id };
    commit();
    return clip;
  }

  /** Drop an event on the playhead, live while playing: M or the MARK button. */
  function mark() {
    let lane = selLane?.kind === "event" ? selLane : project.lanes.find((l) => l.kind === "event");
    if (!lane) project.lanes.push((lane = newLane("event")));
    const clip = newClip("event", snapTime(project, tl.time), 0);
    clip.type = markName.trim() || "hit";
    lane.clips.push(clip);
    if (!tl.playing) sel = { lane: lane.id, clip: clip.id };
    commit();
  }

  function deleteSelected() {
    if (!selLane || !selClip) return;
    selLane.clips = selLane.clips.filter((c) => c.id !== selClip.id);
    sel = null;
    commit();
  }

  function duplicateSelected() {
    if (!selLane || !selClip) return;
    const copy = { ...$state.snapshot(selClip), id: uid(), start: round(selClip.start + Math.max(selClip.len, snapStep(project))) };
    selLane.clips.push(copy);
    sel = { lane: selLane.id, clip: copy.id };
    commit();
  }

  // ------------------------------------------------------- pointer gestures
  let gesture = null;

  function clipDown(e, lane, clip, mode) {
    if (e.button > 0) return;
    e.stopPropagation();
    e.preventDefault();
    sel = { lane: lane.id, clip: clip.id };
    e.currentTarget.setPointerCapture(e.pointerId);
    gesture = { kind: "clip", mode, lane, clip, x: e.clientX, start: clip.start, len: clip.len, moved: false };
  }

  function clipMove(e) {
    const g = gesture;
    if (!g || g.kind !== "clip") return;
    const dx = (e.clientX - g.x) / pps;
    if (!g.moved && Math.abs(e.clientX - g.x) < 4) return;
    g.moved = true;
    dragging = true;
    if (g.mode === "move") {
      g.clip.start = snapTime(project, g.start + dx);
    } else {
      const end = snapTime(project, g.start + g.len + dx);
      g.clip.len = round(Math.max(snapStep(project) / 4, end - g.clip.start));
    }
  }

  function clipUp() {
    if (gesture?.kind === "clip" && gesture.moved) commit();
    gesture = null;
    dragging = false;
  }

  // A tap on an empty bit of lane (or the ruler) moves the playhead there; a
  // drag on the ruler scrubs. Lanes leave sideways swipes to the scroller.
  function laneTap(e, lane) {
    if (e.target !== e.currentTarget) return;
    const x = e.offsetX;
    gesture = { kind: "tap", x: e.clientX, y: e.clientY, at: x / pps, lane };
  }

  function laneTapUp(e) {
    const g = gesture;
    gesture = null;
    if (!g || g.kind !== "tap") return;
    if (Math.abs(e.clientX - g.x) > 6 || Math.abs(e.clientY - g.y) > 6) return;
    sel = null;
    seekTo(snapTime(project, g.at));
  }

  function laneDouble(e, lane) {
    if (e.target !== e.currentTarget) return;
    addClip(lane, e.offsetX / pps);
  }

  function rulerDown(e) {
    e.currentTarget.setPointerCapture(e.pointerId);
    gesture = { kind: "scrub", left: e.currentTarget.getBoundingClientRect().left };
    seekTo((e.clientX - gesture.left) / pps);
  }

  function rulerMove(e) {
    if (gesture?.kind === "scrub") seekTo((e.clientX - gesture.left) / pps);
  }

  // -------------------------------------------------------------- keyboard
  function onKey(e) {
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.code === "Space") {
      e.preventDefault();
      if (swarmMuted || swarmTap) return swarmUnmute();
      toggle();
    } else if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    } else if (mod && e.key.toLowerCase() === "d") {
      e.preventDefault();
      duplicateSelected();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      if (selClip) {
        e.preventDefault();
        deleteSelected();
      }
    } else if (e.key === "m" || e.key === "M") mark();
    else if (e.key === "Home") rewind();
    else if (e.key === "Escape") {
      sel = null;
      menu = "";
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const d = (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? barLen(project) : beatLen(project));
      if (selClip) {
        e.preventDefault();
        selClip.start = round(Math.max(0, selClip.start + d));
        commit();
      } else seekTo(snapTime(project, t + d));
    }
  }

  // -------------------------------------------------------------- pictures
  /**
   * What was shared from the phone (?shared=N, see inbox.js and
   * /share/sw.js), taken out of the share inbox once it's used.
   */
  async function takeShared() {
    const url = new URL(location.href);
    url.searchParams.delete("shared");
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    let inbox;
    try {
      inbox = await openInbox();
    } catch (err) {
      return say(String(err?.message ?? err));
    }
    try {
      if (!inbox.items.length) return say("What you shared was already added.");
      await useItems(inbox.items);
      await inbox.take(inbox.items.map((i) => i.key));
    } catch (err) {
      say(String(err?.message ?? err));
    } finally {
      inbox.close();
    }
  }

  /**
   * Shared or picked things, each where it fits:
   *   a note's words (text, lyrics, a PDF, a photo of a page) -> a new music
   *     video made of them (words.js)
   *   screenshots, and photos with no words to read -> the IMAGES lane, one
   *     bar each from the playhead (of the new video when there is one)
   * items: [{ name, type, blob }]
   */
  async function useItems(items) {
    const texts = [];
    const pics = [];
    const notes = [];
    let title = "";
    for (const item of items) {
      const kind = kindOf({ name: item.name, type: item.type || item.blob?.type });
      try {
        if (kind === "text") {
          texts.push(await item.blob.text());
          if (!title && item.name !== "note.txt") title = item.name;
        } else if (kind === "pdf") {
          say(`Reading ${item.name}…`);
          texts.push(await pdfText(item.blob));
          if (!title) title = item.name;
        } else if (kind === "image" && !isScreenshot(item.name)) {
          say(`Looking for words in ${item.name}…`);
          const read = await ocr(item.blob, (f, status) => {
            if (/recogniz/i.test(status)) say(`Reading the words in ${item.name}: ${Math.round(f * 100)}%`);
            else if (f < 1) say(`Getting the text reader ready: ${Math.round(f * 100)}%`);
          });
          if (read.confidence >= 55 && wordCount(read.text) >= 4) texts.push(read.text);
          else pics.push(item);
        } else if (kind === "image") {
          pics.push(item);
        }
      } catch (err) {
        if (kind === "image") pics.push(item);
        notes.push(`Couldn't read ${item.name}: ${err?.message ?? err}`);
      }
    }
    ocrDone();

    let made = null;
    const words = texts.map((x) => x.trim()).filter(Boolean).join("\n\n");
    if (words) {
      made = wordsToProject(words, { title });
      if (made) {
        saveNow();
        resetAudio();
        await setProject(made, { fresh: true });
        menu = "";
      }
    }
    const added = pics.length ? await addPictures(pics) : 0;
    const lines = made?.lanes.find((l) => l.kind === "subtitle")?.clips.length ?? 0;
    const why = notes.length ? " " + notes.join(". ") + "." : "";
    if (made) {
      say(
        `Made "${made.title}" from your words: ${lines} line${lines === 1 ? "" : "s"}` +
          (added ? `, and ${added} picture${added === 1 ? "" : "s"} on IMAGES` : "") +
          ". Tap ▶ to play, or ♪ LOAD TRACK to put music under it." + why,
      );
    } else if (added) {
      say((added === 1 ? "Added the picture to IMAGES." : `Added ${added} pictures to IMAGES.`) + why);
    } else if (texts.length) {
      say("There were no words in it to make a video from." + why);
    } else {
      say("Nothing in it that MV Creator can use." + why);
    }
  }

  /** Pictures onto the first IMAGES lane (made if needed), one bar each from the playhead. */
  async function addPictures(pics) {
    let lane = project.lanes.find((l) => l.kind === "image");
    if (!lane) {
      project.lanes = [...project.lanes, newLane("image")];
      lane = project.lanes[project.lanes.length - 1];
    }
    const len = barLen(project);
    let at = snapTime(project, t);
    let last = null;
    for (const pic of pics) {
      const key = "img:" + uid();
      const clip = newClip("image", at, len);
      try {
        await putMedia(key, pic.blob);
        clip.src = "idb:" + key;
      } catch {
        clip.src = await new Promise((r) => {
          const fr = new FileReader();
          fr.onload = () => r(String(fr.result));
          fr.onerror = () => r("");
          fr.readAsDataURL(pic.blob);
        });
      }
      clip.name = String(pic.name || "PICTURE").replace(/\.[^.]+$/, "");
      lane.clips.push(clip);
      last = clip;
      at = round(at + len);
    }
    if (last) sel = { lane: lane.id, clip: last.id };
    commit();
    return pics.length;
  }

  // ------------------------------------------------ words to a music video
  let wordsDraft = $state("");
  let wordsPicker = $state();

  async function wordsFromDraft() {
    const text = wordsDraft.trim();
    if (!text) return say("Type or paste some words first.");
    await useItems([{ name: "note.txt", type: "text/plain", blob: new Blob([text], { type: "text/plain" }) }]);
    wordsDraft = "";
  }

  async function wordsFromFiles(e) {
    const files = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = "";
    if (files.length) await useItems(files.map((f) => ({ name: f.name, type: f.type, blob: f })));
  }

  async function pictureFile(e) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file || !selClip) return;
    const key = "img:" + uid();
    const clip = selClip;
    try {
      await putMedia(key, file);
      clip.src = "idb:" + key;
    } catch {
      clip.src = await new Promise((r) => {
        const fr = new FileReader();
        fr.onload = () => r(String(fr.result));
        fr.readAsDataURL(file);
      });
    }
    clip.name = file.name.replace(/\.[^.]+$/, "");
    commit();
  }

  async function openLibrary() {
    menu = "library";
    if (library.state === "ready" || library.state === "loading") return;
    library.state = "loading";
    try {
      library.assets = (await listAssets()).sort((a, b) => a.name.localeCompare(b.name));
      library.state = "ready";
    } catch (err) {
      library.state = String(err?.message ?? err);
    }
  }

  function pickAsset(asset) {
    if (!selClip || selLane?.kind !== "image") return;
    selClip.src = "sprite:" + asset.frames[0];
    selClip.name = asset.name;
    menu = "";
    commit();
  }

  const shownAssets = $derived(
    library.assets.filter((a) => !library.filter || a.name.toLowerCase().includes(library.filter.toLowerCase())).slice(0, 120),
  );

  // ----------------------------------------------------------------- bits
  function applyTheme(name) {
    document.body.classList.toggle("theme-nintendo", name === "nintendo");
    document.body.classList.toggle("theme-xbox360", name === "xbox360");
  }

  function cycleTheme() {
    theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    applyTheme(theme);
    try {
      localStorage.setItem("cmg-theme", theme);
    } catch { /* private mode */ }
  }

  function say(text) {
    notice = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = ""), 4200);
  }

  function pushLog(type, text, at = t) {
    log = [{ id: uid("g"), at: fmtTime(Number.isFinite(at) ? at : t), type, text }, ...log].slice(0, 12);
  }

  function summary(e) {
    const { at: _a, type: _t, id: _i, lane, time: _time, ...rest } = e;
    const keys = Object.keys(rest);
    return (lane ? lane + " " : "") + (keys.length ? JSON.stringify(rest).slice(0, 60) : "");
  }

  function clipLabel(lane, c) {
    if (lane.kind === "subtitle") return (c.who ? c.who + ": " : "") + c.text;
    if (lane.kind === "image") return c.name || (c.src ? "picture" : "no picture");
    return eventName(c.type);
  }

  function numberInput(obj, key, { min = -Infinity, max = Infinity } = {}) {
    return (e) => {
      const v = Number(e.currentTarget.value);
      if (Number.isFinite(v)) {
        obj[key] = round(Math.max(min, Math.min(max, v)));
        commit();
      }
    };
  }

  // The subtitle lanes as WebVTT, to copy into a page or a <track>.
  const vttTime = (x) => {
    const ms = Math.max(0, Math.round(x * 1000));
    const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
  };
  const vttText = $derived(
    "WEBVTT\n\n" +
      project.lanes
        .filter((l) => l.kind === "subtitle" && !l.muted)
        .flatMap((l) => l.clips)
        .toSorted((x, y) => x.start - y.start)
        .map((c) => `${vttTime(c.start)} --> ${vttTime(c.start + c.len)}\n${c.who ? `<v ${c.who}>` : ""}${String(c.text || "").replace(/\n{2,}/g, "\n")}`)
        .join("\n\n"),
  );

  const listenCode = `<script type="module">
import { Timeline } from "https://codemonkey.games/every-maker/timeline.js";
const mv = await (await fetch("my-video.mv.json")).json();
const tl = new Timeline(mv);
tl.attachMedia(document.querySelector("audio"));
tl.on("beat", ({ bar, beatInBar }) => { /* pulse */ });
tl.on("hit", (e) => { /* your event, by its name */ });
tl.on("subtitle", ({ text, who }) => { /* captions */ });
tl.play();
<\/script>`;
</script>

<div class="mv" class:guest={guestMode}>
  <header class="bar">
    <div class="brand"><span class="logo">MV</span><span class="long">CREATOR</span></div>
    <input class="title" aria-label="Project name" bind:value={project.title} onchange={commit} maxlength="60" autocomplete="off" />
    <nav class="menu">
      <button onclick={newProjectClick} title="New project">NEW</button>
      <button onclick={openMenu} class:on={menu === "open"} title="Open a project">OPEN</button>
      <button onclick={saveNow} title="Save in this browser">SAVE</button>
      <button onclick={() => { if (menu !== "export") videoSize = defaultVideoSize(project.aspect).id; menu = menu === "export" ? "" : "export"; }} class:on={menu === "export"} disabled={exportBusy || !!videoExport} title="Download the project or an MP4 of the stage">EXPORT</button>
      <button onclick={undo} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
      <button onclick={redo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">↷</button>
      <button onclick={() => (menu = menu === "live" ? "" : "live")} class:on={menu === "live" || live || room} class:rec={live} title="Live sound, a track from an address, data, and remote screens">{live ? "● LIVE" : "LIVE"}</button>
      <button onclick={() => (menu = menu === "listen" ? "" : "listen")} class:on={menu === "listen"} title="Use the events in your own page">&lt;/&gt;</button>
      <button onclick={cycleTheme} title="Theme">{THEME_NAME[theme]}</button>
    </nav>
    <span class="saved" class:bad={saveState === "NOT SAVED"}>{saveState}</span>
  </header>

  {#if notice}<div class="notice" role="status">{notice}</div>{/if}

  {#if menu === "export"}
    <section class="panel">
      <div class="panel-head">EXPORT <button class="x" onclick={() => (menu = "")} aria-label="Close" disabled={!!videoExport}>✕</button></div>
      {#if videoExport}
        <p> {videoExport.label} {Math.round(videoExport.progress * 100)}%</p>
        <div class="export-bar" aria-hidden="true"><i style:width="{Math.round(videoExport.progress * 100)}%"></i></div>
        <div class="row wrap"><button class="danger" onclick={cancelVideoExport}>CANCEL</button></div>
      {:else}
        <div class="row wrap">
          <button onclick={exportJSON} title="Download the project as JSON">PROJECT · .mv.json</button>
        </div>
        <p class="dim">MP4 of the stage, with the loaded track. A long song takes about as long as it plays.</p>
        <div class="row wrap">
          {#each VIDEO_SIZES as size (size.id)}
            <button class:on={videoSize === size.id} onclick={() => (videoSize = size.id)}>{size.label}</button>
          {/each}
        </div>
        <div class="row wrap">
          <button class="hot" onclick={exportMP4} disabled={!project.audio}>MP4 · VIDEO</button>
        </div>
      {/if}
    </section>
  {/if}

  {#if menu === "open"}
    <section class="panel">
      <div class="panel-head">OPEN <button class="x" onclick={() => (menu = "")} aria-label="Close">✕</button></div>
      <div class="row wrap">
        <label class="btn">IMPORT JSON / VTT / LRC<input type="file" accept=".json,.vtt,.srt,.lrc,application/json,text/vtt" onchange={importFile} hidden /></label>
        <button onclick={openDemo}>DEMO: EVERY MAKER S0</button>
        <button onclick={openMidasDemo}>DEMO: MIDAS · TRACK 12</button>
      </div>
      {#if saved.length}
        <ul class="saved-list">
          {#each saved as s (s.id)}
            <li class:current={s.id === project.id}>
              <button class="link" onclick={() => openSaved(s.id)}>{s.title || "UNTITLED"}</button>
              <span class="dim">{s.savedAt ? new Date(s.savedAt).toLocaleString() : ""}</span>
              <button class="x" onclick={() => removeSaved(s.id)} aria-label="Delete {s.title}">✕</button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="dim">Nothing saved in this browser yet.</p>
      {/if}
    </section>
  {/if}

  {#if menu === "listen"}
    <section class="panel">
      <div class="panel-head">LISTEN FROM CODE <button class="x" onclick={() => (menu = "")} aria-label="Close">✕</button></div>
      <p class="dim">
        Every beat, bar, subtitle and event you place fires as an event. On this page try
        <code>mv.on("beat", d =&gt; console.log(d))</code> in the console, or listen on the page for
        <code>em:beat</code>, <code>em:subtitle</code>, <code>em:{eventName(markName)}</code>. An export plays anywhere:
      </p>
      <pre>{listenCode}</pre>
      <details class="vtt">
        <summary>SUBTITLES AS VTT</summary>
        <button onclick={() => navigator.clipboard?.writeText(vttText).then(() => say("Subtitles copied as VTT."))}>COPY</button>
        <pre>{vttText}</pre>
      </details>
      <div class="panel-head">LIVE</div>
      <ul class="log">
        {#each log as l (l.id)}
          <li><span class="dim">{l.at}</span> <b>{l.type}</b> {l.text}</li>
        {:else}
          <li class="dim">Press play: events show here as they fire.</li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if menu === "auto"}
    <section class="panel auto">
      <div class="panel-head">WORDS ▸ VIDEO <button class="x" onclick={() => (menu = "")} aria-label="Close">✕</button></div>
      <p class="dim">
        A music video from a note: paste it, or pick a text file, lyrics (.vtt .srt .lrc), a PDF or a photo of a page.
        Each line becomes a bar of spriteX words; the words said most flash SUPER FINISH and bring on the AUDIO PARTY.
        Sharing a note or a photo to <b>To shmupX</b> on your phone does the same.
      </p>
      <textarea class="words" bind:value={wordsDraft} rows="4" placeholder="Paste a note or lyrics" aria-label="Words for the video"></textarea>
      <div class="row wrap">
        <button class="hot" onclick={wordsFromDraft} disabled={!wordsDraft.trim()}>MAKE VIDEO</button>
        <button onclick={() => wordsPicker.click()}>PICK NOTE · PDF · PHOTO</button>
        <input bind:this={wordsPicker} type="file" hidden multiple accept="text/*,.txt,.md,.vtt,.srt,.lrc,application/pdf,.pdf,image/*" onchange={wordsFromFiles} />
      </div>

      <div class="panel-head">AUTO SUBTITLES</div>
      <p class="dim">Listens to the track in this browser and writes what it hears onto an AUTO SUBS lane. The first time downloads the listener; after that it's kept.</p>
      <div class="row wrap">
        <select bind:value={auto.model} aria-label="Listener" disabled={auto.state === "run"}>
          {#each MODELS as m}<option value={m.id}>{m.label}</option>{/each}
        </select>
        {#if auto.state === "run"}
          <button class="danger" onclick={stopAuto}>STOP</button>
        {:else}
          <button class="hot" onclick={autoSubtitles} disabled={!project.audio}>T LISTEN</button>
        {/if}
        <span class="dim" class:warn={auto.state === "error"}>{autoLabel || (project.audio ? "" : "Load a track first.")}</span>
      </div>
      {#if auto.state === "run" && auto.stage === "download" && auto.total}
        <progress max={auto.total} value={auto.loaded}></progress>
      {/if}

      <div class="sect">FROM YOUTUBE</div>
      <form class="row wrap" onsubmit={(e) => (e.preventDefault(), loadYouTube(ytDraft))}>
        <input class="grow" type="url" inputmode="url" placeholder="Paste a YouTube or Shorts link" bind:value={ytDraft} aria-label="YouTube link" disabled={yt.busy} />
        <button type="button" onclick={pasteYouTube} disabled={yt.busy}>PASTE</button>
        <button type="submit" class="hot" disabled={yt.busy || !ytDraft.trim()}>{yt.busy ? "GETTING…" : "GET CAPTIONS"}</button>
      </form>
      <p class="dim small" class:warn={yt.warn}>{yt.note || "Copies the video's own captions (or YouTube's automatic ones) onto a YOUTUBE lane. Times follow the video, so load the same song as the track."}</p>

      <div class="panel-head">TRIGGERS</div>
      <p class="dim">
        Each rule fires an event by itself: <code>mv.on("name", …)</code> or <code>em:name</code>. It can also show a picture.
        {#if analysis}Track: about <b>{Math.round(analysis.bpm)}</b> BPM{#if tempoRange && tempoRange[0] !== tempoRange[1]}{" "}({tempoRange[0]}–{tempoRange[1]} along it){/if}.
          <button class="link" onclick={useDetectedTempo}>USE IT FOR THE GRID</button>{/if}
      </p>
      <ul class="rules">
        {#each project.triggers as r (r.id)}
          {@const fires = firesOf(r)}
          <li class:off={!r.on}>
            <span class="kind">{TRIGGER_LABEL[r.kind]}</span>
            {#if r.kind === "word"}
              <input class="word" bind:value={r.word} onchange={commit} placeholder="perfect, go" aria-label="Words" />
            {:else if r.kind === "bpm"}
              <input type="number" min="20" max="400" value={r.over} onchange={numberInput(r, "over", { min: 20, max: 400 })} aria-label="BPM" />
            {:else}
              <input type="number" min="1" max="100" value={r.over} onchange={numberInput(r, "over", { min: 1, max: 100 })} aria-label="Level percent" />%
            {/if}
            <label>FIRES <input class="ev" bind:value={r.type} onchange={commit} aria-label="Event name" /></label>
            <label>SHOW
              <select value={pictureValue(r)} onchange={(e) => setTriggerPicture(r, e.currentTarget.value)}>
                <option value="">NOTHING</option>
                {#each Object.entries(PICTURE_PRESETS) as [id, pre]}<option value={id}>{pre.name}</option>{/each}
                {#if pictureValue(r) === "own"}<option value="own">{r.picture.name || "PICTURE"}</option>{/if}
                {#each lanePictures as c (c.id)}<option value={c.id}>{c.name || "PICTURE"} @ {fmtTime(c.start)}</option>{/each}
              </select></label>
            {#if r.picture && r.kind === "bpm"}<span class="dim">WHILE OVER</span>
            {:else if r.picture}<label>FOR <input type="number" min="0.1" max="60" step="0.1" value={r.hold} onchange={numberInput(r, "hold", { min: 0.1, max: 60 })} aria-label="Seconds" />s</label>{/if}
            <span class="fires">
              {#if fires.length}
                {#each fires.slice(0, 6) as f (f.at)}<button class="link" onclick={() => seekTo(f.at)}>{fmtTime(f.at)}</button>{/each}
                {#if fires.length > 6}<span class="dim">+{fires.length - 6}</span>{/if}
              {:else}
                <span class="dim">{r.kind === "word" ? (r.word ? "not said in any subtitle yet" : "type a word") : r.kind === "loud" && !analysis ? "needs a track" : "doesn't fire"}</span>
              {/if}
            </span>
            <button class:on={!r.on} onclick={() => { r.on = !r.on; commit(); }} title="Turn off">{r.on ? "ON" : "OFF"}</button>
            <button class="x" onclick={() => removeTrigger(r)} aria-label="Delete rule">✕</button>
          </li>
        {:else}
          <li class="dim">No rules yet.</li>
        {/each}
      </ul>
      <div class="row wrap">
        {#each TRIGGER_KINDS as k}<button onclick={() => addTrigger(k)}>+ {TRIGGER_LABEL[k]}</button>{/each}
      </div>

      <div class="panel-head">AUDIO PARTY</div>
      <p class="dim">
        The visualizer from <a href="https://easierbycode.com/audio-party-vue/" target="_blank" rel="noopener">audio-party-vue</a>: lights, lips and stars that move
        with the music, 16 bars along the bottom. Bars turn gold while a BPM OVER rule is past its number. A rule can bring it on with SHOW AUDIO PARTY.
      </p>
      <div class="row wrap">
        <button class:on={!project.party} onclick={() => setParty(false)}>ON TRIGGERS</button>
        <button class:on={project.party} onclick={() => setParty(true)}>ALWAYS</button>
      </div>

      <div class="panel-head">HITS</div>
      <p class="dim">
        Listens for the track's drums: KICK in the lows, SNARE in the mids, HATS in the highs and FLASH on the biggest hits.
        SYNC writes them to an EVENTS lane named HITS (markers you can drag, mute or delete) and sets the BPM from them.
        Each fires <code>em:kick</code>, <code>em:snare</code>, <code>em:hat</code> or <code>em:flash</code>; on the ARCADE stage
        snares are punches, kicks are stomps, hats light the spots and flashes are specials. A TRIGGERS word rule that FIRES
        <code>snare</code>, <code>kick</code> or <code>flash</code> drives the fighters the same way.
        {#if analysis?.hits}Heard {HIT_TYPES.map((k) => `${analysis.hits[k].length} ${HIT_LABEL[k]}`).join(", ")}.{/if}
      </p>
      <div class="row wrap">
        {#each HIT_TYPES as k (k)}
          <button class:on={hitKinds[k]} onclick={() => (hitKinds[k] = !hitKinds[k])}>{HIT_LABEL[k]}</button>
        {/each}
        <button class="hot" onclick={() => syncHits()} disabled={!analysis?.hits}>SYNC HITS ▸ EVENTS</button>
        {#if !analysis}<span class="dim">{project.audio ? "Listening…" : "Load a track first."}</span>{/if}
      </div>

      <div class="panel-head">ARCADE</div>
      <p class="dim">
        An early-90s arcade street fight that moves to the track: two brawlers trade punches on its snares, stomp on its kicks and land
        specials on its biggest hits, each fist all the way out on the hit. The crowd jumps on the kicks, ROUND banners land on bar lines
        and the bars up top follow the loudness. With a HITS lane (or KICK / SNARE / FLASH events of your own) it plays those instead,
        so moving a marker moves the punch. 9:16 gets the tall stage. Watch it in <a href="?demo=c2">the C2 demo</a>.
      </p>
      <div class="row wrap">
        <button class:on={!project.arcade?.on} onclick={() => { project.arcade = { ...(project.arcade || {}), on: false }; commit(); }}>OFF</button>
        <button class:on={project.arcade?.on} onclick={() => { project.arcade = { title: project.title, artist: "", subtitle: "", ...(project.arcade || {}), on: true }; commit(); }}>ON</button>
      </div>

      <div class="panel-head">SPRITEX VISUALIZER</div>
      <p class="dim">
        A music visualizer made only of spriteX sprites: a hero sprite pumps on every kick, coin stacks rise like a spectrum (lows follow
        the kicks, mids the snares, highs the hats), sprites orbit once a bar and rain down on the snares, and the biggest hits flash and
        burst. With no track it follows the BPM grid. 9:16 gets the tall stage. Watch it in <a href="?demo=dough">the I Love the Dough demo</a>
        or <a href="?demo=lighter">the Lighter Boss demo</a> (PAINTINGS theme: a lighter boss throws fireballs on the snares).
      </p>
      <div class="row wrap">
        <button class:on={!project.viz?.on} onclick={() => { project.viz = { ...(project.viz || {}), on: false }; commit(); }}>OFF</button>
        <button class:on={project.viz?.on} onclick={() => { project.viz = { theme: "dough", title: project.title, artist: "", ...(project.viz || {}), on: true }; commit(); }}>ON</button>
      </div>
      {#if project.viz?.on}
        <div class="row wrap">
          {#each Object.entries(VIZ_THEMES) as [key, th] (key)}
            <button class:on={(project.viz.theme || "dough") === key} onclick={() => { project.viz = { ...project.viz, theme: key }; commit(); }}>{th.label}</button>
          {/each}
        </div>
        <label class="wide">TITLE <input type="text" bind:value={project.viz.title} onchange={commit} /></label>
        <label class="wide">ARTIST <input type="text" bind:value={project.viz.artist} onchange={commit} /></label>
      {/if}

      <div class="panel-head">PYRAMID SWARM</div>
      <p class="dim">
        The pyramid hero on a golden sun disc while mummies, sand ghouls, cursed pyramids, scarabs, cobras and jackal guards swarm him
        from every side, in step with the track: they lurch on the beats, the pyramids hop on the kicks, he shoots one down on every
        snare, every big hit sends a gold shockwave, and the song's last big hit blows up the whole swarm, then fireworks on the drums.
        9:16 gets the tall stage. Watch it in <a href="?demo=pyramid">the pyramid swarm demo</a>.
      </p>
      <div class="row wrap">
        <button class:on={!project.swarm?.on} onclick={() => { project.swarm = { ...(project.swarm || {}), on: false }; commit(); }}>OFF</button>
        <button class:on={project.swarm?.on} onclick={() => { project.swarm = { title: project.title, artist: "", ...(project.swarm || {}), on: true }; commit(); }}>ON</button>
      </div>
      {#if project.swarm?.on}
        <label class="wide">TITLE <input type="text" bind:value={project.swarm.title} onchange={commit} /></label>
        <label class="wide">ARTIST <input type="text" bind:value={project.swarm.artist} onchange={commit} /></label>
      {/if}

      <div class="panel-head">SPRITEX WORDS</div>
      <p class="dim">
        Every subtitle word, one at a time, each with its own sprite from spriteX (a word picks a sprite named after it when there is one).
        The gaps march the sprites no word took, and the end fills a wall with every sprite.
      </p>
      <div class="row wrap">
        <button class:on={!project.kinetic} onclick={() => { project.kinetic = false; commit(); }}>OFF</button>
        <button class:on={project.kinetic} onclick={() => { project.kinetic = true; commit(); }}>ON</button>
      </div>

      <div class="panel-head">WORD CLOUD</div>
      <p class="dim">
        A ranked list as a word cloud that builds to the beat: each item shown big, then flown into the cloud, #10 to #1 for every list,
        then the cloud breaks into its words. One item a line, <code>Title | Artist</code>, under <code># LIST NAME</code> headers, first line #1;
        <code>= TITLE</code> is the word in the middle. <code>?demo=2002</code> plays 2002's top 10 songs and games.
      </p>
      <div class="row wrap">
        <button class:on={!project.cloud?.on} onclick={() => setCloud(false)}>OFF</button>
        <button class:on={project.cloud?.on} onclick={() => setCloud(true)}>ON</button>
      </div>
      {#if project.cloud}
        <label class="wide">LIST <textarea rows="8" bind:value={project.cloud.text} onchange={commit}></textarea></label>
      {/if}
    </section>
  {/if}

  {#if menu === "live" && !guestMode}
    <section class="panel live-panel">
      <div class="panel-head">LIVE · REMOTE · DATA <button class="x" onclick={() => (menu = "")} aria-label="Close">✕</button></div>

      <div class="sect">SOUND FROM</div>
      <div class="row wrap">
        <label class="btn" title="An audio file on this device">♪ FILE<input type="file" accept="audio/*" onchange={(e) => (stopLive({ reload: false }), loadAudioFile(e))} hidden /></label>
        <form class="row grow" onsubmit={(e) => (e.preventDefault(), loadAudioURL(urlDraft))}>
          <input class="grow" type="url" placeholder="https://… .mp3" bind:value={urlDraft} aria-label="Track address" />
          <button type="submit" disabled={!urlDraft.trim()}>PLAY ADDRESS</button>
        </form>
      </div>
      <div class="row wrap">
        <button class="hot" onclick={() => goLive("device")} disabled={!support.display} title="Share a tab, window or screen with its sound">● DEVICE AUDIO</button>
        <select bind:value={inputId} onfocus={refreshDevices} aria-label="Audio input">
          <option value="">{support.phone ? "Microphone" : "Default input"}</option>
          {#each devices.inputs.filter((d) => d.id !== "default") as d (d.id)}<option value={d.id}>{d.loopback ? "⟲ " : ""}{d.label}</option>{/each}
        </select>
        <button class="hot" onclick={() => goLive("input")} disabled={!support.input}>● GO LIVE FROM INPUT</button>
        {#if live}<button onclick={() => stopLive()}>■ STOP LIVE</button>{/if}
      </div>
      <p class="dim small">
        {#if support.display}
          DEVICE AUDIO: pick a tab and turn on "Share tab audio" (Chrome or Edge). Sharing the entire screen shares the whole computer's sound on Windows and ChromeOS.
        {:else if support.phone}
          Phones don't let a page hear other apps, so DEVICE AUDIO isn't here. GO LIVE FROM INPUT uses the mic: hold it near the speaker, or open this on a computer.
        {:else}
          This browser doesn't share its sound with pages{support.firefox ? " (Firefox shares no audio)" : support.safari ? " (Safari doesn't)" : ""}. Use Chrome or Edge, or an input.
        {/if}
        A loopback input (⟲: Stereo Mix, BlackHole, a mixer's USB) is the computer's own output, from any app.
      </p>
      {#if live}
        <div class="live-now">
          <span class="rec-dot"></span><b>LIVE</b> <span class="dim">{live.label}</span>
          <span class="meter"><i style:width="{Math.round(liveLevel * 100)}%"></i></span>
          <span>{liveBpm ? `${Math.round(liveBpm)} BPM` : "BPM…"}</span>
          <span class="dim">K {liveHitCount.kick} · S {liveHitCount.snare} · H {liveHitCount.hat}</span>
        </div>
        <div class="row wrap">
          <label class="check"><input type="checkbox" bind:checked={liveFollow} /> GRID FOLLOWS THE TEMPO</label>
          <label class="check"><input type="checkbox" bind:checked={liveHits} /> KICK / SNARE / HAT EVENTS</label>
        </div>
        <p class="dim small">The playhead started when you went live; scrub it to line the subtitles up with what you hear. LOUD OVER and BPM OVER triggers fire on the live sound. ARCADE needs a loaded track.</p>
      {/if}

      {#if support.sink}
        <div class="sect">PLAY TO</div>
        <div class="row wrap">
          <select value={outputId} onfocus={refreshDevices} onchange={(e) => pickOutput(e.currentTarget.value)} aria-label="Audio output">
            <option value="">Default output</option>
            {#each devices.outputs.filter((d) => d.id !== "default") as d (d.id)}<option value={d.id}>{d.label}</option>{/each}
            {#if support.pickSink}<option value="pick">Choose…</option>{/if}
          </select>
          <span class="dim small">Where the track and the click play. Output names show after the page has used an input once.</span>
        </div>
      {/if}

      <div class="sect">DATA</div>
      <div class="row wrap">
        <label class="btn">♦ FILE: SRT / VTT / LRC / JSON<input type="file" accept=".json,.vtt,.srt,.lrc,application/json,text/vtt" onchange={importFile} hidden /></label>
        <form class="row grow" onsubmit={(e) => (e.preventDefault(), loadDataURL(dataDraft))}>
          <input class="grow" type="url" placeholder="https://… .srt or a YouTube link" bind:value={dataDraft} aria-label="Data address" />
          <button type="submit" disabled={!dataDraft.trim()}>ADD FROM ADDRESS</button>
        </form>
      </div>
      <div class="row wrap">
        <span class="dim small">SUBTITLES</span>
        <button class:on={project.subStyle !== "insta"} onclick={() => ((project.subStyle = "plain"), commit())}>PLAIN</button>
        <button class:on={project.subStyle === "insta"} onclick={() => ((project.subStyle = "insta"), commit())}>INSTA</button>
        <span class="dim small">INSTA lights each word as it's sung and pumps with the beat and the loudness.</span>
      </div>
      <p class="dim small">JSON can be a project, or just <code>{"{"}"triggers": […]{"}"}</code>, <code>{"{"}"cues": […]{"}"}</code> or timings <code>[{"{"}"at": 12.5, "type": "drop"{"}"}]</code>; those add to this project. In the address bar: <code>?track=ADDRESS&amp;data=ADDRESS</code>.</p>

      <div class="sect">REMOTE</div>
      {#if room}
        <div class="room">
          <span class="code">{room.code}</span>
          <a href={room.link} target="_blank" rel="noopener">{room.link.replace(/^https?:\/\//, "")}</a>
          <button onclick={shareRoom}>SHARE</button>
          <button onclick={closeRoom}>CLOSE ROOM</button>
          <span class="dim small">{roomGuests ? `${roomGuests} remote${roomGuests === 1 ? "" : "s"} have pressed something` : "Open the link on a phone or another screen."}</span>
        </div>
        <p class="dim small">Remotes show the stage in step and can play, pause, skip and fire. Sound stays here, except a track played from an address, which a remote can play too. Pictures kept only in this browser don't go to remotes.</p>
      {:else}
        <div class="row wrap">
          <button onclick={startRoom} disabled={roomBusy}>{roomBusy ? "OPENING…" : "OPEN A ROOM"}</button>
          <span class="dim small">Phones and other screens join with a code to follow and drive this player.</span>
        </div>
      {/if}
    </section>
  {/if}

  <main class="top">
    <section class="stage-wrap">
      <div
        class="stage"
        bind:this={stageEl}
        style:aspect-ratio={stageRatio}
        style:width="min(100%, calc(var(--stage-h) * {aspectNum}))"
        style:--pulse={playing ? 1 - beatPhase : 0}
        data-flash={flash % 2}
      >
        {#if project.kinetic}<Kinetic {t} {project} {analysis} {duration} hot={tempoHot} />{/if}
        {#if project.cloud?.on}<WordCloud {t} {project} {analysis} {duration} />{/if}
        <Party analyser={rendering ? renderAnalyser : (liveParty ?? analyser)} clock={rendering ? t : null} backdrop={!project.kinetic && !project.cloud?.on && !project.arcade?.on && !project.viz?.on && !project.swarm?.on} active={partyOn} hot={tempoHot} bpm={partyOn ? (live ? liveBpm : analysis ? bpmNow : 0) : 0} {playing} />
        {#if project.arcade?.on}<Arcade {t} {project} {analysis} cues={arcadeCues} />{/if}
        {#if project.viz?.on}<Visualizer {t} {project} {analysis} />{/if}
        {#if project.viz?.on && project.audio?.standIn && !playing && !rendering}
          <label class="viz-load">♪ LOAD YOUR COPY OF THE SONG<input type="file" accept="audio/*" onchange={loadAudioFile} hidden /></label>
        {/if}
        {#if project.swarm?.on}<Swarm {t} {project} {analysis} />{/if}
        {#each onStage as c (c.id)}
          {@const url = resolveSrc(c.src)}
          {#if url && c.crop}
            <!-- A cut from a bigger sheet (an atlas), read in place: frames side by side inside crop. -->
            {@const n = Math.max(1, Math.floor(c.frames || 1))}
            {@const fw = c.crop.w / n}
            {@const f = frameAt(c, t)}
            <div
              class="pic crop"
              style:left="{c.x * 100}%"
              style:top="{c.y * 100}%"
              style:width={c.fit === "fill" ? "100cqw" : c.fit === "cover" ? `max(100cqw, calc(100cqh * ${fw / c.crop.h}))` : `${c.scale * 100}%`}
              style:height={c.fit === "fill" ? "100cqh" : null}
              style:aspect-ratio={c.fit === "fill" ? null : `${fw} / ${c.crop.h}`}
            >
              <img
                src={url}
                alt={c.name}
                style:width="{((c.sheet?.w || c.crop.w) / fw) * 100}%"
                style:height={c.fit === "fill" ? `${((c.sheet?.h || c.crop.h) / c.crop.h) * 100}%` : null}
                style:left="{(-(c.crop.x + f * fw) / fw) * 100}%"
                style:top="{(-c.crop.y / c.crop.h) * 100}%"
              />
            </div>
          {:else if url}
            {@const n = Math.max(1, Math.floor(c.frames || 1))}
            <div class="pic" style:left="{c.x * 100}%" style:top="{c.y * 100}%" style:width="{c.scale * 100}%">
              <img
                src={url}
                alt={c.name}
                style:width="{n * 100}%"
                style:transform="translateX({(-100 * frameAt(c, t)) / n}%)"
              />
            </div>
          {/if}
        {/each}
        {#key flash}<div class="flash" class:go={flash > 0}></div>{/key}
        <div class="toasts">
          {#each toasts as toast (toast.id)}<span class="toast">{toast.type}</span>{/each}
        </div>
        <div class="hud" class:gone={rendering}>
          <span class="beat-dot" class:down={Math.floor(beatNow) % (project.beatsPerBar || 4) === 0}></span>
          {beatNow >= 0 ? barBeat(project, t) : "-"}
        </div>
        {#if demoOn && !rendering}
          <div class="calls" class:strip={project.kinetic} aria-hidden="true">
            <div class="calls-head">mv.on(…)</div>
            {#each CALL_TYPES as ty (ty)}
              {#key calls[ty]}
                <div class="call" class:fired={calls[ty] > 0}><span>{ty}</span><b>{calls[ty] || 0}</b></div>
              {/key}
            {/each}
            {#if lastCall}<div class="call-last">{lastCall.type}: {lastCall.text}</div>{/if}
          </div>
        {/if}
        {#if demo && demoGate && project.id === C2_ID}
          <button class="demo-gate" onclick={demoTap}>
            <b>▶ PLAY C2</b>
            <span>Your browser wants one tap before it plays sound.</span>
          </button>
        {/if}
        {#if demoOn && demoGate}
          <button class="demo-gate" onclick={demoTap}>
            <b>▶ PLAY MIDAS</b>
            <span>Your browser wants one tap before it plays sound.</span>
          </button>
        {/if}
        {#if demo && project.id === SWARM_ID && swarmMuted}
          <button class="demo-gate swarm-sound" onclick={swarmUnmute}>
            <b>♪ TAP FOR SOUND</b>
            <span>The swarm is playing. Your browser wants one tap before it plays sound.</span>
          </button>
        {/if}
        {#if demo && project.id === SWARM_ID && swarmTap}
          <button class="demo-gate" onclick={swarmUnmute}>
            <b>▶ PLAY PYRAMID SWARM</b>
            <span>Your browser wants one tap before it plays.</span>
          </button>
        {/if}
        {#if live || (guestMode && guestState?.live)}<div class="live-badge"><span class="rec-dot"></span>LIVE</div>{/if}
        {#if subtitle && !project.kinetic && instaWords}
          {#key subtitle.id}
            <div class="sub insta" style:--lv={levelNow.toFixed(3)} style:--bp={playing ? (1 - beatPhase).toFixed(3) : 0}>
              {#if subtitle.who}<b>{subtitle.who}</b>{/if}
              <span class="line">{#each instaWords as w (w.i)}<span class="w" class:sung={w.sung} class:now={w.now}>{w.w}</span>{" "}{/each}</span>
            </div>
          {/key}
        {:else if subtitle && !project.kinetic}
          <div class="sub">
            {#if subtitle.who}<b>{subtitle.who}</b>{/if}
            <span>{subtitle.text}</span>
          </div>
        {:else if !project.lanes.some((l) => l.clips.length) && !playing && !project.viz?.on && !project.swarm?.on}
          <div class="hint">{#if project.audio}TAP + ON A LANE<br />OR PRESS M WHILE IT PLAYS{:else}LOAD A TRACK · TAP + ON A LANE<br />OR OPEN THE DEMO{/if}</div>
        {/if}
      </div>
    </section>

    <aside class="inspector">
      {#if selClip && selLane}
        <div class="panel-head">
          {KIND_GLYPH[selLane.kind]} {selLane.kind === "event" ? "EVENT" : selLane.kind === "image" ? "PICTURE" : "SUBTITLE"}
          <span class="dim">· {selLane.name}</span>
        </div>
        <div class="fields">
          <label>START <input type="number" step="0.01" min="0" value={selClip.start} onchange={numberInput(selClip, "start", { min: 0 })} /></label>
          <label>{selLane.kind === "event" ? "HOLD" : "LENGTH"} <input type="number" step="0.01" min="0" value={selClip.len} onchange={numberInput(selClip, "len", { min: 0 })} /></label>
          <span class="dim beats">BAR {barBeat(project, selClip.start)} · {(selClip.len / beatLen(project)).toFixed(2)} BEATS</span>

          {#if selLane.kind === "subtitle"}
            <label class="wide">WHO <input bind:value={selClip.who} onchange={commit} placeholder="Speaker (optional)" /></label>
            <label class="wide">TEXT <textarea rows="2" bind:value={selClip.text} onchange={commit}></textarea></label>
          {:else if selLane.kind === "image"}
            <div class="wide row wrap">
              <label class="btn">UPLOAD<input type="file" accept="image/*" onchange={pictureFile} hidden /></label>
              <button onclick={openLibrary}>LIBRARY</button>
              {#if selClip.src}{@const u = resolveSrc(selClip.src)}{#if u}<img class="thumb" src={u} alt="" />{/if}{/if}
            </div>
            <label class="wide">URL <input value={selClip.src?.startsWith("idb:") || selClip.src?.startsWith("sprite:") ? "" : selClip.src} placeholder={selClip.src ? selClip.name : "https://… or upload"} onchange={(e) => { selClip.src = e.currentTarget.value.trim(); selClip.name ||= selClip.src.split("/").pop(); commit(); }} /></label>
            <label>X <input type="range" min="0" max="1" step="0.01" bind:value={selClip.x} onchange={commit} /></label>
            <label>Y <input type="range" min="0" max="1" step="0.01" bind:value={selClip.y} onchange={commit} /></label>
            <label class="wide">SIZE <input type="range" min="0.05" max="1.5" step="0.01" bind:value={selClip.scale} onchange={commit} /></label>
            <label>FRAMES <input type="number" min="1" max="64" step="1" value={selClip.frames || 1} onchange={numberInput(selClip, "frames", { min: 1, max: 64 })} title="A sprite sheet: how many frames side by side" /></label>
            <label>FPS <input type="number" min="1" max="60" step="1" value={selClip.fps || 8} onchange={numberInput(selClip, "fps", { min: 1, max: 60 })} /></label>
          {:else}
            <label class="wide">NAME <input bind:value={selClip.type} onchange={commit} placeholder="drop, flash, cut…" /></label>
            {#if RESERVED.has(selClip.type?.trim())}<p class="warn wide">"{selClip.type}" is the timeline's own; it fires as "{eventName(selClip.type)}".</p>{/if}
            <label class="wide">DATA <textarea rows="2" bind:value={selClip.data} onchange={commit} placeholder={'{"color": "#f0f"}'}></textarea></label>
            <p class="dim wide">Fires <code>em:{eventName(selClip.type)}</code> · <code>mv.on("{eventName(selClip.type)}", …)</code></p>
          {/if}
        </div>
        <div class="row wrap">
          <button onclick={() => seekTo(selClip.start)}>GO TO</button>
          <button onclick={duplicateSelected}>DUPLICATE</button>
          <button class="danger" onclick={deleteSelected}>DELETE</button>
        </div>
      {:else}
        <div class="panel-head">PROJECT</div>
        <div class="fields">
          <label>BEATS/BAR <input type="number" min="1" max="16" value={project.beatsPerBar} onchange={numberInput(project, "beatsPerBar", { min: 1, max: 16 })} /></label>
          <label>GRID START <input type="number" step="0.001" min="0" value={project.offset} onchange={numberInput(project, "offset", { min: 0 })} /></label>
          <label>LENGTH {#if audioDuration}<span class="dim">(TRACK)</span>{/if}
            <input type="number" min="1" step="1" value={round(duration)} disabled={audioDuration > 0} onchange={numberInput(project, "duration", { min: 1 })} /></label>
          <label>SCREEN
            <select bind:value={project.aspect} onchange={commit}>
              {#each ASPECTS as a}<option value={a}>{a === "256:480" ? "256×480" : a}</option>{/each}
            </select></label>
          <label class="wide">MARK NAME <input bind:value={markName} placeholder="hit" /></label>
        </div>
        <p class="dim">Tap a clip to edit it. Tap empty lane to move the playhead, double-tap to add. M drops a MARK while playing.</p>
      {/if}
    </aside>
  </main>

  {#if menu === "library"}
    <section class="panel lib">
      <div class="panel-head">ASSET LIBRARY <button class="x" onclick={() => (menu = "")} aria-label="Close">✕</button></div>
      <input placeholder="Filter" bind:value={library.filter} />
      {#if library.state === "loading"}<p class="dim">Loading…</p>
      {:else if library.state !== "ready"}<p class="warn">{library.state}</p>
      {:else}
        <div class="assets">
          {#each shownAssets as a (a.name)}
            <button class="asset" onclick={() => pickAsset(a)} title={a.name}>
              {#await spriteURL(a.frames[0]) then u}{#if u}<img src={u} alt="" />{/if}{/await}
              <span>{a.name}</span>
            </button>
          {/each}
        </div>
      {/if}
    </section>
  {/if}

  {#if guestMode}
    <div class="remote-bar">
      <div class="remote-head">
        <span class="code">REMOTE {remoteCode}</span>
        <span class="dim">{guestStatus || (guestState?.live ? `LIVE · ${guestState.source?.name ?? ""}` : guestState?.source?.name ?? "")}</span>
        <span class="clock">{fmtTime(t)}</span>
      </div>
      <div class="row wrap">
        <button class="icon" onclick={() => guestSend({ type: "nudge", by: -10 })} aria-label="Back 10 seconds">−10</button>
        <button class="icon play" onclick={() => guestSend({ type: guestState?.playing ? "pause" : "play" })} aria-label={guestState?.playing ? "Pause" : "Play"}>{guestState?.playing ? "❚❚" : "▶"}</button>
        <button class="icon" onclick={() => guestSend({ type: "nudge", by: 10 })} aria-label="Forward 10 seconds">+10</button>
        <button class:on={guestSound} onclick={guestSoundToggle} disabled={!guestState?.source?.url}>♪ SOUND HERE</button>
        <button class:on={!!liveParty} onclick={guestHear} disabled={!support.input} title="The mic drives the visualizer and the INSTA subtitles">🎤 HEAR THE ROOM</button>
      </div>
      <div class="row wrap fires">
        {#each guestFires as f (f.id)}<button class="hot" onclick={() => guestSend({ type: "fire", name: f.id })}>{f.label}</button>{/each}
      </div>
    </div>
  {/if}

  <div class="transport">
    <div class="group">
      <button class="icon" onclick={rewind} aria-label="Back to start">⏮</button>
      <button class="icon play" onclick={toggle} aria-label={playing ? "Pause" : "Play"}>{playing ? "❚❚" : "▶"}</button>
      <span class="clock">{fmtTime(t)}<small> / {fmtTime(duration)}</small></span>
    </div>
    <div class="group">
      <label class="bpm">BPM <input type="number" min="20" max="400" step="0.1" value={project.bpm} onchange={numberInput(project, "bpm", { min: 20, max: 400 })} /></label>
      <button onclick={tapTempo} title="Tap along to set the BPM">TAP</button>
      <button onclick={setDownbeat} title="Make the playhead a beat: lines the grid up with the track">◇ GRID</button>
      <button class:on={metronome} onclick={() => (metronome = !metronome)} title="Click on every beat">CLICK</button>
    </div>
    <div class="group">
      <label>SNAP
        <select bind:value={project.snap} onchange={commit}>
          {#each SNAPS as s}<option value={s.id}>{s.label}</option>{/each}
        </select></label>
      <button class="icon" onclick={() => zoom(1 / 1.5)} aria-label="Zoom out">−</button>
      <button class="icon" onclick={() => zoom(1.5)} aria-label="Zoom in">+</button>
    </div>
    <div class="group">
      <label class="btn" class:hot={project.audio?.standIn} title="Load an audio file">♪ {project.audio?.standIn ? "LOAD YOUR SONG" : project.audio ? "TRACK" : "LOAD TRACK"}<input type="file" accept="audio/*" onchange={loadAudioFile} hidden /></label>
      {#if project.audio}<button class="icon" onclick={removeAudio} aria-label="Remove track">✕</button>{/if}
      <button class:on={menu === "auto"} onclick={() => (menu = menu === "auto" ? "" : "auto")} title="Automatic subtitles and triggers">⚡ AUTO</button>
      <button class="hot" onclick={mark} title="Drop an event on the playhead (M)">● MARK</button>
    </div>
  </div>

  <section class="timeline" bind:this={scroller}>
    <div class="content" style:width="calc(var(--hw) + {contentW}px)">
      <div class="row ruler-row">
        <div class="lane-head corner">{project.audio ? "" : ""}</div>
        <div
          class="ruler"
          style:width="{contentW}px"
          onpointerdown={rulerDown}
          onpointermove={rulerMove}
          onpointerup={() => (gesture = null)}
          role="slider"
          aria-label="Playhead"
          aria-valuemin="0"
          aria-valuemax={duration}
          aria-valuenow={t}
          tabindex="-1"
        >
          {#each bars as b (b.i)}<span class="tick" class:labeled={b.label} style:left="{b.x}px">{b.label}</span>{/each}
        </div>
      </div>

      <div class="row audio-row">
        <div class="lane-head">
          <span class="glyph">♪</span><span class="name">{project.audio?.name ?? "NO TRACK"}</span>
        </div>
        <div class="audio-body" style:width="{contentW}px">
          {#if wavePath}
            <svg viewBox="0 0 {peaks.length} 100" preserveAspectRatio="none" style:width="{audioDuration * pps}px"><path d={wavePath} /></svg>
          {:else if audioState}
            <span class="dim pad">{audioState === "loading" ? "LOADING…" : audioState}</span>
          {/if}
        </div>
      </div>

      {#each project.lanes as lane, li (lane.id)}
        <div class="row lane-row" class:muted={lane.muted}>
          <div class="lane-head" class:hot={selLane?.id === lane.id}>
            <span class="glyph k-{lane.kind}">{KIND_GLYPH[lane.kind]}</span>
            <input class="name" bind:value={lane.name} onchange={commit} aria-label="Lane name" />
            <span class="tools">
              <button onclick={() => addClip(lane)} title="Add a clip at the playhead" aria-label="Add clip">+</button>
              <button onclick={() => { lane.muted = !lane.muted; commit(); }} class:on={lane.muted} title="Mute lane" aria-label="Mute">M</button>
              <button onclick={() => moveLane(lane, -1)} disabled={li === 0} aria-label="Move up">▲</button>
              <button onclick={() => removeLane(lane)} aria-label="Delete lane">✕</button>
            </span>
            <button class="add-tiny" onclick={() => addClip(lane)} aria-label="Add clip">+</button>
          </div>
          <div
            class="lane-body k-{lane.kind}"
            style:width="{contentW}px"
            style:--beat="{beatPx}px"
            style:--bar="{barPx}px"
            style:--off="{(project.offset || 0) * pps}px"
            onpointerdown={(e) => laneTap(e, lane)}
            onpointerup={laneTapUp}
            ondblclick={(e) => laneDouble(e, lane)}
            role="presentation"
          >
            {#each lane.clips as c (c.id)}
              <div
                class="clip k-{lane.kind}"
                class:point={lane.kind === "event" && !c.len}
                class:sel={sel?.clip === c.id}
                style:left="{c.start * pps}px"
                style:width={lane.kind === "event" && !c.len ? null : `${Math.max(8, c.len * pps)}px`}
                onpointerdown={(e) => clipDown(e, lane, c, "move")}
                onpointermove={clipMove}
                onpointerup={clipUp}
                onpointercancel={clipUp}
                role="button"
                tabindex="-1"
                title={clipLabel(lane, c)}
              >
                {#if lane.kind === "image" && resolveSrc(c.src)}<img src={resolveSrc(c.src)} alt="" />{/if}
                <span class="label">{clipLabel(lane, c)}</span>
                {#if !(lane.kind === "event" && !c.len)}
                  <span
                    class="grip"
                    onpointerdown={(e) => clipDown(e, lane, c, "size")}
                    onpointermove={clipMove}
                    onpointerup={clipUp}
                    onpointercancel={clipUp}
                    role="separator"
                    aria-label="Resize"
                  ></span>
                {/if}
              </div>
            {/each}
          </div>
        </div>
      {/each}

      {#if project.triggers.length}
        <div class="row lane-row trig-row">
          <div class="lane-head">
            <span class="glyph k-event">⚡</span><span class="name">TRIGGERS</span>
            <span class="tools"><button onclick={() => (menu = "auto")} title="Edit the rules" aria-label="Edit triggers">✎</button></span>
          </div>
          <div class="lane-body k-trig" style:width="{contentW}px" style:--beat="{beatPx}px" style:--bar="{barPx}px" style:--off="{(project.offset || 0) * pps}px">
            {#each autoSpans as e (e.id)}
              <span class="trig-pic" class:party={e.show === "party"} style:left="{e.at * pps}px" style:width="{Math.max(4, e.for * pps)}px"></span>
            {/each}
            {#each autoFires as e, i (e.trigger + i)}
              <button class="trig" style:left="{e.at * pps}px" onclick={() => seekTo(e.at)} title="{e.type} at {fmtTime(e.at)}{e.word ? ` (“${e.word}”)` : ""}"><span>{e.type}</span></button>
            {/each}
          </div>
        </div>
      {/if}

      <div class="row add-row">
        <div class="lane-head">
          <select bind:value={addKind} aria-label="Lane kind">
            {#each KINDS as k}<option value={k}>{KIND_GLYPH[k]} {KIND_LABEL[k]}</option>{/each}
          </select>
          <button onclick={addLane} aria-label="Add lane">+ LANE</button>
        </div>
      </div>

      <div class="playhead" style:left="calc(var(--hw) + {t * pps}px)"></div>
    </div>
  </section>
</div>

<style>
  :global(html), :global(body) {
    margin: 0;
    background: var(--bg);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: var(--t-body-fixed);
  }
  :global(*) { box-sizing: border-box; }

  .mv {
    --hw: 132px;
    --lane-h: 44px;
    --stage-h: 46vh;
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    padding-bottom: env(safe-area-inset-bottom);
  }

  button, .btn, select, input, textarea {
    font: inherit;
    color: var(--ink);
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 3px;
  }
  button, .btn {
    font-family: var(--font-display);
    font-size: var(--t-micro-fixed);
    letter-spacing: .14em;
    text-transform: uppercase;
    padding: 6px 9px;
    cursor: pointer;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 30px;
  }
  button:hover, .btn:hover { border-color: var(--line-hi); background: var(--surface-hi); }
  button:disabled { opacity: .35; cursor: default; }
  button.on { background: var(--accent-deep); border-color: var(--accent); color: var(--ink-hi); }
  button.hot, .btn.hot { border-color: var(--accent); color: var(--accent); }
  button.danger { border-color: var(--error); color: var(--error); }
  button.icon { min-width: 32px; justify-content: center; font-size: var(--t-small-fixed); }
  button.link { background: none; border: 0; padding: 0; text-align: left; letter-spacing: .08em; color: var(--accent); }
  button.x { margin-left: auto; padding: 2px 7px; min-height: 22px; }
  input, select, textarea { padding: 5px 6px; min-width: 0; }
  input[type="range"] { padding: 0; accent-color: var(--accent); background: none; border: 0; }
  input:focus, select:focus, textarea:focus, button:focus-visible { outline: 1px solid var(--select); outline-offset: 1px; }
  code, pre { font-family: var(--font-mono); color: var(--accent); }
  pre { background: var(--shade); border: 1px solid var(--line); padding: 8px; overflow: auto; font-size: var(--t-small-fixed); margin: 6px 0; }
  .dim { color: var(--ink-dim); }
  .warn { color: var(--warn); margin: 0; }
  .row { display: flex; gap: 6px; align-items: center; }
  .wrap { flex-wrap: wrap; }

  /* ---- header */
  .bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
    flex-wrap: wrap;
  }
  .brand { font-family: var(--font-display); letter-spacing: .2em; font-size: var(--t-head-fixed); display: flex; gap: 6px; }
  .logo { color: var(--accent); text-shadow: 0 0 10px var(--accent-glow); }
  .title { flex: 1 1 140px; font-family: var(--font-display); letter-spacing: .1em; text-transform: uppercase; font-size: var(--t-small-fixed); }
  .menu { display: flex; gap: 4px; flex-wrap: wrap; }
  .saved { font-size: var(--t-micro-fixed); color: var(--ok); letter-spacing: .1em; min-width: 4em; }
  .saved.bad { color: var(--error); }
  .notice { background: var(--accent-deep); color: var(--ink-hi); padding: 6px 10px; font-size: var(--t-small-fixed); }
  .export-bar { height: 8px; background: var(--shade); border: 1px solid var(--line); }
  .export-bar i { display: block; height: 100%; background: var(--accent); }

  .panel { border-bottom: 1px solid var(--line); background: var(--surface); padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; max-height: 60vh; overflow: auto; }
  .panel-head { font-family: var(--font-display); letter-spacing: .16em; font-size: var(--t-micro-fixed); color: var(--accent); display: flex; align-items: center; gap: 6px; }
  .panel p { margin: 0; line-height: 1.5; }
  .saved-list, .log { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .saved-list li { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 4px 0; border-bottom: 1px solid var(--line); }
  .saved-list li.current .link { color: var(--select); }
  .log li { font-size: var(--t-small-fixed); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .log b { color: var(--accent); font-weight: normal; }
  .assets { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 6px; }
  .asset { flex-direction: column; height: auto; padding: 4px; letter-spacing: .04em; }
  .asset img { width: 56px; height: 56px; object-fit: contain; image-rendering: pixelated; }
  .asset span { font-size: 8px; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }

  /* ---- stage + inspector */
  .top { display: flex; gap: 10px; padding: 10px; align-items: flex-start; }
  .stage-wrap { flex: 1 1 auto; display: flex; justify-content: center; min-width: 0; }
  .stage {
    position: relative;
    background: #000;
    border: 1px solid var(--line);
    overflow: hidden;
    box-shadow: 0 0 calc(var(--pulse, 0) * 24px) var(--accent-glow);
    container-type: size;
  }
  .pic { position: absolute; transform: translate(-50%, -50%); overflow: hidden; pointer-events: none; }
  .pic img { display: block; max-width: none; image-rendering: pixelated; }
  .pic.crop img { position: absolute; }
  .rules { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .rules li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 4px 0; border-bottom: 1px solid var(--line); }
  .rules li.off { opacity: .55; }
  .rules .kind { font-family: var(--font-display); font-size: var(--t-micro-fixed); letter-spacing: .12em; color: var(--select); min-width: 7em; }
  .rules input[type="number"] { width: 4.5em; }
  .rules input.word { width: 10em; }
  .rules input.ev { width: 6em; }
  .rules .fires { display: flex; gap: 4px; flex-wrap: wrap; flex: 1 1 8em; }
  .auto progress { width: 100%; accent-color: var(--accent); }
  .lane-body.k-trig { position: relative; }
  .trig-pic { position: absolute; top: 0; bottom: 0; background: var(--warn); opacity: .22; pointer-events: none; }
  .trig-pic.party { background: #ffd23c; opacity: .3; }
  .vtt summary { cursor: pointer; color: var(--accent); margin: 6px 0; }
  .vtt pre { max-height: 40vh; }
  .trig { position: absolute; top: 50%; width: 22px; height: 22px; margin: -11px 0 0 -11px; padding: 0; border: 0; background: none; min-height: 0; }
  .trig::before { content: ""; position: absolute; inset: 4px; transform: rotate(45deg); background: var(--accent); border: 1px solid var(--bg); }
  .trig span { position: absolute; left: 18px; top: 0; font-size: 9px; color: var(--accent); text-transform: uppercase; letter-spacing: .08em; white-space: nowrap; pointer-events: none; text-shadow: 0 0 3px var(--bg); }
  .flash { position: absolute; inset: 0; background: var(--ink-hi); opacity: 0; pointer-events: none; }
  .flash.go { animation: flash .25s ease-out; }
  @keyframes flash { from { opacity: .35; } to { opacity: 0; } }
  .toasts { position: absolute; top: 6px; left: 6px; display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
  .toast { font-family: var(--font-display); font-size: max(8px, 3.4cqh); letter-spacing: .14em; text-transform: uppercase; color: var(--select-ink); background: var(--select); padding: 2px 6px; animation: pop .9s ease-out forwards; }
  @keyframes pop { 0% { transform: scale(1.3); } 20% { transform: scale(1); } 80% { opacity: 1; } 100% { opacity: 0; } }
  .hud.gone { display: none; }
  .hud { position: absolute; top: 6px; right: 8px; font-family: var(--font-display); font-size: max(8px, 3.6cqh); letter-spacing: .12em; color: var(--ink); display: flex; gap: 5px; align-items: center; text-shadow: 0 0 4px #000; }
  .beat-dot { width: .7em; height: .7em; border-radius: 50%; background: var(--accent); opacity: calc(.25 + var(--pulse, 0) * .75); }
  .beat-dot.down { background: var(--select); }
  .sub { position: absolute; left: 4%; right: 4%; bottom: 6%; text-align: center; font-size: max(8px, 6cqh); line-height: 1.3; text-shadow: 0 0 3px #000, 0 2px 0 #000; display: flex; flex-direction: column; align-items: center; gap: 2px; }
  .sub b { font-family: var(--font-display); font-size: .6em; letter-spacing: .18em; color: var(--accent); }
  .sub span { background: rgba(0, 0, 0, .55); padding: 2px 8px; color: #fff; }
  .calls { position: absolute; top: 14%; right: 8px; display: flex; flex-direction: column; gap: 2px; align-items: stretch; font-family: var(--font-display); font-size: max(7px, 2.8cqh); letter-spacing: .1em; text-transform: uppercase; color: var(--ink); text-shadow: 0 0 3px #000; pointer-events: none; z-index: 2; min-width: 9em; max-width: 42%; }
  /* Under SPRITEX WORDS the counters sit in a strip under the top line, clear of the big sprite. */
  .calls.strip { top: 11%; left: 3%; right: 3%; max-width: none; min-width: 0; flex-direction: row; flex-wrap: wrap; gap: 2px 8px; font-size: max(6px, 2cqh); opacity: .85; }
  .calls.strip .calls-head, .calls.strip .call-last { display: none; }
  .calls-head { color: var(--accent); text-transform: none; letter-spacing: .04em; }
  .call { display: flex; justify-content: space-between; gap: 8px; background: rgba(0, 0, 0, .5); padding: 1px 5px; opacity: .55; }
  .call.fired { opacity: 1; animation: call-hit .45s ease-out; }
  .call b { font-weight: normal; color: var(--accent); }
  .call.fired b { animation: call-b .45s ease-out; }
  @keyframes call-b { from { color: var(--select-ink); } }
  .call-last { background: rgba(0, 0, 0, .5); padding: 1px 5px; text-transform: none; letter-spacing: .02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  @keyframes call-hit { from { background: var(--select); color: var(--select-ink); } to { background: rgba(0, 0, 0, .5); } }
  .demo-gate { position: absolute; inset: 0; z-index: 3; display: grid; place-content: center; grid-template-columns: minmax(0, 1fr); white-space: normal; gap: 8px; padding: 0 6%; text-align: center; background: rgba(0, 0, 0, .6); border: 0; color: var(--ink-hi); cursor: pointer; font: inherit; }
  .demo-gate b { font-family: var(--font-display); font-size: max(12px, min(7cqh, 9cqw)); letter-spacing: .14em; color: var(--accent); }
  .demo-gate span { font-size: max(9px, min(3.4cqh, 4.4cqw)); color: var(--ink); }
  .demo-gate.swarm-sound { inset: auto 0 0 0; height: auto; padding: 8px 6% 10px; background: rgba(0, 0, 0, .55); }
  .viz-load {
    position: absolute; left: 50%; bottom: 12%; transform: translateX(-50%); z-index: 5; cursor: pointer;
    padding: 10px 14px; border: 2px solid #ffd34d; background: rgba(4, 20, 11, .88); color: #ffd34d;
    font-family: var(--font-display); font-size: max(10px, 3.2cqh); letter-spacing: .12em; white-space: nowrap;
    box-shadow: 0 0 18px rgba(255, 211, 77, .35);
  }
  .viz-load:hover { background: rgba(11, 58, 30, .95); }
  .hint { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; font-family: var(--font-display); font-size: max(8px, 4cqh); letter-spacing: .16em; color: var(--ink-dim); line-height: 1.8; padding: 8px; }

  .inspector { flex: 0 0 290px; background: var(--surface); border: 1px solid var(--line); padding: 8px; display: flex; flex-direction: column; gap: 8px; max-height: 46vh; overflow: auto; }
  .fields { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .fields label { display: flex; flex-direction: column; gap: 3px; font-family: var(--font-display); font-size: var(--t-micro-fixed); letter-spacing: .12em; color: var(--ink-dim); min-width: 0; }
  .fields .wide { grid-column: 1 / -1; }
  .fields .beats { grid-column: 1 / -1; font-size: var(--t-micro-fixed); }
  .inspector p { margin: 0; font-size: var(--t-small-fixed); line-height: 1.5; }
  .thumb { height: 30px; image-rendering: pixelated; border: 1px solid var(--line); }
  textarea { resize: vertical; font-family: var(--font-mono); }
  textarea.words { width: 100%; min-height: 6.5em; box-sizing: border-box; }

  /* ---- transport */
  .transport { display: flex; flex-wrap: wrap; gap: 6px 14px; padding: 6px 10px; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); background: var(--surface); align-items: center; }
  .group { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; }
  .group label { display: flex; gap: 4px; align-items: center; font-family: var(--font-display); font-size: var(--t-micro-fixed); letter-spacing: .12em; color: var(--ink-dim); }
  .bpm input { width: 66px; }
  .play { background: var(--accent-deep); border-color: var(--accent); }
  .clock { font-size: var(--t-head-fixed); letter-spacing: .05em; min-width: 9ch; font-variant-numeric: tabular-nums; }
  .clock small { color: var(--ink-dim); font-size: var(--t-small-fixed); }

  /* ---- timeline */
  .timeline { flex: 1 1 auto; overflow: auto; position: relative; min-height: 200px; background: var(--bg); overscroll-behavior-x: contain; }
  .content { position: relative; min-height: 100%; }
  .timeline .row { gap: 0; align-items: stretch; }
  .lane-head {
    position: sticky;
    left: 0;
    z-index: 3;
    width: var(--hw);
    flex: 0 0 var(--hw);
    background: var(--surface);
    border-right: 1px solid var(--line-hi);
    border-bottom: 1px solid var(--line);
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 4px;
    min-height: var(--lane-h);
    flex-wrap: wrap;
  }
  .lane-head.hot { background: var(--surface-hi); }
  .lane-head .name { flex: 1 1 60px; min-width: 0; background: none; border: 0; font-family: var(--font-display); font-size: var(--t-micro-fixed); letter-spacing: .1em; padding: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink); }
  .lane-head .tools { display: flex; gap: 2px; }
  .lane-head .tools button, .add-tiny { min-height: 20px; padding: 1px 5px; font-size: 9px; letter-spacing: 0; }
  .add-tiny { display: none; }
  .glyph { font-family: var(--font-display); color: var(--accent); width: 1.2em; text-align: center; }
  .glyph.k-subtitle { color: var(--info); }
  .glyph.k-image { color: var(--warn); }
  .glyph.k-event { color: var(--select); }

  .ruler-row { position: sticky; top: 0; z-index: 5; }
  .corner { min-height: 24px; z-index: 6; }
  .ruler { position: relative; height: 24px; background: var(--surface); border-bottom: 1px solid var(--line-hi); cursor: ew-resize; touch-action: none; }
  .tick { position: absolute; top: 12px; bottom: 0; border-left: 1px solid var(--line-hi); font-size: 9px; color: var(--ink-dim); padding-left: 2px; line-height: 1; }
  .tick.labeled { top: 2px; color: var(--ink); }

  .audio-body { position: relative; height: 40px; border-bottom: 1px solid var(--line); }
  .audio-row .lane-head { min-height: 40px; }
  .audio-body svg { position: absolute; left: 0; top: 0; height: 100%; }
  .audio-body path { fill: var(--accent); opacity: .55; }
  .pad { padding: 12px 8px; display: block; font-size: var(--t-small-fixed); }

  .lane-body {
    position: relative;
    min-height: var(--lane-h);
    border-bottom: 1px solid var(--line);
    background-image:
      linear-gradient(to right, var(--line-hi) 1px, transparent 1px),
      linear-gradient(to right, var(--line) 1px, transparent 1px);
    background-size: var(--bar) 100%, var(--beat) 100%;
    background-position: var(--off) 0, var(--off) 0;
    touch-action: pan-x pan-y;
  }
  .lane-row.muted .lane-body { opacity: .4; }

  .clip {
    position: absolute;
    top: 5px;
    bottom: 5px;
    border-radius: 3px;
    border: 1px solid var(--line-hi);
    background: var(--surface-hi);
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 10px 0 5px;
    overflow: hidden;
    cursor: grab;
    touch-action: none;
    user-select: none;
    font-size: var(--t-small-fixed);
  }
  .clip.k-subtitle { border-left: 3px solid var(--info); }
  .clip.k-image { border-left: 3px solid var(--warn); }
  .clip.k-event { border-left: 3px solid var(--select); }
  .clip.point { width: 22px; margin-left: -11px; padding: 0; justify-content: center; overflow: visible; border: 0; background: none; }
  .clip.point::before { content: ""; width: 14px; height: 14px; transform: rotate(45deg); background: var(--select); border: 1px solid var(--select-ink); flex: none; }
  .clip.point .label { position: absolute; left: 18px; top: -2px; font-size: 9px; color: var(--select); text-transform: uppercase; letter-spacing: .08em; white-space: nowrap; pointer-events: none; text-shadow: 0 0 3px var(--bg); }
  .clip.sel { outline: 2px solid var(--select); outline-offset: 0; z-index: 2; }
  .clip.point.sel { outline: 0; }
  .clip.point.sel::before { box-shadow: 0 0 0 2px var(--select-hot), 0 0 8px var(--select); }
  .clip img { height: 100%; max-height: 30px; image-rendering: pixelated; pointer-events: none; }
  .label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; pointer-events: none; }
  .grip { position: absolute; right: 0; top: 0; bottom: 0; width: 10px; cursor: ew-resize; background: linear-gradient(to right, transparent 3px, var(--line-hi) 3px, var(--line-hi) 4px, transparent 4px, transparent 6px, var(--line-hi) 6px, var(--line-hi) 7px, transparent 7px); }

  .add-row .lane-head { border-bottom: 0; gap: 4px; padding: 6px 4px; }
  .add-row select { font-size: 10px; flex: 1 1 auto; max-width: 100%; }
  .add-row button { padding: 4px 6px; }

  .playhead { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--select); box-shadow: 0 0 6px var(--select); pointer-events: none; z-index: 2; }

  /* ---- desktop: stage beside inspector, timeline takes what's left */
  @media (min-width: 900px) {
    .mv { height: 100dvh; }
  }

  /* Short and wide: a phone on its side (Chrome zoomed in on a Pixel 9 lays
     this out at about 810x360 through /viewport-fit.js). The page becomes
     one screen with a smaller stage and slimmer bars, so the lanes show
     without scrolling. */
  @media (min-width: 761px) and (max-height: 480px) {
    .mv { height: 100dvh; min-height: 0; --stage-h: 32vh; --lane-h: 34px; }
    .bar { padding: 3px 8px; gap: 6px; }
    .brand { font-size: var(--t-small-fixed); }
    button, .btn { min-height: 24px; padding: 3px 7px; }
    button.icon { min-width: 26px; }
    .top { padding: 4px 8px; gap: 8px; }
    .inspector { max-height: calc(var(--stage-h) + 2px); padding: 6px; gap: 6px; }
    .transport { padding: 3px 8px; gap: 4px 8px; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
    .transport .group { flex-wrap: nowrap; flex: none; }
    .clock { font-size: var(--t-body-fixed); }
    .timeline { min-height: 90px; }
    .ruler, .corner { height: 18px; min-height: 18px; }
    .audio-body, .audio-row .lane-head { height: 28px; min-height: 28px; }
  }


  /* ---- LIVE panel, INSTA subtitles, remote screens */
  .live-panel .sect { font-family: var(--font-display); font-size: var(--t-micro-fixed); letter-spacing: .14em; color: var(--select); margin-top: 4px; }
  .live-panel form.row { display: flex; gap: 6px; align-items: center; }
  .live-panel .grow { flex: 1 1 12em; min-width: 0; }
  .live-panel .small, .remote-bar .small { font-size: 11px; }
  .live-panel code { font-size: 10px; }
  .live-panel .check { display: inline-flex; gap: 4px; align-items: center; font-size: 11px; }
  .live-now { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: center; font-size: 12px; }
  .meter { display: inline-block; width: 90px; height: 8px; border: 1px solid var(--line); position: relative; }
  .meter i { position: absolute; inset: 0 auto 0 0; background: var(--accent); }
  .rec-dot { display: inline-block; width: .65em; height: .65em; border-radius: 50%; background: #ff3b3b; animation: rec 1s steps(2) infinite; }
  @keyframes rec { 50% { opacity: .25; } }
  button.rec { color: #ff5a5a; }
  .room { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
  .room .code, .remote-head .code { font-family: var(--font-display); letter-spacing: .3em; font-size: 20px; color: var(--accent); }
  .room a { color: var(--ink); word-break: break-all; font-size: 12px; }
  .live-badge { position: absolute; top: 6px; left: 50%; transform: translateX(-50%); font-family: var(--font-display); font-size: max(8px, 3.4cqh); letter-spacing: .16em; color: #fff; background: rgba(200, 0, 0, .75); padding: 1px 6px; display: flex; gap: 4px; align-items: center; pointer-events: none; }
  .sub.insta { bottom: 10%; transform: scale(calc(1 + var(--lv, 0) * .14 + var(--bp, 0) * .05)); transform-origin: 50% 100%; animation: insta-in .18s ease-out; }
  .sub.insta .line { background: none; padding: 0; font-family: var(--font-display); font-size: 1.25em; letter-spacing: .02em; text-transform: uppercase; line-height: 1.15; }
  .sub.insta .w { display: inline-block; background: none; padding: 0; color: rgba(255, 255, 255, .42); transition: color .08s, transform .12s; }
  .sub.insta .w.sung { color: #fff; }
  .sub.insta .w.now { color: var(--accent); transform: translateY(calc(var(--lv, 0) * -.18em)) scale(1.12); }
  @keyframes insta-in { from { opacity: 0; transform: translateY(12%) scale(.9); } }
  .remote-bar { order: 3; display: flex; flex-direction: column; gap: 8px; padding: 8px 10px; border-top: 1px solid var(--line); background: var(--surface); }
  .remote-head { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; }
  .remote-head .clock { margin-left: auto; font-family: var(--font-display); }
  .remote-bar .icon { min-width: 48px; min-height: 44px; }
  .remote-bar .fires button { min-height: 44px; flex: 1 1 6em; }
  /* A remote screen is the stage and its buttons. */
  .mv.guest .menu, .mv.guest .title, .mv.guest .saved, .mv.guest .transport, .mv.guest .timeline, .mv.guest .inspector { display: none; }
  .mv.guest { --stage-h: 62vh; }
  /* Narrow screens: one column, in the order a phone wants it — the stage,
     the transport, the lanes, then the clip being edited. */
  @media (max-width: 760px) {
    .mv { --stage-h: 52vh; }
    .top { display: contents; }
    .stage-wrap { order: 2; padding: 8px; }
    .transport { order: 3; }
    .timeline { order: 4; min-height: 240px; max-height: 70vh; flex: none; }
    .inspector { order: 5; flex: none; max-height: none; margin: 8px; }
    .lib { order: 6; }
  }

  /* ---- a phone zoomed far in: a Pixel 9 at about 300% is ~137x308 CSS px.
     Header words shrink to the essentials, lane heads become a glyph and a +,
     and every row wraps rather than scrolls sideways. */
  @media (max-width: 360px) {
    .mv { --hw: 30px; --lane-h: 38px; }
    .bar { padding: 4px; gap: 4px; }
    .brand { font-size: 11px; }
    .long { display: none; }
    .title { flex-basis: 60px; padding: 3px; font-size: 9px; }
    .saved { display: none; }
    button, .btn { padding: 3px 5px; min-height: 24px; font-size: 8px; letter-spacing: .06em; }
    button.icon { min-width: 24px; }
    .stage-wrap { padding: 4px; }
    .inspector { margin: 4px; }
    .transport { padding: 4px; gap: 4px 8px; }
    .clock { font-size: 11px; min-width: 0; }
    .bpm input { width: 46px; }
    .group label { font-size: 8px; letter-spacing: .04em; }
    select, input { font-size: 10px; padding: 2px 3px; }
    .fields { grid-template-columns: 1fr; }
    .inspector { padding: 4px; }
    .lane-head { padding: 0; justify-content: center; gap: 0; }
    .lane-head .name, .lane-head .tools { display: none; }
    .add-tiny { display: inline-flex; padding: 0 4px; min-height: 16px; }
    .audio-row .lane-head .name { display: none; }
    .add-row .lane-head { flex-direction: column; padding: 2px 0; }
    .add-row select { width: 28px; padding: 0; font-size: 8px; }
    .add-row button { font-size: 7px; padding: 2px 1px; }
    .panel { padding: 4px; }
    pre { font-size: 8px; }
  }
</style>
