/** Version of the core, exposed as `OhnPay.version`. Keep it equal to package.json. */
export const VERSION = "0.1.0";

/** Where the npm loader fetches the core. Changes inside `v1/` must never break a caller. */
export const SCRIPT_URL = "https://js.ohnpay.com/v1/ohnpay.js";

/**
 * Set to `true` by `scripts/build-cdn.ts staging`, the core served at
 * `staging-js.ohnpay.com`. Undefined in every other build and in tests.
 */
declare const OHNPAY_STAGING_BUILD: boolean | undefined;

/** Ohnpay's Live and Sandbox checkout hosts. */
const PRODUCTION_CHECKOUT_ORIGINS = [
  "https://checkout.ohnpay.com",
  "https://sandbox-checkout.ohnpay.com",
];

/** Ohnpay's Staging checkout hosts. Only the staging core trusts them. */
const STAGING_CHECKOUT_ORIGINS = [
  "https://staging-checkout.ohnpay.com",
  "https://staging-sandbox-checkout.ohnpay.com",
];

/**
 * Hosts of the checkout page that may run inside the iframe. Only `checkout`
 * hosts: v1 opens Orders a merchant's server created (SPEC §6.1); `buy` links
 * are Payment Links that customers open themselves. The core on `js.ohnpay.com`
 * never trusts a Staging host, so a fault in Staging cannot reach a merchant.
 */
// Inline, not a helper function: the minifier drops the Staging hosts only when it sees the condition here.
export const CHECKOUT_ORIGINS: readonly string[] =
  typeof OHNPAY_STAGING_BUILD !== "undefined" && OHNPAY_STAGING_BUILD === true
    ? [...PRODUCTION_CHECKOUT_ORIGINS, ...STAGING_CHECKOUT_ORIGINS]
    : PRODUCTION_CHECKOUT_ORIGINS;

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
