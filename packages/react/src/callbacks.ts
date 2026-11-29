import { useRef } from "react";
import type { CheckoutOptions } from "@ohnpay/js";

/** The callbacks a checkout reports through. */
export type CheckoutCallbacks = Pick<CheckoutOptions, "onReady" | "onStatus" | "onClose" | "onError">;

/**
 * One stable callbacks object that always calls the latest props. Passing new
 * arrow functions on every render must not remount the checkout (SPEC §7.1).
 */
export function useLatestCallbacks(callbacks: CheckoutCallbacks): Required<CheckoutCallbacks> {
  const latest = useRef(callbacks);
  latest.current = callbacks;

  const stable = useRef<Required<CheckoutCallbacks> | null>(null);
  stable.current ??= {
    onReady: () => latest.current.onReady?.(),
    onStatus: (event) => latest.current.onStatus?.(event),
    onClose: () => latest.current.onClose?.(),
    onError: (error) => reportError(latest.current, error),
  };

  return stable.current;
}

function reportError(callbacks: CheckoutCallbacks, error: Parameters<NonNullable<CheckoutCallbacks["onError"]>>[0]): void {
  if (callbacks.onError) {
    callbacks.onError(error);
    return;
  }

  // Nobody listens: say it in the console rather than fail silently.
  console.error(`[ohnpay] ${error.code}: ${error.message}`);
}
