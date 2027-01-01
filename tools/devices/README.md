# tools/devices — every device in one place

Google Play's "Installed on" list only shows the devices of whichever Google
account is active in Play, so a personal account and a Workspace account never
show up together. This page skips Google entirely and asks Tailscale instead:
every machine on the tailnet, which login owns it, whether it is online right
now and when it was last seen. Devices that never run Tailscale (a console, a
watch) come from a small hand-kept file and are listed under "Not on Tailscale".

```
Pixel (Chrome, home-screen icon) ──tailnet──▶ tailscale serve (HTTPS)
                                                    │
                                          127.0.0.1:8787 serve.ts ──▶ tailscale status --json
                                                    └──▶ ~/.config/devices/extra.json
```

- **No API key.** `serve.ts` reads the local Tailscale daemon with
  `tailscale status --json`, which already knows every peer.
- **Tailnet only.** The server listens on `127.0.0.1`; `tailscale serve` is the
  only thing that publishes it, and only to your own tailnet, with an HTTPS
  `*.ts.net` address. Nothing is deployed to codemonkey.games.
- **No build on the host.** The Svelte 5 UI (`svelte-src/devices/`) is built
  into `public/app.js` and committed, so the host only needs Deno.

## Run it (on one machine that stays on)

Any machine already on the tailnet works; the Legion (Bazzite ships Tailscale)
is a natural pick since RomM lives there too.

```
deno task devices:serve        # listens on 127.0.0.1:8787
tailscale serve --bg 8787      # https://<machine>.<tailnet>.ts.net/
```

On Linux, `tailscale serve` needs the operator flag once:
`sudo tailscale set --operator=$USER`.

To keep it running after logout on Bazzite/Fedora, save this as
`~/.config/systemd/user/devices.service`, then
`systemctl --user enable --now devices` (and `loginctl enable-linger $USER` if
RomM's setup hasn't already):

```ini
[Unit]
Description=Devices page (tools/devices)
After=network-online.target

[Service]
WorkingDirectory=%h/CODE/shmupX.github.io
ExecStart=%h/.deno/bin/deno task devices:serve
Restart=on-failure

[Install]
WantedBy=default.target
```

## Put it on the phone

1. Tailscale on the Pixel, signed in to the same tailnet.
2. Open `https://<machine>.<tailnet>.ts.net/widget` in Chrome.
3. Menu → **Add to home screen**. It opens full screen in the compact layout and
   refreshes every 30 seconds, and whenever it comes back to the foreground.

`/` is the roomier layout with Tailscale IPs; `/api/devices` is the raw JSON,
handy for a KWGT or other home-screen widget that can read JSON from a URL.

## Devices that aren't on Tailscale

`~/.config/devices/extra.json` (or the path in `DEVICES_EXTRA`):

```json
[
  { "name": "PS2", "os": "console", "note": "living room" },
  { "name": "Watch", "os": "Wear OS", "account": "work" }
]
```

## Two accounts

The account under each device is the Tailscale login that owns it. If both of
your Google accounts signed in to the same tailnet, everything is already on one
list. If the Workspace account made a tailnet of its own, those devices won't
show here until they join this one (sign in to Tailscale on them with the same
account, or share them into this tailnet from the admin console).

## Options

| Variable            | Default                        | What it does                                                                    |
| ------------------- | ------------------------------ | ------------------------------------------------------------------------------- |
| `DEVICES_PORT`      | `8787`                         | local port                                                                      |
| `DEVICES_EXTRA`     | `~/.config/devices/extra.json` | hand-kept devices                                                               |
| `TAILSCALE_API_KEY` | unset                          | read the tailnet from the Tailscale API instead (for a host without tailscaled) |
| `TAILSCALE_TAILNET` | `-` (the key's own tailnet)    | tailnet name for the API                                                        |

Set `TAILSCALE_API_KEY` in the environment of the service only, never in a file
in this repo. A read-only key is enough.

## Rebuild the UI

```
deno task devices:build
```
