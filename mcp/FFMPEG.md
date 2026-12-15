# ffmpeg MCP server

`mcp/ffmpeg.ts` gives a Claude session ffmpeg: probe media, transcode to social
presets, trim, join, render story frames to video, lay audio and logos over it,
grab thumbnails and make GIFs. It is the render-to-video step for Digi Daniel
stories, and it works on any media you put in its workspace.

It runs on your own machine over stdio. It never opens a shell, never takes
ffmpeg options or filter text from the model, and refuses any path outside the
workspace folder (symlinks included).

## Tools

| Tool                     | What it does                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------- |
| `ffmpeg_info`            | ffmpeg version, workspace folders, presets, fits, looks, output formats                            |
| `ffmpeg_list_files`      | Video, audio and image files in the workspace (paginated)                                          |
| `ffmpeg_probe`           | Duration, size, container, video codec/size/fps/rotation, audio codec/rate/channels                |
| `ffmpeg_transcode`       | Re-encode/resize to a preset or any size; `.mp3`/`.m4a`/`.wav`/`.ogg` output pulls the audio out   |
| `ffmpeg_trim`            | Cut start→end, frame-accurate (re-encode) or instant (`copy: true`)                                |
| `ffmpeg_concat`          | Join clips; each is fitted to one frame size and fps, silent clips get silence                     |
| `ffmpeg_images_to_video` | List or folder of images (story frames, slideshow, frame sequence) → video, with soundtrack, fades |
| `ffmpeg_add_audio`       | Replace or mix a soundtrack: volumes, start offset, loop, fades; picture copied untouched          |
| `ffmpeg_overlay_image`   | Logo, watermark or title card at a corner or centre, scaled, faded, for a time window              |
| `ffmpeg_extract_frames`  | Stills at given times, every N seconds, or N spread evenly; can return them as images              |
| `ffmpeg_make_gif`        | Palette-optimised GIF of a stretch of video                                                        |

**Presets:** `vertical` 1080×1920 (TikTok, Reels, Shorts), `landscape`
1920×1080, `square` 1080×1080, `portrait` 1080×1350, `preview_720p`. All 30 fps,
H.264 + AAC with `+faststart` in `.mp4`/`.mov`; `.webm` gets VP9 + Opus.

**Fits:** `pad` (letterbox, `pad_color`), `crop`, `blur` (the picture whole over
a blurred copy of itself, the usual 16:9-in-9:16 treatment), `stretch`.
`pixel_perfect: true` scales with hard pixel edges, for sprites.

**Looks:** `arcade` gives the early-90s digitized-arcade treatment: the picture
drops to `pixel_height` rows (default 240), comes back up with hard edges, keeps
`color_bits` bits per channel (default 5), and gets scanlines.

## Install

You need **Deno 2** and **ffmpeg** (with ffprobe) on the machine, and this repo
checked out.

- macOS: `brew install deno ffmpeg`
- Windows: `winget install DenoLand.Deno` and `winget install Gyan.FFmpeg` (open
  a new terminal afterwards so both are on PATH)

Check with `deno --version` and `ffmpeg -version`.

Pick a workspace folder for media and renders, for example `~/DigiDaniel` on the
Mac or `C:\Users\<you>\DigiDaniel` on Windows. The server can only read and
write inside it. Several folders can be given, joined with `:` on macOS or `;`
on Windows. With nothing set it uses `~/ffmpeg-mcp`.

## Claude Code

Inside this repo it is already registered in `.mcp.json` as `shmupx-ffmpeg`,
with the workspace at `./media` (git-ignored). Claude Code asks once to approve
the project's servers. To point it elsewhere, start Claude Code with
`FFMPEG_MCP_ROOT` set.

To have it in every project, add it at user scope.

macOS:

```sh
claude mcp add ffmpeg --scope user \
  -e FFMPEG_MCP_ROOT="$HOME/DigiDaniel" \
  -- deno run -A --node-modules-dir=none "$HOME/code/shmupX.github.io/mcp/ffmpeg.ts"
```

Windows (PowerShell):

```powershell
claude mcp add ffmpeg --scope user `
  -e FFMPEG_MCP_ROOT="$env:USERPROFILE\DigiDaniel" `
  -- deno run -A --node-modules-dir=none "$env:USERPROFILE\code\shmupX.github.io\mcp\ffmpeg.ts"
```

Change the repo path to wherever your checkout is. `claude mcp list` should show
it as connected.

## Claude Desktop

Open **Settings → Developer → Edit Config**, which opens
`claude_desktop_config.json`:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

Add the server under `mcpServers` (keep any servers already there), save, and
quit and reopen Claude Desktop.

macOS — Claude Desktop does not see your shell's PATH, so use full paths
(`which deno` and `which ffmpeg` print them; Homebrew on Apple silicon puts both
in `/opt/homebrew/bin`):

```json
{
  "mcpServers": {
    "ffmpeg": {
      "command": "/opt/homebrew/bin/deno",
      "args": [
        "run",
        "-A",
        "--node-modules-dir=none",
        "/Users/YOU/code/shmupX.github.io/mcp/ffmpeg.ts"
      ],
      "env": {
        "FFMPEG_MCP_ROOT": "/Users/YOU/DigiDaniel",
        "FFMPEG_PATH": "/opt/homebrew/bin/ffmpeg",
        "FFPROBE_PATH": "/opt/homebrew/bin/ffprobe"
      }
    }
  }
}
```

Windows — backslashes are doubled in JSON. `where.exe deno` and
`where.exe ffmpeg` print the paths:

```json
{
  "mcpServers": {
    "ffmpeg": {
      "command": "C:\\Users\\YOU\\.deno\\bin\\deno.exe",
      "args": [
        "run",
        "-A",
        "--node-modules-dir=none",
        "C:\\Users\\YOU\\code\\shmupX.github.io\\mcp\\ffmpeg.ts"
      ],
      "env": {
        "FFMPEG_MCP_ROOT": "C:\\Users\\YOU\\DigiDaniel",
        "FFMPEG_PATH": "C:\\path\\to\\ffmpeg.exe",
        "FFPROBE_PATH": "C:\\path\\to\\ffprobe.exe"
      }
    }
  }
}
```

If ffmpeg is on PATH for Claude Desktop you can leave `FFMPEG_PATH` and
`FFPROBE_PATH` out. Ask Claude to "run ffmpeg_info" to check: it reports the
ffmpeg it found and the workspace it is fenced to.

## Settings

| Variable                 | Default        | Meaning                                                   |
| ------------------------ | -------------- | --------------------------------------------------------- |
| `FFMPEG_MCP_ROOT`        | `~/ffmpeg-mcp` | Workspace folder(s); created if missing                   |
| `FFMPEG_PATH`            | `ffmpeg`       | ffmpeg binary                                             |
| `FFPROBE_PATH`           | `ffprobe`      | ffprobe binary                                            |
| `FFMPEG_MCP_TIMEOUT_SEC` | `1800`         | Longest a single ffmpeg run may take before it is stopped |

## Example asks

- "Render the frames in `story/frames` to a vertical video, 0.4 s each, with
  `story/bgm.mp3`, half-second fade in, one-second fade out, arcade look, pixel
  perfect, to `renders/story.mp4`."
- "Make a 16:9 YouTube version of `renders/story.mp4` with a blurred backdrop."
- "Put `logo.png` in the top-right corner of `renders/story.mp4`, 160 px wide,
  85% opacity."
- "Grab a cover thumbnail from `renders/story.mp4` and show it to me."

## Tests

`deno test -A --node-modules-dir=none tests/ffmpeg_mcp_test.ts` checks the
workspace fence and the filter chains, renders with every tool against real
ffmpeg (skipped when ffmpeg is missing), and drives the server over stdio with
the MCP client.

## Posting renders

To send a render to TikTok, see [`posting/POSTING.md`](../posting/POSTING.md).
