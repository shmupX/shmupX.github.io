// A small page that lists every device on the tailnet, plus the ones that
// never join it, in one place. Listens on localhost only; `tailscale serve`
// is what puts it on the tailnet (and nowhere else).
//
//   deno task devices:serve
//   tailscale serve --bg 8787
//
// Options come from the environment:
//   DEVICES_PORT       port to listen on (default 8787)
//   DEVICES_EXTRA      JSON file of devices that are not on Tailscale
//                      (default ~/.config/devices/extra.json)
//   TAILSCALE_API_KEY  optional; read the tailnet from the API instead of the
//                      local daemon. Set it in the environment, never in git.
import { type Device, readManual, readTailscale } from "./devices.ts";

const port = Number(Deno.env.get("DEVICES_PORT") ?? 8787);
const home = Deno.env.get("HOME") ?? Deno.env.get("USERPROFILE") ?? ".";
const extraPath = Deno.env.get("DEVICES_EXTRA") ??
  `${home}/.config/devices/extra.json`;
const publicDir = new URL("./public/", import.meta.url);

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};

async function devices(): Promise<Response> {
  let tailnet: Device[] = [];
  let error: string | null = null;
  try {
    tailnet = await readTailscale();
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  const manual = await readManual(extraPath).catch(() => []);
  const body = {
    updatedAt: new Date().toISOString(),
    error,
    devices: [...tailnet, ...manual],
  };
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}

async function file(name: string): Promise<Response> {
  const ext = name.slice(name.lastIndexOf("."));
  try {
    const data = await Deno.readFile(new URL(name, publicDir));
    return new Response(data, {
      headers: { "content-type": types[ext] ?? "application/octet-stream" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

Deno.serve({ hostname: "127.0.0.1", port }, (req) => {
  const { pathname } = new URL(req.url);
  if (pathname === "/api/devices") return devices();
  if (pathname === "/" || pathname === "/widget") return file("index.html");
  const name = pathname.slice(1);
  if (/^[\w.-]+$/.test(name)) return file(name);
  return new Response("Not found", { status: 404 });
});
