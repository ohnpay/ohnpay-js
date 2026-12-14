import { constantTimeEqual, hmacHex, importHmacKey } from "./crypto.ts";
import { OhnPaySignatureError } from "./errors.ts";
import type { AppWebhookEvent, Mode, WebhookEvent } from "./types.ts";

/** Body of a webhook exactly as received: text or bytes, never parsed JSON. */
export type RawBody = string | Uint8Array | ArrayBuffer;

/** Options of `verifyWebhook`. */
export interface VerifyWebhookOptions {
  /**
   * Refuse an Event of the other mode. Each mode has its own webhook secret, so a
   * wrong mode usually fails the signature already; this also catches a shared
   * endpoint verified with the right secret but handled as the wrong mode.
   */
  expectedMode?: Mode;
  /** Largest allowed gap between `t` and now, in seconds. Default 300 (Spec v2). */
  toleranceSeconds?: number;
  /** Current time, for tests. */
  now?: Date;
}

const DEFAULT_TOLERANCE_SECONDS = 300;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Check `X-Ohnpay-Signature: t=…,v1=…` against the raw body and return the Event.
 *
 * `v1` is HMAC-SHA256 hex of `{t}.{rawBody}` with the webhook secret of the mode
 * (not the API secret key). Throws `OhnPaySignatureError` on a missing or malformed
 * header, a wrong signature, a `t` too far from now, or an unexpected mode.
 *
 * Passing the check proves the Event came from Ohnpay. You still dedupe on
 * `eventId`, and confirm with `orders.retrieve` before you ship.
 */
export async function verifyWebhook(
  rawBody: RawBody,
  signatureHeader: string | null | undefined,
  webhookSecret: string,
  options: VerifyWebhookOptions = {},
): Promise<WebhookEvent> {
  if (!webhookSecret) {
    throw new OhnPaySignatureError("webhookSecret is empty");
  }

  const body = bodyBytes(rawBody);
  const header = parseSignatureHeader(signatureHeader);

  const nowSeconds = Math.floor((options.now ?? new Date()).getTime() / 1000);
  const tolerance = options.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  if (Math.abs(nowSeconds - header.timestamp) > tolerance) {
    throw new OhnPaySignatureError("Webhook timestamp is outside the tolerance");
  }

  const expected = await hmacHex(importHmacKey(webhookSecret), `${header.timestamp}.`, body);
  const matches = header.signatures.some((signature) => constantTimeEqual(signature, expected));
  if (!matches) {
    throw new OhnPaySignatureError("Webhook signature does not match");
  }

  const event = parseEvent(decoder.decode(body));
  if (options.expectedMode !== undefined && event.mode !== options.expectedMode) {
    throw new OhnPaySignatureError(
      `Webhook is for mode ${JSON.stringify(event.mode)}, expected ${JSON.stringify(options.expectedMode)}`,
    );
  }

  return event;
}

/**
 * `verifyWebhook` for a developer App's own webhook: the same check with the
 * App's webhook secret of the mode (from developer.ohnpay.com), typed for what
 * an App receives. Every Event to an App carries `merchantId` and
 * `appConnectionId`; one without them is refused, since it was not sent to an App.
 *
 * Narrow the result on `type`: `app_connection.revoked` has no Order.
 */
export async function verifyAppWebhook(
  rawBody: RawBody,
  signatureHeader: string | null | undefined,
  appWebhookSecret: string,
  options: VerifyWebhookOptions = {},
): Promise<AppWebhookEvent> {
  const event = await verifyWebhook(rawBody, signatureHeader, appWebhookSecret, options);

  const forApp = typeof event.merchantId === "string" && typeof event.appConnectionId === "string";
  if (!forApp) {
    throw new OhnPaySignatureError(
      "Webhook has no merchantId and appConnectionId, so it was not sent to an App: verify a store's webhook with verifyWebhook",
    );
  }

  return event as unknown as AppWebhookEvent;
}

/** `ohnpay.webhooks`: the same checks as `verifyWebhook` and `verifyAppWebhook`, for callers who already hold a client. */
export class Webhooks {
  /** See `verifyWebhook`. */
  verify(
    rawBody: RawBody,
    signatureHeader: string | null | undefined,
    webhookSecret: string,
    options?: VerifyWebhookOptions,
  ): Promise<WebhookEvent> {
    return verifyWebhook(rawBody, signatureHeader, webhookSecret, options);
  }

  /** See `verifyAppWebhook`. */
  verifyApp(
    rawBody: RawBody,
    signatureHeader: string | null | undefined,
    appWebhookSecret: string,
    options?: VerifyWebhookOptions,
  ): Promise<AppWebhookEvent> {
    return verifyAppWebhook(rawBody, signatureHeader, appWebhookSecret, options);
  }
}

interface SignatureHeader {
  timestamp: number;
  signatures: string[];
}

/** Parse `t=…,v1=…`. Unknown parts are skipped, so a future scheme can be added beside `v1`. */
function parseSignatureHeader(header: string | null | undefined): SignatureHeader {
  if (!header) {
    throw new OhnPaySignatureError("Missing X-Ohnpay-Signature header");
  }

  let timestamp: number | null = null;
  const signatures: string[] = [];

  for (const part of header.split(",")) {
    const [name, value = ""] = part.trim().split("=", 2);

    if (name === "t" && /^\d{1,12}$/.test(value)) {
      timestamp = Number(value);
    }
    if (name === "v1" && /^[0-9a-f]{64}$/.test(value)) {
      signatures.push(value);
    }
  }

  if (timestamp === null || signatures.length === 0) {
    throw new OhnPaySignatureError("Malformed X-Ohnpay-Signature header");
  }

  return {
    timestamp,
    signatures,
  };
}

/** The signature covers bytes; a parsed and re-serialized body would not match, so refuse objects early. */
function bodyBytes(rawBody: RawBody): Uint8Array {
  if (typeof rawBody === "string") return encoder.encode(rawBody);
  if (rawBody instanceof Uint8Array) return rawBody;
  if (rawBody instanceof ArrayBuffer) return new Uint8Array(rawBody);

  throw new OhnPaySignatureError(
    "rawBody must be the request body as received (string or bytes), not parsed JSON",
  );
}

function parseEvent(body: string): WebhookEvent {
  try {
    return JSON.parse(body) as WebhookEvent;
  } catch (cause) {
    throw new OhnPaySignatureError("Webhook body is not JSON", { cause });
  }
}
