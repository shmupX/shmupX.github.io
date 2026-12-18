// MV Creator: a music video made from words alone.
//
// A note, a text file, the text of a PDF or a photo of a page (after OCR)
// becomes a project that plays by itself: one line of words per bar or two
// on a SUBTITLES lane, every word shown as a spriteX sprite (kinetic), on a
// phone-shaped stage, and two rules on the words said most: the first
// flashes SUPER FINISH, the second brings on the AUDIO PARTY. Lyrics with
// timings (WebVTT, SRT or LRC) keep their own times.
//
// Plain data and strings, no DOM, so a test can run it as is. Getting the
// words out of a photo or a PDF is extract.js's job.

import { barLen, newLane, newProject, round, uid } from "./project.js";
import { newTrigger } from "./triggers.js";

/** Words that say little on their own; a rule never fires on these. */
const STOP = new Set(
  ("a about above after again against all also am an and any are as at be because been before being below between both " +
    "but by can could did do does doing down during each few for from further had has have having he her here hers him " +
    "his how i if in into is it its just let me more most my no nor not now of off on once only or other our ours out " +
    "over own same she should so some such than that the their them then there these they this those through to too " +
    "under until up very was we were what when where which while who whom why will with would you your yours yeah gonna " +
    "wanna got get like just really thing things one two three okay ok oh im ive dont cant wont thats youre theyre").split(" "),
);

const MAX_LINES = 120;
const MAX_WORDS = 7;

/** Seconds from "01:02:03.456", "02:03,456" or "02:03.45". */
function seconds(stamp) {
  const parts = stamp.trim().replace(",", ".").split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return NaN;
  return parts.reduce((sum, n) => sum * 60 + n, 0);
}

/**
 * Lines that already know their times: WebVTT or SRT cues ("00:01.000 -->
 * 00:03.000"), or LRC lyrics ("[00:12.34] words"). null when the text has
 * none.
 */
export function parseTimed(text) {
  const src = String(text ?? "").replace(/\r\n?/g, "\n");
  if (/-->/.test(src)) {
    const out = [];
    for (const block of src.split(/\n{2,}/)) {
      const lines = block.split("\n");
      const at = lines.findIndex((l) => l.includes("-->"));
      if (at < 0) continue;
      const [a, b] = lines[at].split("-->");
      const start = seconds(a);
      const end = seconds(String(b).trim().split(/\s+/)[0]);
      const words = lines.slice(at + 1).join(" ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      if (Number.isFinite(start) && Number.isFinite(end) && end > start && words) out.push({ start, end, text: words });
    }
    return out.length ? out : null;
  }
  const lrc = [...src.matchAll(/^\s*((?:\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\])+)\s*(.*)$/gm)];
  if (lrc.length < 2) return null;
  const hits = [];
  for (const m of lrc) {
    for (const s of m[1].matchAll(/\[(\d{1,2}:\d{2}(?:[.:]\d{1,3})?)\]/g)) {
      const t = seconds(s[1].replace(/:(\d{1,3})$/, (x, f) => (s[1].split(":").length > 2 ? "." + f : x)));
      if (Number.isFinite(t)) hits.push({ start: t, text: m[2].trim() });
    }
  }
  hits.sort((x, y) => x.start - y.start);
  const out = [];
  for (let i = 0; i < hits.length; i++) {
    if (!hits[i].text) continue;
    const next = hits[i + 1]?.start ?? hits[i].start + 3;
    out.push({ start: hits[i].start, end: Math.max(hits[i].start + 0.5, Math.min(next, hits[i].start + 8)), text: hits[i].text });
  }
  return out.length ? out : null;
}

/**
 * The note's words as short lines: links, list marks, headings and tick
 * boxes dropped; each sentence its own line; long ones cut to MAX_WORDS.
 */
export function cleanLines(text, maxWords = MAX_WORDS) {
  const out = [];
  const src = String(text ?? "").replace(/\r\n?/g, "\n").replace(/https?:\/\/\S+|www\.\S+/gi, " ");
  for (let line of src.split("\n")) {
    line = line
      .replace(/^\s*(?:(?:[-*+•▪◦]|\d+[.)]|#{1,6}|>|\[[ xX]\])\s*)+/, "")
      .replace(/[*_`~|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!/\p{L}/u.test(line)) continue;
    for (const sentence of line.split(/(?<=[.!?;])\s+/)) {
      const words = sentence.split(" ").filter(Boolean);
      for (let i = 0; i < words.length; i += maxWords) {
        // Split long sentences evenly rather than leaving one stray word.
        const left = words.length - i;
        const take = left > maxWords && left < maxWords * 2 ? Math.ceil(left / 2) : maxWords;
        const piece = words.slice(i, i + take).join(" ");
        i += take - maxWords;
        if (/\p{L}/u.test(piece)) out.push(piece);
        if (out.length >= MAX_LINES) return out;
      }
    }
  }
  return out;
}

/** How many real words (two letters or more) a text holds. */
export function wordCount(text) {
  return (String(text ?? "").match(/\p{L}[\p{L}'’-]*\p{L}/gu) ?? []).length;
}

/** The words said most (four letters or more, not STOP), most first. */
export function keywords(lines, n = 2) {
  const count = new Map();
  let order = 0;
  for (const line of lines) {
    for (const raw of line.toLowerCase().match(/\p{L}[\p{L}'’-]*/gu) ?? []) {
      const w = raw.replace(/['’-]+$/, "");
      if (w.length < 4 || STOP.has(w.replace(/['’]/g, ""))) continue;
      const c = count.get(w) ?? { n: 0, first: order++ };
      c.n++;
      count.set(w, c);
    }
  }
  return [...count.entries()]
    .sort((a, b) => b[1].n - a[1].n || b[0].length - a[0].length || a[1].first - b[1].first)
    .slice(0, n)
    .map(([w]) => w);
}

/** A project title from the note's first line, or NOTE MV. */
export function titleFrom(lines, given = "") {
  const pick = String(given || lines[0] || "").replace(/\.[a-z0-9]{1,4}$/i, "").replace(/[_]+/g, " ").trim();
  if (!pick || !/\p{L}/u.test(pick)) return "NOTE MV";
  const short = pick.length > 32 ? pick.slice(0, 32).replace(/\s+\S*$/, "") : pick;
  return short.toUpperCase();
}

/**
 * A whole project from the words in `text`. Returns null when there are no
 * words in it. `title` names it (a file's name, a note's title); otherwise
 * its first line does.
 */
export function wordsToProject(text, { title = "" } = {}) {
  const timed = parseTimed(text);
  const lines = timed ? timed.map((c) => c.text) : cleanLines(text);
  if (!lines.length) return null;

  const p = newProject(titleFrom(lines, title));
  p.aspect = "9:16";
  p.kinetic = true;
  const bar = barLen(p);
  const subs = p.lanes.find((l) => l.kind === "subtitle");
  subs.name = "WORDS";
  if (timed) {
    subs.clips = timed.map((c) => ({ id: uid(), start: round(c.start), len: round(c.end - c.start), text: c.text, who: "" }));
  } else {
    // One bar for a short line, two for a long one, after a bar of count-in.
    let at = bar;
    subs.clips = lines.map((text) => {
      const len = (text.split(" ").length > 4 ? 2 : 1) * bar;
      const clip = { id: uid(), start: round(at), len: round(len), text, who: "" };
      at += len;
      return clip;
    });
  }
  const last = subs.clips[subs.clips.length - 1];
  p.duration = round(Math.max(bar * 4, last.start + last.len + bar));

  const [first, second] = keywords(lines);
  if (first) {
    const r = newTrigger("word");
    r.word = first;
    r.picture = "super-finish";
    r.hold = 1.5;
    p.triggers.push(r);
  }
  if (second) {
    const r = newTrigger("word");
    r.word = second;
    r.type = "party";
    r.picture = "party";
    r.hold = 3;
    p.triggers.push(r);
  }
  if (!p.lanes.some((l) => l.kind === "image")) p.lanes.push(newLane("image"));
  return p;
}
