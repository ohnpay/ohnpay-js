/**
 * HMAC-SHA256 on Web Crypto, so the same code runs on Node 18+, Bun, Deno and
 * Cloudflare Workers without `node:crypto`.
 */

const encoder = new TextEncoder();

/** A secret ready for repeated signing; importing the key once saves work per request. */
export type HmacKey = Promise<CryptoKey>;

/** Import a secret (API secret key or webhook secret) as an HMAC-SHA256 key. Ohnpay signs with the secret's UTF-8 bytes. */
export function importHmacKey(secret: string): HmacKey {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    {
      name: "HMAC",
      hash: "SHA-256",
    },
    false,
    ["sign"],
  );
}

/** HMAC-SHA256 of `parts` joined as bytes, as lowercase hex. */
export async function hmacHex(
  key: HmacKey,
  ...parts: Array<string | Uint8Array>
): Promise<string> {
  const message = concatBytes(parts.map(toBytes));
  const signature = await crypto.subtle.sign("HMAC", await key, message);

  return toHex(new Uint8Array(signature));
}

/** Compare two strings without an early exit, so timing does not reveal how much of a signature matched. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;

  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }

  return difference === 0;
}

function toBytes(part: string | Uint8Array): Uint8Array {
  return typeof part === "string" ? encoder.encode(part) : part;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const bytes = new Uint8Array(length);

  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }

  return bytes;
}

function toHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }

  return hex;
}
