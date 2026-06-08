// GCP access token fetching from a service account key JSON.
// Signs a JWT assertion with the service account private key and exchanges it for an OAuth
// access token. Tokens are cached ~50 minutes (they expire at 60). Works in Cloudflare
// Workers and Node 22+ via Web Crypto.
// For a stronger setup, replace the long-lived key with Workload Identity Federation.

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri: string;
}

interface CachedToken {
  token: string;
  expiresAtMs: number;
}

// The bigquery scope (not the narrower bigquery.insertdata) is required because the sync
// worker submits load jobs via jobs.insert; insertdata only covers streaming inserts. IAM
// roles still restrict what the service account can actually do.
const SCOPE = "https://www.googleapis.com/auth/bigquery";
const tokenCache = new Map<string, CachedToken>();
const encoder = new TextEncoder();

function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const b of arr) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64urlString(text: string): string {
  return base64url(encoder.encode(text));
}

// Converts a PEM PKCS#8 private key into an ArrayBuffer of DER bytes for importKey.
function pemToDer(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function signJwt(key: ServiceAccountKey): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    iss: key.client_email,
    scope: SCOPE,
    aud: key.token_uri,
    iat: nowSec,
    exp: nowSec + 3600,
  };
  const signingInput = `${base64urlString(JSON.stringify(header))}.${base64urlString(JSON.stringify(claims))}`;

  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(key.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    encoder.encode(signingInput),
  );
  return `${signingInput}.${base64url(signature)}`;
}

export async function getAccessToken(
  serviceAccountKey: string,
): Promise<string> {
  const key = JSON.parse(serviceAccountKey) as ServiceAccountKey;
  if (!key.client_email || !key.private_key || !key.token_uri) {
    throw new Error("Service account key is missing required fields");
  }

  const cached = tokenCache.get(key.client_email);
  if (cached && cached.expiresAtMs > Date.now()) {
    return cached.token;
  }

  const assertion = await signJwt(key);
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });

  const res = await fetch(key.token_uri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Token exchange failed (${res.status}): ${detail}`);
  }
  const json = (await res.json()) as { access_token: string; expires_in: number };

  // Cache until 10 minutes before the real expiry to avoid using a stale token.
  tokenCache.set(key.client_email, {
    token: json.access_token,
    expiresAtMs: Date.now() + (json.expires_in - 600) * 1000,
  });
  return json.access_token;
}
