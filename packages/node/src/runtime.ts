import { OhnPayInvalidRequestError } from "./errors.ts";

/**
 * Refuse to start in a browser. A page with `window` and `document` is a
 * browser; Workers, Deno and Node have neither, so they pass. Every credential
 * this package takes (secret key, access token, client secret) acts for a
 * store, so shipping one to a browser would hand it to anyone who opens the page.
 */
export function assertServerRuntime(): void {
  const isBrowser =
    typeof (globalThis as { window?: unknown }).window !== "undefined" &&
    typeof (globalThis as { document?: unknown }).document !== "undefined";

  if (isBrowser) {
    throw new OhnPayInvalidRequestError(
      "The ohnpay package runs on your server only: it needs your secret key. Use @ohnpay/js in the browser.",
    );
  }
}

/** Live or Sandbox, named like the API key prefixes `live_` and `test_`. */
export type ModeName = "live" | "test";

/** Whether `value` names a mode this SDK knows. */
export function isModeName(value: unknown): value is ModeName {
  return value === "live" || value === "test";
}
