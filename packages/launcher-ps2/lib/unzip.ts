// Read a .zip into memory: enough for the archives `build:ps2 --zip` writes
// (stored or deflated entries, no zip64, no encryption), which is how a
// game reaches the launcher's games/ folder.

export interface UnzippedEntry {
  path: string;
  data: Uint8Array;
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function unzip(zip: Uint8Array): Promise<UnzippedEntry[]> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // The end-of-central-directory record: last 22 bytes, plus any comment.
  let end = -1;
  for (
    let at = zip.length - 22;
    at >= Math.max(0, zip.length - 22 - 65535);
    at--
  ) {
    if (view.getUint32(at, true) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new Error("not a zip file");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const out: UnzippedEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) {
      throw new Error("zip: bad central directory");
    }
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const path = decoder.decode(zip.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    if (path.endsWith("/")) continue;
    const localName = view.getUint16(local + 26, true);
    const localExtra = view.getUint16(local + 28, true);
    const start = local + 30 + localName + localExtra;
    const body = zip.subarray(start, start + compressed);
    if (method === 0) out.push({ path, data: body.slice() });
    else if (method === 8) out.push({ path, data: await inflateRaw(body) });
    else throw new Error(`zip: ${path} uses compression method ${method}`);
  }
  return out;
}
