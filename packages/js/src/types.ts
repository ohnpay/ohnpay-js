/**
 * Public types of `@ohnpay/js`. They are shared by the npm loader and the core
 * on the CDN, so they hold no code.
 */

/** A string Ohnpay may add to later; known values still autocomplete. */
type Open<Known extends string> = Known | (string & {});

/** Status of an Order (Spec v2). `PAID`, `EXPIRED` and `CANCELLED` are final. */
export type OrderStatus = Open<
  "PENDING" | "VERIFYING" | "REVIEW" | "PAID" | "EXPIRED" | "CANCELLED"
>;

/** Language of the checkout page. */
export type Locale = "th" | "en";

/** How the checkout appears on the merchant's page. */
export type CheckoutMode = "inline" | "modal" | "redirect";

/** Codes of `OhnPayError`. */
export type OhnPayErrorCode = Open<
  | "invalid_payment_url"
  | "invalid_options"
  | "container_not_found"
  | "frame_load_timeout"
  | "origin_not_allowed"
  | "order_not_found"
  | "script_load_failed"
  | "internal_error"
>;

/** An error for the developer, not a message to show the customer. */
export interface OhnPayError {
  code: OhnPayErrorCode;
  message: string;
}

/** Options of `OhnPay()` and `loadOhnPay()`. */
export interface OhnPayOptions {
  /** Default `'th'`. */
  locale?: Locale;
  /**
   * Development only: more checkout origins to accept, such as
   * `http://localhost:4001`. Each must be an exact origin.
   */
  devCheckoutOrigins?: string[];
}

/** What `onStatus` receives. For display only: confirm the Order from your server. */
export interface StatusEvent {
  transactionId: string;
  status: OrderStatus;
}

/** Options of `checkout()`. */
export interface CheckoutOptions {
  /** `paymentUrl` that your server got from `POST /v1/orders`. */
  paymentUrl: string;
  /** Default `'modal'`. */
  mode?: CheckoutMode;
  /** Element or selector to render into. Required for `'inline'`. */
  container?: string | HTMLElement;
  onReady?: () => void;
  /**
   * Called on each status change, including once after `ready`. Never confirm
   * an Order from this alone: anyone can fake it in DevTools. Ask your server,
   * which calls `GET /v1/orders/{transactionId}`.
   */
  onStatus?: (event: StatusEvent) => void;
  /** The customer closed the modal. The Order is not cancelled. */
  onClose?: () => void;
  onError?: (error: OhnPayError) => void;
}

/** State of a checkout. */
export type CheckoutState = "loading" | "ready" | "closed" | "errored" | "destroyed";

/** A running checkout. */
export interface CheckoutHandle {
  /** Remove the iframe, the overlay and every listener. Safe to call more than once. */
  destroy(): void;
  readonly state: CheckoutState;
  /** Last status the frame reported. For display only. */
  readonly lastStatus: OrderStatus | null;
}

/** What `OhnPay()` returns. */
export interface OhnPayInstance {
  /**
   * Open the checkout of one Order. Throws an error with a `code` for a mistake
   * in the call itself (`invalid_payment_url`, `invalid_options`, `container_not_found`).
   */
  checkout(options: CheckoutOptions): CheckoutHandle;
}

/** The global the CDN script defines: `window.OhnPay`. */
export interface OhnPayFactory {
  (options?: OhnPayOptions): OhnPayInstance;
  /** Version of the core on the CDN. */
  readonly version: string;
}
