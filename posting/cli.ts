// The posting CLI: talks to the posting server (local or hosted) and uploads
// renders straight to TikTok from this machine.
//
//   deno task posting keys                 make POSTING_API_KEY and TOKEN_ENC_KEY
//   deno task posting login                connect a TikTok account (opens a browser)
//   deno task posting finish CODE STATE    finish a sign-in by hand
//   deno task posting account              which account, scopes, expiry
//   deno task posting creator              TikTok's creator info (privacy options…)
//   deno task posting post FILE [opts]     upload a render (inbox draft by default)
//   deno task posting status PUBLISH_ID    where an upload stands
//   deno task posting disconnect           revoke and forget the tokens
//
// post options:
//   --direct              post straight to the profile instead of the inbox
//   --privacy LEVEL       SELF_ONLY (default) | FOLLOWER_OF_CREATOR |
//                         MUTUAL_FOLLOW_FRIENDS | PUBLIC_TO_EVERYONE
//   --title TEXT          caption, hashtags included (direct posts only)
//   --no-comment --no-duet --no-stitch --aigc --cover-ms N
//   --url HTTPS_URL       let TikTok pull it from a verified domain instead
//   --wait                follow the status until TikTok settles
//
// Settings: POSTING_SERVER_URL (default http://127.0.0.1:8787) and
// POSTING_API_KEY, from the environment or posting/.env.

import { parseArgs } from "@std/cli/parse-args";
import { resolve } from "@std/path";
import { loadEnv } from "./lib/env.ts";
import { type ChunkPlan, contentTypeFor, uploadChunks } from "./lib/tiktok.ts";
import { b64encode } from "./lib/vault.ts";

const env = loadEnv();
const server = (env.POSTING_SERVER_URL ?? "http://127.0.0.1:8787").replace(
  /\/+$/,
  "",
);

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const key = env.POSTING_API_KEY;
  if (!key) throw new Error("POSTING_API_KEY is not set (posting/.env)");
  const res = await fetch(`${server}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = (out as { error?: { code?: string; message?: string } }).error;
    throw new Error(
      `${e?.code ?? res.status}: ${e?.message ?? "request failed"}`,
    );
  }
  return out as T;
}

const print = (x: unknown) => console.log(JSON.stringify(x, null, 2));

async function openBrowser(url: string) {
  const cmd = Deno.build.os === "darwin"
    ? ["open", url]
    : Deno.build.os === "windows"
    ? ["rundll32", "url.dll,FileProtocolHandler", url]
    : ["xdg-open", url];
  try {
    const p = new Deno.Command(cmd[0], {
      args: cmd.slice(1),
      stdout: "null",
      stderr: "null",
    }).spawn();
    await p.status;
  } catch {
    // No browser here; the URL is printed anyway.
  }
}

async function readRange(file: Deno.FsFile, start: number, end: number) {
  const buf = new Uint8Array(end - start + 1);
  await file.seek(start, Deno.SeekMode.Start);
  let off = 0;
  while (off < buf.length) {
    const n = await file.read(buf.subarray(off));
    if (n === null) break;
    off += n;
  }
  return buf.subarray(0, off);
}

async function waitForStatus(id: string) {
  const settled = new Set(["SEND_TO_USER_INBOX", "PUBLISH_COMPLETE", "FAILED"]);
  for (let i = 0; i < 60; i++) {
    const s = await call<{ status: string; fail_reason?: string }>(
      "POST",
      "/tiktok/status",
      { publish_id: id },
    );
    console.log(
      `status: ${s.status}${s.fail_reason ? ` (${s.fail_reason})` : ""}`,
    );
    if (settled.has(s.status)) return s;
    await new Promise((r) => setTimeout(r, 5000));
  }
}

const args = parseArgs(Deno.args, {
  string: ["privacy", "title", "url", "cover-ms"],
  boolean: [
    "direct",
    "no-comment",
    "no-duet",
    "no-stitch",
    "aigc",
    "wait",
    "help",
  ],
  alias: { h: "help" },
});
const [cmd, ...rest] = args._.map(String);

switch (cmd) {
  case "keys": {
    const rnd = (n: number) =>
      b64encode(crypto.getRandomValues(new Uint8Array(n)));
    console.log(`POSTING_API_KEY=${rnd(32).replace(/[+/=]/g, "")}`);
    console.log(`TOKEN_ENC_KEY=${rnd(32)}`);
    break;
  }
  case "login": {
    const r = await call<{ url: string; expires_in: number }>(
      "POST",
      "/tiktok/auth-url",
      {},
    );
    console.log(`Open this within ${r.expires_in / 60} minutes:\n\n${r.url}\n`);
    await openBrowser(r.url);
    console.log("Waiting for TikTok to send you back…");
    for (let i = 0; i < 120; i++) {
      await new Promise((res) => setTimeout(res, 5000));
      const a = await call<{ connected: boolean; updated_at?: string }>(
        "GET",
        "/tiktok/account",
      );
      if (
        a.connected && a.updated_at &&
        Date.parse(a.updated_at) > Date.now() - 60_000
      ) {
        print(a);
        Deno.exit(0);
      }
    }
    console.log(
      "No sign-in came back. If the page showed a code, run `finish`.",
    );
    break;
  }
  case "finish": {
    const [code, state] = rest;
    if (!code || !state) throw new Error("usage: finish CODE STATE");
    print(await call("POST", "/tiktok/exchange", { code, state }));
    break;
  }
  case "account":
    print(await call("GET", "/tiktok/account"));
    break;
  case "refresh":
    print(await call("POST", "/tiktok/refresh", {}));
    break;
  case "creator":
    print(await call("POST", "/tiktok/creator-info", {}));
    break;
  case "status": {
    if (!rest[0]) throw new Error("usage: status PUBLISH_ID");
    if (args.wait) await waitForStatus(rest[0]);
    else print(await call("POST", "/tiktok/status", { publish_id: rest[0] }));
    break;
  }
  case "disconnect":
    print(await call("POST", "/tiktok/disconnect", {}));
    break;
  case "post": {
    const mode = args.direct ? "direct" : "inbox";
    const post = {
      privacy_level: args.privacy ?? "SELF_ONLY",
      ...(args.title !== undefined ? { title: args.title } : {}),
      disable_comment: args["no-comment"],
      disable_duet: args["no-duet"],
      disable_stitch: args["no-stitch"],
      ...(args.aigc ? { is_aigc: true } : {}),
      ...(args["cover-ms"]
        ? { video_cover_timestamp_ms: Number(args["cover-ms"]) }
        : {}),
    };
    if (mode === "inbox" && args.title) {
      console.log(
        "note: an inbox draft takes no caption; you add it in TikTok.",
      );
    }
    if (args.url) {
      const r = await call<{ publish_id: string }>("POST", "/tiktok/publish", {
        mode,
        video_url: args.url,
        post,
      });
      print(r);
      if (args.wait) await waitForStatus(r.publish_id);
      break;
    }
    const path = rest[0];
    if (!path) throw new Error("usage: post FILE [--direct] [--privacy …]");
    const full = resolve(path);
    const size = (await Deno.stat(full)).size;
    const r = await call<{
      publish_id: string;
      upload_url: string;
      source_info: ChunkPlan;
    }>("POST", "/tiktok/publish", { mode, video_size: size, post });
    console.log(
      `publish_id ${r.publish_id}; uploading ${size} bytes in ${r.source_info.total_chunk_count} chunk(s)`,
    );
    const file = await Deno.open(full, { read: true });
    try {
      await uploadChunks(
        fetch,
        r.upload_url,
        r.source_info,
        contentTypeFor(full),
        (s, e) => readRange(file, s, e),
        (sent, total) => console.log(`  ${Math.round((sent / total) * 100)}%`),
      );
    } finally {
      file.close();
    }
    console.log(
      mode === "inbox"
        ? "Uploaded. TikTok sends it to your inbox as a draft to finish in the app."
        : `Uploaded. Posting as ${post.privacy_level}.`,
    );
    if (args.wait) await waitForStatus(r.publish_id);
    else console.log(`Check it with: deno task posting status ${r.publish_id}`);
    break;
  }
  default:
    console.log(
      "commands: keys, login, finish, account, refresh, creator, post, status, disconnect\n" +
        "see the top of posting/cli.ts or posting/POSTING.md",
    );
}
