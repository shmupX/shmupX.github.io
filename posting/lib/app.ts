// The posting server: one fetch handler, no framework, Web APIs only.
//
// It holds the TikTok client secret and the account's tokens, and answers the
// posting CLI (posting/cli.ts). Video bytes never pass through it: for an
// upload it asks TikTok for an upload link and hands that to the CLI, which
// PUTs the render straight from the machine that made it.
//
// Every route but /health and /tiktok/callback wants
// `Authorization: Bearer <POSTING_API_KEY>`. The callback is guarded by the
// one-time `state` that only an authorised /tiktok/auth-url call can mint, so
// a stranger can't connect their own TikTok account in place of yours.

import {
  type AppCredentials,
  authorizeUrl,
  chunkPlan,
  creatorInfo,
  exchangeCode,
  type FetchLike,
  fetchStatus,
  initDirect,
  initInbox,
  type PostInfo,
  PRIVACY_LEVELS,
  type PrivacyLevel,
  refreshTokens,
  revokeToken,
  type SourceInfo,
  type StoredTokens,
  TikTokError,
  toStored,
} from "./tiktok.ts";
import type { Store } from "./store.ts";
import { randomToken, secretsEqual, type Vault } from "./vault.ts";

export const DEFAULT_SCOPES = [
  "user.info.basic",
  "video.upload",
  "video.publish",
];
export const STATE_TTL_SECONDS = 600;
/** Refresh when the access token has less than this left. */
export const REFRESH_MARGIN_MS = 5 * 60 * 1000;

const TOKENS_KEY = "tiktok:tokens";
const stateKey = (s: string) => `tiktok:state:${s}`;

export interface PostingConfig {
  tiktok: AppCredentials;
  scopes: string[];
  apiKey: string;
  vault: Vault;
  store: Store;
  fetch: FetchLike;
  /**
   * Where easierbycode.com/code.html should send TikTok's code on to: "c" for
   * the hosted server, "l<port>" for one on this computer's localhost. It is
   * written into `state`, which TikTok hands back untouched.
   */
  callbackHop: string;
  /** If set, only these TikTok open_ids may be connected. */
  allowedOpenIds?: string[];
  now?: () => number;
}

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

function page(title: string, lines: string[], status = 200): Response {
  const body = `<!doctype html><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="referrer" content="no-referrer">` +
    `<title>${esc(title)}</title>` +
    `<body style="font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem">` +
    `<h1 style="font-size:1.3rem">${esc(title)}</h1>` +
    lines.map((l) => `<p>${esc(l)}</p>`).join("") + `</body>`;
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}

export function createApp(cfg: PostingConfig) {
  const now = cfg.now ?? Date.now;

  async function requireKey(req: Request) {
    const h = req.headers.get("authorization") ?? "";
    const m = /^Bearer\s+(.+)$/i.exec(h);
    if (!m || !(await secretsEqual(m[1].trim(), cfg.apiKey))) {
      throw new HttpError(401, "unauthorized", "missing or wrong API key");
    }
  }

  async function readJson<T>(req: Request): Promise<T> {
    try {
      return await req.json() as T;
    } catch {
      throw new HttpError(400, "bad_json", "the body must be JSON");
    }
  }

  async function loadTokens(): Promise<StoredTokens | null> {
    const sealed = await cfg.store.get(TOKENS_KEY);
    if (!sealed) return null;
    return JSON.parse(await cfg.vault.open(sealed, TOKENS_KEY));
  }

  async function saveTokens(t: StoredTokens) {
    await cfg.store.put(
      TOKENS_KEY,
      await cfg.vault.seal(JSON.stringify(t), TOKENS_KEY),
    );
  }

  /** A live access token, refreshed first when it is close to running out. */
  async function accessToken(): Promise<string> {
    const t = await loadTokens();
    if (!t) {
      throw new HttpError(409, "not_connected", "no TikTok account connected");
    }
    if (t.access_expires_at - now() > REFRESH_MARGIN_MS) return t.access_token;
    if (t.refresh_expires_at <= now()) {
      throw new HttpError(
        409,
        "reconnect_needed",
        "the TikTok refresh token ran out; connect the account again",
      );
    }
    const fresh = toStored(
      await refreshTokens(cfg.fetch, cfg.tiktok, t.refresh_token),
      now(),
    );
    // TikTok may hand back a new refresh token; the old one must not be reused.
    await saveTokens(fresh);
    return fresh.access_token;
  }

  async function connect(code: string, state: string) {
    if (!/^dd-[a-z0-9]+-[A-Za-z0-9_-]{16,}$/.test(state)) {
      throw new HttpError(400, "bad_state", "unknown sign-in attempt");
    }
    const key = stateKey(state);
    if (!(await cfg.store.get(key))) {
      throw new HttpError(
        400,
        "bad_state",
        "this sign-in link was not made here, was already used, or ran out",
      );
    }
    await cfg.store.delete(key);
    const t = toStored(await exchangeCode(cfg.fetch, cfg.tiktok, code), now());
    if (cfg.allowedOpenIds?.length && !cfg.allowedOpenIds.includes(t.open_id)) {
      await revokeToken(cfg.fetch, cfg.tiktok, t.access_token).catch(() => {});
      throw new HttpError(
        403,
        "account_not_allowed",
        "that TikTok account is not on this server's allow list",
      );
    }
    await saveTokens(t);
    return t;
  }

  function accountView(t: StoredTokens) {
    return {
      connected: true,
      open_id: t.open_id,
      scopes: t.scope.split(",").filter(Boolean),
      access_expires_at: new Date(t.access_expires_at).toISOString(),
      refresh_expires_at: new Date(t.refresh_expires_at).toISOString(),
      updated_at: new Date(t.updated_at).toISOString(),
    };
  }

  interface PublishBody {
    mode?: "inbox" | "direct";
    video_size?: number;
    chunk_size?: number;
    video_url?: string;
    post?: Partial<PostInfo>;
  }

  async function publish(body: PublishBody) {
    const mode = body.mode ?? "inbox";
    if (mode !== "inbox" && mode !== "direct") {
      throw new HttpError(400, "bad_mode", "mode is inbox or direct");
    }
    let source: SourceInfo;
    if (body.video_url) {
      if (!/^https:\/\//.test(body.video_url)) {
        throw new HttpError(400, "bad_url", "video_url must be https");
      }
      source = { source: "PULL_FROM_URL", video_url: body.video_url };
    } else {
      source = {
        source: "FILE_UPLOAD",
        ...chunkPlan(Number(body.video_size), body.chunk_size),
      };
    }
    const token = await accessToken();
    if (mode === "inbox") {
      const r = await initInbox(cfg.fetch, token, source);
      return { mode, ...r, source_info: source };
    }
    // Direct post: TikTok wants the creator's current options checked first,
    // and the privacy level must be one of them.
    const info = await creatorInfo(cfg.fetch, token);
    const p = body.post ?? {};
    const privacy = (p.privacy_level ?? "SELF_ONLY") as PrivacyLevel;
    if (!PRIVACY_LEVELS.includes(privacy)) {
      throw new HttpError(
        400,
        "bad_privacy",
        `privacy_level is one of ${PRIVACY_LEVELS.join(", ")}`,
      );
    }
    if (!info.privacy_level_options?.includes(privacy)) {
      throw new HttpError(
        400,
        "privacy_level_option_mismatch",
        `this account allows ${
          info.privacy_level_options?.join(", ") || "nothing"
        } right now`,
      );
    }
    const post: PostInfo = {
      privacy_level: privacy,
      ...(p.title !== undefined
        ? { title: String(p.title).slice(0, 2200) }
        : {}),
      disable_comment: Boolean(p.disable_comment || info.comment_disabled),
      disable_duet: Boolean(p.disable_duet || info.duet_disabled),
      disable_stitch: Boolean(p.disable_stitch || info.stitch_disabled),
      ...(p.video_cover_timestamp_ms !== undefined
        ? { video_cover_timestamp_ms: Number(p.video_cover_timestamp_ms) }
        : {}),
      ...(p.brand_content_toggle !== undefined
        ? { brand_content_toggle: Boolean(p.brand_content_toggle) }
        : {}),
      ...(p.brand_organic_toggle !== undefined
        ? { brand_organic_toggle: Boolean(p.brand_organic_toggle) }
        : {}),
      ...(p.is_aigc !== undefined ? { is_aigc: Boolean(p.is_aigc) } : {}),
    };
    const r = await initDirect(cfg.fetch, token, post, source);
    return {
      mode,
      ...r,
      source_info: source,
      privacy_level: privacy,
      creator: {
        username: info.creator_username,
        max_video_post_duration_sec: info.max_video_post_duration_sec,
      },
    };
  }

  async function route(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const { pathname: path } = url;
    const m = req.method;

    if (m === "GET" && (path === "/" || path === "/health")) {
      return json({ ok: true, service: "digi-posting", platforms: ["tiktok"] });
    }

    if (m === "GET" && path === "/tiktok/callback") {
      const err = url.searchParams.get("error");
      if (err) {
        return page("TikTok didn't connect", [
          url.searchParams.get("error_description") || err,
        ], 400);
      }
      const code = url.searchParams.get("code") ?? "";
      const state = url.searchParams.get("state") ?? "";
      if (!code) {
        return page("TikTok didn't connect", ["No code came back."], 400);
      }
      try {
        const t = await connect(code, state);
        return page("TikTok is connected", [
          `Granted: ${t.scope.replaceAll(",", ", ")}.`,
          "You can close this tab.",
        ]);
      } catch (e) {
        const msg = e instanceof HttpError || e instanceof TikTokError
          ? e.message
          : "Something went wrong.";
        return page("TikTok didn't connect", [msg], 400);
      }
    }

    await requireKey(req);

    if (m === "POST" && path === "/tiktok/auth-url") {
      const state = `dd-${cfg.callbackHop}-${randomToken(24)}`;
      await cfg.store.put(stateKey(state), String(now()), STATE_TTL_SECONDS);
      return json({
        url: authorizeUrl(cfg.tiktok, cfg.scopes, state),
        state,
        expires_in: STATE_TTL_SECONDS,
        redirect_uri: cfg.tiktok.redirectUri,
      });
    }

    if (m === "POST" && path === "/tiktok/exchange") {
      // For pasting a code by hand when the callback page can't reach here.
      const b = await readJson<{ code?: string; state?: string }>(req);
      const t = await connect(b.code ?? "", b.state ?? "");
      return json(accountView(t));
    }

    if (m === "GET" && path === "/tiktok/account") {
      const t = await loadTokens();
      return json(t ? accountView(t) : { connected: false });
    }

    if (m === "POST" && path === "/tiktok/refresh") {
      const t = await loadTokens();
      if (!t) {
        throw new HttpError(
          409,
          "not_connected",
          "no TikTok account connected",
        );
      }
      const fresh = toStored(
        await refreshTokens(cfg.fetch, cfg.tiktok, t.refresh_token),
        now(),
      );
      await saveTokens(fresh);
      return json(accountView(fresh));
    }

    if (m === "POST" && path === "/tiktok/creator-info") {
      return json(await creatorInfo(cfg.fetch, await accessToken()));
    }

    if (m === "POST" && path === "/tiktok/publish") {
      return json(await publish(await readJson<PublishBody>(req)));
    }

    if (m === "POST" && path === "/tiktok/status") {
      const b = await readJson<{ publish_id?: string }>(req);
      if (!b.publish_id) {
        throw new HttpError(400, "bad_param", "publish_id is required");
      }
      return json(
        await fetchStatus(cfg.fetch, await accessToken(), b.publish_id),
      );
    }

    if (m === "POST" && path === "/tiktok/disconnect") {
      const t = await loadTokens();
      if (t) {
        await revokeToken(cfg.fetch, cfg.tiktok, t.access_token).catch(
          () => {},
        );
        await cfg.store.delete(TOKENS_KEY);
      }
      return json({ connected: false });
    }

    throw new HttpError(404, "not_found", `no route for ${m} ${path}`);
  }

  return async function handle(req: Request): Promise<Response> {
    try {
      return await route(req);
    } catch (e) {
      if (e instanceof HttpError) {
        return json({ error: { code: e.code, message: e.message } }, e.status);
      }
      if (e instanceof TikTokError) {
        return json({
          error: { code: e.code, message: e.message, logid: e.logid },
        }, e.status);
      }
      console.error(e);
      return json(
        { error: { code: "internal", message: "server error" } },
        500,
      );
    }
  };
}

/** Builds the config from environment values (Worker bindings or Deno.env). */
export async function configFromEnv(
  env: Record<string, string | undefined>,
  store: Store,
  fetchImpl: FetchLike,
  callbackHop: string,
): Promise<PostingConfig> {
  const need = (k: string) => {
    const v = env[k]?.trim();
    if (!v) throw new Error(`${k} is not set`);
    return v;
  };
  const { Vault } = await import("./vault.ts");
  return {
    tiktok: {
      clientKey: need("TIKTOK_CLIENT_KEY"),
      clientSecret: need("TIKTOK_CLIENT_SECRET"),
      redirectUri: env.TIKTOK_REDIRECT_URI?.trim() ||
        "https://easierbycode.com/code.html",
    },
    scopes: (env.TIKTOK_SCOPES?.trim() || DEFAULT_SCOPES.join(","))
      .split(",").map((s) => s.trim()).filter(Boolean),
    apiKey: need("POSTING_API_KEY"),
    vault: await Vault.fromBase64(need("TOKEN_ENC_KEY")),
    store,
    fetch: fetchImpl,
    callbackHop,
    allowedOpenIds: env.TIKTOK_ALLOWED_OPEN_IDS?.split(",").map((s) => s.trim())
      .filter(Boolean),
  };
}
