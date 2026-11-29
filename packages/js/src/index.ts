/**
 * `@ohnpay/js` on npm: a loader for the core on the CDN, like Stripe.js.
 *
 * The core lives only at `js.ohnpay.com/v1/ohnpay.js`, so a security fix
 * reaches every merchant without a package update. Importing this module never
 * touches `window` or `document` (safe for SSR); only `loadOhnPay()` does.
 */
export { loadOhnPay, OhnPayLoadError, type LoaderOptions } from "./loader.ts";
export { mountCheckout, type MountCheckoutOptions, type MountedCheckout } from "./mount.ts";
export type * from "./types.ts";
