// codemonkey.games/share: the Android share target ("To shmupX"). Each part is
// checked on its own:
//   - static/share/manifest.webmanifest declares the share target sw.js serves
//   - static/share/sw.js sends images, notes, text files and PDFs to MV
//     Creator (?shared=N), opens mv.codemonkey.games links as they are, and
//     ignores anything else
//   - static/share/inbox.html hands the images to codemonkey.games pages only
//   - static/share/screenshot-receiver.py (Termux side) saves PNGs, runs the
//     script with the path, and answers codemonkey.games only
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl } from "@std/path";

const dir = new URL("../static/share/", import.meta.url);
const PNG = new Uint8Array([
  0x89,
  0x50,
  0x4e,
  0x47,
  0x0d,
  0x0a,
  0x1a,
  0x0a,
  1,
  2,
  3,
  4,
]);

Deno.test("share manifest: images and links posted to /share/receive", async () => {
  const m = JSON.parse(
    await Deno.readTextFile(new URL("manifest.webmanifest", dir)),
  );
  assertEquals(m.scope, "/share/");
  assertEquals(m.start_url, "/share/");
  assertEquals(m.short_name, "To shmupX");
  assertEquals(m.share_target.action, "/share/receive");
  assertEquals(m.share_target.method, "POST");
  assertEquals(m.share_target.enctype, "multipart/form-data");
  const params = m.share_target.params;
  assertEquals([params.title, params.text, params.url], [
    "title",
    "text",
    "url",
  ]);
  assertEquals(params.files[0].name, "shots");
  assert(params.files[0].accept.includes("image/*"));
  assert(params.files[0].accept.includes("image/png"));
  for (const kind of ["text/*", "application/pdf", ".txt", ".pdf", ".lrc"]) {
    assert(params.files[0].accept.includes(kind), kind);
  }
  assert(m.icons.some((i: { sizes: string }) => i.sizes === "512x512"));
  const html = await Deno.readTextFile(new URL("index.html", dir));
  assertStringIncludes(html, 'href="/share/manifest.webmanifest"');
});

type Listener = (e: unknown) => void;

async function loadWorker(): Promise<Record<string, Listener>> {
  const listeners: Record<string, Listener> = {};
  const fakeSelf = {
    location: new URL("https://codemonkey.games/share/sw.js"),
    addEventListener: (t: string, fn: Listener) => (listeners[t] = fn),
    skipWaiting() {},
    clients: { claim: () => Promise.resolve() },
  };
  const src = await Deno.readTextFile(new URL("sw.js", dir));
  new Function("self", src)(fakeSelf);
  return listeners;
}

async function share(form: FormData): Promise<Response> {
  const listeners = await loadWorker();
  let responded: Promise<Response> | null = null;
  listeners.fetch({
    request: new Request("https://codemonkey.games/share/receive", {
      method: "POST",
      body: form,
    }),
    respondWith: (p: Promise<Response>) => (responded = p),
  });
  assert(responded, "sw.js answers the share POST");
  return await (responded as unknown as Promise<Response>);
}

/** Empties the share inbox and gives back the names it held. */
async function drainInbox(): Promise<string[]> {
  return (await drainBodies()).map(([name]) => name);
}

/** Empties the share inbox: [name, body as text] for each entry, by name. */
async function drainBodies(): Promise<[string, string][]> {
  const cache = await caches.open("share-inbox");
  const out: [string, string][] = [];
  for (const k of await cache.keys()) {
    const r = await cache.match(k);
    out.push([
      decodeURIComponent(r!.headers.get("x-filename")!),
      await r!.text(),
    ]);
    await cache.delete(k);
  }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}

Deno.test("share sw.js: images, text files and PDFs go to MV Creator", async () => {
  await drainInbox();
  const form = new FormData();
  form.append(
    "shots",
    new File([PNG], "Screenshot_20261218-121100.png", { type: "image/png" }),
  );
  form.append("shots", new File([PNG], "photo.jpg", { type: "image/jpeg" }));
  form.append(
    "shots",
    new File(["la la"], "notes.txt", { type: "text/plain" }),
  );
  form.append("shots", new File(["%PDF-1.4"], "lyrics.pdf", { type: "" }));
  form.append("shots", new File(["MZ"], "setup.exe", { type: "" }));
  const res = await share(form);
  assertEquals(res.status, 303);
  assertEquals(
    res.headers.get("location"),
    "https://mv.codemonkey.games/mv/?shared=4",
  );
  assertEquals(await drainInbox(), [
    "lyrics.pdf",
    "notes.txt",
    "photo.jpg",
    "Screenshot_20261218-121100.png",
  ]);
});

Deno.test("share sw.js: a shared note becomes note.txt for a words video", async () => {
  await drainInbox();
  const form = new FormData();
  form.append("title", "Midnight drive");
  form.append("text", "Neon on the windshield\nwe ride until the morning");
  let res = await share(form);
  assertEquals(
    res.headers.get("location"),
    "https://mv.codemonkey.games/mv/?shared=1",
  );
  assertEquals(await drainBodies(), [[
    "note.txt",
    "Midnight drive\nNeon on the windshield\nwe ride until the morning",
  ]]);

  // A link's page title is not a note.
  const link = new FormData();
  link.append("title", "MV CREATOR · codemonkey.games");
  link.append("url", "https://mv.codemonkey.games/mv/");
  res = await share(link);
  assertEquals(res.headers.get("location"), "https://mv.codemonkey.games/mv/");
  assertEquals(await drainInbox(), []);
});

Deno.test("share sw.js: mv.codemonkey.games links open in MV Creator", async () => {
  await drainInbox();
  const form = new FormData();
  form.append("text", "look at this mv.codemonkey.games/?demo=midas.");
  let res = await share(form);
  assertEquals(res.status, 303);
  assertEquals(
    res.headers.get("location"),
    "https://mv.codemonkey.games/?demo=midas",
  );
  assertEquals(await drainInbox(), []);

  // A link and a picture together: the picture lands in that project.
  const both = new FormData();
  both.append("url", "http://mv.codemonkey.games/mv/?demo=1");
  both.append(
    "shots",
    new File([PNG], "Screenshot_1.png", { type: "image/png" }),
  );
  res = await share(both);
  assertEquals(
    res.headers.get("location"),
    "https://mv.codemonkey.games/mv/?demo=1&shared=1",
  );
  assertEquals(await drainInbox(), ["Screenshot_1.png"]);
});

Deno.test("share sw.js: other links are ignored, other requests left alone", async () => {
  for (
    const text of [
      "https://example.com/mv.codemonkey.games",
      "https://mv.codemonkey.games.evil.test/x",
      "hello",
      "see https://example.com/a",
    ]
  ) {
    const form = new FormData();
    form.append("text", text);
    const res = await share(form);
    assertEquals(res.status, 303);
    assertEquals(
      res.headers.get("location"),
      "https://codemonkey.games/share/?ignored=1",
      text,
    );
  }
  assertEquals(await drainInbox(), []);

  const listeners = await loadWorker();
  let other = false;
  listeners.fetch({
    request: new Request("https://codemonkey.games/share/app.js"),
    respondWith: () => (other = true),
  });
  assert(!other);
});

Deno.test("share inbox.html: answers codemonkey.games pages only", async () => {
  const html = await Deno.readTextFile(new URL("inbox.html", dir));
  const m = html.match(/const ALLOWED = (\/.+\/[a-z]*);/);
  assert(m, "inbox.html keeps its origin allowlist in const ALLOWED");
  const allowed = new Function(`return ${m[1]}`)() as RegExp;
  for (
    const ok of [
      "https://codemonkey.games",
      "https://mv.codemonkey.games",
      "https://2028.codemonkey.games",
      "http://localhost:8000",
    ]
  ) assert(allowed.test(ok), ok);
  for (
    const no of [
      "http://codemonkey.games",
      "https://codemonkey.games.evil.test",
      "https://evilcodemonkey.games",
      "https://example.com",
    ]
  ) assert(!allowed.test(no), no);
  assertStringIncludes(html, "e.source !== parent");
});

async function hasPython(): Promise<boolean> {
  try {
    const { success } = await new Deno.Command("python3", {
      args: ["--version"],
      stdout: "null",
      stderr: "null",
    })
      .output();
    return success;
  } catch {
    return false;
  }
}

Deno.test({
  name:
    "screenshot-receiver.py: saves Screenshot PNGs, runs the script, codemonkey.games only",
  ignore: !(await hasPython()),
  sanitizeResources: false,
  sanitizeOps: false,
  async fn() {
    const tmp = await Deno.makeTempDir();
    const script = `${tmp}/on-shot.sh`;
    await Deno.writeTextFile(script, 'echo "got $1"\n');
    const port = 20000 + Math.floor(Math.random() * 20000);
    const proc = new Deno.Command("python3", {
      args: [
        "-I",
        fromFileUrl(new URL("screenshot-receiver.py", dir)),
        script,
        "--port",
        String(port),
        "--dir",
        `${tmp}/out`,
      ],
      stdout: "piped",
      stderr: "null",
    }).spawn();
    const base = `http://127.0.0.1:${port}`;
    const origin = { Origin: "https://codemonkey.games" };
    try {
      for (let i = 0; i < 50; i++) {
        try {
          await (await fetch(`${base}/ping`, { headers: origin })).body
            ?.cancel();
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
      const ping = await (await fetch(`${base}/ping`, { headers: origin }))
        .json();
      assertEquals(ping.ok, true);
      assertEquals(ping.script, "on-shot.sh");

      const pre = await fetch(`${base}/shot`, {
        method: "OPTIONS",
        headers: { ...origin, "Access-Control-Request-Method": "POST" },
      });
      await pre.body?.cancel();
      assertEquals(pre.status, 204);
      assertEquals(
        pre.headers.get("access-control-allow-origin"),
        "https://codemonkey.games",
      );
      assertEquals(
        pre.headers.get("access-control-allow-private-network"),
        "true",
      );

      const post = (name: string, body: BodyInit = PNG, headers = origin) =>
        fetch(`${base}/shot`, {
          method: "POST",
          headers: { ...headers, "X-Filename": encodeURIComponent(name) },
          body,
        })
          .then(async (r) => ({ status: r.status, body: await r.json() }));

      const ok = await post("Screenshot_20261218-121100.png");
      assertEquals(ok.status, 200);
      assertEquals(ok.body.exit, 0);
      assertStringIncludes(
        ok.body.output,
        `got ${tmp}/out/Screenshot_20261218-121100.png`,
      );
      assertEquals(
        await Deno.readFile(`${tmp}/out/Screenshot_20261218-121100.png`),
        PNG,
      );

      // Same name again: kept beside the first, not over it.
      assertEquals(
        (await post("Screenshot_20261218-121100.png")).body.name,
        "Screenshot_20261218-121100-2.png",
      );
      // A path in the name is cut to the name.
      assertEquals(
        (await post("../../Screenshot x.png")).body.saved,
        `${tmp}/out/Screenshot x.png`,
      );
      // Not a Screenshot name, not a PNG, not codemonkey.games: refused.
      assertEquals((await post("photo.png")).status, 422);
      assertEquals((await post("Screenshot.png", "not a png")).status, 415);
      assertEquals(
        (await post("Screenshot.png", PNG, { Origin: "https://example.com" }))
          .status,
        403,
      );
    } finally {
      proc.kill();
      await proc.stdout.cancel();
      await proc.status;
      await Deno.remove(tmp, { recursive: true });
    }
  },
});
