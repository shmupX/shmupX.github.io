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
    postMessage({ kind: "done", chunks: out?.chunks ?? [], text: out?.text ?? "" });
  } catch (err) {
    postMessage({ kind: "error", message: String(err?.message ?? err) });
  }
};
