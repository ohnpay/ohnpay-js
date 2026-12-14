import { hmacHex, importHmacKey, type HmacKey } from "./crypto.ts";
import {
  OhnPayAPIError,
  OhnPayAuthenticationError,
  OhnPayConflictError,
  OhnPayConnectionError,
  OhnPayPermissionError,
  OhnPayRateLimitError,
  OhnPayRefundLimitError,
  type ApiErrorFields,
} from "./errors.ts";
import { VERSION } from "./version.ts";

/**
 * How requests prove who sends them: the store's API key with HMAC, or an App's
 * access token as `Authorization: Bearer`. Never both: the API refuses a
 * request that carries both with `401 INVALID_TOKEN`.
 */
export type Credentials =
  | { kind: "apiKey"; apiKey: string; secretKey: string }
  | { kind: "accessToken"; accessToken: string };

/** What the HTTP client needs; `OhnPay` fills in the defaults. */
export interface HttpClientConfig {
  credentials: Credentials;
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;
  fetch: typeof fetch;
}

/** Credentials ready for repeated requests: the secret key is imported once. */
type Signer =
  | { kind: "apiKey"; apiKey: string; key: HmacKey }
  | { kind: "accessToken"; accessToken: string };

/** One call to the Merchant API. */
export interface ApiRequest {
  method: "GET" | "POST";
  /** Path below the base URL, e.g. `/orders/txn_…`. */
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  /** Extra headers, such as `Idempotency-Key`. Not covered by `X-Signature` (Spec v2 signs method, path and body). */
  headers?: Record<string, string>;
  /**
   * Whether a failure with no answer, a 5xx or a 429 may be sent again. Only
   * requests the API dedupes are: `GET`, `POST /orders` (through `orderId` + same
   * body) and `POST /orders/{id}/refunds` (through `Idempotency-Key` + same body).
   */
  retryable: boolean;
}

/** The parts of a request that `X-Signature` covers. */
export interface SignedParts {
  timestamp: number;
  method: string;
  /** Path with query string exactly as sent, e.g. `/v1/orders?orderId=A001`. */
  path: string;
  rawBody: string;
}

/** Longest `Retry-After` the SDK waits for itself; a longer one is the caller's decision. */
const MAX_RETRY_AFTER_SECONDS = 60;

const BASE_RETRY_DELAY_MS = 500;

/**
 * `X-Signature` of Spec v2: HMAC-SHA256 hex of `{timestamp}.{METHOD}.{path}.{rawBody}`
 * with the secret key. Exported for tests and for callers who sign by hand.
 */
export function signRequest(key: HmacKey, parts: SignedParts): Promise<string> {
  const method = parts.method.toUpperCase();

  return hmacHex(key, `${parts.timestamp}.${method}.${parts.path}.${parts.rawBody}`);
}

/** Signs, sends and retries Merchant API requests, and turns the envelope into data or an error. */
export class HttpClient {
  readonly #config: HttpClientConfig;
  readonly #signer: Signer;

  constructor(config: HttpClientConfig) {
    this.#config = config;
    this.#signer = signerFor(config.credentials);
  }

  /** Send a request and return `data` of a successful envelope. */
  async request<T>(request: ApiRequest): Promise<T> {
    // Serialize once: the signed bytes and the sent bytes must be the same string.
    const rawBody = request.body === undefined ? "" : JSON.stringify(request.body);
    const url = this.#url(request);

    for (let attempt = 0; ; attempt += 1) {
      const outcome = await this.#send(request.method, url, rawBody, request.headers ?? {});
      const retriesLeft = request.retryable && attempt < this.#config.maxRetries;

      if (outcome.kind === "data") return outcome.data as T;

      const delayMs = retriesLeft ? retryDelayMs(outcome, attempt) : null;
      if (delayMs === null) throw outcome.error;

      await sleep(delayMs);
    }
  }

  #url(request: ApiRequest): URL {
    const base = this.#config.baseUrl.replace(/\/+$/, "");
    const url = new URL(base + request.path);

    if (request.query) {
      url.search = new URLSearchParams(request.query).toString();
    }

    return url;
  }

  async #send(
    method: string,
    url: URL,
    rawBody: string,
    extraHeaders: Record<string, string>,
  ): Promise<Outcome> {
    const headers: Record<string, string> = {
      ...extraHeaders,
      Accept: "application/json",
      "User-Agent": `ohnpay-node/${VERSION}`,
      ...(await this.#authHeaders(method, url, rawBody)),
    };
    if (rawBody !== "") {
      headers["Content-Type"] = "application/json";
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#config.timeoutMs);

    try {
      const response = await this.#config.fetch(url, {
        method,
        headers,
        body: rawBody === "" ? null : rawBody,
        signal: controller.signal,
        // Never follow a redirect with signed headers; a 3xx becomes an error. ("error" is not supported on Workers.)
        redirect: "manual",
      });
      const text = await response.text();

      return parseResponse(response, text, this.#signer.kind);
    } catch (cause) {
      const timedOut = controller.signal.aborted;
      const message = timedOut
        ? `Ohnpay did not answer ${method} ${url.pathname} within ${this.#config.timeoutMs} ms`
        : `Could not reach Ohnpay for ${method} ${url.pathname}`;

      return {
        kind: "error",
        error: new OhnPayConnectionError(message, { cause }),
        retryAfterSeconds: null,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /** The headers that prove who sends this attempt: one kind only, never both. */
  async #authHeaders(method: string, url: URL, rawBody: string): Promise<Record<string, string>> {
    const signer = this.#signer;
    if (signer.kind === "accessToken") {
      return { Authorization: `Bearer ${signer.accessToken}` };
    }

    // A new timestamp per attempt: a retry signs again instead of replaying an old signature.
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = await signRequest(signer.key, {
      timestamp,
      method,
      path: url.pathname + url.search,
      rawBody,
    });

    return {
      "X-Api-Key": signer.apiKey,
      "X-Timestamp": String(timestamp),
      "X-Signature": signature,
    };
  }
}

function signerFor(credentials: Credentials): Signer {
  if (credentials.kind === "accessToken") return credentials;

  return {
    kind: "apiKey",
    apiKey: credentials.apiKey,
    key: importHmacKey(credentials.secretKey),
  };
}

type Outcome =
  | { kind: "data"; data: unknown }
  | {
      kind: "error";
      error: OhnPayAPIError | OhnPayConnectionError;
      retryAfterSeconds: number | null;
    };

function parseResponse(response: Response, text: string, credentials: Credentials["kind"]): Outcome {
  const envelope = parseJson(text);
  const retryAfterSeconds = parseRetryAfter(response.headers.get("retry-after"));

  if (response.ok && isSuccessEnvelope(envelope)) {
    return {
      kind: "data",
      data: envelope.data,
    };
  }

  return {
    kind: "error",
    error: apiError(response.status, envelope, retryAfterSeconds, credentials),
    retryAfterSeconds,
  };
}

/** Build the error class that fits the status; an answer without our envelope (a proxy page) still gets one. */
function apiError(
  status: number,
  envelope: unknown,
  retryAfterSeconds: number | null,
  credentials: Credentials["kind"],
): OhnPayAPIError {
  const error = isErrorEnvelope(envelope) ? envelope.error : null;
  const fields: ApiErrorFields = {
    status,
    code: typeof error?.code === "string" ? error.code : fallbackCode(status, credentials),
    message: typeof error?.message === "string" ? error.message : `Ohnpay answered HTTP ${status}`,
    requestId: typeof error?.requestId === "string" ? error.requestId : null,
    details: error?.details ?? null,
  };

  if (status === 401) return new OhnPayAuthenticationError(fields);
  if (status === 403) return new OhnPayPermissionError(fields);
  if (status === 409) return new OhnPayConflictError(fields);
  if (status === 429 && fields.code === "REFUND_LIMIT_EXCEEDED") {
    return new OhnPayRefundLimitError({ ...fields, retryAfterSeconds });
  }
  if (status === 429) return new OhnPayRateLimitError({ ...fields, retryAfterSeconds });

  return new OhnPayAPIError(fields);
}

function fallbackCode(status: number, credentials: Credentials["kind"]): string {
  if (status === 401) return credentials === "accessToken" ? "INVALID_TOKEN" : "INVALID_SIGNATURE";
  if (status === 404) return "NOT_FOUND";
  if (status === 429) return "RATE_LIMITED";

  return "INTERNAL_ERROR";
}

/** How long to wait before the next attempt, or `null` when this failure is not worth retrying. */
function retryDelayMs(outcome: Extract<Outcome, { kind: "error" }>, attempt: number): number | null {
  if (!isTransient(outcome.error)) return null;

  if (outcome.retryAfterSeconds !== null) {
    if (outcome.retryAfterSeconds > MAX_RETRY_AFTER_SECONDS) return null;

    return outcome.retryAfterSeconds * 1000;
  }

  // Exponential backoff with jitter, so many clients failing together do not retry together.
  const backoff = BASE_RETRY_DELAY_MS * 2 ** attempt;

  return backoff / 2 + Math.random() * (backoff / 2);
}

/**
 * Network failures, 5xx and 429 may succeed later; any other answer will not.
 * A refund over the daily limit is not a rate limit to wait out: refunding
 * once the day turns is the caller's decision, never the SDK's.
 */
function isTransient(error: OhnPayAPIError | OhnPayConnectionError): boolean {
  if (error instanceof OhnPayConnectionError) return true;
  if (error instanceof OhnPayRefundLimitError) return false;

  return error.status >= 500 || error.status === 429;
}

function parseRetryAfter(header: string | null): number | null {
  if (header === null || !/^\d+$/.test(header.trim())) return null;

  return Number(header.trim());
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isSuccessEnvelope(value: unknown): value is { success: true; data: unknown } {
  return isObject(value) && value.success === true && "data" in value;
}

function isErrorEnvelope(value: unknown): value is { success: false; error: Record<string, unknown> } {
  return isObject(value) && value.success === false && isObject(value.error);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
