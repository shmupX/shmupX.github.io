// MV Creator: the words in something shared or picked, for words.js.
//
//   text, notes, .txt/.md, lyrics (.vtt .srt .lrc)  read as they are
//   PDF                                            its text, by pdf.js
//   photo of a page or a note (camera, gallery)    OCR, by Tesseract.js
//
// Both libraries load from the jsDelivr CDN the first time they are needed
// (the browser keeps them after that), the same way the automatic subtitles
// load Whisper. Everything runs in this browser; nothing is uploaded.

const TESSERACT = "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.esm.min.js";
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.min.mjs";
const PDFJS_WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs";

const TEXT_EXT = /\.(txt|md|markdown|text|vtt|srt|lrc|csv)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|heic|heif|bmp)$/i;

/** What kind of thing this is: "text", "pdf", "image" or "" for none. */
export function kindOf({ name = "", type = "" }) {
  type = String(type).toLowerCase();
  if (type.startsWith("text/") || type === "application/x-subrip" || TEXT_EXT.test(name)) return "text";
  if (type === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (type.startsWith("image/") || IMAGE_EXT.test(name)) return "image";
  return "";
}

/** A screenshot stays a picture: its words are an app's, not a note's. */
export function isScreenshot(name = "") {
  return /screen[\s_-]?shot|screen[\s_-]?capture/i.test(name);
}

/** The text of a PDF, page by page, at most `maxPages`. */
export async function pdfText(blob, { maxPages = 30 } = {}) {
  const lib = await import(/* @vite-ignore */ PDFJS);
  const pdfjs = lib.getDocument ? lib : lib.default;
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  const pages = [];
  for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    let text = "";
    for (const item of content.items) {
      text += item.str ?? "";
      if (item.hasEOL) text += "\n";
      else if (item.str && !/\s$/.test(item.str)) text += " ";
    }
    pages.push(text);
  }
  await doc.destroy?.();
  return pages.join("\n\n");
}

let ocrWorker = null;

/**
 * The words in a picture. Resolves { text, confidence } (0-100). progress
 * gets 0-1 while the reader downloads and reads.
 */
export async function ocr(blob, progress = () => {}) {
  if (!ocrWorker) {
    // The ESM build exports the whole library as its default.
    const lib = await import(/* @vite-ignore */ TESSERACT);
    const createWorker = lib.createWorker ?? lib.default?.createWorker;
    if (typeof createWorker !== "function") throw new Error("the text reader didn't load");
    ocrWorker = await createWorker("eng", 1, {
      logger: (m) => {
        if (typeof m?.progress === "number") progress(m.progress, m.status || "");
      },
    });
  }
  const { data } = await ocrWorker.recognize(blob);
  return { text: data?.text ?? "", confidence: data?.confidence ?? 0 };
}

/** Lets the OCR reader go once there is nothing left to read. */
export async function ocrDone() {
  const w = ocrWorker;
  ocrWorker = null;
  await w?.terminate?.().catch?.(() => {});
}
