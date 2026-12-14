// A Google OAuth2 access token for the Realtime Database REST API, minted from
// a service account key (Firebase console → Project settings → Service
// accounts → Generate new private key). A request carrying it is an admin
// request: it is not checked against database.rules.json at all, which is
// what a restore needs and why the key lives only in a repository secret
// (FIREBASE_SERVICE_ACCOUNT) or a file outside the checkout, never in git.
//
// WebCrypto only (RS256 over the key's PKCS#8 PEM), so it needs no Google SDK.

export const RTDB_SCOPES = [
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/firebase.database",
];

export interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
  project_id?: string;
}

function b64url(bytes: Uint8Array | string): string {
  const raw = typeof bytes === "string"
    ? new TextEncoder().encode(bytes)
    : bytes;
  let s = "";
  for (const b of raw) s += String.fromCharCode(b);
  return btoa(s).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(
    /\s+/g,
    "",
  );
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function parseServiceAccount(json: string): ServiceAccount {
  const sa = JSON.parse(json);
  if (
    !sa || typeof sa.client_email !== "string" ||
    typeof sa.private_key !== "string"
  ) {
    throw new Error(
      "not a service account key: client_email and private_key are required",
    );
  }
  return sa;
}

/** The signed JWT assertion exchanged for a token (exported for tests). */
export async function signAssertion(
  sa: ServiceAccount,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    iss: sa.client_email,
    scope: RTDB_SCOPES.join(" "),
    aud: sa.token_uri ?? "https://oauth2.googleapis.com/token",
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  };
  const input = `${b64url(JSON.stringify(header))}.${
    b64url(JSON.stringify(claims))
  }`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(input),
  );
  return `${input}.${b64url(new Uint8Array(sig))}`;
}

export async function accessToken(
  sa: ServiceAccount,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchImpl(
    sa.token_uri ?? "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: await signAssertion(sa),
      }),
    },
  );
  const body = await res.json().catch(() => ({}));
  if (!res.ok || typeof body.access_token !== "string") {
    throw new Error(
      `token exchange failed: HTTP ${res.status} ${body.error ?? ""}`.trim(),
    );
  }
  return body.access_token;
}

/**
 * The service account from FIREBASE_SERVICE_ACCOUNT (the key's JSON) or
 * FIREBASE_SERVICE_ACCOUNT_FILE (a path to it), or null when neither is set.
 */
export async function serviceAccountFromEnv(): Promise<ServiceAccount | null> {
  const inline = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
  if (inline && inline.trim()) return parseServiceAccount(inline);
  const file = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_FILE");
  if (file && file.trim()) {
    return parseServiceAccount(await Deno.readTextFile(file));
  }
  return null;
}
