import { OhnPayInvalidRequestError } from "./errors.ts";
import { HttpClient } from "./http.ts";
import { Orders } from "./orders.ts";
import { PayOptions } from "./pay-options.ts";
import { Webhooks } from "./webhooks.ts";

/** Options of `new OhnPay()`. */
export interface OhnPayOptions {
  /** `live_…` for Live, `test_…` for Sandbox. The prefix picks the base URL. */
  apiKey: string;
  /** Secret key issued with the API key. Server side only. */
  secretKey: string;
  /** Overrides the base URL, e.g. for Staging or a local merchant-api. Include `/v1`. */
  baseUrl?: string;
  /** Per attempt, in milliseconds. Default 10000. */
  timeoutMs?: number;
  /** Extra attempts after a network error, 5xx or 429, for `GET` and `orders.create` only. Default 2. */
  maxRetries?: number;
  /** A `fetch` to use instead of the global one, e.g. for tests or a proxy. */
  fetch?: typeof fetch;
}

/** Base URL of each mode, chosen from the API key prefix. */
export const BASE_URLS = {
  live: "https://api.ohnpay.com/v1",
  test: "https://sandbox-api.ohnpay.com/v1",
} as const;

const DEFAULT_TIMEOUT_MS = 10_000;

const DEFAULT_MAX_RETRIES = 2;

/**
 * Client of the Ohnpay Merchant API. It signs every request with the secret key,
 * so it runs on your server only and refuses to start in a browser.
 *
 * ```ts
 * const ohnpay = new OhnPay({ apiKey, secretKey });
 * const order = await ohnpay.orders.create({ orderId: "A001", amount: "500.00" });
 * ```
 */
export class OhnPay {
  readonly orders: Orders;
  readonly payOptions: PayOptions;
  readonly webhooks: Webhooks;

  constructor(options: OhnPayOptions) {
    assertServerRuntime();
    assertCredentials(options);

    const http = new HttpClient({
      apiKey: options.apiKey,
      secretKey: options.secretKey,
      baseUrl: options.baseUrl ?? baseUrlForKey(options.apiKey),
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maxRetries: options.maxRetries ?? DEFAULT_MAX_RETRIES,
      fetch: options.fetch ?? globalThis.fetch.bind(globalThis),
    });

    this.orders = new Orders(http);
    this.payOptions = new PayOptions(http);
    this.webhooks = new Webhooks();
  }
}

/**
 * A page with `window` and `document` is a browser. Workers, Deno and Node have
 * neither, so they pass. Shipping the secret key to a browser would let anyone
 * create and cancel Orders as the merchant.
 */
function assertServerRuntime(): void {
  const isBrowser =
    typeof (globalThis as { window?: unknown }).window !== "undefined" &&
    typeof (globalThis as { document?: unknown }).document !== "undefined";

  if (isBrowser) {
    throw new OhnPayInvalidRequestError(
      "The ohnpay package runs on your server only: it needs your secret key. Use @ohnpay/js in the browser.",
    );
  }
}

function assertCredentials(options: OhnPayOptions): void {
  if (!options.apiKey) {
    throw new OhnPayInvalidRequestError("apiKey is required");
  }
  if (!options.secretKey) {
    throw new OhnPayInvalidRequestError("secretKey is required");
  }
}

function baseUrlForKey(apiKey: string): string {
  if (apiKey.startsWith("live_")) return BASE_URLS.live;
  if (apiKey.startsWith("test_")) return BASE_URLS.test;

  throw new OhnPayInvalidRequestError(
    "apiKey must start with live_ or test_; pass baseUrl to use another server",
  );
}
