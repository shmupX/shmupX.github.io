// MV Creator live sound and remote rooms (svelte-src/mv/live.js, remote.js):
// the live ear hears a tempo and drum hits from a stream as it plays, and a
// remote screen works out the host's playhead from the room's state.
import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { liveTempo } from "../svelte-src/mv/triggers.js";
import { isLoopback, LiveEar } from "../svelte-src/mv/live.js";
import { cleanCode, setAt, shareableProject, stateTime } from "../svelte-src/mv/remote.js";

Deno.test("liveTempo hears 128 BPM in 8 seconds of onsets", () => {
  const onset = new Float32Array(800);
  const period = (60 * 100) / 128;
  for (let x = 37; x < 800; x += period) onset[Math.round(x)] = 1;
  const got = liveTempo(onset);
  assertAlmostEquals(got.bpm, 128, 2);
  assertAlmostEquals(got.phase, 0.37, 0.03);
});

// A stand-in AudioContext whose analyser hears a 120 BPM four-on-the-floor:
// a loud low thump on every beat, quiet in between.
function fakeContext(clock: { t: number }) {
  const beat = 0.5;
  const onBeat = () => {
    const ph = clock.t % beat;
    return ph < 0.03;
  };
  const node = () => ({ connect: (n: unknown) => n, disconnect() {} });
  return {
    sampleRate: 48000,
    destination: node(),
    createMediaStreamSource: () => node(),
    createGain: () => ({ ...node(), gain: { value: 1 } }),
    createAnalyser: () => ({
      ...node(),
      fftSize: 2048,
      smoothingTimeConstant: 0.8,
      get frequencyBinCount(): number {
        return this.fftSize / 2;
      },
      getFloatTimeDomainData(d: Float32Array) {
        d.fill(onBeat() ? 0.8 : 0.02);
      },
      getByteFrequencyData(d: Uint8Array) {
        d.fill(8);
        if (onBeat()) for (let i = 1; i < 4; i++) d[i] = 250; // ~47-140 Hz
      },
    }),
  };
}

Deno.test("LiveEar finds the tempo and the kicks of a live stream", () => {
  const clock = { t: 0 };
  const kicks: number[] = [];
  let tempo = 0;
  // deno-lint-ignore no-explicit-any
  const ear = new LiveEar(fakeContext(clock) as any, {} as MediaStream, {
    onHit: (type: string) => type === "kick" && kicks.push(clock.t),
    onTempo: ({ bpm }: { bpm: number }) => (tempo = bpm),
  });
  for (let f = 0; f <= 12 * 100; f++) {
    clock.t = f / 100;
    ear.tick(clock.t);
  }
  assertAlmostEquals(tempo, 120, 2);
  assertAlmostEquals(ear.bpm, 120, 2);
  // Every beat after the first few seconds of listening is a kick.
  const later = kicks.filter((t) => t > 2);
  assert(later.length >= 18, `heard ${later.length} kicks`);
  for (const t of later) assertAlmostEquals(t % 0.5, 0, 0.03);
  assert(ear.level > 0 && ear.level <= 1);
});

Deno.test("loopback inputs are spotted by name", () => {
  assert(isLoopback("Stereo Mix (Realtek Audio)"));
  assert(isLoopback("BlackHole 2ch"));
  assert(isLoopback("CABLE Output (VB-Audio Virtual Cable)"));
  assert(!isLoopback("MacBook Air Microphone"));
});

Deno.test("a remote works out the host's playhead on the server clock", () => {
  const state = { playing: true, time: 10, at: 1_000_000, duration: 180 };
  assertAlmostEquals(stateTime(state, 1_002_500), 12.5, 1e-9);
  assertEquals(stateTime({ ...state, playing: false }, 1_002_500), 10);
  // A track stops at its end; a live session keeps going.
  assertEquals(stateTime(state, 1_000_000 + 400_000), 180);
  assertEquals(stateTime({ ...state, live: "device" }, 1_000_000 + 400_000), 410);
});

Deno.test("streamed room changes apply like the database's own", () => {
  let v = setAt(null, "/", { state: { playing: false, time: 0 } }, false);
  v = setAt(v, "/state", { playing: true, time: 4 }, true);
  v = setAt(v, "/project", { title: "X" }, false);
  assertEquals(v, { state: { playing: true, time: 4 }, project: { title: "X" } });
  v = setAt(v, "/project", null, false);
  assertEquals(v, { state: { playing: true, time: 4 } });
});

Deno.test("a shared project leaves out pictures only this browser holds", () => {
  const p = {
    lanes: [{ kind: "image", clips: [{ src: "idb:abc" }, { src: "sprite:atlases/x" }, { src: "https://e.com/a.png" }] }],
    audio: { name: "a.mp3", url: "https://e.com/a.mp3", duration: 3, extra: 1 },
  };
  const { project, dropped } = shareableProject(p);
  assertEquals(dropped, 1);
  assertEquals(project.lanes[0].clips.map((c: { src: string }) => c.src), ["", "sprite:atlases/x", "https://e.com/a.png"]);
  assertEquals(project.audio, { name: "a.mp3", url: "https://e.com/a.mp3", duration: 3 });
  assertEquals(cleanCode(" ab-c9z "), "ABC9");
});
