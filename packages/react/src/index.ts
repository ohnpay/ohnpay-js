/**
 * `@ohnpay/react`: React 18+ wrappers over `@ohnpay/js`. They hold no logic of
 * their own; the checkout runs in Ohnpay's iframe, loaded from js.ohnpay.com.
 */
"use client";

export { OhnPayCheckout, type OhnPayCheckoutProps, type OhnPaySettings } from "./checkout.tsx";
export { useOhnPayCheckout, type OhnPayModal, type UseOhnPayCheckoutOptions } from "./use-checkout.ts";
export type { CheckoutCallbacks } from "./callbacks.ts";
export type { OhnPayError, OhnPayErrorCode, OrderStatus, StatusEvent, Locale } from "@ohnpay/js";
