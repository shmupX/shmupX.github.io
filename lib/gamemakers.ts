// The Friday meeting flyers: one ASCII flyer a week, named MMDDYY.md.
//
//   gamemakers.codemonkey.games/121126.md  -> static/gamemakers/121126.md
//   gamemakers.codemonkey.games/           -> the newest flyer
//   codemonkey.games/gamemakers/121126.md  -> the same file on the apex
//   codemonkey.games/gamemakers/           -> the newest flyer
//
// Served as text/plain so a phone shows the flyer instead of downloading a
// text/markdown file. Asked ahead of the level subdomains, so the gamemakers
// root never becomes a NEW GAME named "gamemakers". A list rather than a probe
// for the same reason as lib/static-indexes.ts: Deploy can serve static/ but
// cannot list it. tests/gamemakers_test.ts fails when the list and the folder
// disagree.

import { subdomainOf } from "./level-subdomain.ts";

/** The subdomain label the flyers answer on. */
export const GAMEMAKERS_LABEL = "gamemakers";

/** Every flyer in static/gamemakers/, oldest first. Add next Friday's here. */
export const GAMEMAKERS_FLYERS: readonly string[] = ["121126"];

const FLYER_RE = /^\d{6}$/;

export type GamemakersRoute =
  | { kind: "flyer"; id: string }
  | { kind: "redirect"; location: string };

/** The newest flyer's id (the list's last entry). */
export function latestFlyer(): string {
  return GAMEMAKERS_FLYERS[GAMEMAKERS_FLYERS.length - 1];
}

/** What a request for `pathname` on `host` gets, or null to pass it on. */
export function gamemakersRoute(
  host: string | null | undefined,
  pathname: string,
): GamemakersRoute | null {
  const onSubdomain = subdomainOf(host) === GAMEMAKERS_LABEL;
  if (onSubdomain && pathname === "/") {
    return { kind: "redirect", location: `/${latestFlyer()}.md` };
  }
  if (pathname === "/gamemakers" || pathname === "/gamemakers/") {
    return { kind: "redirect", location: `/gamemakers/${latestFlyer()}.md` };
  }
  const match = onSubdomain
    ? /^\/(?:gamemakers\/)?([^/]+)\.md$/.exec(pathname)
    : /^\/gamemakers\/([^/]+)\.md$/.exec(pathname);
  if (!match) return null;
  const id = match[1];
  if (!FLYER_RE.test(id) || !GAMEMAKERS_FLYERS.includes(id)) return null;
  return { kind: "flyer", id };
}

/** The flyer's file under static/gamemakers/. */
export function flyerUrl(id: string): URL {
  return new URL(`../static/gamemakers/${id}.md`, import.meta.url);
}

/** The response for a route, or null when the flyer can't be read here. */
export async function serveGamemakers(
  route: GamemakersRoute,
  method: string,
): Promise<Response | null> {
  if (route.kind === "redirect") {
    return new Response(null, {
      status: 302,
      headers: { location: route.location },
    });
  }
  let body: string;
  try {
    body = await Deno.readTextFile(flyerUrl(route.id));
  } catch {
    return null;
  }
  return new Response(method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
