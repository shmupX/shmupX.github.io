// TikTok's OAuth and Content Posting endpoints, as plain fetch calls.
//
// Nothing here touches Deno or Cloudflare APIs, so the same file runs in the
// Worker, in `deno task posting:serve` on a laptop, and under the tests (which
// hand in a fake `fetch`). Endpoints and limits follow TikTok's docs as read on
// 2026-12-14:
//   https://developers.tiktok.com/doc/login-kit-web
//   https://developers.tiktok.com/docs/en/oauth-user-access-token-management
//   https://developers.tiktok.com/docs/en/content-posting-api-reference-upload-video
//   https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post
//   https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide
//   https://developers.tiktok.com/docs/en/content-posting-api-reference-get-video-status

export const AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";
export const API_ORIGIN = "https://open.tiktokapis.com";

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

/** What /v2/oauth/token/ hands back, for both a code and a refresh. */
export interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token: string;
  refresh_expires_in: number;
  open_id: string;
  scope: string;
  token_type: string;
}

/** The tokens as kept, with absolute expiry times (ms since epoch). */
export interface StoredTokens {
  open_id: string;
  scope: string;
  access_token: string;
  access_expires_at: number;
  refresh_token: string;
  refresh_expires_at: number;
  updated_at: number;
}

export class TikTokError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 502,
    readonly logid?: string,
  ) {
    super(message);
    this.name = "TikTokError";
  }
}

export interface AppCredentials {
  clientKey: string;
  clientSecret: string;
  redirectUri: string;
}

export function authorizeUrl(
  creds: Pick<AppCredentials, "clientKey" | "redirectUri">,
  scopes: string[],
  state: string,
): string {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("client_key", creds.clientKey);
  url.searchParams.set("scope", scopes.join(","));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", creds.redirectUri);
  url.searchParams.set("state", state);
  // Always show the consent page, so the account being connected is the one
  // you meant and not whoever the browser is signed in as.
  url.searchParams.set("disable_auto_auth", "1");
  return url.toString();
}

export function toStored(t: TokenResponse, now = Date.now()): StoredTokens {
  return {
    open_id: t.open_id,
    scope: t.scope,
    access_token: t.access_token,
    access_expires_at: now + t.expires_in * 1000,
    refresh_token: t.refresh_token,
    refresh_expires_at: now + t.refresh_expires_in * 1000,
    updated_at: now,
  };
}

async function tokenCall(
  fetchImpl: FetchLike,
  form: Record<string, string>,
): Promise<TokenResponse> {
  const res = await fetchImpl(`${API_ORIGIN}/v2/oauth/token/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Cache-Control": "no-cache",
    },
    body: new URLSearchParams(form),
  });
  const body = await res.json().catch(() => ({})) as Record<string, unknown>;
  // The v2 token endpoint reports failures as top-level `error` and
  // `error_description` fields (with a 200 status as often as not).
  if (!res.ok || typeof body.error === "string" || !body.access_token) {
    throw new TikTokError(
      String(body.error ?? `http_${res.status}`),
      String(body.error_description ?? "TikTok refused the token request"),
      res.status >= 500 ? 502 : 400,
      typeof body.log_id === "string" ? body.log_id : undefined,
    );
  }
  return body as unknown as TokenResponse;
}

export function exchangeCode(
  fetchImpl: FetchLike,
  creds: AppCredentials,
  code: string,
): Promise<TokenResponse> {
  return tokenCall(fetchImpl, {
    client_key: creds.clientKey,
    client_secret: creds.clientSecret,
    // The callback hands the code over URL-encoded; TikTok wants it decoded.
    code: safeDecode(code),
    grant_type: "authorization_code",
    redirect_uri: creds.redirectUri,
  });
}

export function refreshTokens(
  fetchImpl: FetchLike,
  creds: AppCredentials,
  refreshToken: string,
): Promise<TokenResponse> {
  return tokenCall(fetchImpl, {
    client_key: creds.clientKey,
    client_secret: creds.clientSecret,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
}

export async function revokeToken(
  fetchImpl: FetchLike,
  creds: AppCredentials,
  accessToken: string,
): Promise<void> {
  const res = await fetchImpl(`${API_ORIGIN}/v2/oauth/revoke/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: creds.clientKey,
      client_secret: creds.clientSecret,
      token: accessToken,
    }),
  });
  if (!res.ok) {
    throw new TikTokError(`http_${res.status}`, "TikTok refused the revoke");
  }
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** POST a JSON body with the user's token to a /v2/post/... endpoint. */
async function postApi<T>(
  fetchImpl: FetchLike,
  accessToken: string,
  path: string,
  body: unknown,
): Promise<T> {
  const res = await fetchImpl(`${API_ORIGIN}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({})) as {
    data?: T;
    error?: { code?: string; message?: string; logid?: string };
  };
  const code = json.error?.code ?? (res.ok ? "ok" : `http_${res.status}`);
  if (code !== "ok") {
    throw new TikTokError(
      code,
      json.error?.message || `TikTok answered ${res.status}`,
      res.status === 429
        ? 429
        : res.status >= 400 && res.status < 500
        ? 400
        : 502,
      json.error?.logid,
    );
  }
  return (json.data ?? {}) as T;
}

export interface CreatorInfo {
  creator_avatar_url?: string;
  creator_username?: string;
  creator_nickname?: string;
  privacy_level_options: string[];
  comment_disabled?: boolean;
  duet_disabled?: boolean;
  stitch_disabled?: boolean;
  max_video_post_duration_sec?: number;
}

export function creatorInfo(
  fetchImpl: FetchLike,
  accessToken: string,
): Promise<CreatorInfo> {
  return postApi(
    fetchImpl,
    accessToken,
    "/v2/post/publish/creator_info/query/",
    undefined,
  );
}

// --- Chunking -------------------------------------------------------------

export const MIN_CHUNK = 5 * 1024 * 1024; // 5 MB
export const MAX_CHUNK = 64 * 1024 * 1024; // 64 MB
export const MAX_LAST_CHUNK = 128 * 1024 * 1024; // the last one may run to 128 MB
export const MAX_VIDEO = 4 * 1024 * 1024 * 1024; // 4 GB
/** What a file over 64 MB is cut into; the remainder joins the last chunk. */
export const DEFAULT_CHUNK = 16 * 1024 * 1024;

export interface ChunkPlan {
  video_size: number;
  chunk_size: number;
  total_chunk_count: number;
}

/**
 * TikTok's rules: a file up to 64 MB goes whole as one chunk; a bigger one is
 * cut into `chunk_size` pieces (5–64 MB), `total_chunk_count` is the size
 * divided by `chunk_size` rounded down, and the trailing bytes ride along in
 * the last chunk.
 */
export function chunkPlan(videoSize: number, chunk = DEFAULT_CHUNK): ChunkPlan {
  if (!Number.isSafeInteger(videoSize) || videoSize <= 0) {
    throw new TikTokError("invalid_param", "video_size must be > 0", 400);
  }
  if (videoSize > MAX_VIDEO) {
    throw new TikTokError("invalid_param", "TikTok takes at most 4 GB", 400);
  }
  if (videoSize <= MAX_CHUNK) {
    return {
      video_size: videoSize,
      chunk_size: videoSize,
      total_chunk_count: 1,
    };
  }
  const size = Math.min(MAX_CHUNK, Math.max(MIN_CHUNK, Math.floor(chunk)));
  const count = Math.floor(videoSize / size);
  return { video_size: videoSize, chunk_size: size, total_chunk_count: count };
}

/** Byte ranges [start, endInclusive] for each chunk of a plan. */
export function chunkRanges(plan: ChunkPlan): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < plan.total_chunk_count; i++) {
    const start = i * plan.chunk_size;
    const end = i === plan.total_chunk_count - 1
      ? plan.video_size - 1
      : start + plan.chunk_size - 1;
    out.push([start, end]);
  }
  return out;
}

// --- Publishing -----------------------------------------------------------

export type SourceInfo =
  | ({ source: "FILE_UPLOAD" } & ChunkPlan)
  | { source: "PULL_FROM_URL"; video_url: string };

export interface InitResult {
  publish_id: string;
  upload_url?: string;
}

/** Send to the creator's TikTok inbox as a draft (scope video.upload). */
export function initInbox(
  fetchImpl: FetchLike,
  accessToken: string,
  source: SourceInfo,
): Promise<InitResult> {
  return postApi(
    fetchImpl,
    accessToken,
    "/v2/post/publish/inbox/video/init/",
    { source_info: source },
  );
}

export const PRIVACY_LEVELS = [
  "PUBLIC_TO_EVERYONE",
  "MUTUAL_FOLLOW_FRIENDS",
  "FOLLOWER_OF_CREATOR",
  "SELF_ONLY",
] as const;
export type PrivacyLevel = typeof PRIVACY_LEVELS[number];

export interface PostInfo {
  title?: string;
  privacy_level: PrivacyLevel;
  disable_comment?: boolean;
  disable_duet?: boolean;
  disable_stitch?: boolean;
  video_cover_timestamp_ms?: number;
  brand_content_toggle?: boolean;
  brand_organic_toggle?: boolean;
  is_aigc?: boolean;
}

/** Post straight to the profile (scope video.publish). */
export function initDirect(
  fetchImpl: FetchLike,
  accessToken: string,
  postInfo: PostInfo,
  source: SourceInfo,
): Promise<InitResult> {
  return postApi(fetchImpl, accessToken, "/v2/post/publish/video/init/", {
    post_info: postInfo,
    source_info: source,
  });
}

export interface PublishStatus {
  status:
    | "PROCESSING_UPLOAD"
    | "PROCESSING_DOWNLOAD"
    | "SEND_TO_USER_INBOX"
    | "PUBLISH_COMPLETE"
    | "FAILED"
    | string;
  fail_reason?: string;
  publicaly_available_post_id?: Array<string | number>;
  uploaded_bytes?: number;
  downloaded_bytes?: number;
}

export function fetchStatus(
  fetchImpl: FetchLike,
  accessToken: string,
  publishId: string,
): Promise<PublishStatus> {
  return postApi(fetchImpl, accessToken, "/v2/post/publish/status/fetch/", {
    publish_id: publishId,
  });
}

/**
 * PUT a file to the upload_url from an init, chunk by chunk, in order.
 * `read(start, endInclusive)` returns those bytes. Used by the CLI on the
 * machine that has the render; the server never carries video bytes.
 */
export async function uploadChunks(
  fetchImpl: FetchLike,
  uploadUrl: string,
  plan: ChunkPlan,
  contentType: string,
  read: (start: number, end: number) => Promise<Uint8Array<ArrayBuffer>>,
  onProgress?: (sent: number, total: number) => void,
): Promise<void> {
  const ranges = chunkRanges(plan);
  for (const [i, [start, end]] of ranges.entries()) {
    const bytes = await read(start, end);
    if (bytes.byteLength !== end - start + 1) {
      throw new TikTokError(
        "short_read",
        "the file changed while uploading",
        400,
      );
    }
    let attempt = 0;
    while (true) {
      const res = await fetchImpl(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": contentType,
          "Content-Length": String(bytes.byteLength),
          "Content-Range": `bytes ${start}-${end}/${plan.video_size}`,
        },
        body: bytes,
      });
      await res.body?.cancel();
      const last = i === ranges.length - 1;
      if (res.status === 201 || (res.status === 206 && !last)) break;
      if (res.status === 206 && last) {
        throw new TikTokError("upload_incomplete", "TikTok still wants bytes");
      }
      if (res.status >= 500 && attempt < 3) {
        attempt++;
        await new Promise((r) => setTimeout(r, 1000 * attempt));
        continue;
      }
      const why: Record<number, string> = {
        400: "TikTok said the chunk headers were wrong",
        403: "the upload link ran out (they last one hour); start again",
        404: "TikTok has no upload waiting at that link",
        416: "TikTok's idea of the upload progress differs; start again",
      };
      throw new TikTokError(
        `upload_http_${res.status}`,
        why[res.status] ?? `upload failed with HTTP ${res.status}`,
      );
    }
    onProgress?.(end + 1, plan.video_size);
  }
}

export function contentTypeFor(path: string): string {
  const p = path.toLowerCase();
  if (p.endsWith(".mov")) return "video/quicktime";
  if (p.endsWith(".webm")) return "video/webm";
  return "video/mp4";
}
