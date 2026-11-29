/**
 * `@ohnpay/js` on npm: a loader for the core on the CDN, like Stripe.js.
 *
 * The core lives only at `js.ohnpay.com/v1/ohnpay.js`, so a security fix
 * reaches every merchant without a package update. Importing this module never
 * touches `window` or `document` (safe for SSR); only `loadOhnPay()` does.
 */
import { SCRIPT_URL } from "./constants.ts";
import type { OhnPayFactory, OhnPayInstance, OhnPayOptions } from "./types.ts";

export type * from "./types.ts";

/** Options of the loader itself, not of the checkout. */
export interface LoaderOptions {
  /** Development only: load the core from another URL, e.g. a local build. */
  scriptUrl?: string;
}

/** Thrown by `loadOhnPay()` when the core cannot be loaded. */
export class OhnPayLoadError extends Error {
  readonly code = "script_load_failed";

  constructor(message: string) {
    super(message);
    this.name = "OhnPayLoadError";
  }
}

type OhnPayWindow = Window & { OhnPay?: OhnPayFactory };

/** One load per script URL, shared by every caller; forgotten on failure so the next call retries. */
const pending = new Map<string, Promise<OhnPayFactory>>();

/**
 * Load the core (once per page) and return `OhnPay(options)`.
 *
 * ```ts
 * const ohnpay = await loadOhnPay({ locale: "th" });
 * ohnpay.checkout({ paymentUrl, mode: "inline", container: "#pay" });
 * ```
 */
export async function loadOhnPay(
  options?: OhnPayOptions,
  loaderOptions: LoaderOptions = {},
): Promise<OhnPayInstance> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new OhnPayLoadError("loadOhnPay() runs in the browser only; call it after the page has mounted");
  }

  const factory = await loadFactory(loaderOptions.scriptUrl ?? SCRIPT_URL);

  return factory(options);
}

function loadFactory(scriptUrl: string): Promise<OhnPayFactory> {
  const loaded = (window as OhnPayWindow).OhnPay;
  if (loaded) return Promise.resolve(loaded);

  let load = pending.get(scriptUrl);
  if (load === undefined) {
    load = injectScript(scriptUrl);
    load.catch(() => pending.delete(scriptUrl));
    pending.set(scriptUrl, load);
  }

  return load;
}

/** Add the `<script>`, or wait for one already on the page, and resolve with `window.OhnPay`. */
function injectScript(scriptUrl: string): Promise<OhnPayFactory> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${CSS.escape(scriptUrl)}"]`);
    const script = existing ?? document.createElement("script");

    function onLoad(): void {
      const factory = (window as OhnPayWindow).OhnPay;
      if (factory) {
        resolve(factory);
        return;
      }

      reject(new OhnPayLoadError(`${scriptUrl} loaded but did not define window.OhnPay`));
    }

    function onError(): void {
      // Remove our tag so a retry adds a fresh one instead of waiting on a dead element.
      if (!existing) script.remove();
      reject(new OhnPayLoadError(`Could not load ${scriptUrl}. Check the network and the page's CSP script-src.`));
    }

    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });

    if (!existing) {
      script.src = scriptUrl;
      script.async = true;
      document.head.append(script);
    }
  });
}
