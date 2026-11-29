// What each deploy of the core trusts. The SDK source knows only the Live
// and Sandbox checkout hosts; anything else is added here, per environment,
// when scripts/build-cdn.ts builds ohnpay.js for that deploy.

/** A deploy of `ohnpay.js`: the Worker environment in cdn/wrangler.jsonc. */
export type CdnEnvironment = "staging" | "production";

export const CDN_ENVIRONMENTS: Record<CdnEnvironment, { extraCheckoutOrigins: readonly string[] }> = {
  // staging-js.ohnpay.com: Ohnpay's own Staging, for testing before a release.
  staging: {
    extraCheckoutOrigins: ["https://staging-checkout.ohnpay.com", "https://staging-sandbox-checkout.ohnpay.com"],
  },
  // js.ohnpay.com: what merchants load. It must never trust a host outside Live and Sandbox.
  production: {
    extraCheckoutOrigins: [],
  },
};

/** The `define` that builds the core for one environment (see OHNPAY_EXTRA_CHECKOUT_ORIGINS in constants.ts). */
export function coreDefine(environment: CdnEnvironment): Record<string, string> {
  return {
    OHNPAY_EXTRA_CHECKOUT_ORIGINS: JSON.stringify(CDN_ENVIRONMENTS[environment].extraCheckoutOrigins),
  };
}
