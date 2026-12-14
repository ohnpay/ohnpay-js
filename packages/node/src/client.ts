import { OhnPayInvalidRequestError } from "./errors.ts";
import { HttpClient, type Credentials } from "./http.ts";
import { Orders } from "./orders.ts";
import { PayOptions } from "./pay-options.ts";
import { assertServerRuntime, isModeName, type ModeName } from "./runtime.ts";
import { Webhooks } from "./webhooks.ts";

/** Options of `new OhnPay()` that do not depend on who calls. */
export interface ClientOptionsBase {
  /** Overrides the base URL, e.g. for Staging or a local merchant-api. Include `/v1`. */
  baseUrl?: string;
  /** Per attempt, in milliseconds. Default 10000. */
  timeoutMs?: number;
  /** Extra attempts after a network error, 5xx or 429, for `GET`, `orders.create` and `orders.refunds.create` only. Default 2. */
  maxRetries?: number;
  /** A `fetch` to use instead of the global one, e.g. for tests or a proxy. */
  fetch?: typeof fetch;
}

/** A store calling for itself, with its API key and secret key. */
export interface ApiKeyOptions extends ClientOptionsBase {
  /** `live_…` for Live, `test_…` for Sandbox. The prefix picks the base URL. */
  apiKey: string;
  /** Secret key issued with the API key. Server side only. */
  secretKey: string;
  accessToken?: never;
  mode?: never;
}

/**
 * A developer App calling for one store it is connected to, with that App
 * connection's access token from `OhnPayOAuth`. It works for 15 minutes; make
 * a new client with the next token after `oauth.refresh`.
 */
export interface AccessTokenOptions extends ClientOptionsBase {
  /** Sent as `Authorization: Bearer`. Server side only. */
  accessToken: string;
  /** Mode of the App connection: picks the base URL, since a token does not show it. */
  mode: ModeName;
  apiKey?: never;
  secretKey?: never;
}

/** Options of `new OhnPay()`: an API key and secret key, or an App's access token, never both. */
export type OhnPayOptions = ApiKeyOptions | AccessTokenOptions;

/** Base URL of each mode, chosen from the API key prefix or the `mode` of an access token. */
export const BASE_URLS = {
  live: "https://api.ohnpay.com/v1",
  test: "https://sandbox-api.ohnpay.com/v1",
} as const;

const DEFAULT_TIMEOUT_MS = 10_000;

const DEFAULT_MAX_RETRIES = 2;

/** A Bearer token is a b64token (RFC 6750): visible ASCII, no spaces that could split the header. */
const ACCESS_TOKEN_PATTERN = /^[\x21-\x7e]+$/;

/**
 * Client of the Ohnpay Merchant API. With an API key it signs every request
 * with the secret key; with an App's access token it sends that token instead.
 * Either way it runs on your server only and refuses to start in a browser.
 *
 * ```ts
 * const ohnpay = new OhnPay({ apiKey, secretKey });
 * const order = await ohnpay.orders.create({ orderId: "A001", amount: "500.00" });
 *
 * // A developer App, for one connected store:
 * const forStore = new OhnPay({ accessToken, mode: "live" });
 * ```
 */
export class OhnPay {
  readonly orders: Orders;
  readonly payOptions: PayOptions;
  readonly webhooks: Webhooks;

  constructor(options: OhnPayOptions) {
    assertServerRuntime();

    const credentials = credentialsOf(options);
    const http = new HttpClient({
      credentials,
      baseUrl: options.baseUrl ?? defaultBaseUrl(options, credentials),
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maxRetries: options.maxRetries ?? DEFAULT_MAX_RETRIES,
      fetch: options.fetch ?? globalThis.fetch.bind(globalThis),
    });

    this.orders = new Orders(http);
    this.payOptions = new PayOptions(http);
    this.webhooks = new Webhooks();
  }
}

/** One kind of credential, checked: the API answers a request with both kinds `401 INVALID_TOKEN`. */
function credentialsOf(options: OhnPayOptions): Credentials {
  const hasKey = options.apiKey !== undefined || options.secretKey !== undefined;

  if (options.accessToken !== undefined && hasKey) {
    throw new OhnPayInvalidRequestError(
      "Pass apiKey and secretKey, or accessToken, not both: the API refuses a request with both",
    );
  }
  if (options.accessToken !== undefined) {
    assertAccessToken(options.accessToken);

    return {
      kind: "accessToken",
      accessToken: options.accessToken,
    };
  }

  if (!options.apiKey) {
    throw new OhnPayInvalidRequestError("apiKey is required, or accessToken for an App");
  }
  if (!options.secretKey) {
    throw new OhnPayInvalidRequestError("secretKey is required");
  }

  return {
    kind: "apiKey",
    apiKey: options.apiKey,
    secretKey: options.secretKey,
  };
}

function assertAccessToken(value: unknown): void {
  if (typeof value === "string" && ACCESS_TOKEN_PATTERN.test(value)) return;

  throw new OhnPayInvalidRequestError("accessToken must be a non-empty token without spaces");
}

function defaultBaseUrl(options: OhnPayOptions, credentials: Credentials): string {
  if (credentials.kind === "apiKey") return baseUrlForKey(credentials.apiKey);
  if (isModeName(options.mode)) return BASE_URLS[options.mode];

  throw new OhnPayInvalidRequestError(
    "mode must be live or test with an accessToken; pass baseUrl to use another server",
  );
}

function baseUrlForKey(apiKey: string): string {
  if (apiKey.startsWith("live_")) return BASE_URLS.live;
  if (apiKey.startsWith("test_")) return BASE_URLS.test;

  throw new OhnPayInvalidRequestError(
    "apiKey must start with live_ or test_; pass baseUrl to use another server",
  );
}
