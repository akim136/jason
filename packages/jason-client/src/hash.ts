// HMAC-SHA-256 customer identifier hashing via Web Crypto, truncated to 16 hex chars.

// Deterministic for a given (rawId, salt). Different salts diverge. Truncation to 16 hex
// chars (64 bits) is acceptable; collision space is ~1.8e19.
// The salt string is used directly as the HMAC key material (UTF-8 encoded), so the same
// salt value always yields the same key. Works in Cloudflare Workers and Node 22+.

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

export async function hashCustomerId(
  rawId: string,
  salt: string,
): Promise<string> {
  if (salt.length === 0) {
    throw new Error("hashCustomerId requires a non-empty salt");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(salt),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(rawId));
  return toHex(signature).slice(0, 16);
}
