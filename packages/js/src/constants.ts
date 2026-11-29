/** Version of the core, exposed as `OhnPay.version`. Keep it equal to package.json. */
export const VERSION = "0.1.0";

/** Where the npm loader fetches the core. Changes inside `v1/` must never break a caller. */
export const SCRIPT_URL = "https://js.ohnpay.com/v1/ohnpay.js";

/**
 * Hosts of the checkout page that may run inside the iframe. Only `checkout`
 * hosts: v1 opens Orders a merchant's server created (SPEC §6.1); `buy` links
 * are Payment Links that customers open themselves.
 */
export const CHECKOUT_ORIGINS: readonly string[] = [
  "https://checkout.ohnpay.com",
  "https://sandbox-checkout.ohnpay.com",
  "https://staging-checkout.ohnpay.com",
  "https://staging-sandbox-checkout.ohnpay.com",
];

/** Version of the postMessage protocol (SPEC §5), separate from the package version. */
export const PROTOCOL_VERSION = 1;

/** How long the frame has to send `ready` before `frame_load_timeout`. */
export const READY_TIMEOUT_MS = 15_000;

/** Bounds of a `resize` height, so a broken frame cannot make the page huge or vanish. */
export const MIN_FRAME_HEIGHT = 200;

export const MAX_FRAME_HEIGHT = 4000;

/** Height of the iframe before its first `resize`. */
export const INITIAL_FRAME_HEIGHT = 480;

/** Statuses after which no `status` reaches `onStatus` again. */
export const FINAL_STATUSES: readonly string[] = ["PAID", "EXPIRED", "CANCELLED"];
