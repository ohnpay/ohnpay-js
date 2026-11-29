import { startFrameCheckout, startRedirect } from "./checkout.ts";
import { CHECKOUT_ORIGINS, VERSION } from "./constants.ts";
import { OhnPayIntegrationError } from "./errors.ts";
import { checkDevOrigins, parsePaymentUrl } from "./payment-url.ts";
import type {
  CheckoutHandle,
  CheckoutMode,
  CheckoutOptions,
  Locale,
  OhnPayFactory,
  OhnPayInstance,
  OhnPayOptions,
} from "./types.ts";

const MODES: readonly CheckoutMode[] = ["inline", "modal", "redirect"];

const LOCALES: readonly Locale[] = ["th", "en"];

// One checkout per container and one modal per page, across every instance; opening again replaces the old one.
const inlineByContainer = new WeakMap<HTMLElement, CheckoutHandle>();
let openModal: CheckoutHandle | null = null;

/**
 * Create an Ohnpay instance. The browser holds no key and never sets an amount:
 * it only opens the `paymentUrl` that the merchant's server created.
 */
function createOhnPay(options: OhnPayOptions = {}): OhnPayInstance {
  const locale = readLocale(options.locale);
  const allowedOrigins = [...CHECKOUT_ORIGINS, ...checkDevOrigins(options.devCheckoutOrigins)];

  function checkout(checkoutOptions: CheckoutOptions): CheckoutHandle {
    const target = parsePaymentUrl(checkoutOptions?.paymentUrl, allowedOrigins);
    const mode = readMode(checkoutOptions.mode);

    if (mode === "redirect") return startRedirect(target);

    // Callbacks are read from the caller's object at each event, so a wrapper can swap them without remounting.
    const callbacks = checkoutOptions;

    if (mode === "modal") {
      replace(openModal, "a modal checkout is already open");
      openModal = startFrameCheckout({
        target,
        locale,
        mode,
        container: null,
        callbacks,
      });
      return openModal;
    }

    const container = resolveContainer(checkoutOptions.container);
    replace(inlineByContainer.get(container) ?? null, "this container already has a checkout");

    const handle = startFrameCheckout({
      target,
      locale,
      mode,
      container,
      callbacks,
    });
    inlineByContainer.set(container, handle);

    return handle;
  }

  return { checkout };
}

function replace(previous: CheckoutHandle | null, reason: string): void {
  if (previous === null || previous.state === "destroyed" || previous.state === "closed") return;

  console.warn(`[ohnpay] ${reason}; destroying it first. Call destroy() before opening another.`);
  previous.destroy();
}

function resolveContainer(container: CheckoutOptions["container"]): HTMLElement {
  if (container === undefined) {
    throw new OhnPayIntegrationError("invalid_options", "mode 'inline' needs a container");
  }
  if (typeof container !== "string") return container;

  const element = document.querySelector<HTMLElement>(container);
  if (element === null) {
    throw new OhnPayIntegrationError("container_not_found", `No element matches ${container}`);
  }

  return element;
}

function readMode(mode: unknown): CheckoutMode {
  if (mode === undefined) return "modal";
  if (MODES.includes(mode as CheckoutMode)) return mode as CheckoutMode;

  throw new OhnPayIntegrationError("invalid_options", `mode must be one of ${MODES.join(", ")}`);
}

function readLocale(locale: unknown): Locale {
  if (locale === undefined) return "th";
  if (LOCALES.includes(locale as Locale)) return locale as Locale;

  throw new OhnPayIntegrationError("invalid_options", `locale must be one of ${LOCALES.join(", ")}`);
}

/** `OhnPay(options)`, the function the CDN script puts on `window`. */
export const OhnPay: OhnPayFactory = Object.assign(createOhnPay, { version: VERSION });
