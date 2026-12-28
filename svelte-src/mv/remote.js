// MV Creator remote rooms: one Creator plays (the host); any number of
// phones, tablets or screens join by a four-letter code and follow it in
// step, and can drive it.
//
// It runs over the project's Firebase Realtime Database by plain REST (no
// SDK): the host writes mvRooms/<CODE>/host, guests stream it with an
// EventSource; a guest's button writes mvRooms/<CODE>/cmd, which the host
// streams and acts on. Times are the database server's clock, so every
// screen works out the same playhead whatever its own clock says.
//
//   mvRooms/<CODE>/host/state    { playing, time, at, duration, live, source, bpm, offset, closed }
//   mvRooms/<CODE>/host/fire     the last live fire { rule | name, n }
//   mvRooms/<CODE>/host/project  the project (lanes, triggers, look), without
//                                pictures kept only in the host's browser
//   mvRooms/<CODE>/cmd           { id, type: play|pause|seek|nudge|fire, time?, name?, from }
//   mvRooms/<CODE>/ping/<id>     a guest's clock check (server timestamp)
//
// Sound doesn't travel: a guest shows the stage. A track loaded from an
// address can play on the guest too (it fetches the same file); a live
// source or a file from the host's device can't.

const DB = "https://evil-invaders-default-rtdb.firebaseio.com";
const ROOT = "mvRooms";
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I
const MAX_PROJECT = 400_000; // bytes of JSON sent to guests

const url = (path) => `${DB}/${ROOT}/${path}.json`;
const SERVER_TIME = { ".sv": "timestamp" };

export function newCode() {
  let s = "";
  const r = crypto.getRandomValues(new Uint8Array(4));
  for (const n of r) s += ALPHABET[n % ALPHABET.length];
  return s;
}

export function cleanCode(text = "") {
  return String(text).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
}

export function joinLink(code, base = location.origin + location.pathname) {
  return `${base}?remote=${code}`;
}

async function put(path, value) {
  const res = await fetch(url(path), { method: "PUT", body: JSON.stringify(value) });
  if (!res.ok) throw new Error(`The room didn't answer (${res.status}).`);
  return res.json();
}

async function patch(path, value) {
  const res = await fetch(url(path), { method: "PATCH", body: JSON.stringify(value) });
  if (!res.ok) throw new Error(`The room didn't answer (${res.status}).`);
  return res.json();
}

/**
 * Stream a path. onValue gets the whole value after each change. Returns a
 * close function.
 */
function stream(path, onValue, onState = () => {}) {
  let value = null;
  let es = null;
  let closed = false;
  let retry = 0;
  const open = () => {
    if (closed) return;
    es = new EventSource(url(path));
    const apply = (e) => {
      retry = 0;
      onState("ok");
      const msg = JSON.parse(e.data);
      if (!msg) return;
      value = setAt(value, msg.path, msg.data, e.type === "patch");
      onValue(value);
    };
    es.addEventListener("put", apply);
    es.addEventListener("patch", apply);
    es.addEventListener("cancel", () => onState("refused"));
    es.addEventListener("auth_revoked", () => onState("refused"));
    es.onerror = () => {
      onState("reconnecting");
      es.close();
      setTimeout(open, Math.min(10000, 500 * 2 ** retry++));
    };
  };
  open();
  return () => {
    closed = true;
    es?.close();
  };
}

/** Apply a streamed put/patch at path to a copy of value. */
export function setAt(value, path, data, merge) {
  const keys = String(path || "/").split("/").filter(Boolean);
  if (!keys.length) return merge && value && typeof value === "object" ? { ...value, ...data } : data;
  const root = value && typeof value === "object" ? { ...value } : {};
  let node = root;
  for (let i = 0; i < keys.length - 1; i++) {
    node[keys[i]] = node[keys[i]] && typeof node[keys[i]] === "object" ? { ...node[keys[i]] } : {};
    node = node[keys[i]];
  }
  const last = keys[keys.length - 1];
  node[last] = merge && node[last] && typeof node[last] === "object" ? { ...node[last], ...data } : data;
  if (node[last] === null) delete node[last];
  return root;
}

/**
 * The server clock, as seen from here: measure() a few times, then now()
 * gives the database's milliseconds.
 */
export class ServerClock {
  constructor(code) {
    this.code = code;
    this.offset = 0; // server - local, ms
    this.rtt = Infinity;
  }
  async measure(times = 3) {
    const id = Math.random().toString(36).slice(2, 8);
    for (let i = 0; i < times; i++) {
      const a = Date.now();
      const server = await put(`${this.code}/ping/${id}`, SERVER_TIME).catch(() => null);
      const b = Date.now();
      if (typeof server !== "number") continue;
      // Keep the quickest round trip: its middle is nearest the truth.
      if (b - a < this.rtt) {
        this.rtt = b - a;
        this.offset = server - (a + b) / 2;
      }
    }
    fetch(url(`${this.code}/ping/${id}`), { method: "DELETE" }).catch(() => {});
    return this;
  }
  now() {
    return Date.now() + this.offset;
  }
}

/** Where the host's playhead is now, from its last state, on the server clock. */
export function stateTime(state, serverNow) {
  if (!state) return 0;
  const t = Number(state.time) || 0;
  if (!state.playing || typeof state.at !== "number") return t;
  const run = t + (serverNow - state.at) / 1000;
  return state.duration > 0 && !state.live ? Math.min(state.duration, run) : run;
}

/** A project ready to send: pictures only this browser holds are left out. */
export function shareableProject(p) {
  const snap = JSON.parse(JSON.stringify(p));
  let dropped = 0;
  for (const lane of snap.lanes ?? []) {
    if (lane.kind !== "image") continue;
    for (const c of lane.clips) {
      if (typeof c.src === "string" && (c.src.startsWith("idb:") || c.src.startsWith("blob:") || c.src.startsWith("data:"))) {
        c.src = "";
        dropped++;
      }
    }
  }
  if (snap.audio) {
    const audio = typeof snap.audio === "string" ? { name: snap.audio, url: "", duration: 0 } : snap.audio;
    snap.audio = { name: audio?.name || "", url: (typeof audio?.url === "string" && audio.url) || (typeof audio?.src === "string" && audio.src) || "", duration: audio?.duration || 0 };
  }
  let json = JSON.stringify(snap);
  if (json.length > MAX_PROJECT) {
    // Too big for the room: keep the timing and the words, drop the pictures.
    for (const lane of snap.lanes ?? []) if (lane.kind === "image") lane.clips = [];
    json = JSON.stringify(snap);
    dropped = -1;
  }
  return { project: JSON.parse(json), dropped };
}

/**
 * Host a room. onCommand(cmd) runs for each guest command. Returns
 * { code, link, sendState, sendProject, close }.
 */
export async function hostRoom({ code = newCode(), onCommand, onGuests = () => {} } = {}) {
  await put(code, { host: { state: { playing: false, time: 0, at: SERVER_TIME, opened: SERVER_TIME } }, cmd: null });
  let lastCmd = null;
  const seen = new Set();
  const offCmd = stream(`${code}/cmd`, (cmd) => {
    if (!cmd?.id || cmd.id === lastCmd) return;
    lastCmd = cmd.id;
    if (cmd.from) {
      seen.add(cmd.from);
      onGuests(seen.size);
    }
    onCommand?.(cmd);
  });
  let projectTimer = 0;
  let lastProject = "";
  const api = {
    code,
    link: joinLink(code),
    sendState(state) {
      return patch(`${code}/host/state`, { ...state, at: SERVER_TIME }).catch((e) => console.warn("MV room", e));
    },
    /** A live fire (a trigger or a guest's button), for every screen to show. */
    sendFire(fire) {
      return put(`${code}/host/fire`, fire).catch((e) => console.warn("MV room", e));
    },
    sendProject(project) {
      clearTimeout(projectTimer);
      projectTimer = setTimeout(() => {
        const { project: shared, dropped } = shareableProject(project);
        const json = JSON.stringify(shared);
        if (json === lastProject) return;
        lastProject = json;
        put(`${code}/host/project`, shared).catch((e) => console.warn("MV room", e));
        api.dropped = dropped;
      }, 600);
    },
    dropped: 0,
    close() {
      offCmd();
      clearTimeout(projectTimer);
      // The room goes with the host.
      fetch(url(code), { method: "DELETE", keepalive: true }).catch(() => {});
    },
  };
  return api;
}

/**
 * Join a room. onHost({ state, project }) runs on every change. Returns
 * { clock, send(cmd), close }.
 */
export async function joinRoom(code, { onHost, onStatus = () => {} } = {}) {
  const clock = await new ServerClock(code).measure();
  const me = Math.random().toString(36).slice(2, 10);
  const off = stream(`${code}/host`, (host) => onHost?.(host ?? {}), onStatus);
  // Clocks drift: check again now and then.
  const every = setInterval(() => clock.measure(2), 60_000);
  return {
    clock,
    send(cmd) {
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      return put(`${code}/cmd`, { ...cmd, id, from: me, at: SERVER_TIME });
    },
    close() {
      off();
      clearInterval(every);
    },
  };
}
