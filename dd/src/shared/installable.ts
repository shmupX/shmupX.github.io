// The eShop games DD can install and play offline: the web builds in shmupX's
// static/games.manifest.json that ship as a zip. Arcade (MAME) entries wait
// for the emulators in M4.
import manifest from "../../../static/games.manifest.json";

export interface Installable {
  id: string;
  name: string;
  sub: string;
  /** Absolute https address of the zip. */
  zip: string;
  /** Page inside the zip to open. */
  entry: string;
  size: string;
}

const SITE = "https://codemonkey.games";

export const installable: Installable[] = manifest.eshop.flatMap((e) =>
  e.kind === "web" && e.downloadUrl && e.entry
    ? [{
      id: e.id,
      name: e.name,
      sub: e.sub ?? "",
      zip: new URL(e.downloadUrl, SITE).href,
      entry: e.entry,
      size: e.size ?? "",
    }]
    : []
);

/** Hosts DD downloads games from. */
export function trustedZipHost(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const h = u.hostname;
  return u.protocol === "https:" && (
    h === "codemonkey.games" || h.endsWith(".codemonkey.games") ||
    h === "easierbycode.com" || h === "github.com"
  );
}
