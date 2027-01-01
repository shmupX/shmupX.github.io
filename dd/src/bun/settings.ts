// DD's own settings, kept as one small JSON file in DD's data folder.
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";

export interface Settings {
  /** Card names starred on Home, in the order they were starred. */
  favorites: string[];
}

const DEFAULTS: Settings = { favorites: [] };

export class SettingsFile {
  constructor(readonly path: string) {}

  async read(): Promise<Settings> {
    const f = Bun.file(this.path);
    if (!(await f.exists())) return { ...DEFAULTS };
    try {
      return { ...DEFAULTS, ...(await f.json()) };
    } catch {
      return { ...DEFAULTS };
    }
  }

  async write(patch: Partial<Settings>): Promise<Settings> {
    const next = { ...(await this.read()), ...patch };
    await mkdir(dirname(this.path), { recursive: true });
    await Bun.write(this.path, JSON.stringify(next, null, 2));
    return next;
  }
}
