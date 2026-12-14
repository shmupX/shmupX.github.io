// The ffmpeg MCP server's fence.
//
// Every path a tool takes — an input clip, a folder of frames, an output
// file — is resolved here, and anything that lands outside the workspace is
// refused before ffmpeg ever sees it. The workspace is one or more folders
// named by FFMPEG_MCP_ROOT (several are joined with the OS path delimiter,
// ":" on macOS and Linux, ";" on Windows). A relative path is relative to the
// first of them.
//
// Inputs are compared after realpath, so a symlink inside the workspace that
// points out of it is refused too. Outputs cannot be realpath'd before they
// exist, so their FOLDER is: it is created if missing (only once its lexical
// path is already inside a root), then resolved and checked again.

import {
  DELIMITER,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "@std/path";

const WINDOWS = Deno.build.os === "windows";

export const VIDEO_EXTS = [".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi"];
export const AUDIO_EXTS = [
  ".mp3",
  ".m4a",
  ".aac",
  ".wav",
  ".ogg",
  ".opus",
  ".flac",
];
export const IMAGE_EXTS = [".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif"];

export type Kind = "video" | "audio" | "image";

export function kindOf(path: string): Kind | undefined {
  const ext = extname(path).toLowerCase();
  if (ext === ".gif") return "image"; // a gif can be either; list it as art
  if (VIDEO_EXTS.includes(ext)) return "video";
  if (AUDIO_EXTS.includes(ext)) return "audio";
  if (IMAGE_EXTS.includes(ext)) return "image";
  return undefined;
}

function home(): string {
  return Deno.env.get("HOME") ?? Deno.env.get("USERPROFILE") ?? Deno.cwd();
}

function expandHome(p: string): string {
  if (p === "~") return home();
  if (p.startsWith("~/") || p.startsWith("~\\")) {
    return join(home(), p.slice(2));
  }
  return p;
}

function inside(root: string, path: string): boolean {
  const a = WINDOWS ? root.toLowerCase() : root;
  const b = WINDOWS ? path.toLowerCase() : path;
  const rel = relative(a, b);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

async function exists(path: string): Promise<Deno.FileInfo | undefined> {
  try {
    return await Deno.lstat(path);
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) return undefined;
    throw err;
  }
}

export class Workspace {
  private constructor(readonly roots: string[]) {}

  /** Real paths of the given folders, each created if missing. */
  static async open(paths: string[]): Promise<Workspace> {
    if (paths.length === 0) throw new Error("No workspace folder given.");
    const roots: string[] = [];
    for (const raw of paths) {
      const abs = resolve(expandHome(raw.trim()));
      await Deno.mkdir(abs, { recursive: true });
      roots.push(await Deno.realPath(abs));
    }
    return new Workspace(roots);
  }

  /**
   * FFMPEG_MCP_ROOT, or ~/ffmpeg-mcp when it is unset. The default is a
   * folder of its own rather than the home directory, so a server nobody
   * configured can still only touch files someone put there on purpose.
   */
  static fromEnv(): Promise<Workspace> {
    const env = Deno.env.get("FFMPEG_MCP_ROOT");
    const paths = env
      ? env.split(DELIMITER).filter((p) => p.trim() !== "")
      : [join(home(), "ffmpeg-mcp")];
    return Workspace.open(paths);
  }

  /** The path as the caller should see it: relative to its root. */
  display(abs: string): string {
    for (const [i, root] of this.roots.entries()) {
      if (inside(root, abs)) {
        const rel = relative(root, abs).replaceAll("\\", "/") || ".";
        return this.roots.length > 1 ? `[${i}]/${rel}` : rel;
      }
    }
    return abs;
  }

  private lexical(p: string): string {
    if (typeof p !== "string" || p.trim() === "") {
      throw new Error("A path is required.");
    }
    if (/^[a-z][a-z0-9+.-]+:\/\//i.test(p) || /^[a-z]{2,}:/i.test(p)) {
      throw new Error(
        `"${p}" looks like a URL or protocol. Only files inside the workspace can be used.`,
      );
    }
    // "[1]/clip.mp4" addresses the second root, the way display() writes it.
    const tagged = /^\[(\d+)\][\\/](.*)$/.exec(p);
    if (tagged) {
      const root = this.roots[Number(tagged[1])];
      if (!root) throw new Error(`There is no workspace root [${tagged[1]}].`);
      return resolve(root, tagged[2]);
    }
    return resolve(this.roots[0], expandHome(p));
  }

  private check(abs: string, original: string): void {
    if (!this.roots.some((root) => inside(root, abs))) {
      throw new Error(
        `"${original}" is outside the workspace (${
          this.roots.join(", ")
        }). Move the file into it, or add its folder to FFMPEG_MCP_ROOT.`,
      );
    }
  }

  /** An existing file to read. */
  async input(p: string): Promise<string> {
    const abs = this.lexical(p);
    this.check(abs, p);
    let real: string;
    try {
      real = await Deno.realPath(abs);
    } catch (err) {
      if (err instanceof Deno.errors.NotFound) {
        throw new Error(
          `"${p}" does not exist. Call ffmpeg_list_files to see what is in the workspace.`,
        );
      }
      throw err;
    }
    this.check(real, p);
    const info = await Deno.stat(real);
    if (!info.isFile) throw new Error(`"${p}" is not a file.`);
    return real;
  }

  /** An existing folder to read from. */
  async folder(p: string | undefined): Promise<string> {
    if (p === undefined || p === "" || p === ".") return this.roots[0];
    const abs = this.lexical(p);
    this.check(abs, p);
    let real: string;
    try {
      real = await Deno.realPath(abs);
    } catch (err) {
      if (err instanceof Deno.errors.NotFound) {
        throw new Error(`The folder "${p}" does not exist.`);
      }
      throw err;
    }
    this.check(real, p);
    if (!(await Deno.stat(real)).isDirectory) {
      throw new Error(`"${p}" is not a folder.`);
    }
    return real;
  }

  /** A folder to write into, created if missing. */
  async outputFolder(p: string): Promise<string> {
    const abs = this.lexical(p);
    this.check(abs, p);
    await Deno.mkdir(abs, { recursive: true });
    const real = await Deno.realPath(abs);
    this.check(real, p);
    return real;
  }

  /**
   * A file to write. Its extension must be one of `exts`; an existing file is
   * refused unless `overwrite`, and a symlink or folder in its place always is.
   */
  async output(
    p: string,
    exts: readonly string[],
    overwrite: boolean,
  ): Promise<string> {
    const abs = this.lexical(p);
    this.check(abs, p);
    const ext = extname(abs).toLowerCase();
    if (!exts.includes(ext)) {
      throw new Error(
        `"${p}" must end in one of: ${exts.join(", ")}.`,
      );
    }
    const parent = await this.outputFolder(dirname(abs));
    const target = join(parent, relative(dirname(abs), abs));
    this.check(target, p);
    const info = await exists(target);
    if (info) {
      if (info.isSymlink || info.isDirectory) {
        throw new Error(`"${p}" is a link or a folder; pick another name.`);
      }
      if (!overwrite) {
        throw new Error(
          `"${p}" already exists. Pick another name, or pass overwrite: true to replace it.`,
        );
      }
    }
    return target;
  }
}

/** Refuse writing over one of the inputs, which ffmpeg would truncate first. */
export function assertDistinct(output: string, inputs: string[]): void {
  const norm = (p: string) => (WINDOWS ? p.toLowerCase() : p);
  if (inputs.some((i) => norm(i) === norm(output))) {
    throw new Error(
      "The output cannot be one of the inputs. Write to a new file instead.",
    );
  }
}
