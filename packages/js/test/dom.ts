import { afterAll, beforeAll, mock } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

/** The merchant's page in tests. */
export const HOST_ORIGIN = "https://shop.example";

export const CHECKOUT = "https://checkout.ohnpay.com";

export const TXN = "txn_01JBX4ABCDEFGHJKMNPQRSTVWX";

export const PAYMENT_URL = `${CHECKOUT}/p/${TXN}`;

/**
 * Give this test file a DOM. Registered per file, not in a preload: the Server
 * SDK's tests run in the same process and must not see a `window`.
 */
export function useDom(): void {
  beforeAll(() => {
    GlobalRegistrator.register({
      url: `${HOST_ORIGIN}/checkout`,
      settings: {
        disableIframePageLoading: true,
        disableJavaScriptFileLoading: true,
        handleDisabledFileLoadingAsSuccess: true,
      },
    });
  });

  afterAll(async () => {
    await GlobalRegistrator.unregister();
  });
}

/** Replace `location.assign` so a redirect is recorded instead of navigating. */
export function trapNavigation() {
  const assign = mock((_url: string) => {});
  Object.defineProperty(window.location, "assign", {
    configurable: true,
    value: assign,
  });

  return assign;
}

/**
 * Give the iframe a window of its own. happy-dom loads no frame page here, so
 * `contentWindow` would be null and every message dropped as foreign.
 */
export function fakeFrameWindow(iframe: HTMLIFrameElement): void {
  Object.defineProperty(iframe, "contentWindow", {
    configurable: true,
    value: { frame: "checkout" },
  });
}

/** Post a message to the page as if it came from `source` at `origin`. */
export function postFromFrame(
  iframe: HTMLIFrameElement,
  data: unknown,
  overrides: { origin?: string; source?: unknown } = {},
): void {
  const event = new MessageEvent("message", {
    data,
    origin: overrides.origin ?? CHECKOUT,
    source: (overrides.source ?? iframe.contentWindow) as Window,
  });
  window.dispatchEvent(event);
}

/** A well-formed protocol message for `TXN`. */
export function message(type: string, data?: unknown) {
  return {
    source: "ohnpay",
    version: 1,
    type,
    transactionId: TXN,
    data,
  };
}

/** Waits past the modal's close animation (MODAL_ANIMATION_MS in surfaces.ts): the overlay stays until it ends. */
export function closeAnimation(): Promise<void> {
  return Bun.sleep(250);
}
