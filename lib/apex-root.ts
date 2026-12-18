// codemonkey.games/ is 2028's STAFF ROLL (static/staffroll), on Daniel's word
// (Dec 18, 2026), and the launcher that used to be there is at /launcher.
//
// Only the bare apex (and www, which is the apex under another name) changes.
// Everything else keeps the launcher at "/":
//
// - localhost and a LAN address, so a packaged app (desktop, Steam, the
//   Android host) and `deno task dev` still open on the launcher;
// - every subdomain root, which lib/level-subdomain.ts answers first;
// - a root URL with a query (/?debug=1, /?builder=CODE, /?turbo=1): those are
//   the launcher's own flags, so they are sent on to /launcher with the query,
//   except ?demo=<n> for a demo cartridge with a page of its own
//   (DEMO_CARTRIDGES), which goes to that page.
//
// The page is static/staffroll/index.html itself, read where the deploy keeps
// it, so the root and /staffroll are one page and never differ.

/** The hosts whose root is the staff roll. */
export const APEX_ROOT_HOSTS: readonly string[] = [
  "codemonkey.games",
  "www.codemonkey.games",
];

/** Where the launcher lives now. */
export const LAUNCHER_PATH = "/launcher";

/**
 * The shmupX demo cartridges a root URL names by number: codemonkey.games/?demo=2
 * is demo cartridge 2, Squirrel Nuts (Nora.Ai, courtesy of Nuance Labs), on
 * Daniel's word (Dec 18, 2026). Any other ?demo= keeps going to the launcher.
 */
export const DEMO_CARTRIDGES: Readonly<Record<string, string>> = {
  "2": "/nora/",
};

export type ApexRoot =
  | { kind: "staffroll" }
  | { kind: "redirect"; location: string };

/**
 * What a request for the root earns, or null when it is not the apex root
 * (and so is the launcher, as before). GET and HEAD only. The browser's own
 * host wins over one a tunnel proxy rewrote, as lib/level-subdomain.ts reads it.
 */
export function apexRoot(
  req: Request,
  hosts: readonly string[] = APEX_ROOT_HOSTS,
): ApexRoot | null {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const url = new URL(req.url);
  if (url.pathname !== "/" && url.pathname !== "/index.html") return null;
  const raw = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ??
    url.host;
  const host = raw.toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  if (!hosts.includes(host)) return null;
  if (url.search !== "" && url.search !== "?") {
    const demo = url.searchParams.get("demo")?.trim() ?? "";
    if (Object.hasOwn(DEMO_CARTRIDGES, demo)) {
      return { kind: "redirect", location: DEMO_CARTRIDGES[demo] };
    }
    return { kind: "redirect", location: LAUNCHER_PATH + url.search };
  }
  return { kind: "staffroll" };
}
