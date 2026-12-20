import { assertEquals, assertMatch } from "@std/assert";
import {
  parseTimedText,
  pickTrack,
  toVTT,
  youtubeCaptionsResponse,
  youtubeId,
} from "../lib/youtube-captions.ts";

Deno.test("youtubeId reads every kind of YouTube link", () => {
  const id = "dQw4w9WgXcQ";
  for (
    const u of [
      `https://www.youtube.com/watch?v=${id}&t=10s`,
      `https://m.youtube.com/watch?v=${id}`,
      `https://youtu.be/${id}?si=abc`,
      `https://youtube.com/shorts/${id}?feature=share`,
      `youtube.com/shorts/${id}`,
      `https://www.youtube.com/live/${id}`,
      `https://www.youtube.com/embed/${id}`,
      `https://music.youtube.com/watch?v=${id}`,
      id,
    ]
  ) assertEquals(youtubeId(u), id, u);
  assertEquals(youtubeId("https://example.com/watch?v=" + id), null);
  assertEquals(youtubeId("hello"), null);
});

Deno.test("parseTimedText reads classic XML and cuts rolling overlaps", () => {
  const cues = parseTimedText(
    `<?xml version="1.0"?><transcript><text start="1.5" dur="4">it&amp;#39;s young</text><text start="3" dur="2">it&#39;s me</text></transcript>`,
  );
  assertEquals(cues, [
    { start: 1.5, end: 3, text: "it's young" },
    { start: 3, end: 5, text: "it's me" },
  ]);
});

Deno.test("parseTimedText drops music markers and keeps the words", () => {
  assertEquals(
    parseTimedText(
      `<transcript><text start="1" dur="1">[♪♪♪]</text><text start="2" dur="1">♪ We&#39;re no strangers ♪</text><text start="3" dur="1">[Music]</text></transcript>`,
    ),
    [{ start: 2, end: 3, text: "We're no strangers" }],
  );
});

Deno.test("parseTimedText reads srv3 and json3", () => {
  assertEquals(
    parseTimedText(
      `<timedtext><body><p t="1000" d="1500"><s>prepare</s><s t="500"> yourself</s></p></body></timedtext>`,
    ),
    [{ start: 1, end: 2.5, text: "prepare yourself" }],
  );
  assertEquals(
    parseTimedText(
      JSON.stringify({
        events: [{
          tStartMs: 2000,
          dDurationMs: 1000,
          segs: [{ utf8: "yeah" }],
        }, { tStartMs: 2500 }],
      }),
    ),
    [{ start: 2, end: 3, text: "yeah" }],
  );
});

Deno.test("pickTrack prefers the asked language, then written English", () => {
  const t = (languageCode: string, kind?: string) => ({
    baseUrl: languageCode + (kind ?? ""),
    languageCode,
    kind,
  });
  const tracks = [t("es"), t("en", "asr"), t("en-US"), t("fr", "asr")];
  assertEquals(pickTrack(tracks)?.baseUrl, "en-US");
  assertEquals(pickTrack(tracks, "fr")?.baseUrl, "frasr");
  assertEquals(pickTrack([]), null);
});

Deno.test("toVTT writes WebVTT", () => {
  assertMatch(
    toVTT([{ start: 61.25, end: 62, text: "hi" }]),
    /^WEBVTT\n\n00:01:01\.250 --> 00:01:02\.000\nhi\n$/,
  );
});

Deno.test("the route answers with captions, and says when there are none", async () => {
  const id = "abcdefghijk";
  const page =
    `<meta name="title" content="Midas &amp; more"><script>var x={"INNERTUBE_API_KEY":"KEY"}</script>`;
  const fake = (tracks: unknown) => (input: string | URL | Request) => {
    const u = String(input instanceof Request ? input.url : input);
    if (u.includes("/watch?")) return Promise.resolve(new Response(page));
    if (u.includes("/youtubei/v1/player")) {
      return Promise.resolve(
        Response.json({
          captions: {
            playerCaptionsTracklistRenderer: { captionTracks: tracks },
          },
        }),
      );
    }
    if (u.startsWith("https://cap/")) {
      return Promise.resolve(
        new Response(
          `<transcript><text start="0" dur="1">yeah</text></transcript>`,
        ),
      );
    }
    return Promise.resolve(new Response("", { status: 404 }));
  };
  const ok = await youtubeCaptionsResponse(
    new Request(
      `https://x/api/youtube-captions?url=https://youtube.com/shorts/${id}`,
    ),
    {
      fetch: fake([{
        baseUrl: "https://cap/1&fmt=srv3",
        languageCode: "en",
        kind: "asr",
        name: { runs: [{ text: "English (auto-generated)" }] },
      }]) as typeof fetch,
    },
  );
  const body = await ok!.json();
  assertEquals(ok!.status, 200);
  assertEquals([body.title, body.auto, body.lines, body.label], [
    "Midas & more",
    true,
    1,
    "English (auto-generated)",
  ]);
  const none = await youtubeCaptionsResponse(
    new Request(`https://x/api/youtube-captions?v=zyxwvutsrqp`),
    { fetch: fake([]) as typeof fetch },
  );
  assertEquals(none!.status, 404);
  assertEquals(
    (await none!.json()).error,
    "That video has no captions on YouTube.",
  );
  assertEquals(
    await youtubeCaptionsResponse(new Request("https://x/other")),
    null,
  );
  assertEquals(
    (await youtubeCaptionsResponse(
      new Request("https://x/api/youtube-captions?url=nope"),
    ))!.status,
    400,
  );
});
