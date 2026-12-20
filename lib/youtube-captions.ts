// /api/youtube-captions?url=<YouTube or Shorts link>: that video's captions
// as WebVTT, for MV Creator (static/mv/). Browsers can't read YouTube's
// captions themselves (no CORS), so the server does: it asks YouTube's player
// for the caption tracks, picks one (the language asked for, else English,
// written before automatic) and turns it into cues. Answers JSON:
//   { id, title, lang, label, auto, vtt }      or      { error }
// with 404 when the video has no captions and 502 when YouTube won't answer.

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CACHE_MS = 60 * 60 * 1000;

export interface CaptionTrack {
  baseUrl: string;
  languageCode: string;
  kind?: string;
  name?: string;
}

export interface Cue {
  start: number;
  end: number;
  text: string;
}

export interface YouTubeDeps {
  fetch?: typeof fetch;
  now?: () => number;
}

/** The 11-character id in a YouTube, youtu.be, Shorts, live or embed link. */
export function youtubeId(raw: string): string | null {
  const s = String(raw || "").trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  let u: URL;
  try {
    u = new URL(/^[a-z][\w+.-]*:\/\//i.test(s) ? s : "https://" + s);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = u.searchParams.get("v");
    const m = /^\/(?:shorts|live|embed|v|e)\/([^/?#]+)/.exec(u.pathname);
    if (!id && m) id = m[1];
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
function decode(s: string): string {
  // Twice: YouTube's XML sometimes holds escaped escapes (&amp;#39;).
  for (let i = 0; i < 2; i++) {
    s = s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X"
          ? parseInt(e.slice(2), 16)
          : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : all;
      }
      return ENTITIES[e.toLowerCase()] ?? all;
    });
  }
  return s;
}
const clean = (s: string) =>
  decode(s.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();

/** Cues from a timedtext answer: the classic XML, srv3 XML or json3. */
export function parseTimedText(body: string): Cue[] {
  const cues: Cue[] = [];
  const t = body.trimStart();
  if (t.startsWith("{")) {
    const j = JSON.parse(t) as {
      events?: {
        tStartMs?: number;
        dDurationMs?: number;
        segs?: { utf8?: string }[];
      }[];
    };
    for (const e of j.events ?? []) {
      const text = (e.segs ?? []).map((s) => s.utf8 ?? "").join("").replace(
        /\s+/g,
        " ",
      ).trim();
      if (!text) continue;
      const start = (e.tStartMs ?? 0) / 1000;
      cues.push({ start, end: start + (e.dDurationMs ?? 0) / 1000, text });
    }
  } else if (/<text\b/.test(t)) {
    for (const m of t.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
      const start = Number(/\bstart="([\d.]+)"/.exec(m[1])?.[1]);
      const dur = Number(/\bdur="([\d.]+)"/.exec(m[1])?.[1] ?? 0);
      const text = clean(m[2]);
      if (Number.isFinite(start) && text) {
        cues.push({ start, end: start + dur, text });
      }
    }
  } else {
    for (const m of t.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
      const ms = Number(/\bt="(\d+)"/.exec(m[1])?.[1]);
      const d = Number(/\bd="(\d+)"/.exec(m[1])?.[1] ?? 0);
      const text = clean(m[2]);
      if (Number.isFinite(ms) && text) {
        cues.push({ start: ms / 1000, end: (ms + d) / 1000, text });
      }
    }
  }
  // Song captions wrap lines in ♪ and mark gaps like [Music] or [♪♪♪]:
  // keep the words, drop the markers.
  for (let i = cues.length - 1; i >= 0; i--) {
    const text = cues[i].text.replace(/[♪♫]+/g, "").replace(/\s+/g, " ").trim();
    if (!text || /^\[[^\]]*\]$|^\([^)]*\bmusic\b[^)]*\)$/i.test(text)) {
      cues.splice(i, 1);
    } else cues[i].text = text;
  }
  cues.sort((a, b) => a.start - b.start);
  // Automatic captions roll: each line stays up under the next. Cut every
  // cue at the next one's start so the lane has no overlaps.
  for (let i = 0; i < cues.length; i++) {
    const next = cues[i + 1];
    if (next && cues[i].end > next.start) cues[i].end = next.start;
    if (cues[i].end <= cues[i].start) cues[i].end = cues[i].start + 1;
  }
  return cues;
}

const stamp = (x: number) => {
  const ms = Math.max(0, Math.round(x * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor(ms / 60_000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms % 1000, 3)}`;
};
export function toVTT(cues: Cue[]): string {
  return "WEBVTT\n\n" +
    cues.map((c) => `${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}`).join(
      "\n\n",
    ) +
    "\n";
}

/** The track to use: the language asked for, else English, written before automatic. */
export function pickTrack(
  tracks: CaptionTrack[],
  lang = "",
): CaptionTrack | null {
  if (!tracks.length) return null;
  const want = lang.toLowerCase().split("-")[0];
  const base = (t: CaptionTrack) => t.languageCode.toLowerCase().split("-")[0];
  const score = (t: CaptionTrack) =>
    (want && base(t) === want ? 8 : 0) + (base(t) === "en" ? 4 : 0) +
    (t.kind === "asr" ? 0 : 2);
  return [...tracks].sort((a, b) => score(b) - score(a))[0];
}

/** The JSON array that follows `"captionTracks":` in a watch page. */
function tracksFromHtml(html: string): CaptionTrack[] {
  const at = html.indexOf('"captionTracks":');
  if (at < 0) return [];
  let i = html.indexOf("[", at);
  if (i < 0) return [];
  const from = i;
  let depth = 0, inStr = false;
  for (; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (ch === "\\") i++;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === "[" || ch === "{") depth++;
    else if (ch === "]" || ch === "}") {
      if (--depth === 0) break;
    }
  }
  try {
    return normalize(JSON.parse(html.slice(from, i + 1)));
  } catch {
    return [];
  }
}

// deno-lint-ignore no-explicit-any
function normalize(list: any): CaptionTrack[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((t) => t && typeof t.baseUrl === "string")
    .map((t) => ({
      baseUrl: t.baseUrl,
      languageCode: String(t.languageCode ?? ""),
      kind: t.kind,
      name: t.name?.simpleText ??
        t.name?.runs?.map((r: { text: string }) => r.text).join("") ?? "",
    }));
}

class Answer extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

interface Found {
  id: string;
  title: string;
  lang: string;
  label: string;
  auto: boolean;
  vtt: string;
  lines: number;
}

const cache = new Map<string, { at: number; found: Found }>();

export async function fetchYouTubeCaptions(
  id: string,
  lang = "",
  deps: YouTubeDeps = {},
): Promise<Found> {
  const f = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const key = id + "|" + lang;
  const hit = cache.get(key);
  if (hit && now() - hit.at < CACHE_MS) return hit.found;

  const headers = {
    "user-agent": UA,
    "accept-language": "en-US,en;q=0.9",
    cookie: "CONSENT=YES+1",
  };
  const page = await f(`https://www.youtube.com/watch?v=${id}&hl=en`, {
    headers,
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!page?.ok) {
    throw new Answer(502, "YouTube didn't answer. Try again in a minute.");
  }
  const html = await page.text();
  if (/class="g-recaptcha"/.test(html)) {
    throw new Answer(
      502,
      "YouTube is asking this server to prove it's a person, so it can't read captions right now.",
    );
  }
  let title = decode(
    /<meta name="title" content="([^"]*)"/.exec(html)?.[1] ?? "",
  );
  let tracks: CaptionTrack[] = [];
  let why = "";

  // YouTube's Android player hands out caption addresses that work without
  // the web player's tokens; the watch page's own list is the fallback.
  const apiKey = /"INNERTUBE_API_KEY":\s*"([^"]+)"/.exec(html)?.[1];
  if (apiKey) {
    const res = await f(
      `https://www.youtube.com/youtubei/v1/player?key=${apiKey}&prettyPrint=false`,
      {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          context: {
            client: {
              clientName: "ANDROID",
              clientVersion: "20.10.38",
              hl: "en",
            },
          },
          videoId: id,
        }),
        signal: AbortSignal.timeout(10_000),
      },
    ).catch(() => null);
    if (res?.ok) {
      // deno-lint-ignore no-explicit-any
      const j: any = await res.json().catch(() => ({}));
      title ||= j?.videoDetails?.title ?? "";
      tracks = normalize(
        j?.captions?.playerCaptionsTracklistRenderer?.captionTracks,
      );
      const ps = j?.playabilityStatus;
      if (ps?.status && ps.status !== "OK") why = ps.reason || ps.status;
    }
  }
  if (!tracks.length) tracks = tracksFromHtml(html);
  if (!tracks.length) {
    if (/not a bot|sign in to confirm/i.test(why)) {
      throw new Answer(
        502,
        "YouTube is asking this server to sign in, so it can't read captions right now.",
      );
    }
    if (
      /unavailable|private|removed/i.test(why) || /"status":"ERROR"/.test(html)
    ) {
      throw new Answer(404, "That video isn't available.");
    }
    throw new Answer(404, "That video has no captions on YouTube.");
  }

  const track = pickTrack(tracks, lang)!;
  const capUrl = track.baseUrl.replace(/&fmt=[^&]*/g, "");
  const cap = await f(capUrl, { headers, signal: AbortSignal.timeout(10_000) })
    .catch(() => null);
  if (!cap?.ok) {
    throw new Answer(
      502,
      "YouTube didn't hand over the captions. Try again in a minute.",
    );
  }
  const cues = parseTimedText(await cap.text());
  if (!cues.length) {
    throw new Answer(
      502,
      "YouTube sent empty captions for that video. Try again in a minute.",
    );
  }
  const found: Found = {
    id,
    title,
    lang: track.languageCode,
    label: track.name || track.languageCode,
    auto: track.kind === "asr",
    vtt: toVTT(cues),
    lines: cues.length,
  };
  cache.set(key, { at: now(), found });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return found;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": status === 200 ? "public, max-age=3600" : "no-store",
      "access-control-allow-origin": "*",
    },
  });

export async function youtubeCaptionsResponse(
  req: Request,
  deps: YouTubeDeps = {},
): Promise<Response | null> {
  const url = new URL(req.url);
  if (url.pathname !== "/api/youtube-captions") return null;
  if (req.method !== "GET" && req.method !== "HEAD") {
    return json(405, { error: "Use GET." });
  }
  const id = youtubeId(
    url.searchParams.get("url") ?? url.searchParams.get("v") ?? "",
  );
  if (!id) return json(400, { error: "That isn't a YouTube or Shorts link." });
  try {
    return json(
      200,
      await fetchYouTubeCaptions(id, url.searchParams.get("lang") ?? "", deps),
    );
  } catch (err) {
    if (err instanceof Answer) return json(err.status, { error: err.message });
    return json(502, { error: "Couldn't read that video's captions." });
  }
}
