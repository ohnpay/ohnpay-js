import { OhnPayIntegrationError } from "./errors.ts";
import type { Locale } from "./types.ts";

/** A `paymentUrl` that passed the checks: where it lives and which Order it opens. */
export interface PaymentTarget {
  /** The exact origin every message and redirect is checked against. */
  checkoutOrigin: string;
  transactionId: string;
  /** The full-page URL, for redirect mode and `needs_redirect`. */
  paymentUrl: string;
}

/** `txn_` and a 26-character ULID (Crockford base32, upper case), as the API issues it. */
const TRANSACTION_ID_PATTERN = /^txn_[0-9A-HJKMNP-TV-Z]{26}$/;

/**
 * Check that `paymentUrl` is the payment page of an Ohnpay Order. The origin is
 * compared exactly against the list, never with `endsWith`, so
 * `checkout.ohnpay.com.evil.io` and `evilohnpay.com` fail.
 */
export function parsePaymentUrl(paymentUrl: unknown, allowedOrigins: readonly string[]): PaymentTarget {
  if (typeof paymentUrl !== "string") {
    throw invalidPaymentUrl("paymentUrl must be a string");
  }

  let url: URL;
  try {
    url = new URL(paymentUrl);
  } catch {
    throw invalidPaymentUrl("paymentUrl is not a URL");
  }

  if (!allowedOrigins.includes(url.origin)) {
    throw invalidPaymentUrl(`${url.origin} is not an Ohnpay checkout origin`);
  }

  const transactionId = transactionIdOf(url.pathname);
  if (transactionId === null) {
    throw invalidPaymentUrl("paymentUrl must be /p/{transactionId}");
  }

  return {
    checkoutOrigin: url.origin,
    transactionId,
    paymentUrl: url.href,
  };
}

/**
 * The embed route of the Order: `/e/{transactionId}?parent=…&locale=…&mode=…&popup=1`.
 * The server checks `parent` against the store's Allowed origins; `mode` tells
 * the page whether it fills a fixed-size modal or grows inline. `popup=1` says
 * the iframe lets a popup leave its sandbox, so the frame may open a payment
 * provider's page in a window of its own instead of asking for `redirect`.
 */
export function embedUrl(
  target: PaymentTarget,
  parentOrigin: string,
  locale: Locale,
  mode: "inline" | "modal",
): string {
  const url = new URL(`/e/${target.transactionId}`, target.checkoutOrigin);
  url.searchParams.set("parent", parentOrigin);
  url.searchParams.set("locale", locale);
  url.searchParams.set("mode", mode);
  url.searchParams.set("popup", "1");

  return url.href;
}

/**
 * Check `devCheckoutOrigins`: each entry must be an exact origin, so a path or
 * a trailing slash cannot widen or break the comparison.
 */
export function checkDevOrigins(origins: unknown): string[] {
  if (origins === undefined) return [];
  if (!Array.isArray(origins)) {
    throw new OhnPayIntegrationError("invalid_options", "devCheckoutOrigins must be an array");
  }

  return origins.map((origin) => {
    if (typeof origin === "string" && isExactOrigin(origin)) return origin;

    throw new OhnPayIntegrationError(
      "invalid_options",
      `devCheckoutOrigins entry ${JSON.stringify(origin)} is not an origin such as http://localhost:4001`,
    );
  });
}

function transactionIdOf(pathname: string): string | null {
  const match = /^\/p\/([^/]+)$/.exec(pathname);
  const transactionId = match?.[1];
  if (transactionId === undefined) return null;

  return TRANSACTION_ID_PATTERN.test(transactionId) ? transactionId : null;
}

function isExactOrigin(value: string): boolean {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
}

function invalidPaymentUrl(message: string): OhnPayIntegrationError {
  return new OhnPayIntegrationError("invalid_payment_url", message);
}
