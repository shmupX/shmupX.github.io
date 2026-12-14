// The ffmpeg MCP server (mcp/ffmpeg.ts) against real ffmpeg.
//
// Fixtures are made on the spot with ffmpeg's own test sources (testsrc2,
// sine) in a temp workspace, so nothing here reads the network or the repo's
// art. When ffmpeg is not installed the render cases are skipped rather than
// failed; the fence and filter cases need no ffmpeg and always run.
//
// The render cases also need the npm packages the server uses (zod, the MCP
// SDK). Under this repo's nodeModulesDir "manual" those resolve only with
// --node-modules-dir=none, as for mcp/server.ts — so they are loaded with a
// specifier the module graph does not see, and skipped when they cannot be,
// which keeps a plain `deno task test` green. Run them all with:
//
//   deno test -A --node-modules-dir=none tests/ffmpeg_mcp_test.ts

import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertMatch,
  assertRejects,
  assertThrows,
} from "@std/assert";
import { dirname, fromFileUrl, join } from "@std/path";

import { Workspace } from "../mcp/lib/ffmpeg/workspace.ts";
import { ffmpegVersion, probe, runFfmpeg } from "../mcp/lib/ffmpeg/run.ts";
import {
  hexColor,
  resolveFrame,
  seconds,
  ts,
  videoChain,
} from "../mcp/lib/ffmpeg/filters.ts";

const HAVE_FFMPEG = (await ffmpegVersion()) !== null;
const ROOT = join(dirname(fromFileUrl(import.meta.url)), "..");

// The slice of mcp/lib/ffmpeg/tools.ts the tests touch, typed here so that
// this file's graph never reaches zod.
interface Ctx {
  ws: Workspace;
}
interface Outcome {
  payload: Record<string, unknown>;
  images?: { data: string; mimeType: string }[];
}
interface Tool {
  name: string;
  shape: unknown;
  run: (args: never, ctx: Ctx) => Promise<Outcome>;
}
interface Zod {
  z: { object: (shape: unknown) => { parse: (v: unknown) => unknown } };
}

const late = (spec: string) => import(spec);
let TOOLS: Tool[] = [];
let ZOD: Zod | undefined;
try {
  TOOLS = (await late("../mcp/lib/ffmpeg/tools.ts")).FFMPEG_TOOLS as Tool[];
  ZOD = (await late("zod")) as Zod;
} catch {
  console.warn(
    "ffmpeg MCP render tests skipped: run with --node-modules-dir=none",
  );
}
const CAN_RENDER = HAVE_FFMPEG && ZOD !== undefined;

function tool(name: string) {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) throw new Error(`no tool ${name}`);
  // Run the zod shape first, as the SDK does, so defaults apply.
  const schema = ZOD!.z.object(t.shape);
  return (args: Record<string, unknown>, ctx: Ctx) =>
    t.run(schema.parse(args) as never, ctx);
}

async function workspace(): Promise<{ ws: Workspace; dir: string; ctx: Ctx }> {
  const dir = await Deno.makeTempDir({ prefix: "ffmpeg-mcp-test-" });
  const ws = await Workspace.open([dir]);
  return { ws, dir: ws.roots[0], ctx: { ws } };
}

/** ─── no ffmpeg needed ──────────────────────────────────────────────────── */

Deno.test("the fence refuses paths outside the workspace", async () => {
  const { ws, dir } = await workspace();
  await Deno.writeTextFile(join(dir, "in.txt"), "x");
  await assertRejects(
    () => ws.input("../etc/passwd"),
    Error,
    "outside the workspace",
  );
  await assertRejects(
    () => ws.input("/etc/hosts"),
    Error,
    "outside the workspace",
  );
  await assertRejects(() => ws.input("http://example.com/a.mp4"), Error, "URL");
  await assertRejects(() => ws.input("concat:a.mp4|b.mp4"), Error, "URL");
  await assertRejects(
    () => ws.output("../out.mp4", [".mp4"], false),
    Error,
    "outside",
  );
  await assertRejects(
    () => ws.output("out.exe", [".mp4"], false),
    Error,
    "must end in",
  );
  assertEquals(await ws.input("in.txt"), join(dir, "in.txt"));
  await Deno.remove(dir, { recursive: true });
});

Deno.test("a symlink pointing out of the workspace is refused", async () => {
  if (Deno.build.os === "windows") return;
  const { ws, dir } = await workspace();
  const outside = await Deno.makeTempDir();
  await Deno.writeTextFile(join(outside, "secret.mp4"), "x");
  await Deno.symlink(join(outside, "secret.mp4"), join(dir, "link.mp4"));
  await Deno.symlink(outside, join(dir, "linkdir"));
  await assertRejects(
    () => ws.input("link.mp4"),
    Error,
    "outside the workspace",
  );
  await assertRejects(
    () => ws.output("linkdir/x.mp4", [".mp4"], false),
    Error,
    "outside",
  );
  await Deno.remove(dir, { recursive: true });
  await Deno.remove(outside, { recursive: true });
});

Deno.test("an existing output is kept unless overwrite", async () => {
  const { ws, dir } = await workspace();
  await Deno.writeTextFile(join(dir, "out.mp4"), "x");
  await assertRejects(
    () => ws.output("out.mp4", [".mp4"], false),
    Error,
    "already exists",
  );
  assertEquals(
    await ws.output("out.mp4", [".mp4"], true),
    join(dir, "out.mp4"),
  );
  assertEquals(
    await ws.output("new/deep/out.mp4", [".mp4"], false),
    join(dir, "new/deep/out.mp4"),
  );
  await Deno.remove(dir, { recursive: true });
});

Deno.test("filters: presets, fits and the arcade look", () => {
  assertEquals(resolveFrame({ preset: "vertical" }), {
    width: 1080,
    height: 1920,
    fps: 30,
  });
  assertEquals(resolveFrame({}, { width: 641, height: 359, fps: 25 }), {
    width: 642,
    height: 360,
    fps: 25,
  });
  assertThrows(() => resolveFrame({ width: 100 }), Error, "both");
  const base = {
    width: 1080,
    height: 1920,
    fps: 30,
    fit: "pad" as const,
    padColor: hexColor("#112233"),
    pixelPerfect: false,
    look: "none" as const,
    pixelHeight: 240,
    colorBits: 5,
    scanlines: true,
  };
  assertMatch(videoChain(base), /pad=1080:1920:.*color=0x112233/);
  assertMatch(
    videoChain({ ...base, fit: "blur" }, "q"),
    /split\[qa\]\[qb\].*boxblur/,
  );
  const arcade = videoChain({ ...base, look: "arcade" });
  assertMatch(arcade, /scale=-2:240:flags=area,scale=1080:1920:flags=neighbor/);
  assertMatch(arcade, /bitand\(val\\,248\)/);
  assertMatch(arcade, /drawgrid=.*h=8:t=3/);
  assertThrows(() => hexColor("red; movie=/etc/passwd"), Error, "not a colour");
  assertEquals(seconds("01:02:03.5"), 3723.5);
  assertEquals(seconds("1:30"), 90);
  assertThrows(() => seconds("soon"));
  assertEquals(ts(2), "2");
  assertEquals(ts(1 / 3), "0.333");
});

/** ─── real renders ─────────────────────────────────────────────────────── */

async function fixtures(dir: string) {
  // 4s 640x360 test pattern with a tone; a 3s silent 320x240 clip; a 6s tone.
  await runFfmpeg([
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=640x360:rate=25:duration=4",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=4",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-shortest",
    join(dir, "clip.mp4"),
  ]);
  await runFfmpeg([
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=320x240:rate=30:duration=3",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    join(dir, "silent.mp4"),
  ]);
  await runFfmpeg([
    "-y",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=220:duration=6",
    "-c:a",
    "libmp3lame",
    join(dir, "music.mp3"),
  ]);
  await Deno.mkdir(join(dir, "frames"));
  for (const [i, c] of ["red", "green", "blue"].entries()) {
    await runFfmpeg([
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=${c}:size=400x300`,
      "-frames:v",
      "1",
      "-update",
      "1",
      join(dir, "frames", `f${i + 1}.png`),
    ]);
  }
}

Deno.test({
  name: "every render tool produces what it says",
  ignore: !CAN_RENDER,
  async fn() {
    const { dir, ctx } = await workspace();
    await fixtures(dir);

    const info = await tool("ffmpeg_info")({}, ctx);
    assertMatch(String(info.payload.ffmpeg), /ffmpeg version/);

    const list = await tool("ffmpeg_list_files")({ kind: "video" }, ctx);
    assertEquals(
      (list.payload.files as { path: string }[]).map((f) => f.path),
      ["clip.mp4", "silent.mp4"],
    );

    const p = await tool("ffmpeg_probe")({ path: "clip.mp4" }, ctx);
    assertEquals((p.payload.video as { width: number }).width, 640);
    assert(p.payload.audio);

    // 16:9 → 9:16 with a blurred backdrop, 2s from 1s in.
    const v = await tool("ffmpeg_transcode")({
      input: "clip.mp4",
      output: "out/vertical.mp4",
      preset: "vertical",
      fit: "blur",
      start: 1,
      duration: 2,
    }, ctx);
    assertEquals(v.payload.video, {
      codec: "h264",
      width: 1080,
      height: 1920,
      fps: 30,
      pix_fmt: "yuv420p",
      rotation: 0,
    });
    assertAlmostEquals(v.payload.duration as number, 2, 0.15);
    await assertRejects(
      () =>
        tool("ffmpeg_transcode")({
          input: "clip.mp4",
          output: "out/vertical.mp4",
          preset: "vertical",
        }, ctx),
      Error,
      "already exists",
    );

    const arcade = await tool("ffmpeg_transcode")({
      input: "clip.mp4",
      output: "out/arcade.webm",
      preset: "square",
      look: "arcade",
      duration: 1,
    }, ctx);
    assertEquals((arcade.payload.video as { codec: string }).codec, "vp9");

    const mp3 = await tool("ffmpeg_transcode")({
      input: "clip.mp4",
      output: "out/sound.mp3",
    }, ctx);
    assertEquals(mp3.payload.video, null);
    assertEquals((mp3.payload.audio as { codec: string }).codec, "mp3");

    const cut = await tool("ffmpeg_trim")({
      input: "clip.mp4",
      output: "out/cut.mp4",
      start: "0:01.5",
      end: 3,
    }, ctx);
    assertAlmostEquals(cut.payload.duration as number, 1.5, 0.1);

    const joined = await tool("ffmpeg_concat")({
      inputs: ["clip.mp4", "silent.mp4", "clip.mp4"],
      output: "out/joined.mp4",
      preset: "preview_720p",
    }, ctx);
    assertAlmostEquals(joined.payload.duration as number, 11, 0.2);
    assert(joined.payload.audio, "silence should fill the silent clip");

    const story = await tool("ffmpeg_images_to_video")({
      folder: "frames",
      seconds_per_image: 1.5,
      audio: "music.mp3",
      fade_in: 0.5,
      fade_out: 0.5,
      output: "out/story.mp4",
      look: "arcade",
      pixel_perfect: true,
    }, ctx);
    assertEquals((story.payload.video as { width: number }).width, 1080);
    assertAlmostEquals(story.payload.duration as number, 4.5, 0.15);
    assert(story.payload.audio);

    const scored = await tool("ffmpeg_add_audio")({
      video: "silent.mp4",
      audio: "music.mp3",
      output: "out/scored.mp4",
      fade_out: 1,
    }, ctx);
    assertAlmostEquals(scored.payload.duration as number, 3, 0.15);
    const mixed = await tool("ffmpeg_add_audio")({
      video: "clip.mp4",
      audio: "music.mp3",
      mode: "mix",
      audio_volume: 0.5,
      audio_start_at: 1,
      output: "out/mixed.mp4",
      loop_audio: true,
    }, ctx);
    assertAlmostEquals(mixed.payload.duration as number, 4, 0.15);

    const logo = await tool("ffmpeg_overlay_image")({
      video: "clip.mp4",
      image: "frames/f1.png",
      width: 120,
      opacity: 0.7,
      start: 1,
      end: 3,
      output: "out/logo.mp4",
    }, ctx);
    assertEquals((logo.payload.video as { width: number }).width, 640);

    const shots = await tool("ffmpeg_extract_frames")({
      input: "clip.mp4",
      output_folder: "thumbs",
      count: 3,
      width: 320,
      include_images: true,
    }, ctx);
    assertEquals((shots.payload.frames as unknown[]).length, 3);
    assertEquals(shots.images?.length, 3);
    assertEquals(shots.images?.[0].mimeType, "image/jpeg");

    const g = await tool("ffmpeg_make_gif")({
      input: "clip.mp4",
      output: "out/clip.gif",
      duration: 1,
      width: 200,
    }, ctx);
    assertEquals((g.payload.video as { codec: string }).codec, "gif");

    await assertRejects(
      () =>
        tool("ffmpeg_transcode")({
          input: "clip.mp4",
          output: "clip.mp4",
          overwrite: true,
        }, ctx),
      Error,
      "cannot be one of the inputs",
    );
    await Deno.remove(dir, { recursive: true });
  },
});

Deno.test({
  name: "the stdio server lists the tools and answers a call",
  ignore: !CAN_RENDER,
  async fn() {
    const { dir } = await workspace();
    await fixtures(dir);
    const { Client } = await late(
      "@modelcontextprotocol/sdk/client/index.js",
    );
    const { StdioClientTransport } = await late(
      "@modelcontextprotocol/sdk/client/stdio.js",
    );
    const client = new Client({ name: "ffmpeg-mcp-test", version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: Deno.execPath(),
        args: [
          "run",
          "-A",
          "--node-modules-dir=none",
          join(ROOT, "mcp/ffmpeg.ts"),
        ],
        cwd: ROOT,
        env: { ...Deno.env.toObject(), FFMPEG_MCP_ROOT: dir },
        stderr: "ignore",
      }),
    );
    try {
      const { tools } = await client.listTools();
      assertEquals(
        tools.map((t: { name: string }) => t.name).sort(),
        TOOLS.map((t) => t.name).sort(),
      );
      const res = await client.callTool({
        name: "ffmpeg_probe",
        arguments: { path: "clip.mp4" },
      });
      assert(!res.isError, JSON.stringify(res.content));
      assertEquals(
        (res.structuredContent as { video: { width: number } }).video.width,
        640,
      );
      const bad = await client.callTool({
        name: "ffmpeg_probe",
        arguments: { path: "../../etc/passwd" },
      });
      assertEquals(bad.isError, true);
    } finally {
      await client.close();
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "probe reads ffprobe's view",
  ignore: !CAN_RENDER,
  async fn() {
    const { dir } = await workspace();
    await fixtures(dir);
    const m = await probe(join(dir, "music.mp3"));
    assertEquals(m.video, null);
    assertAlmostEquals(m.duration!, 6, 0.1);
    await Deno.remove(dir, { recursive: true });
  },
});
