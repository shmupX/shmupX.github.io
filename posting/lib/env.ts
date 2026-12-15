// Deno-side helpers shared by the local server and the CLI: reading the
// posting/.env file (git-ignored) under the real environment.

import { dirname, fromFileUrl, join } from "@std/path";

export const POSTING_DIR = join(dirname(fromFileUrl(import.meta.url)), "..");

/** KEY=value lines; # comments; optional quotes. The real env wins. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

export function loadEnv(): Record<string, string | undefined> {
  const file = Deno.env.get("POSTING_ENV_FILE") ?? join(POSTING_DIR, ".env");
  let fromFile: Record<string, string> = {};
  try {
    fromFile = parseEnvFile(Deno.readTextFileSync(file));
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
  }
  return { ...fromFile, ...Deno.env.toObject() };
}

export function homeDir(): string {
  return Deno.env.get("HOME") ?? Deno.env.get("USERPROFILE") ?? ".";
}
