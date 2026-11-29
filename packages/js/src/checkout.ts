import { FINAL_STATUSES, READY_TIMEOUT_MS } from "./constants.ts";
import { errorOf } from "./errors.ts";
import { embedUrl, type PaymentTarget } from "./payment-url.ts";
import { readFrameMessage, type FrameMessage } from "./protocol.ts";
import { createFrame, mountInline, mountModal, type Surface } from "./surfaces.ts";
import type {
  CheckoutHandle,
  CheckoutOptions,
  CheckoutState,
  Locale,
  OhnPayError,
  OrderStatus,
} from "./types.ts";

/** Everything `startFrameCheckout` needs, already checked by `OhnPay().checkout()`. */
export interface FrameCheckoutConfig {
  target: PaymentTarget;
  locale: Locale;
  mode: "inline" | "modal";
  /** Set for `inline` only. */
  container: HTMLElement | null;
  callbacks: Pick<CheckoutOptions, "onReady" | "onStatus" | "onClose" | "onError">;
}

/**
 * A checkout running in an iframe. It listens only to its own frame (SPEC §5.4)
 * and treats every status as display-only.
 */
class FrameCheckout implements CheckoutHandle {
  #state: CheckoutState = "loading";
  #lastStatus: OrderStatus | null = null;
  #finished = false;
  readonly #config: FrameCheckoutConfig;
  readonly #surface: Surface;
  readonly #readyTimer: ReturnType<typeof setTimeout>;
  readonly #onMessage = (event: MessageEvent) => this.#handle(event);

  constructor(config: FrameCheckoutConfig) {
    this.#config = config;

    const iframe = createFrame(embedUrl(config.target, window.location.origin, config.locale, config.mode), config.locale);
    // Listen before the frame exists in the page, so an early `ready` is never missed.
    window.addEventListener("message", this.#onMessage);

    this.#surface =
      config.mode === "inline"
        ? mountInline(config.container!, iframe)
        : mountModal(iframe, config.locale, () => this.#close());

    this.#readyTimer = setTimeout(() => this.#timeOut(), READY_TIMEOUT_MS);
  }

  get state(): CheckoutState {
    return this.#state;
  }

  get lastStatus(): OrderStatus | null {
    return this.#lastStatus;
  }

  destroy(): void {
    if (this.#state === "destroyed") return;

    this.#teardown();
    this.#state = "destroyed";
  }

  #handle(event: MessageEvent): void {
    const message = readFrameMessage(event, {
      checkoutOrigin: this.#config.target.checkoutOrigin,
      frameWindow: this.#surface.iframe.contentWindow,
      transactionId: this.#config.target.transactionId,
    });
    if (message === null) return;

    this.#apply(message);
  }

  #apply(message: FrameMessage): void {
    switch (message.type) {
      case "ready":
        // A frame may announce itself twice (a React dev build mounts twice); onReady runs once.
        if (this.#state === "ready") return;

        clearTimeout(this.#readyTimer);
        this.#state = "ready";
        this.#config.callbacks.onReady?.();
        return;

      case "resize":
        this.#surface.setHeight(message.height);
        return;

      case "status":
        this.#applyStatus(message.status);
        return;

      case "close":
        if (this.#config.mode === "modal") this.#close();
        return;

      case "error":
        if (message.error.code === "origin_not_allowed") clearTimeout(this.#readyTimer);
        this.#fail(message.error);
        return;

      case "needs_redirect":
        // The browser refused the frame's cookie: the full page works where the embed cannot.
        window.location.assign(this.#config.target.paymentUrl);
        return;

      case "redirect":
        this.#redirect(message.url);
        return;
    }
  }

  #applyStatus(status: OrderStatus): void {
    // onStatus means "changed": the same status again, or anything after a final one, is not news.
    if (this.#finished || status === this.#lastStatus) return;

    this.#lastStatus = status;
    this.#finished = FINAL_STATUSES.includes(status);
    this.#config.callbacks.onStatus?.({
      transactionId: this.#config.target.transactionId,
      status,
    });
  }

  /** Move the merchant's page only to the checkout's own origin, compared exactly (SPEC §5.4 rule 3). */
  #redirect(url: string): void {
    let destination: URL | null = null;
    try {
      destination = new URL(url);
    } catch {
      destination = null;
    }

    if (destination?.origin !== this.#config.target.checkoutOrigin) {
      this.#fail(errorOf("internal_error", "Checkout asked to redirect to another origin"));
      return;
    }

    window.location.assign(destination.href);
  }

  #timeOut(): void {
    // Keep the iframe: the frame may still load, and the merchant decides when to destroy.
    this.#fail(
      errorOf(
        "frame_load_timeout",
        "Checkout did not load. Check that this site is in the store's Allowed origins.",
      ),
    );
  }

  #fail(error: OhnPayError): void {
    if (this.#state !== "ready") this.#state = "errored";
    this.#config.callbacks.onError?.(error);
  }

  #close(): void {
    if (this.#state === "closed" || this.#state === "destroyed") return;

    this.#teardown();
    this.#state = "closed";
    this.#config.callbacks.onClose?.();
  }

  #teardown(): void {
    clearTimeout(this.#readyTimer);
    window.removeEventListener("message", this.#onMessage);
    this.#surface.remove();
  }
}

/** Start an inline or modal checkout. */
export function startFrameCheckout(config: FrameCheckoutConfig): CheckoutHandle {
  return new FrameCheckout(config);
}

/** Redirect mode: send the whole page to the payment page. Callbacks never run; the page is gone. */
export function startRedirect(target: PaymentTarget): CheckoutHandle {
  window.location.assign(target.paymentUrl);

  return {
    destroy() {},
    state: "closed",
    lastStatus: null,
  };
}
