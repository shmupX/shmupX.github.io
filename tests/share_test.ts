// codemonkey.games/share: the Android share target that hands Screenshot PNGs
// to a Termux script. Three parts, each checked on its own:
//   - static/share/manifest.webmanifest declares the share target sw.js serves
//   - static/share/sw.js keeps a shared file and sends the page to ?received=N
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

Deno.test("share manifest: PNG share target posted to /share/receive", async () => {
  const m = JSON.parse(
    await Deno.readTextFile(new URL("manifest.webmanifest", dir)),
  );
  assertEquals(m.scope, "/share/");
  assertEquals(m.start_url, "/share/");
  assertEquals(m.share_target.action, "/share/receive");
  assertEquals(m.share_target.method, "POST");
  assertEquals(m.share_target.enctype, "multipart/form-data");
  const files = m.share_target.params.files;
  assertEquals(files[0].name, "shots");
  assert(files[0].accept.includes("image/png"));
  assert(m.icons.some((i: { sizes: string }) => i.sizes === "512x512"));
  const html = await Deno.readTextFile(new URL("index.html", dir));
  assertStringIncludes(html, 'href="/share/manifest.webmanifest"');
});

Deno.test("share sw.js: keeps shared files and redirects to the page", async () => {
  const listeners: Record<string, (e: unknown) => void> = {};
  const fakeSelf = {
    location: new URL("https://codemonkey.games/share/sw.js"),
    addEventListener: (
      t: string,
      fn: (e: unknown) => void,
    ) => (listeners[t] = fn),
    skipWaiting() {},
    clients: { claim: () => Promise.resolve() },
  };
  const src = await Deno.readTextFile(new URL("sw.js", dir));
  new Function("self", src)(fakeSelf);

  const form = new FormData();
  form.append(
    "shots",
    new File([PNG], "Screenshot_20261218-121100.png", { type: "image/png" }),
  );
  form.append(
    "shots",
    new File([PNG], "Screenshot_20261218-121200.png", { type: "image/png" }),
  );
  let responded: Promise<Response> | null = null;
  listeners.fetch({
    request: new Request("https://codemonkey.games/share/receive", {
      method: "POST",
      body: form,
    }),
    respondWith: (p: Promise<Response>) => (responded = p),
  });
  assert(responded, "sw.js answers the share POST");
  const res = await (responded as unknown as Promise<Response>);
  assertEquals(res.status, 303);
  assertEquals(
    res.headers.get("location"),
    "https://codemonkey.games/share/?received=2",
  );

  const cache = await caches.open("share-inbox");
  const keys = await cache.keys();
  const names = [];
  for (const k of keys) {
    const r = await cache.match(k);
    names.push(decodeURIComponent(r!.headers.get("x-filename")!));
    assertEquals(new Uint8Array(await r!.arrayBuffer()), PNG);
    await cache.delete(k);
  }
  assertEquals(names.sort(), [
    "Screenshot_20261218-121100.png",
    "Screenshot_20261218-121200.png",
  ]);

  // Anything else is left to the network.
  let other = false;
  listeners.fetch({
    request: new Request("https://codemonkey.games/share/app.js"),
    respondWith: () => (other = true),
  });
  assert(!other);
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
