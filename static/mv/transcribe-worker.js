// MV Creator's automatic subtitles: Whisper, run in the browser.
//
// A module worker, so the page keeps playing while it listens. Transformers.js
// and its ONNX runtime load from the jsDelivr CDN and the model from Hugging
// Face the first time (the browser caches both after that). Nothing leaves
// the device: the audio is transcribed here.
//
// in:  { audio: Float32Array (16 kHz mono), model: "onnx-community/whisper-base.en" }
// out: { kind: "progress", stage, file?, loaded?, total? }
//      { kind: "done", chunks: [{ timestamp: [start, end], text }], text }
//      { kind: "error", message }
const LIB = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";

let lib = null;
const pipes = new Map();

async function load(model) {
  lib ??= await import(LIB);
  if (pipes.has(model)) return pipes.get(model);
  const files = new Map();
  const pipe = await lib.pipeline("automatic-speech-recognition", model, {
    dtype: "q8",
    device: "wasm",
    progress_callback: (p) => {
      if (p.status === "progress" && p.file) {
        files.set(p.file, { loaded: p.loaded || 0, total: p.total || 0 });
        let loaded = 0;
        let total = 0;
        for (const f of files.values()) {
          loaded += f.loaded;
          total += f.total;
        }
        postMessage({ kind: "progress", stage: "download", loaded, total });
      }
    },
  });
  pipes.set(model, pipe);
  return pipe;
}

const RATE = 16000;

// Over loud music Whisper sometimes gets stuck repeating ("AAAAAAA…") and
// that one stuck line swallows the rest of the song. Spot a stuck line, or
// a long stretch at the end with no words, and listen to that part again in
// 30-second pieces, this time not allowed to repeat itself.
const stuck = (t) => /(.)\1{11,}/u.test(t) || /\b(\w+)(?:\W+\1\b){7,}/iu.test(t);

async function repair(asr, audio, chunks) {
  const total = audio.length / RATE;
  const good = [];
  let from = null;
  for (const c of chunks) {
    if (stuck(c.text || "")) {
      from = c.timestamp?.[0] ?? good.at(-1)?.timestamp?.[1] ?? 0;
      break;
    }
    good.push(c);
  }
  const lastEnd = good.at(-1)?.timestamp?.[1] ?? good.at(-1)?.timestamp?.[0] ?? 0;
  if (from === null && total - lastEnd > 20) from = lastEnd;
  if (from === null) return good;
  postMessage({ kind: "progress", stage: "repair" });
  for (let at = from; at < total - 1; at += 28) {
    const piece = audio.subarray(Math.floor(at * RATE), Math.floor(Math.min(total, at + 30) * RATE));
    let out;
    try {
      out = await asr(piece, { return_timestamps: true, no_repeat_ngram_size: 5, max_new_tokens: 160 });
    } catch {
      break;
    }
    for (const c of out?.chunks ?? []) {
      const [s, e] = c.timestamp ?? [];
      if (!Number.isFinite(s) || stuck(c.text || "")) continue;
      // Pieces overlap by 2 s: skip what the last piece already heard.
      if (at + s < (good.at(-1)?.timestamp?.[1] ?? 0) - 0.5) continue;
      good.push({ text: c.text, timestamp: [at + s, Number.isFinite(e) ? at + e : null] });
    }
  }
  return good;
}

self.onmessage = async (e) => {
  const { audio, model } = e.data || {};
  try {
    postMessage({ kind: "progress", stage: "download", loaded: 0, total: 0 });
    const asr = await load(model || "onnx-community/whisper-base.en");
    postMessage({ kind: "progress", stage: "listen" });
    const out = await asr(audio, {
      return_timestamps: true,
      chunk_length_s: 30,
      stride_length_s: 5,
    });
    const chunks = await repair(asr, audio, out?.chunks ?? []);
    postMessage({ kind: "done", chunks, text: chunks.map((c) => c.text).join("") });
  } catch (err) {
    postMessage({ kind: "error", message: String(err?.message ?? err) });
  }
};
