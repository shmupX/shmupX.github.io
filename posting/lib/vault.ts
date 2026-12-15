// AES-256-GCM sealing for tokens at rest, with Web Crypto only (Workers and
// Deno both have it). The key is 32 random bytes, base64, from the
// TOKEN_ENC_KEY secret; `deno task posting:keys` makes one.

export function b64encode(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function b64decode(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/").trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomToken(bytes = 32): string {
  return b64encode(crypto.getRandomValues(new Uint8Array(bytes)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export class Vault {
  private constructor(private key: CryptoKey) {}

  static async fromBase64(secret: string): Promise<Vault> {
    let raw: Uint8Array<ArrayBuffer>;
    try {
      raw = b64decode(secret);
    } catch {
      throw new Error("TOKEN_ENC_KEY is not base64");
    }
    if (raw.length !== 32) {
      throw new Error("TOKEN_ENC_KEY must be 32 bytes (base64 of 32 bytes)");
    }
    const key = await crypto.subtle.importKey(
      "raw",
      raw,
      "AES-GCM",
      false,
      ["encrypt", "decrypt"],
    );
    return new Vault(key);
  }

  /** `aad` binds a sealed value to its record name, so values can't be swapped. */
  async seal(plain: string, aad: string): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) },
      this.key,
      new TextEncoder().encode(plain),
    );
    return `v1.${b64encode(iv)}.${b64encode(new Uint8Array(ct))}`;
  }

  async open(sealed: string, aad: string): Promise<string> {
    const [v, iv, ct] = sealed.split(".");
    if (v !== "v1" || !iv || !ct) throw new Error("not a sealed value");
    const pt = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: b64decode(iv),
        additionalData: new TextEncoder().encode(aad),
      },
      this.key,
      b64decode(ct),
    );
    return new TextDecoder().decode(pt);
  }
}

/** Constant-time comparison of two secrets (both hashed first). */
export async function secretsEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0 && a.length > 0 && b.length > 0;
}
