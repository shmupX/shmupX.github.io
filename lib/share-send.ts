// Share to link: the installable PWA at /send/ (link.codemonkey.games).
//
// Android's share sheet posts a URL, some text, or a picture to the PWA.
// The page then calls POST /api/share with the passphrase Daniel entered
// once. A URL (or text that holds one) becomes a short link through the
// existing shortener (lib/short-links.ts). A picture is committed byte for
// byte to the root of easierbycode/easierbycode.github.io through the
// GitHub Contents API, so it is served at https://easierbycode.com/<file>,
// and a short link is made pointing at that address.
//
// The GitHub token and the passphrase live only in server env vars
// (EASIERBYCODE_GITHUB_TOKEN, SHARE_PASSPHRASE). The client never sees the
// token. Dynamic short links stay in the same Realtime Database the /links/
// page already uses; they are not listed in /directory.txt.

import {
  createLink,
  normalizeDestination,
  randomName,
  RESERVED_NAMES,
  siteUses,
} from "./short-links.ts";

/** Biggest picture the share endpoint will take. */
export const MAX_SHARE_BYTES = 25 * 1024 * 1024;

/** Where committed pictures are served. */
export const IMAGE_HOST = "https://easierbycode.com";

/** GitHub repo that is easierbycode.com. */
export const GITHUB_REPO = "easierbycode/easierbycode.github.io";
export const GITHUB_BRANCH = "master";
export const GITHUB_API = "https://api.github.com";

/** Short links made here always read on this host. */
export const SHORT_HOST = "https://link.codemonkey.games";

const IMAGE_EXT: Record<string, string> = {
  "image/gif": "gif",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
};

const EXT_TYPE: Record<string, string> = {
  gif: "image/gif",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
  bmp: "image/bmp",
};

const IMAGE_EXT_RE = /\.(gif|png|jpe?g|webp|avif|heic|heif|bmp)$/i;

const URL_IN_TEXT =
  /(?:https?:\/\/|www\.)[^\s<>"']+|(?<![\w./:@-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s<>"']*)?/gi;

export type Fetch = typeof fetch;

export interface ShareFile {
  name: string;
  type: string;
  bytes: Uint8Array;
}

export interface ShareInput {
  url?: string;
  text?: string;
  title?: string;
  file?: ShareFile | null;
}

export interface ShareOk {
  ok: true;
  kind: "link" | "image";
  name: string;
  short: string;
  url: string;
  filename?: string;
  publicUrl?: string;
  note?: string;
}

export interface ShareErr {
  ok: false;
  error: string;
  status: number;
}

export type ShareResult = ShareOk | ShareErr;

export interface ShareDeps {
  fetch: Fetch;
  db?: string;
  githubToken: string;
  passphrase: string;
  githubApi?: string;
  siteUses?: (name: string) => Promise<boolean>;
  now?: number;
  random?: (n: number) => Uint8Array;
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

function env(name: string): string {
  return globalThis.Deno?.env.get(name)?.trim() ?? "";
}

export function sharePassphrase(): string {
  return env("SHARE_PASSPHRASE");
}

export function githubToken(): string {
  return env("EASIERBYCODE_GITHUB_TOKEN");
}

export function githubApiBase(): string {
  return (env("EASIERBYCODE_GITHUB_API") || GITHUB_API).replace(/\/+$/, "");
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  );
}

/** Constant-time check of the passphrase the PWA sends. */
export async function passphraseMatches(
  given: string,
  expected = sharePassphrase(),
): Promise<boolean> {
  if (!expected || !given) return false;
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** The passphrase from Authorization: Bearer or X-Share-Key. */
export function passphraseFrom(req: Request): string {
  const header = req.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(\S.*)$/i.exec(header);
  if (bearer) return bearer[1].trim();
  return (req.headers.get("x-share-key") ?? "").trim();
}

/** First http(s) URL in the share fields, normalised, or null. */
export function extractSharedUrl(
  url?: string | null,
  text?: string | null,
  title?: string | null,
): string | null {
  for (const field of [url, text, title]) {
    const raw = String(field ?? "").trim();
    if (!raw) continue;
    const direct = normalizeDestination(raw);
    if (direct) return direct;
    URL_IN_TEXT.lastIndex = 0;
    for (const m of raw.matchAll(URL_IN_TEXT)) {
      const found = normalizeDestination(m[0].replace(/[).,!?;:]+$/, ""));
      if (found) return found;
    }
  }
  return null;
}

function extOf(name: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(name);
  return m ? m[1].toLowerCase() : "";
}

/** MIME type of a shared picture, from its type or its name. */
export function imageTypeOfShare(file: ShareFile): string | null {
  const type = (file.type || "").split(";")[0].trim().toLowerCase();
  if (type.startsWith("image/") && type !== "image/svg+xml") return type;
  if (!type || type === "application/octet-stream") {
    const ext = extOf(file.name);
    return EXT_TYPE[ext] ??
      (IMAGE_EXT_RE.test(file.name) ? "image/jpeg" : null);
  }
  return null;
}

/**
 * A filename safe to put at the repo root: basename only, no path, letters
 * digits dots dashes underscores, an image extension kept or inferred.
 */
export function sanitizeFilename(raw: string, mime = ""): string {
  let name = String(raw || "").trim();
  try {
    name = decodeURIComponent(name);
  } catch { /* keep as given */ }
  name = name.replaceAll("\\", "/");
  name = name.slice(name.lastIndexOf("/") + 1);
  name = name.replace(/\s+/g, "-");
  name = name.replace(/[^A-Za-z0-9._-]+/g, "-");
  name = name.replace(/-+/g, "-").replace(/^\.+/, "").replace(/^-+|-+$/g, "");
  const wantedExt = IMAGE_EXT[mime.toLowerCase()] ?? "";
  let ext = extOf(name);
  let stem = ext ? name.slice(0, -(ext.length + 1)) : name;
  stem = stem.replace(/\.+/g, "-").replace(/^-+|-+$/g, "") || "image";
  if (stem.length > 80) stem = stem.slice(0, 80).replace(/-+$/g, "") || "image";
  if (!ext || (!(ext in EXT_TYPE) && ext !== "jpeg")) {
    ext = wantedExt || "bin";
  }
  if (ext === "jpeg") ext = "jpg";
  return `${stem}.${ext}`;
}

/** Same stem, a short suffix, same extension: photo.gif -> photo-k3n2.gif */
export function suffixedFilename(
  filename: string,
  random: (n: number) => Uint8Array = (n) =>
    crypto.getRandomValues(new Uint8Array(n)),
): string {
  const ext = extOf(filename);
  const stem = ext ? filename.slice(0, -(ext.length + 1)) : filename;
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = random(4);
  let suffix = "";
  for (const b of bytes) suffix += alphabet[b % alphabet.length];
  const base = stem.slice(0, 75) || "image";
  return ext ? `${base}-${suffix}.${ext}` : `${base}-${suffix}`;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

function githubHeaders(token: string): HeadersInit {
  return {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    "user-agent": "codemonkey-share-send",
    "x-github-api-version": "2022-11-28",
  };
}

function contentsUrl(api: string, filename: string): string {
  return `${api}/repos/${GITHUB_REPO}/contents/${encodeURIComponent(filename)}`;
}

/** True when that path already exists on master. */
export async function githubFileExists(
  filename: string,
  token: string,
  f: Fetch,
  api = GITHUB_API,
): Promise<boolean> {
  const res = await f(
    `${contentsUrl(api, filename)}?ref=${GITHUB_BRANCH}`,
    {
      headers: githubHeaders(token),
      signal: AbortSignal.timeout(15000),
    },
  );
  await res.body?.cancel();
  if (res.status === 404) return false;
  if (res.ok) return true;
  throw new Error(`GitHub answered ${res.status} looking up ${filename}`);
}

/**
 * Commit `bytes` to the repo root as `filename` on master, without
 * overwriting. On a collision a short suffix is added. Returns the name
 * that was written.
 */
export async function commitImage(
  filename: string,
  bytes: Uint8Array,
  token: string,
  f: Fetch,
  api = GITHUB_API,
  random?: (n: number) => Uint8Array,
): Promise<string> {
  let name = filename;
  for (let attempt = 0; attempt < 8; attempt++) {
    if (await githubFileExists(name, token, f, api)) {
      name = suffixedFilename(filename, random);
      continue;
    }
    const res = await f(contentsUrl(api, name), {
      method: "PUT",
      headers: githubHeaders(token),
      body: JSON.stringify({
        message: `Share image ${name}`,
        content: toBase64(bytes),
        branch: GITHUB_BRANCH,
      }),
      signal: AbortSignal.timeout(60000),
    });
    if (res.ok) {
      await res.body?.cancel();
      return name;
    }
    const status = res.status;
    const detail = await res.text().catch(() => "");
    if (status === 409 || status === 422) {
      name = suffixedFilename(filename, random);
      continue;
    }
    throw new Error(
      detail
        ? `GitHub answered ${status}: ${detail.slice(0, 180)}`
        : `GitHub answered ${status}`,
    );
  }
  throw new Error("couldn't find a free filename on easierbycode.com");
}

async function allocateShortLink(
  destination: string,
  deps: ShareDeps,
): Promise<{ name: string; short: string } | ShareErr> {
  const used = deps.siteUses ??
    ((name: string) => siteUses(new Request(`${SHORT_HOST}/`), name));
  let name = randomName(deps.random);
  try {
    for (let attempt = 0;; attempt++) {
      if (!RESERVED_NAMES.has(name) && !await used(name)) {
        if (
          (await createLink(name, destination, deps.fetch, deps.db)) ===
            "created"
        ) {
          return { name, short: `${SHORT_HOST}/${name}` };
        }
      }
      if (attempt >= 4) {
        return {
          ok: false,
          error: "couldn't find a free short-link name",
          status: 503,
        };
      }
      name = randomName(deps.random);
    }
  } catch (err) {
    return {
      ok: false,
      error: `couldn't save the short link: ${(err as Error).message}`,
      status: 502,
    };
  }
}

/** Turn a share (URL and/or picture) into a short link. */
export async function processShare(
  input: ShareInput,
  deps: ShareDeps,
): Promise<ShareResult> {
  const file = input.file && input.file.bytes.byteLength ? input.file : null;
  if (file) {
    if (file.bytes.byteLength > MAX_SHARE_BYTES) {
      return {
        ok: false,
        error: "that picture is over 25 MB",
        status: 413,
      };
    }
    const type = imageTypeOfShare(file);
    if (!type) {
      return {
        ok: false,
        error: "share a picture (PNG, JPEG, GIF, WebP, …)",
        status: 415,
      };
    }
    if (!deps.githubToken) {
      return {
        ok: false,
        error:
          "image sharing isn't configured (EASIERBYCODE_GITHUB_TOKEN is unset)",
        status: 503,
      };
    }
    const filename = sanitizeFilename(file.name, type);
    let stored: string;
    try {
      stored = await commitImage(
        filename,
        file.bytes,
        deps.githubToken,
        deps.fetch,
        deps.githubApi ?? GITHUB_API,
        deps.random,
      );
    } catch (err) {
      return {
        ok: false,
        error: `couldn't upload the picture: ${(err as Error).message}`,
        status: 502,
      };
    }
    const publicUrl = `${IMAGE_HOST}/${stored}`;
    const link = await allocateShortLink(publicUrl, deps);
    if ("error" in link) {
      return {
        ok: false,
        error: `${link.error}. The picture was uploaded to ${publicUrl}`,
        status: link.status,
      };
    }
    return {
      ok: true,
      kind: "image",
      name: link.name,
      short: link.short,
      url: publicUrl,
      filename: stored,
      publicUrl,
      note:
        "GitHub Pages can take about a minute to publish the image. The short link will start working once it does.",
    };
  }

  const dest = extractSharedUrl(input.url, input.text, input.title);
  if (!dest) {
    return {
      ok: false,
      error: "share a link, or text that contains a link, or a picture",
      status: 400,
    };
  }
  const link = await allocateShortLink(dest, deps);
  if ("error" in link) return link;
  return {
    ok: true,
    kind: "link",
    name: link.name,
    short: link.short,
    url: dest,
  };
}

async function readShareInput(req: Request): Promise<ShareInput | ShareErr> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_SHARE_BYTES + 1024 * 1024) {
    return { ok: false, error: "that picture is over 25 MB", status: 413 };
  }
  const type = (req.headers.get("content-type") ?? "").toLowerCase();
  if (type.includes("application/json")) {
    let body: { url?: unknown; text?: unknown; title?: unknown };
    try {
      body = await req.json();
    } catch {
      return { ok: false, error: "send JSON: { url }", status: 400 };
    }
    return {
      url: String(body.url ?? ""),
      text: String(body.text ?? ""),
      title: String(body.title ?? ""),
    };
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return {
      ok: false,
      error: "send a picture or a link as form data",
      status: 400,
    };
  }
  const files = [
    ...form.getAll("files"),
    ...form.getAll("file"),
    ...form.getAll("pic"),
    ...form.getAll("shots"),
  ].filter((f): f is File => f instanceof File && f.size > 0);
  let file: ShareFile | null = null;
  if (files[0]) {
    if (files[0].size > MAX_SHARE_BYTES) {
      return { ok: false, error: "that picture is over 25 MB", status: 413 };
    }
    file = {
      name: files[0].name || "image",
      type: files[0].type || "",
      bytes: new Uint8Array(await files[0].arrayBuffer()),
    };
  }
  return {
    url: String(form.get("url") ?? ""),
    text: String(form.get("text") ?? ""),
    title: String(form.get("title") ?? ""),
    file,
  };
}

/** POST /api/share: passphrase required; GitHub token stays on the server. */
export async function handleShareRequest(
  req: Request,
  deps: ShareDeps,
): Promise<Response> {
  if (!deps.passphrase) {
    return json({
      ok: false,
      error: "share isn't configured (SHARE_PASSPHRASE is unset)",
    }, 503);
  }
  const given = passphraseFrom(req);
  if (!await passphraseMatches(given, deps.passphrase)) {
    return json({ ok: false, error: "wrong passphrase" }, 401);
  }
  const input = await readShareInput(req);
  if ("error" in input) return json(input, input.status);
  const result = await processShare(input, deps);
  if (!result.ok) {
    return json({ ok: false, error: result.error }, result.status);
  }
  return json(result, 201);
}

export function defaultShareDeps(
  f: Fetch = fetch,
  req?: Request,
): ShareDeps {
  return {
    fetch: f,
    githubToken: githubToken(),
    passphrase: sharePassphrase(),
    githubApi: githubApiBase(),
    siteUses: req ? (name) => siteUses(req, name) : undefined,
  };
}
