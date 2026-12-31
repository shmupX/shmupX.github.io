// MP4 export for MV Creator. Phones get a file Chrome and Brave can play:
// H.264 video with AAC when WebCodecs can encode it, otherwise the MP4
// MediaRecorder writes (H.264 + Opus on Chromium). WebM is the last resort.

import { ArrayBufferTarget, Muxer } from "./mp4-muxer.mjs";

export const VIDEO_SIZES = [
  { id: "tall-360", label: "9:16 · 360×640", width: 360, height: 640 },
  { id: "tall-720", label: "9:16 · 720×1280", width: 720, height: 1280 },
  { id: "wide-640", label: "16:9 · 640×360", width: 640, height: 360 },
  { id: "wide-1280", label: "16:9 · 1280×720", width: 1280, height: 720 },
];

export function defaultVideoSize(aspect = "9:16") {
  const [w, h] = String(aspect).split(":").map(Number);
  return h > w ? VIDEO_SIZES[0] : VIDEO_SIZES[2];
}

export function recorderMime() {
  const types = [
    "video/mp4;codecs=avc1,mp4a.40.2",
    "video/mp4;codecs=avc1,opus",
    "video/mp4;codecs=avc1",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  return types.find((type) => globalThis.MediaRecorder?.isTypeSupported?.(type)) || "";
}

export function videoFileExt(mime = "") {
  return mime.includes("webm") ? "webm" : "mp4";
}

/** Draw the live stage (canvases, pictures, subtitles) into an export frame. */
export function paintStage(stage, ctx, width, height) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  if (!stage) return;
  const box = stage.getBoundingClientRect();
  if (box.width < 2 || box.height < 2) return;
  const sx = width / box.width;
  const sy = height / box.height;
  ctx.imageSmoothingEnabled = false;
  for (const el of stage.querySelectorAll("canvas, img")) {
    if (el.closest(".demo-gate, .calls, .toast, .live-badge")) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    try {
      ctx.drawImage(el, (r.left - box.left) * sx, (r.top - box.top) * sy, r.width * sx, r.height * sy);
    } catch {
      // A picture that has not decoded yet is skipped for this frame.
    }
  }
  const sub = stage.querySelector(".sub");
  if (sub?.textContent?.trim()) {
    const text = sub.textContent.trim().replace(/\s+/g, " ");
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = Math.max(2, height * 0.004);
    ctx.font = `600 ${Math.round(height * 0.045)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    const y = height * 0.92;
    ctx.strokeText(text, width / 2, y, width * 0.9);
    ctx.fillText(text, width / 2, y, width * 0.9);
  }
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw new DOMException("Export cancelled.", "AbortError");
}

async function codecsReady() {
  if (typeof VideoEncoder === "undefined" || typeof AudioEncoder === "undefined") return null;
  const video = { codec: "avc1.42001E", width: 360, height: 640, bitrate: 1_200_000, framerate: 30 };
  const audio = { codec: "mp4a.40.2", sampleRate: 44100, numberOfChannels: 2, bitrate: 128000 };
  try {
    const [v, a] = await Promise.all([
      VideoEncoder.isConfigSupported(video),
      AudioEncoder.isConfigSupported(audio),
    ]);
    if (v.supported && a.supported) return { video: v.config || video, audio: a.config || audio };
  } catch {
    return null;
  }
  return null;
}

async function encodeOffline({ stage, audioBuffer, width, height, fps, duration, signal, onProgress, seek }) {
  const ready = await codecsReady();
  if (!ready || !audioBuffer) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width, height },
    audio: { codec: "aac", sampleRate: audioBuffer.sampleRate, numberOfChannels: Math.min(2, audioBuffer.numberOfChannels) },
    fastStart: "in-memory",
  });
  let encodeError = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => (encodeError = err),
  });
  videoEncoder.configure({
    codec: "avc1.42001E",
    width,
    height,
    bitrate: width * height > 400_000 ? 2_500_000 : 1_200_000,
    framerate: fps,
  });
  const frames = Math.max(1, Math.round(duration * fps));
  for (let i = 0; i < frames; i++) {
    throwIfAborted(signal);
    if (encodeError) throw encodeError;
    await seek(i / fps);
    paintStage(stage, ctx, width, height);
    const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
    videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
    frame.close();
    if (videoEncoder.encodeQueueSize > 8) await videoEncoder.flush();
    onProgress?.((i + 1) / frames, "video");
  }
  await videoEncoder.flush();
  videoEncoder.close();

  const channels = Math.min(2, audioBuffer.numberOfChannels);
  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (err) => (encodeError = err),
  });
  audioEncoder.configure({
    codec: "mp4a.40.2",
    sampleRate: audioBuffer.sampleRate,
    numberOfChannels: channels,
    bitrate: 128000,
  });
  const hop = 1024;
  const total = audioBuffer.length;
  for (let offset = 0; offset < total; offset += hop) {
    throwIfAborted(signal);
    if (encodeError) throw encodeError;
    const count = Math.min(hop, total - offset);
    const planar = new Float32Array(count * channels);
    for (let c = 0; c < channels; c++) {
      planar.set(audioBuffer.getChannelData(Math.min(c, audioBuffer.numberOfChannels - 1)).subarray(offset, offset + count), c * count);
    }
    const data = new AudioData({
      format: "f32-planar",
      sampleRate: audioBuffer.sampleRate,
      numberOfFrames: count,
      numberOfChannels: channels,
      timestamp: Math.round((offset / audioBuffer.sampleRate) * 1e6),
      data: planar,
    });
    audioEncoder.encode(data);
    data.close();
    onProgress?.(offset / total, "audio");
  }
  await audioEncoder.flush();
  audioEncoder.close();
  muxer.finalize();
  return new Blob([target.buffer], { type: "video/mp4" });
}

async function recordRealtime({ stage, width, height, fps, duration, signal, onProgress, startPlayback, stopPlayback, audioNode, audioContext, audioTracks = [], readTime }) {
  const mime = recorderMime();
  if (!mime) throw new Error("This browser can't record video.");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none";
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d", { alpha: false });
  let dest = null;
  const tracks = [];
  try {
    if (audioNode && audioContext) {
      dest = audioContext.createMediaStreamDestination();
      audioNode.connect(dest);
      tracks.push(...dest.stream.getAudioTracks());
    }
    if (!tracks.length) tracks.push(...audioTracks);
    const videoStream = canvas.captureStream(fps);
    tracks.push(...videoStream.getVideoTracks());
    const stream = new MediaStream(tracks);
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: width * height > 400_000 ? 2_500_000 : 1_200_000 });
    const chunks = [];
    recorder.ondataavailable = (e) => e.data?.size && chunks.push(e.data);
    const stopped = new Promise((resolve, reject) => {
      recorder.onstop = resolve;
      recorder.onerror = () => reject(new Error("The video recorder stopped."));
    });
    let raf = 0;
    const paint = () => {
      paintStage(stage, ctx, width, height);
      raf = requestAnimationFrame(paint);
    };
    paint();
    recorder.start(250);
    await startPlayback();
    const started = performance.now();
    while (true) {
      throwIfAborted(signal);
      const elapsed = (performance.now() - started) / 1000;
      const at = typeof readTime === "function" ? readTime() : elapsed;
      onProgress?.(Math.min(1, at / Math.max(0.1, duration)), "record");
      if (at >= duration - 0.05 || elapsed >= duration + 2) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    cancelAnimationFrame(raf);
    paintStage(stage, ctx, width, height);
    if (recorder.state !== "inactive") recorder.stop();
    await stopped;
    stopPlayback?.();
    const type = recorder.mimeType || mime;
    return new Blob(chunks, { type });
  } finally {
    try { dest && audioNode?.disconnect(dest); } catch { /* already disconnected */ }
    canvas.remove();
  }
}

/**
 * Render the stage and the loaded track to a video Blob.
 * `seek(t)` must move the stage to time t and wait until it has drawn.
 * `startPlayback` / `stopPlayback` drive realtime recording.
 */
export async function exportStageVideo(opts) {
  const {
    stage, audioBuffer, width, height, fps = 30, duration, signal, onProgress,
    seek, startPlayback, stopPlayback, audioNode, audioContext, audioTracks, readTime,
  } = opts;
  throwIfAborted(signal);
  if (!(duration > 0)) throw new Error("Load a track before exporting a video.");
  const offline = await encodeOffline({ stage, audioBuffer, width, height, fps, duration, signal, onProgress, seek }).catch((err) => {
    if (err?.name === "AbortError") throw err;
    return null;
  });
  if (offline) return offline;
  return recordRealtime({ stage, width, height, fps, duration, signal, onProgress, startPlayback, stopPlayback, audioNode, audioContext, audioTracks, readTime });
}
