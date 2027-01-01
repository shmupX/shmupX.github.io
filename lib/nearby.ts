// Nearby: send a link or a note to your other devices with a pairing code.
//
// The /nearby/ page (static/nearby/) posts here. There are no accounts: the
// room code is the only secret, so it is generated with crypto and is at
// least 10 characters from a 32-letter alphabet. Items live in Deno KV for
// 24 hours. A hosted deployment runs in several isolates, so the store is
// KV when the runtime has it and a Map otherwise (tests, a checkout).

export const ROOM_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const ROOM_LEN = 12;
export const ROOM_MIN = 10;
export const ROOM_MAX = 16;
export const ITEM_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_FIELD = 4000;
export const MAX_PAYLOAD = 8000;
export const MAX_ITEMS = 40;
export const SENDS_PER_HOUR = 60;
export const HOUR_MS = 60 * 60 * 1000;

const KV_PREFIX = "nearby";

export interface NearbyItem {
  id: string;
  title: string;
  text: string;
  url: string;
  at: number;
}

export interface NearbyStore {
  list(room: string, now?: number): Promise<NearbyItem[]>;
  put(room: string, item: NearbyItem): Promise<void>;
  bumpRate(room: string, hour: number): Promise<number>;
}

export function generateRoomCode(): string {
  const bytes = new Uint8Array(ROOM_LEN);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += ROOM_ALPHABET[b % ROOM_ALPHABET.length];
  return out;
}

/** Uppercase and strip spaces/dashes; null when it cannot be a room code. */
export function normalizeRoom(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.toUpperCase().replace(/[\s-]+/g, "");
  if (code.length < ROOM_MIN || code.length > ROOM_MAX) return null;
  for (const ch of code) {
    if (!ROOM_ALPHABET.includes(ch)) return null;
  }
  return code;
}

function clip(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replaceAll("\0", "").trim().slice(0, max);
}

export function parseItem(body: Record<string, unknown>): NearbyItem | string {
  const rawTitle = typeof body.title === "string" ? body.title : "";
  const rawText = typeof body.text === "string" ? body.text : "";
  const rawUrl = typeof body.url === "string" ? body.url : "";
  if (
    rawTitle.length > MAX_FIELD || rawText.length > MAX_FIELD ||
    rawUrl.length > MAX_FIELD ||
    rawTitle.length + rawText.length + rawUrl.length > MAX_PAYLOAD
  ) {
    return "that is too long to send";
  }
  const title = clip(rawTitle, MAX_FIELD);
  const text = clip(rawText, MAX_FIELD);
  const url = clip(rawUrl, MAX_FIELD);
  if (!title && !text && !url) return "nothing to send";
  return {
    id: crypto.randomUUID(),
    title,
    text,
    url,
    at: Date.now(),
  };
}

function alive(item: NearbyItem, now: number): boolean {
  return now - item.at < ITEM_TTL_MS;
}

export class MemoryNearbyStore implements NearbyStore {
  #items = new Map<string, NearbyItem[]>();
  #rates = new Map<string, { n: number; until: number }>();

  list(room: string, now = Date.now()): Promise<NearbyItem[]> {
    const kept = (this.#items.get(room) ?? []).filter((item) =>
      alive(item, now)
    );
    this.#items.set(room, kept);
    return Promise.resolve(
      [...kept].sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS),
    );
  }

  put(room: string, item: NearbyItem): Promise<void> {
    const kept = (this.#items.get(room) ?? []).filter((row) =>
      alive(row, item.at)
    );
    kept.push(item);
    kept.sort((a, b) => b.at - a.at);
    this.#items.set(room, kept.slice(0, MAX_ITEMS));
    return Promise.resolve();
  }

  bumpRate(room: string, hour: number): Promise<number> {
    const key = `${room}:${hour}`;
    const now = Date.now();
    const entry = this.#rates.get(key);
    if (!entry || entry.until <= now) {
      this.#rates.set(key, { n: 1, until: now + HOUR_MS });
      return Promise.resolve(1);
    }
    entry.n++;
    return Promise.resolve(entry.n);
  }
}

/** The slice of Deno.Kv this uses; types sit behind Deno's KV lib. */
export interface NearbyKv {
  get<T>(
    key: (string | number)[],
  ): Promise<{ value: T | null; versionstamp: string | null }>;
  set(
    key: (string | number)[],
    value: unknown,
    options?: { expireIn?: number },
  ): Promise<unknown>;
  list<T>(
    selector: { prefix: (string | number)[] },
  ): AsyncIterable<{ key: (string | number)[]; value: T }>;
  atomic(): {
    check(
      entry: { key: (string | number)[]; versionstamp: string | null },
    ): NearbyKvAtomic;
  };
}

interface NearbyKvAtomic {
  set(
    key: (string | number)[],
    value: unknown,
    options?: { expireIn?: number },
  ): NearbyKvAtomic;
  commit(): Promise<{ ok: boolean }>;
}

export class KvNearbyStore implements NearbyStore {
  constructor(private readonly kv: NearbyKv) {}

  async list(room: string, now = Date.now()): Promise<NearbyItem[]> {
    const items: NearbyItem[] = [];
    for await (
      const entry of this.kv.list<NearbyItem>({
        prefix: [KV_PREFIX, room, "item"],
      })
    ) {
      if (entry.value && alive(entry.value, now)) items.push(entry.value);
    }
    items.sort((a, b) => b.at - a.at);
    return items.slice(0, MAX_ITEMS);
  }

  async put(room: string, item: NearbyItem): Promise<void> {
    await this.kv.set([KV_PREFIX, room, "item", item.id], item, {
      expireIn: ITEM_TTL_MS,
    });
  }

  async bumpRate(room: string, hour: number): Promise<number> {
    const key = [KV_PREFIX, room, "rate", hour];
    for (let attempt = 0; attempt < 4; attempt++) {
      const entry = await this.kv.get<number>(key);
      const n = (entry.value ?? 0) + 1;
      const res = await this.kv.atomic()
        .check({ key, versionstamp: entry.versionstamp })
        .set(key, n, { expireIn: HOUR_MS })
        .commit();
      if (res.ok) return n;
    }
    const entry = await this.kv.get<number>(key);
    const n = (entry.value ?? 0) + 1;
    await this.kv.set(key, n, { expireIn: HOUR_MS });
    return n;
  }
}

let opening: Promise<NearbyStore> | undefined;

/** KV when this runtime will open it, memory otherwise. */
export function openNearbyStore(): Promise<NearbyStore> {
  return opening ??= (async () => {
    const open = (Deno as { openKv?: () => Promise<NearbyKv> }).openKv;
    if (typeof open !== "function") return new MemoryNearbyStore();
    try {
      return new KvNearbyStore(await open.call(Deno));
    } catch {
      return new MemoryNearbyStore();
    }
  })();
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

function isCrossSite(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";
  return false;
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const value = await req.json();
    return value && typeof value === "object"
      ? value as Record<string, unknown>
      : {};
  }
  if (
    type.includes("application/x-www-form-urlencoded") ||
    type.includes("multipart/form-data")
  ) {
    const form = await req.formData();
    const out: Record<string, unknown> = {};
    for (const [k, v] of form) if (typeof v === "string") out[k] = v;
    return out;
  }
  return {};
}

function roomFrom(req: Request, body: Record<string, unknown>): string | null {
  const url = new URL(req.url);
  return normalizeRoom(body.room ?? url.searchParams.get("room"));
}

async function listPayload(store: NearbyStore, room: string) {
  const items = await store.list(room);
  return { ok: true, room, items };
}

function sseStream(
  store: NearbyStore,
  room: string,
  signal: AbortSignal,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let last = "";
  return new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        );
      };
      const started = Date.now();
      try {
        while (!signal.aborted && Date.now() - started < 20_000) {
          const payload = await listPayload(store, room);
          const stamp = JSON.stringify(payload.items.map((i) => i.id));
          if (stamp !== last) {
            last = stamp;
            send("inbox", payload);
          } else {
            controller.enqueue(encoder.encode(": ping\n\n"));
          }
          await new Promise((r) => setTimeout(r, 1500));
        }
      } catch {
        // The client hung up or the store failed; close the stream.
      }
      try {
        controller.close();
      } catch { /* already closed */ }
    },
  });
}

/** GET/POST /api/nearby — join, send, list, or a short SSE inbox stream. */
export async function nearbyResponse(
  req: Request,
  store: NearbyStore,
): Promise<Response> {
  if (isCrossSite(req) && req.method !== "GET") {
    return json({ ok: false, error: "cross-site request" }, 403);
  }

  const url = new URL(req.url);

  if (req.method === "GET") {
    const room = normalizeRoom(url.searchParams.get("room"));
    if (!room) return json({ ok: false, error: "need a room code" }, 400);
    if (url.searchParams.get("stream") === "1") {
      return new Response(sseStream(store, room, req.signal), {
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-store",
          connection: "keep-alive",
        },
      });
    }
    return json(await listPayload(store, room));
  }

  if (req.method !== "POST") {
    return json({ ok: false, error: "GET or POST" }, 405);
  }

  let body: Record<string, unknown>;
  try {
    body = await readBody(req);
  } catch {
    return json({ ok: false, error: "expected JSON" }, 400);
  }

  const op = typeof body.op === "string" ? body.op : "send";

  if (op === "join") {
    const room = body.room == null || body.room === ""
      ? generateRoomCode()
      : normalizeRoom(body.room);
    if (!room) return json({ ok: false, error: "bad room code" }, 400);
    return json(await listPayload(store, room));
  }

  const room = roomFrom(req, body);
  if (!room) return json({ ok: false, error: "bad room code" }, 400);

  if (op === "list") return json(await listPayload(store, room));

  if (op !== "send") return json({ ok: false, error: "unknown op" }, 400);

  const item = parseItem(body);
  if (typeof item === "string") return json({ ok: false, error: item }, 400);

  const hour = Math.floor(Date.now() / HOUR_MS);
  const n = await store.bumpRate(room, hour);
  if (n > SENDS_PER_HOUR) {
    return json({ ok: false, error: "this room is sending too fast" }, 429);
  }

  await store.put(room, item);
  return json({ ok: true, room, item }, 201);
}

/** Prefill fields from a Web Share Target GET or POST. */
export function shareFields(
  source: URLSearchParams | FormData,
): { title: string; text: string; url: string } {
  const get = (key: string) => {
    const v = source.get(key);
    return typeof v === "string" ? v : "";
  };
  return {
    title: clip(get("title"), MAX_FIELD),
    text: clip(get("text"), MAX_FIELD),
    url: clip(get("url"), MAX_FIELD),
  };
}

export function nearbyPrefillLocation(
  fields: { title: string; text: string; url: string },
): string {
  const q = new URLSearchParams();
  if (fields.title) q.set("title", fields.title);
  if (fields.text) q.set("text", fields.text);
  if (fields.url) q.set("url", fields.url);
  const s = q.toString();
  return s ? `/nearby/?${s}` : "/nearby/";
}
