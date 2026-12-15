// The posting server (posting/) against a fake TikTok. Nothing here reaches
// the network: every TikTok endpoint is answered by `fakeTikTok` below, which
// also records what was sent so the tests can check the exact requests.
//
//   deno test -A tests/posting_test.ts

import {
  assert,
  assertEquals,
  assertFalse,
  assertMatch,
  assertRejects,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";
import { join } from "@std/path";

import { createApp, type PostingConfig } from "../posting/lib/app.ts";
import { MemoryStore, type Store } from "../posting/lib/store.ts";
import { b64encode, Vault } from "../posting/lib/vault.ts";
import { FileStore } from "../posting/lib/file_store.ts";
import { parseEnvFile } from "../posting/lib/env.ts";
import {
  chunkPlan,
  chunkRanges,
  type FetchLike,
  MAX_CHUNK,
  uploadChunks,
} from "../posting/lib/tiktok.ts";
import worker from "../posting/worker.ts";

const API_KEY = "test-api-key-0123456789";
const ENC_KEY = b64encode(new Uint8Array(32).fill(7));
const MB = 1024 * 1024;

interface Seen {
  url: string;
  method: string;
  headers: Headers;
  body: string;
}

function fakeTikTok(opts: {
  openId?: string;
  privacyOptions?: string[];
  rotateRefresh?: boolean;
} = {}) {
  const seen: Seen[] = [];
  let n = 0;
  const tokenBody = () => ({
    access_token: `act.${++n}`,
    expires_in: 86400,
    refresh_token: opts.rotateRefresh ? `rft.${n}` : "rft.1",
    refresh_expires_in: 31536000,
    open_id: opts.openId ?? "open-daniel",
    scope: "user.info.basic,video.upload,video.publish",
    token_type: "Bearer",
  });
  const ok = (data: unknown) =>
    Response.json({ data, error: { code: "ok", message: "", logid: "l" } });
  const f: FetchLike = async (input, init) => {
    const req = new Request(input, init);
    const body = await req.text();
    seen.push({ url: req.url, method: req.method, headers: req.headers, body });
    const path = new URL(req.url).pathname;
    switch (path) {
      case "/v2/oauth/token/": {
        const form = new URLSearchParams(body);
        if (form.get("code") === "bad-code") {
          return Response.json({
            error: "invalid_grant",
            error_description: "Authorization code is expired.",
            log_id: "x",
          });
        }
        return Response.json(tokenBody());
      }
      case "/v2/oauth/revoke/":
        return new Response("", { status: 200 });
      case "/v2/post/publish/creator_info/query/":
        return ok({
          creator_username: "digidaniel",
          privacy_level_options: opts.privacyOptions ?? ["SELF_ONLY"],
          comment_disabled: false,
          duet_disabled: true,
          stitch_disabled: false,
          max_video_post_duration_sec: 600,
        });
      case "/v2/post/publish/inbox/video/init/":
      case "/v2/post/publish/video/init/":
        return ok({
          publish_id: "v_pub_file~v2.123",
          upload_url: "https://open-upload.tiktokapis.com/video/?upload_id=1",
        });
      case "/v2/post/publish/status/fetch/":
        return ok({ status: "SEND_TO_USER_INBOX" });
    }
    return new Response("nope", { status: 404 });
  };
  return { fetch: f, seen };
}

async function makeApp(
  over: Partial<PostingConfig> = {},
  tiktok = fakeTikTok(),
  store: Store = new MemoryStore(),
) {
  const cfg: PostingConfig = {
    tiktok: {
      clientKey: "ck",
      clientSecret: "cs-secret",
      redirectUri: "https://easierbycode.com/code.html",
    },
    scopes: ["user.info.basic", "video.upload", "video.publish"],
    apiKey: API_KEY,
    vault: await Vault.fromBase64(ENC_KEY),
    store,
    fetch: tiktok.fetch,
    callbackHop: "l8787",
    ...over,
  };
  const app = createApp(cfg);
  const call = (method: string, path: string, body?: unknown, key = API_KEY) =>
    app(
      new Request(`http://127.0.0.1:8787${path}`, {
        method,
        headers: {
          ...(key ? { authorization: `Bearer ${key}` } : {}),
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      }),
    );
  return { app, call, tiktok, store, cfg };
}

async function connect(t: Awaited<ReturnType<typeof makeApp>>) {
  const r = await (await t.call("POST", "/tiktok/auth-url", {})).json();
  const res = await t.call(
    "GET",
    `/tiktok/callback?code=abc%2A123&scopes=video.upload&state=${r.state}`,
    undefined,
    "",
  );
  assertEquals(res.status, 200, await res.clone().text());
  return r.state as string;
}

Deno.test("chunk plan follows TikTok's rules", () => {
  assertEquals(chunkPlan(1234), {
    video_size: 1234,
    chunk_size: 1234,
    total_chunk_count: 1,
  });
  assertEquals(chunkPlan(MAX_CHUNK).total_chunk_count, 1);
  // 50,000,123 bytes at 10,000,000 → 5 chunks, the last carrying 123 more.
  const big = chunkPlan(100 * MB + 123, 10_000_000);
  assertEquals(big.total_chunk_count, 10);
  const r = chunkRanges(big);
  assertEquals(r[0], [0, 9_999_999]);
  assertEquals(r.at(-1)![1], big.video_size - 1);
  assertEquals(
    r.at(-1)![1] - r.at(-1)![0] + 1,
    big.video_size - 9 * 10_000_000,
  );
  // Chunks clamp to 5–64 MB.
  assertEquals(chunkPlan(200 * MB, 1).chunk_size, 5 * MB);
  assertEquals(chunkPlan(200 * MB, 500 * MB).chunk_size, 64 * MB);
  assertThrows(() => chunkPlan(0));
  assertThrows(() => chunkPlan(5 * 1024 * MB));
});

Deno.test("every route but health and callback needs the API key", async () => {
  const t = await makeApp();
  assertEquals((await t.call("GET", "/health", undefined, "")).status, 200);
  for (
    const [m, p] of [
      ["POST", "/tiktok/auth-url"],
      ["GET", "/tiktok/account"],
      ["POST", "/tiktok/publish"],
      ["POST", "/tiktok/disconnect"],
    ]
  ) {
    const body = m === "GET" ? undefined : {};
    assertEquals((await t.call(m, p, body, "")).status, 401, p);
    assertEquals((await t.call(m, p, body, "wrong")).status, 401, p);
  }
});

Deno.test("sign-in link carries the redirect, scopes and a one-time state", async () => {
  const t = await makeApp();
  const r = await (await t.call("POST", "/tiktok/auth-url", {})).json();
  const u = new URL(r.url);
  assertEquals(
    u.origin + u.pathname,
    "https://www.tiktok.com/v2/auth/authorize/",
  );
  assertEquals(u.searchParams.get("client_key"), "ck");
  assertEquals(u.searchParams.get("response_type"), "code");
  assertEquals(
    u.searchParams.get("redirect_uri"),
    "https://easierbycode.com/code.html",
  );
  assertEquals(
    u.searchParams.get("scope"),
    "user.info.basic,video.upload,video.publish",
  );
  assertMatch(r.state, /^dd-l8787-[A-Za-z0-9_-]{24,}$/);
  assertEquals(u.searchParams.get("state"), r.state);
  assertFalse(r.url.includes("cs-secret"));
});

Deno.test("callback swaps the code and keeps tokens sealed", async () => {
  const t = await makeApp();
  const state = await connect(t);
  const tokenCall = t.tiktok.seen.find((s) =>
    s.url.endsWith("/v2/oauth/token/")
  )!;
  const form = new URLSearchParams(tokenCall.body);
  assertEquals(form.get("grant_type"), "authorization_code");
  assertEquals(form.get("code"), "abc*123"); // decoded, as TikTok asks
  assertEquals(form.get("client_secret"), "cs-secret");
  assertEquals(form.get("redirect_uri"), "https://easierbycode.com/code.html");

  const raw = await t.store.get("tiktok:tokens");
  assert(raw?.startsWith("v1."));
  assertFalse(raw!.includes("act.1"));
  assertFalse(raw!.includes("rft.1"));

  const acct = await (await t.call("GET", "/tiktok/account")).json();
  assertEquals(acct.connected, true);
  assertEquals(acct.open_id, "open-daniel");
  assertFalse(JSON.stringify(acct).includes("act."));

  // The state works once only.
  const again = await t.call(
    "GET",
    `/tiktok/callback?code=x&state=${state}`,
    undefined,
    "",
  );
  assertEquals(again.status, 400);
});

Deno.test("callback refuses states it never issued and shows TikTok errors", async () => {
  const t = await makeApp();
  const forged = await t.call(
    "GET",
    "/tiktok/callback?code=x&state=dd-c-AAAAAAAAAAAAAAAAAAAAAAAA",
    undefined,
    "",
  );
  assertEquals(forged.status, 400);
  assertEquals(t.tiktok.seen.length, 0);
  const denied = await t.call(
    "GET",
    "/tiktok/callback?error=access_denied&error_description=%3Cb%3Eno%3C%2Fb%3E",
    undefined,
    "",
  );
  assertEquals(denied.status, 400);
  const html = await denied.text();
  assertStringIncludes(html, "&lt;b&gt;no&lt;/b&gt;");
  assertFalse(html.includes("<b>no</b>"));
});

Deno.test("a bad code comes back as TikTok's own message", async () => {
  const t = await makeApp();
  const r = await (await t.call("POST", "/tiktok/auth-url", {})).json();
  const res = await t.call("POST", "/tiktok/exchange", {
    code: "bad-code",
    state: r.state,
  });
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error.code, "invalid_grant");
});

Deno.test("allow list turns away other accounts and revokes their token", async () => {
  const tk = fakeTikTok({ openId: "someone-else" });
  const t = await makeApp({ allowedOpenIds: ["open-daniel"] }, tk);
  const r = await (await t.call("POST", "/tiktok/auth-url", {})).json();
  const res = await t.call("POST", "/tiktok/exchange", {
    code: "c",
    state: r.state,
  });
  assertEquals(res.status, 403);
  assert(tk.seen.some((s) => s.url.endsWith("/v2/oauth/revoke/")));
  assertEquals(await t.store.get("tiktok:tokens"), null);
});

Deno.test("an access token near expiry is refreshed and the new refresh token kept", async () => {
  let clock = 1_000_000;
  const tk = fakeTikTok({ rotateRefresh: true });
  const t = await makeApp({ now: () => clock }, tk);
  await connect(t);
  clock += 86400 * 1000 - 60_000; // one minute left
  const res = await t.call("POST", "/tiktok/creator-info", {});
  assertEquals(res.status, 200);
  const refresh = tk.seen.filter((s) => s.url.endsWith("/v2/oauth/token/"))
    .map((s) => new URLSearchParams(s.body));
  assertEquals(refresh[1].get("grant_type"), "refresh_token");
  assertEquals(refresh[1].get("refresh_token"), "rft.1");
  const info = tk.seen.find((s) => s.url.includes("creator_info"))!;
  assertEquals(info.headers.get("authorization"), "Bearer act.2");
  // The next refresh must use the rotated token.
  clock += 86400 * 1000;
  await t.call("POST", "/tiktok/creator-info", {});
  const third = tk.seen.filter((s) => s.url.endsWith("/v2/oauth/token/")).at(
    -1,
  )!;
  assertEquals(new URLSearchParams(third.body).get("refresh_token"), "rft.2");
});

Deno.test("inbox upload asks TikTok for a link and hands back the plan", async () => {
  const t = await makeApp();
  await connect(t);
  const res = await t.call("POST", "/tiktok/publish", {
    video_size: 100 * MB + 5,
  });
  assertEquals(res.status, 200);
  const out = await res.json();
  assertEquals(out.mode, "inbox");
  assertEquals(out.publish_id, "v_pub_file~v2.123");
  assert(out.upload_url.startsWith("https://open-upload.tiktokapis.com/"));
  const init = t.tiktok.seen.find((s) => s.url.endsWith("/inbox/video/init/"))!;
  assertEquals(JSON.parse(init.body), {
    source_info: {
      source: "FILE_UPLOAD",
      video_size: 100 * MB + 5,
      chunk_size: 16 * MB,
      total_chunk_count: 6,
    },
  });
});

Deno.test("direct post checks creator info and stays private by default", async () => {
  const t = await makeApp();
  await connect(t);
  const res = await t.call("POST", "/tiktok/publish", {
    mode: "direct",
    video_size: 3 * MB,
    post: { title: "32-bit recap #digidaniel", is_aigc: false },
  });
  assertEquals(res.status, 200, await res.clone().text());
  const init = t.tiktok.seen.find((s) =>
    s.url.endsWith("/post/publish/video/init/")
  )!;
  const body = JSON.parse(init.body);
  assertEquals(body.post_info.privacy_level, "SELF_ONLY");
  assertEquals(body.post_info.title, "32-bit recap #digidaniel");
  assertEquals(body.post_info.disable_duet, true); // creator has duets off
  assertEquals(body.source_info.total_chunk_count, 1);

  const pub = await t.call("POST", "/tiktok/publish", {
    mode: "direct",
    video_size: 3 * MB,
    post: { privacy_level: "PUBLIC_TO_EVERYONE" },
  });
  assertEquals(pub.status, 400);
  assertEquals((await pub.json()).error.code, "privacy_level_option_mismatch");
});

Deno.test("status and disconnect", async () => {
  const t = await makeApp();
  assertEquals(
    (await t.call("POST", "/tiktok/status", { publish_id: "p" })).status,
    409,
  );
  await connect(t);
  const s = await (await t.call("POST", "/tiktok/status", { publish_id: "p" }))
    .json();
  assertEquals(s.status, "SEND_TO_USER_INBOX");
  await t.call("POST", "/tiktok/disconnect", {});
  assert(t.tiktok.seen.some((x) => x.url.endsWith("/v2/oauth/revoke/")));
  assertEquals(
    (await (await t.call("GET", "/tiktok/account")).json()).connected,
    false,
  );
});

Deno.test("chunks go up in order with the right Content-Range", async () => {
  const size = 70 * MB + 9;
  const plan = chunkPlan(size, 20 * MB);
  assertEquals(plan.total_chunk_count, 3);
  const data = new Uint8Array(size).map((_, i) => i % 251);
  const got: Array<{ range: string; len: number; first: number }> = [];
  let failOnce = true;
  const f: FetchLike = async (input, init) => {
    const req = new Request(input, init);
    const buf = new Uint8Array(await req.arrayBuffer());
    if (failOnce && got.length === 1) {
      failOnce = false;
      return new Response("", { status: 503 }); // retried
    }
    got.push({
      range: req.headers.get("content-range")!,
      len: buf.length,
      first: buf[0],
    });
    assertEquals(req.headers.get("content-type"), "video/mp4");
    return new Response("", { status: got.length === 3 ? 201 : 206 });
  };
  await uploadChunks(
    f,
    "https://upload.example/x",
    plan,
    "video/mp4",
    (s, e) => Promise.resolve(data.subarray(s, e + 1)),
  );
  assertEquals(got.map((g) => g.range), [
    `bytes 0-${20 * MB - 1}/${size}`,
    `bytes ${20 * MB}-${40 * MB - 1}/${size}`,
    `bytes ${40 * MB}-${size - 1}/${size}`,
  ]);
  assertEquals(got[2].len, 30 * MB + 9);
  assertEquals(got[1].first, (20 * MB) % 251);

  const expired: FetchLike = () =>
    Promise.resolve(new Response("", { status: 403 }));
  await assertRejects(
    () =>
      uploadChunks(
        expired,
        "https://u/x",
        chunkPlan(10),
        "video/mp4",
        () => Promise.resolve(new Uint8Array(10)),
      ),
    Error,
    "ran out",
  );
});

Deno.test("vault refuses tampered or swapped values", async () => {
  const v = await Vault.fromBase64(ENC_KEY);
  const s = await v.seal("hello", "a");
  assertEquals(await v.open(s, "a"), "hello");
  await assertRejects(() => v.open(s, "b"));
  const [p, iv, ct] = s.split(".");
  const bad = ct.slice(0, -4) + (ct.endsWith("AAAA") ? "BBBB" : "AAAA");
  await assertRejects(() => v.open([p, iv, bad].join("."), "a"));
  await assertRejects(() => Vault.fromBase64(b64encode(new Uint8Array(16))));
});

Deno.test("file store keeps records and drops expired ones", async () => {
  const dir = await Deno.makeTempDir();
  let clock = 0;
  const fs = new FileStore(join(dir, "sub", "store.json"), () => clock);
  await fs.put("a", "1");
  await fs.put("b", "2", 10);
  assertEquals(await fs.get("a"), "1");
  assertEquals(await fs.get("b"), "2");
  clock = 11_000;
  assertEquals(await fs.get("b"), null);
  await fs.delete("a");
  assertEquals(await fs.get("a"), null);
  if (Deno.build.os !== "windows") {
    const mode = (await Deno.stat(join(dir, "sub", "store.json"))).mode! &
      0o777;
    assertEquals(mode, 0o600);
  }
  await Deno.remove(dir, { recursive: true });
});

Deno.test("env file parsing", () => {
  assertEquals(
    parseEnvFile("# c\nA=1\nexport B = 'two'\nC=\"x=y\"\nbad line\n"),
    { A: "1", B: "two", C: "x=y" },
  );
});

Deno.test("worker entry builds from bindings and answers", async () => {
  const kv = new Map<string, string>();
  const env = {
    POSTING_KV: {
      get: (k: string) => Promise.resolve(kv.get(k) ?? null),
      put: (k: string, v: string) => {
        kv.set(k, v);
        return Promise.resolve();
      },
      delete: (k: string) => {
        kv.delete(k);
        return Promise.resolve();
      },
    },
    TIKTOK_CLIENT_KEY: "ck",
    TIKTOK_CLIENT_SECRET: "cs",
    POSTING_API_KEY: API_KEY,
    TOKEN_ENC_KEY: ENC_KEY,
  };
  const health = await worker.fetch(new Request("https://w.dev/health"), env);
  assertEquals((await health.json()).ok, true);
  const r = await worker.fetch(
    new Request("https://w.dev/tiktok/auth-url", {
      method: "POST",
      headers: { authorization: `Bearer ${API_KEY}` },
    }),
    env,
  );
  const body = await r.json();
  assertMatch(body.state, /^dd-c-/);
  assertEquals(kv.size, 1);
});
