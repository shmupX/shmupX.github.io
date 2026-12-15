# Posting server

`posting/` is the token server for auto-posting Digi Daniel videos. It keeps the
TikTok client secret and your account's tokens off GitHub Pages, swaps TikTok's
sign-in code for tokens, refreshes them before they run out, and gets upload
links for your renders. TikTok is the first platform; YouTube and Instagram can
sit beside it later on the same pattern.

```
ffmpeg MCP render ──► deno task posting post media/out.mp4 ──► posting server ──► TikTok
   (your machine)          (CLI, your machine)          (Worker or your Mac)
                                   └──────── video bytes go straight to TikTok ───────┘
```

The server never carries video. It asks TikTok for an upload link and the CLI
sends the file from the machine that rendered it, so the server stays tiny and
nothing big crosses the internet twice.

## Where it runs

- **Cloudflare Workers** (recommended for unattended posting): free tier, real
  secrets, a KV namespace for the sealed tokens. Deno Deploy Classic already
  shut down (July 2026) and Deno Deploy itself is due to shut down around April
  2027, so this isn't on Deno Deploy.
- **Your own Mac or PC** (`deno task posting:serve`): no account needed, the
  secret stays in `posting/.env` on that machine. Good for trying it today; it
  only answers while the computer is on.

Both run the same code (`posting/lib/`, Web APIs only). Tokens are sealed with
AES-256-GCM under `TOKEN_ENC_KEY` before they are stored either way.

## TikTok app settings (developers.tiktok.com)

1. **Login Kit → Redirect URI:** `https://easierbycode.com/code.html` must be
   registered, exactly. (That page now forwards a posting sign-in to the server;
   see easierbycode.github.io `code.html`.)
2. **Products:** Login Kit and Content Posting API, with Direct Post turned on
   if you want posts to go straight to the profile.
3. **Scopes:** `user.info.basic`, `video.upload` (inbox drafts), `video.publish`
   (direct posts).
4. **Sandbox:** while the app is a draft, add your TikTok account as a target
   user, and use the sandbox client key and secret.

What TikTok allows before the app passes its audit:

- **Inbox drafts** (the default here) land in your TikTok inbox; you finish the
  caption and post in the app.
- **Direct posts** only work while the TikTok account is set to private, and go
  up as `SELF_ONLY`. Public posting needs TikTok's audit.
- At most 5 pending uploads in 24 hours, 6 upload starts a minute, and each
  upload link works for 1 hour.

## Settings

Copy `posting/.env.example` to `posting/.env` (git-ignored) for local use. On
Cloudflare the same names are secrets.

| Name                      | What                                                         |
| ------------------------- | ------------------------------------------------------------ |
| `TIKTOK_CLIENT_KEY`       | From the TikTok app                                          |
| `TIKTOK_CLIENT_SECRET`    | From the TikTok app; never commit it                         |
| `TIKTOK_REDIRECT_URI`     | Defaults to `https://easierbycode.com/code.html`             |
| `TIKTOK_SCOPES`           | Defaults to `user.info.basic,video.upload,video.publish`     |
| `POSTING_API_KEY`         | What the CLI sends; make with `deno task posting keys`       |
| `TOKEN_ENC_KEY`           | 32 random bytes, base64; make with `deno task posting keys`  |
| `TIKTOK_ALLOWED_OPEN_IDS` | Optional: only these accounts may connect                    |
| `POSTING_SERVER_URL`      | For the CLI: `http://127.0.0.1:8787` or the Worker's address |
| `POSTING_PORT`            | Local server port, default 8787                              |
| `POSTING_STATE_FILE`      | Local token file, default `~/.digi-posting/store.json`       |

## Run it on your computer

```sh
cp posting/.env.example posting/.env
deno task posting keys          # paste both lines into posting/.env
# add TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET to posting/.env
deno task posting:serve         # leave running
deno task posting login         # in a second terminal; approve in the browser
deno task posting account       # shows the connected account and scopes
```

TikTok sends the browser back to `easierbycode.com/code.html`, which forwards
the code to `http://127.0.0.1:8787/tiktok/callback`. If the browser refuses that
hop, the page shows a `deno task posting finish '…' '…'` line to paste.

## Put it on Cloudflare

From the `posting/` folder, with Node installed:

```sh
npx wrangler login
npx wrangler kv namespace create POSTING_KV   # put the id in wrangler.toml
npx wrangler secret put TIKTOK_CLIENT_KEY
npx wrangler secret put TIKTOK_CLIENT_SECRET
npx wrangler secret put POSTING_API_KEY
npx wrangler secret put TOKEN_ENC_KEY
npx wrangler deploy
```

Then set `CLOUD` in easierbycode.github.io `code.html` to the Worker's address
(`https://digi-posting.<you>.workers.dev`), set `POSTING_SERVER_URL` to the same
in `posting/.env`, and run `deno task posting login`.

## Posting a render

```sh
# Render with the ffmpeg MCP (vertical preset), then:
deno task posting post media/recap.mp4 --wait          # inbox draft
deno task posting post media/recap.mp4 --direct \
  --title "32-bit recap #digidaniel" --wait            # private direct post
deno task posting status v_pub_file~v2.123             # check later
```

`--privacy` takes `SELF_ONLY` (default), `FOLLOWER_OF_CREATOR`,
`MUTUAL_FOLLOW_FRIENDS` or `PUBLIC_TO_EVERYONE`; the server checks it against
what TikTok's creator info allows right now. `--url https://…` lets TikTok pull
from a verified domain instead of uploading.

## API

All but `/health` and `/tiktok/callback` need
`Authorization: Bearer
<POSTING_API_KEY>`.

| Route                       | What                                                  |
| --------------------------- | ----------------------------------------------------- |
| `GET /health`               | Up check                                              |
| `POST /tiktok/auth-url`     | One-time sign-in link (state lives 10 minutes)        |
| `GET /tiktok/callback`      | Where code.html forwards TikTok's code                |
| `POST /tiktok/exchange`     | `{code, state}` by hand                               |
| `GET /tiktok/account`       | open_id, scopes, expiry times (never the tokens)      |
| `POST /tiktok/refresh`      | Refresh now                                           |
| `POST /tiktok/creator-info` | TikTok's creator info                                 |
| `POST /tiktok/publish`      | `{mode, video_size \| video_url, post}` → upload link |
| `POST /tiktok/status`       | `{publish_id}` → TikTok's status                      |
| `POST /tiktok/disconnect`   | Revoke and forget                                     |

## Tests

```sh
deno test -A tests/posting_test.ts
```

They run against a fake TikTok, so no keys or network are needed.
