// MV Creator's project: the lanes and clips the editor shows, and the one
// function that turns them into a production for every maker's Timeline
// (static/every-maker/timeline.js). Plain data, no Svelte, so a test or
// another page can use it as is.
//
// A project is what the editor saves (local storage, and the `mv` key of an
// export). The production is what plays: cues for subtitles, one-shot events
// for everything else, a tempo and a beat grid. An export is the production
// with the project beside it, so `new Timeline(json)` plays a saved video and
// MV Creator opens it again with its lanes intact.

export const KINDS = ["subtitle", "image", "event"];

export const KIND_LABEL = { subtitle: "SUBTITLES", image: "IMAGES", event: "EVENTS" };
export const KIND_GLYPH = { subtitle: "T", image: "▣", event: "◆" };

/** Names the Timeline fires itself: a production event can't take them. */
export const RESERVED = new Set([
  "time", "step", "beat", "bar", "tempo", "cueenter", "cueexit", "subtitle",
  "event", "play", "pause", "seek", "end",
]);

export const SNAPS = [
  { id: "off", label: "OFF", beats: 0 },
  { id: "bar", label: "BAR", beats: -1 },
  { id: "beat", label: "1/4", beats: 1 },
  { id: "half", label: "1/8", beats: 0.5 },
  { id: "quarter", label: "1/16", beats: 0.25 },
];

let counter = 0;
export function uid(prefix = "c") {
  counter = (counter + 1) % 1e6;
  return prefix + Date.now().toString(36) + counter.toString(36) + Math.random().toString(36).slice(2, 5);
}

export function newLane(kind, name) {
  return { id: uid("l"), kind, name: name ?? KIND_LABEL[kind], clips: [], muted: false };
}

export function newProject(title = "UNTITLED MV") {
  return {
    version: 1,
    id: uid("p"),
    title,
    bpm: 120,
    offset: 0,
    beatsPerBar: 4,
    duration: 30,
    aspect: "16:9",
    snap: "beat",
    audio: null, // { name, duration } — the file itself sits in IndexedDB
    lanes: [newLane("subtitle"), newLane("image"), newLane("event")],
    // Rules that fire events by themselves: a word in the subtitles, the
    // track's tempo going over a BPM, or its loudness going over a level.
    // See triggers.js; they're worked out again whenever anything changes.
    triggers: [],
    // Daniel's audio-party-vue visualizer on the stage the whole time (a
    // trigger can also bring it on for a while: SHOW AUDIO PARTY).
    party: false,
    // WORD CLOUD (wordcloud.js): { on, text } with text a ranked list.
    cloud: null,
    // SPRITEX VISUALIZER (viz.js): { on, theme, title, artist }.
    viz: null,
    // PYRAMID SWARM (swarm.js): { on, title, artist }.
    swarm: null,
  };
}

/** A new clip of a lane's kind at `start`, `len` long (events are points). */
export function newClip(kind, start, len) {
  const base = { id: uid(), start: round(start), len: kind === "event" ? 0 : round(len) };
  if (kind === "subtitle") return { ...base, text: "NEW LINE", who: "" };
  // frames > 1: the picture is a horizontal strip of that many frames,
  // played at fps from the clip's start (a sprite sheet).
  if (kind === "image") return { ...base, src: "", name: "", x: 0.5, y: 0.5, scale: 0.4, frames: 1, fps: 8 };
  return { ...base, type: "hit", data: "" };
}

/**
 * A picture address from a clip or event. Empty, missing, or non-string
 * values (including `{ url }` / `{ src }` objects) become a usable string
 * or "" — "" means "no image", so the preview never waits on it.
 */
export function clipSrc(src) {
  if (src == null) return "";
  if (typeof src === "string") return src.trim();
  if (typeof src === "object") {
    const v = src.url ?? src.src ?? src.name ?? "";
    return typeof v === "string" ? v.trim() : "";
  }
  return String(src).trim();
}

/**
 * A track from a project, an export (bare filename string), or a hand-written
 * object with `url` / `name` / `src`. Null when there is no track.
 */
export function normalizeAudio(audio) {
  if (audio == null || audio === "") return null;
  if (typeof audio === "string") {
    const name = audio.trim();
    if (!name) return null;
    // A bare URL is playable; a bare filename is a reminder to load the file.
    const url = /^(https?:|blob:|data:|\/)/i.test(name) ? name : "";
    return { name: name.split("/").pop() || name, url, duration: 0 };
  }
  if (typeof audio !== "object") return null;
  const urlRaw = audio.url ?? audio.src ?? "";
  const url = typeof urlRaw === "string" ? urlRaw.trim() : "";
  const name = String(audio.name || (url ? url.split("/").pop() : "") || "").trim();
  return {
    ...audio,
    name,
    url,
    duration: Number(audio.duration) || 0,
  };
}

// ---------------------------------------------------------------- beat grid

export const beatLen = (p) => 60 / (p.bpm || 120);
export const barLen = (p) => beatLen(p) * (p.beatsPerBar || 4);

/** Fractional beat at time t (beat 0 is the offset). */
export const beatAt = (p, t) => (t - (p.offset || 0)) / beatLen(p);

/** "BAR.BEAT" the way a sequencer counts it, from 1. */
export function barBeat(p, t) {
  const b = Math.floor(beatAt(p, t) + 1e-6);
  const per = p.beatsPerBar || 4;
  const bar = Math.floor(b / per);
  return `${bar + 1}.${b - bar * per + 1}`;
}

/** The time on the snap grid nearest t. */
export function snapTime(p, t, snapId = p.snap) {
  const snap = SNAPS.find((s) => s.id === snapId) ?? SNAPS[0];
  if (!snap.beats) return round(Math.max(0, t));
  const step = snap.beats < 0 ? barLen(p) : beatLen(p) * snap.beats;
  const off = p.offset || 0;
  return round(Math.max(0, off + Math.round((t - off) / step) * step));
}

/** Length of one snap step in seconds (a beat when the snap is off). */
export function snapStep(p, snapId = p.snap) {
  const snap = SNAPS.find((s) => s.id === snapId);
  if (!snap || !snap.beats) return beatLen(p);
  return snap.beats < 0 ? barLen(p) : beatLen(p) * snap.beats;
}

export function fmtTime(t) {
  const s = Math.max(0, t);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, "0")}`;
}

// --------------------------------------------------------------- production

/** An event name the Timeline will fire: lowercase-ish, no spaces, not its own. */
export function eventName(type) {
  const name = String(type || "hit").trim().replace(/\s+/g, "-") || "hit";
  return RESERVED.has(name) ? `mv-${name}` : name;
}

/** The clip's extra fields from its JSON text, or {} if it isn't an object. */
export function eventData(clip) {
  if (!clip.data || !String(clip.data).trim()) return {};
  try {
    const v = JSON.parse(clip.data);
    return v && typeof v === "object" && !Array.isArray(v) ? v : { value: v };
  } catch {
    return { value: String(clip.data) };
  }
}

/**
 * The production a project plays as. `resolve(src)` turns a stored image
 * reference into a URL (MV Creator maps idb: keys to object URLs, an export
 * inlines them); it defaults to leaving src alone.
 */
export function toProduction(p, { duration, resolve = (s) => s, extra = [] } = {}) {
  const cues = [];
  const events = [];
  for (const lane of p.lanes) {
    if (lane.muted) continue;
    for (const c of lane.clips) {
      if (lane.kind === "subtitle") {
        cues.push({ id: c.id, start: c.start, end: round(c.start + Math.max(0.05, c.len)), text: c.text, who: c.who || "", lane: lane.name });
      } else if (lane.kind === "image") {
        events.push({ at: c.start, type: "image", id: c.id, src: clipSrc(resolve(c.src)), name: c.name || "", for: c.len, x: c.x, y: c.y, scale: c.scale, frames: c.frames || 1, fps: c.fps || 8, lane: lane.name });
      } else {
        events.push({ ...eventData(c), at: c.start, type: eventName(c.type), id: c.id, ...(c.len > 0 ? { for: c.len } : {}), lane: lane.name });
      }
    }
  }
  // Events the triggers worked out (already named and timed).
  for (const e of extra) events.push(e);
  cues.sort((a, b) => a.start - b.start);
  events.sort((a, b) => a.at - b.at);
  return {
    title: p.title,
    duration: round(duration ?? p.duration),
    offset: p.offset || 0,
    beatsPerBar: p.beatsPerBar || 4,
    stepsPerBeat: 4,
    tempo: [{ at: 0, bpm: p.bpm || 120 }],
    cues,
    events,
  };
}

/** Which frame of a sprite-sheet clip shows at time t (0 for a still). */
export function frameAt(c, t) {
  const n = Math.max(1, Math.floor(c.frames || 1));
  return n > 1 ? Math.floor(Math.max(0, t - c.start) * (c.fps || 8)) % n : 0;
}

/** Images on stage at time t, bottom lane first so the top lane draws over. */
export function imagesAt(p, t) {
  const out = [];
  for (let i = p.lanes.length - 1; i >= 0; i--) {
    const lane = p.lanes[i];
    if (lane.kind !== "image" || lane.muted) continue;
    for (const c of lane.clips) if (clipSrc(c.src) && t >= c.start && t < c.start + c.len) out.push(c);
  }
  return out;
}

/**
 * A project from any JSON MV Creator might be handed: its own export (the
 * `mv` key), a bare project, or any Timeline production such as every
 * maker's S0 (cues become a subtitle lane, image events an image lane, the
 * rest an event lane).
 */
export function fromJSON(json) {
  if (!json || typeof json !== "object") throw new Error("That file isn't a project.");
  const own = json.mv?.lanes ? json.mv : json.lanes ? json : null;
  if (own) return normalize(structuredClone(own));
  if (!Array.isArray(json.cues) && !Array.isArray(json.events)) {
    throw new Error("No lanes, cues or events in that file.");
  }
  const p = newProject(String(json.title || "IMPORTED"));
  const tempo = Array.isArray(json.tempo) ? json.tempo[0]?.bpm : json.tempo;
  p.bpm = Number(tempo) || 120;
  p.offset = Number(json.offset) || 0;
  p.beatsPerBar = Number(json.beatsPerBar) || 4;
  p.audio = normalizeAudio(json.audio);
  if (json.kinetic) p.kinetic = true;
  const [subs, imgs, evs] = p.lanes;
  for (const c of json.cues ?? []) {
    subs.clips.push({ id: uid(), start: round(c.start), len: round(c.end - c.start), text: String(c.text ?? ""), who: String(c.who ?? "") });
  }
  for (const e of json.events ?? []) {
    const { at, type, for: len, id: _id, lane: _lane, ...rest } = e;
    if (type === "image") {
      // Empty src is still a picture clip ("no image"), not a nameless event.
      imgs.clips.push({ id: uid(), start: round(at), len: round(len || barLen(p)), src: clipSrc(rest.src), name: rest.name || "", x: rest.x ?? 0.5, y: rest.y ?? 0.5, scale: rest.scale ?? 0.4, frames: rest.frames || 1, fps: rest.fps || 8 });
    } else {
      evs.clips.push({ id: uid(), start: round(at), len: round(len || 0), type: String(type || "hit"), data: Object.keys(rest).length ? JSON.stringify(rest) : "" });
    }
  }
  const ends = [...(json.cues ?? []).map((c) => c.end), ...(json.events ?? []).map((e) => e.at + (e.for || 0))];
  p.duration = round(Number(json.duration) || Math.max(10, ...ends) + 2);
  return p;
}

/** Fill in whatever an older or hand-written project left out. */
export function normalize(p) {
  const d = newProject();
  const out = { ...d, ...p, id: p.id || d.id };
  out.audio = normalizeAudio(p.audio);
  out.lanes = (Array.isArray(p.lanes) ? p.lanes : d.lanes)
    .filter((l) => KINDS.includes(l.kind))
    .map((l) => ({
      ...newLane(l.kind),
      ...l,
      id: l.id || uid("l"),
      clips: (l.clips ?? []).map((c) => {
        const clip = { ...newClip(l.kind, 0, 1), ...c, id: c.id || uid() };
        // Hand-written projects (and VTT-style JSON) often store `end`
        // instead of `len`. Keep an explicit len; otherwise take end - start.
        if (c.len == null && Number.isFinite(Number(c.end))) {
          clip.len = round(Math.max(0, Number(c.end) - (Number(clip.start) || 0)));
        }
        if (l.kind === "image") clip.src = clipSrc(clip.src);
        return clip;
      }),
    }));
  out.triggers = (Array.isArray(p.triggers) ? p.triggers : []).filter((r) => r && typeof r === "object");
  out.party = !!p.party;
  out.cloud = p.cloud && typeof p.cloud === "object" ? { on: !!p.cloud.on, text: String(p.cloud.text || "") } : null;
  out.viz = p.viz && typeof p.viz === "object"
    ? { on: !!p.viz.on, theme: String(p.viz.theme || "dough"), title: String(p.viz.title ?? ""), artist: String(p.viz.artist ?? "") }
    : null;
  out.swarm = p.swarm && typeof p.swarm === "object"
    ? { on: !!p.swarm.on, title: String(p.swarm.title ?? ""), artist: String(p.swarm.artist ?? "") }
    : null;
  return out;
}

export function round(n) {
  return Math.round(Number(n || 0) * 1000) / 1000;
}
