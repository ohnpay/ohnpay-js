import { loadOhnPay, type LoaderOptions } from "./loader.ts";
import type { CheckoutHandle, CheckoutOptions, OhnPayError, OhnPayOptions } from "./types.ts";

/** What `mountCheckout` needs: the instance options, the loader options and one checkout. */
export interface MountCheckoutOptions {
  ohnpay?: OhnPayOptions;
  loader?: LoaderOptions;
  checkout: CheckoutOptions;
}

/** A checkout that may still be loading. */
export interface MountedCheckout {
  /** Cancel the load if it is still running, or destroy the checkout. Safe to call more than once. */
  destroy(): void;
  /** `null` until the core has loaded and the checkout started. */
  readonly handle: CheckoutHandle | null;
}

/**
 * Load the core and start one checkout, for framework wrappers. Destroying
 * before the load finishes means nothing is ever shown, which is what React
 * StrictMode and a fast unmount need. Every failure goes to `onError` instead
 * of throwing, because there is no caller left to catch it after an `await`.
 */
export function mountCheckout(options: MountCheckoutOptions): MountedCheckout {
  let handle: CheckoutHandle | null = null;
  let destroyed = false;

  loadOhnPay(options.ohnpay, options.loader)
    .then((ohnpay) => {
      if (destroyed) return;

      handle = ohnpay.checkout(options.checkout);
    })
    .catch((error: unknown) => {
      if (destroyed) return;

      report(options.checkout, error);
    });

  return {
    destroy() {
      destroyed = true;
      handle?.destroy();
    },
    get handle() {
      return handle;
    },
  };
}

function report(checkout: CheckoutOptions, error: unknown): void {
  const ohnpayError = toOhnPayError(error);

  if (checkout.onError) {
    checkout.onError(ohnpayError);
    return;
  }

  // Nobody listens: say it in the console rather than fail silently.
  console.error(`[ohnpay] ${ohnpayError.code}: ${ohnpayError.message}`);
}

function toOhnPayError(error: unknown): OhnPayError {
  const fields = error as Partial<OhnPayError> | null;

  return {
    code: typeof fields?.code === "string" ? fields.code : "internal_error",
    message: typeof fields?.message === "string" ? fields.message : String(error),
  };
}
