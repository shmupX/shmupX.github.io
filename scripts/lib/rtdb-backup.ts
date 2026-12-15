// Backing up and restoring the whole shared Realtime Database over REST.
//
// A backup is a directory:
//
//   manifest.json            { db, takenAt, nodes: { <top-level key>: entry } }
//   nodes/<key>.json         one top-level node, whole
//   nodes/<key>/<child>.json a node too big for one GET, one child per file
//
// File names are encodeURIComponent of the key. Reads are plain GETs, which
// the database allows anyone today; with an access token they also work once
// reads are locked down. A restore PUTs the saved value back at the path it
// came from, one top-level node (or one child of a split node) per request,
// with an admin token, so the rules never stand in its way.

export interface NodeEntry {
  /** Bytes of JSON written for this node (all its files). */
  bytes: number;
  /** Present when the node was saved one child per file. */
  children?: string[];
}

export interface Manifest {
  db: string;
  takenAt: string;
  nodes: Record<string, NodeEntry>;
  skipped: string[];
}

export interface RtdbClient {
  db: string;
  token?: string | null;
  fetch?: typeof fetch;
}

/** Transient bytes: export-queue chunks are freed within a day anyway. */
export const DEFAULT_SKIP = ["exportBlobs"];

const enc = (key: string) => encodeURIComponent(key);

export function nodeUrl(
  client: RtdbClient,
  path: string,
  query: Record<string, string> = {},
) {
  const clean = path.split("/").filter(Boolean).map(enc).join("/");
  // The base may carry a query (the emulator's ?ns=<database>); keep it.
  const url = new URL(client.db);
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/${clean}.json`;
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return url;
}

function headers(client: RtdbClient): HeadersInit {
  return client.token ? { authorization: `Bearer ${client.token}` } : {};
}

class TooBig extends Error {}

async function getText(
  client: RtdbClient,
  path: string,
  query: Record<string, string> = {},
) {
  const res = await (client.fetch ?? fetch)(nodeUrl(client, path, query), {
    headers: headers(client),
  });
  const text = await res.text();
  if (res.ok) return text;
  // RTDB answers 400 "Data requested exceeds the maximum size ..." for a node
  // over its single-request limit; a 413 from a proxy means the same.
  if (
    res.status === 413 ||
    (res.status === 400 && /exceeds|too large/i.test(text))
  ) {
    throw new TooBig(path);
  }
  throw new Error(`GET /${path}: HTTP ${res.status} ${text.slice(0, 200)}`);
}

export async function shallowKeys(
  client: RtdbClient,
  path: string,
): Promise<string[]> {
  const value = JSON.parse(await getText(client, path, { shallow: "true" }));
  return value && typeof value === "object" ? Object.keys(value).sort() : [];
}

export interface BackupOptions {
  skip?: string[];
  log?: (line: string) => void;
}

/** Download every top-level node into `dir`. Returns the manifest written. */
export async function backup(
  client: RtdbClient,
  dir: string,
  { skip = DEFAULT_SKIP, log = () => {} }: BackupOptions = {},
): Promise<Manifest> {
  await Deno.mkdir(`${dir}/nodes`, { recursive: true });
  const manifest: Manifest = {
    db: client.db,
    takenAt: new Date().toISOString(),
    nodes: {},
    skipped: [],
  };
  for (const key of await shallowKeys(client, "")) {
    if (skip.includes(key)) {
      manifest.skipped.push(key);
      log(`skip  ${key}`);
      continue;
    }
    try {
      const text = await getText(client, key);
      await Deno.writeTextFile(`${dir}/nodes/${enc(key)}.json`, text);
      manifest.nodes[key] = { bytes: text.length };
      log(`saved ${key} (${text.length} bytes)`);
    } catch (e) {
      if (!(e instanceof TooBig)) throw e;
      const children = await shallowKeys(client, key);
      await Deno.mkdir(`${dir}/nodes/${enc(key)}`, { recursive: true });
      let bytes = 0;
      for (const child of children) {
        const text = await getText(client, `${key}/${child}`);
        await Deno.writeTextFile(
          `${dir}/nodes/${enc(key)}/${enc(child)}.json`,
          text,
        );
        bytes += text.length;
      }
      manifest.nodes[key] = { bytes, children };
      log(`saved ${key} (${children.length} children, ${bytes} bytes)`);
    }
  }
  await Deno.writeTextFile(
    `${dir}/manifest.json`,
    JSON.stringify(manifest, null, 2) + "\n",
  );
  return manifest;
}

export async function readManifest(dir: string): Promise<Manifest> {
  return JSON.parse(await Deno.readTextFile(`${dir}/manifest.json`));
}

/** The saved value of one top-level node, assembled from its files. */
export async function readNode(
  dir: string,
  manifest: Manifest,
  key: string,
): Promise<unknown> {
  const entry = manifest.nodes[key];
  if (!entry) return undefined;
  if (!entry.children) {
    return JSON.parse(await Deno.readTextFile(`${dir}/nodes/${enc(key)}.json`));
  }
  const out: Record<string, unknown> = {};
  for (const child of entry.children) {
    out[child] = JSON.parse(
      await Deno.readTextFile(`${dir}/nodes/${enc(key)}/${enc(child)}.json`),
    );
  }
  return out;
}

/** The saved value at a slash path ("shmupX/levels/foo"), or undefined. */
export async function readPath(
  dir: string,
  manifest: Manifest,
  path: string,
): Promise<unknown> {
  const [top, ...rest] = path.split("/").filter(Boolean);
  if (!top) {
    throw new Error("readPath needs a path; restore the whole backup instead");
  }
  let value: unknown = await readNode(dir, manifest, top);
  for (const part of rest) {
    if (!value || typeof value !== "object") return undefined;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}

export interface RestoreStep {
  path: string;
  bytes: number;
  /** Keys under this path live now that the backup does not have. */
  extraLive: string[];
  /** Keys in the backup that are missing live. */
  missingLive: string[];
}

async function put(client: RtdbClient, path: string, value: unknown) {
  const res = await (client.fetch ?? fetch)(nodeUrl(client, path), {
    method: "PUT",
    headers: { ...headers(client), "content-type": "application/json" },
    body: JSON.stringify(value ?? null),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`PUT /${path}: HTTP ${res.status} ${text.slice(0, 200)}`);
  }
}

function keysOf(value: unknown): string[] {
  return value && typeof value === "object" ? Object.keys(value).sort() : [];
}

/**
 * Plan (and with write, perform) putting the backup back. `path` narrows it to
 * one subtree ("shmupX/levels/foo"); empty means every node in the backup. A
 * top-level node the backup saved one child per file is written one child per
 * request. Nodes the backup does not have are never touched.
 */
export async function restore(
  client: RtdbClient,
  dir: string,
  { path = "", write = false, log = (_: string) => {} } = {},
): Promise<RestoreStep[]> {
  const manifest = await readManifest(dir);
  const clean = path.split("/").filter(Boolean).join("/");
  const targets: Array<{ path: string; value: unknown }> = [];
  if (!clean) {
    for (const key of Object.keys(manifest.nodes).sort()) {
      const entry = manifest.nodes[key];
      if (entry.children) {
        for (const child of entry.children) {
          targets.push({
            path: `${key}/${child}`,
            value: await readPath(dir, manifest, `${key}/${child}`),
          });
        }
      } else {
        targets.push({ path: key, value: await readNode(dir, manifest, key) });
      }
    }
  } else {
    const value = await readPath(dir, manifest, clean);
    if (value === undefined) {
      throw new Error(`the backup has nothing at /${clean}`);
    }
    targets.push({ path: clean, value });
  }
  const steps: RestoreStep[] = [];
  for (const t of targets) {
    const live = await shallowKeys(client, t.path).catch((): string[] => []);
    const saved = keysOf(t.value);
    const step: RestoreStep = {
      path: t.path,
      bytes: JSON.stringify(t.value).length,
      extraLive: live.filter((k) => !saved.includes(k)),
      missingLive: saved.filter((k) => !live.includes(k)),
    };
    steps.push(step);
    log(
      `${write ? "PUT " : "plan"} /${t.path} (${step.bytes} bytes; ` +
        `${step.missingLive.length} keys come back, ${step.extraLive.length} live keys not in the backup go)`,
    );
    if (write) await put(client, t.path, t.value);
  }
  return steps;
}
