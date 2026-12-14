#!/usr/bin/env -S deno run -A --node-modules-dir=none
/**
 * ffmpeg MCP server (stdio) — the render-to-video step for Digi Daniel
 * stories and anything else that needs ffmpeg from a Claude session.
 *
 *   ffmpeg_info              — ffmpeg version, workspace folders, presets
 *   ffmpeg_list_files        — media in the workspace, paginated
 *   ffmpeg_probe             — duration, size, codecs, resolution, fps
 *   ffmpeg_transcode         — re-encode / resize to a social preset, or pull the audio out
 *   ffmpeg_trim              — cut a section, frame-accurate or lossless
 *   ffmpeg_concat            — join clips, fitting each to one frame
 *   ffmpeg_images_to_video   — story frames / slideshow / frame sequence → video, with audio
 *   ffmpeg_add_audio         — replace or mix a soundtrack, with volume, delay, loop, fades
 *   ffmpeg_overlay_image     — logo, watermark or title card over a video
 *   ffmpeg_extract_frames    — stills and thumbnails
 *   ffmpeg_make_gif          — palette-optimised GIF
 *
 * The tools are one table in mcp/lib/ffmpeg/tools.ts. Every path is fenced
 * to the workspace — FFMPEG_MCP_ROOT, default ~/ffmpeg-mcp — and ffmpeg is
 * spawned with an argument array built from validated fields, never a shell
 * and never caller-supplied options. See mcp/FFMPEG.md for setup in Claude
 * Desktop and Claude Code on macOS and Windows.
 *
 * Environment:
 *   FFMPEG_MCP_ROOT        workspace folder(s); several joined with ":" (";" on Windows)
 *   FFMPEG_PATH            ffmpeg binary, if not on PATH
 *   FFPROBE_PATH           ffprobe binary, if not on PATH
 *   FFMPEG_MCP_TIMEOUT_SEC longest one ffmpeg run may take (default 1800)
 *
 * Run manually with:
 *   deno run -A --node-modules-dir=none mcp/ffmpeg.ts
 */

// Same import dance as mcp/server.ts: the runtime specifier and the types
// live at different spellings in SDK 1.29 (see the comment there).
// @ts-types="@modelcontextprotocol/sdk/server/mcp"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
// @ts-types="@modelcontextprotocol/sdk/server/stdio"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { Workspace } from "./lib/ffmpeg/workspace.ts";
import { type Ctx, FFMPEG_TOOLS } from "./lib/ffmpeg/tools.ts";
import { ffmpegVersion } from "./lib/ffmpeg/run.ts";

type Content =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

interface Extra {
  signal: AbortSignal;
  _meta?: { progressToken?: string | number };
  sendNotification: (n: {
    method: "notifications/progress";
    params: {
      progressToken: string | number;
      progress: number;
      total: number;
      message: string;
    };
  }) => Promise<void>;
}

const ws = await Workspace.fromEnv();
const server = new McpServer({ name: "ffmpeg", version: "1.0.0" });

for (const tool of FFMPEG_TOOLS) {
  server.registerTool(tool.name, {
    title: tool.title,
    description: tool.description,
    inputSchema: tool.shape,
    annotations: tool.annotations,
  }, async (args: Record<string, unknown>, extra: Extra) => {
    const token = extra._meta?.progressToken;
    const ctx: Ctx = {
      ws,
      signal: extra.signal,
      progress: token === undefined ? undefined : (fraction, message) => {
        extra.sendNotification({
          method: "notifications/progress",
          params: {
            progressToken: token,
            progress: Math.round(fraction * 1000),
            total: 1000,
            message,
          },
        }).catch(() => {});
      },
    };
    try {
      const { payload, images } = await tool.run(args as never, ctx);
      const content: Content[] = [
        { type: "text", text: JSON.stringify(payload, null, 2) },
      ];
      for (const img of images ?? []) content.push({ type: "image", ...img });
      return { content, structuredContent: payload };
    } catch (err) {
      return {
        content: [{
          type: "text",
          text: err instanceof Error ? err.message : String(err),
        }],
        isError: true,
      };
    }
  });
}

await server.connect(new StdioServerTransport());
console.error(
  `ffmpeg MCP server on stdio — workspace ${ws.roots.join(", ")} — ${
    (await ffmpegVersion()) ?? "ffmpeg NOT FOUND"
  }`,
);
