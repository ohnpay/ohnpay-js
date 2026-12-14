/**
 * Types of the Merchant API (Spec v2, `docs/04-api.md` of the ohnpay repo) and
 * of the OAuth flow developer Apps use to reach it.
 *
 * Ohnpay adds fields, enum values and event types without a new API version,
 * so every enum here also accepts an unknown string and every object may carry
 * fields this SDK does not list yet.
 */

/** A string Ohnpay may add to later; known values still autocomplete. */
type Open<Known extends string> = Known | (string & {});

/** An amount in baht as a 2-decimal string, e.g. `"1500.00"`. Never a number. */
export type Amount = string;

/** Status of an Order. `PAID`, `EXPIRED` and `CANCELLED` are final. */
export type OrderStatus = Open<
  "PENDING" | "VERIFYING" | "REVIEW" | "PAID" | "EXPIRED" | "CANCELLED"
>;

/**
 * What the customer may do to pay an Order, as `paymentMethods` asks for it.
 * It names the way of paying, not the provider: the store chooses in its
 * dashboard which of its providers takes each one, so switching providers
 * never changes your code.
 *
 * - `SLIP`: transfer to the store's account, then attach the slip.
 * - `PROMPTPAY_QR`: scan a PromptPay QR that is confirmed without a slip.
 * - `TRUEMONEY_WALLET`: pay from a TrueMoney Wallet, confirmed without a slip. Send it with `SLIP`.
 * - `CARD`, `CARD_INSTALLMENTS`, `E_WALLET`, `MOBILE_BANKING`, `BUY_NOW_PAY_LATER`: on the
 *   page of the store's provider, which opens only what the Order asks for.
 */
export type PayOption = Open<
  | "SLIP"
  | "PROMPTPAY_QR"
  | "TRUEMONEY_WALLET"
  | "CARD"
  | "CARD_INSTALLMENTS"
  | "E_WALLET"
  | "MOBILE_BANKING"
  | "BUY_NOW_PAY_LATER"
>;

/**
 * Values `paymentMethods` took before Pay options. Ohnpay still accepts them.
 *
 * @deprecated Use a `PayOption`: `BANK_SLIP` is `SLIP` (plus `TRUEMONEY_WALLET` when the
 * store has it), `FEELFREEPAY_QR` is `PROMPTPAY_QR`, `BEAM_CHECKOUT` is every option the
 * store takes through Beam.
 */
export type LegacyPaymentMethod = "BANK_SLIP" | "BEAM_CHECKOUT" | "FEELFREEPAY_QR";

/** Who verified a payment: `payment.method` of an Order. Use `payment.payOption` for what the customer did. */
export type PaymentMethod = Open<"BANK_SLIP" | "BEAM_CHECKOUT" | "FEELFREEPAY_QR" | "TRUEMONEY_QR">;

/** Where the Order was created: `API` is `POST /v1/orders`, `PORTAL` a Payment Link. */
export type OrderSource = Open<"API" | "PORTAL">;

/** Live or Sandbox, named like the API key prefix (`live_`, `test_`). */
export type Mode = Open<"live" | "test">;

/** One line of an Order. */
export interface Product {
  name: string;
  /** Quantity: a whole number above 0. */
  unit: number;
  pricePerUnit: Amount;
}

/** Contact details of the customer. Every field is optional. */
export interface Customer {
  name?: string;
  email?: string;
  /** Thai number, e.g. `0812345678`. */
  phone?: string;
}

/** Flat key-value data the merchant keeps with the Order; at most 4 KB. */
export type Metadata = Record<string, string | number | boolean | null>;

/** Body of `POST /v1/orders`. Send `amount`, `products`, or both when they add up. */
export interface CreateOrderParams {
  /** The merchant's own ID, unique per store, at most 64 characters. Sending it again with the same body returns the same Order. */
  orderId: string;
  amount?: Amount;
  products?: Product[];
  /** Added to `amount`: `totalAmount = amount + fee`. */
  fee?: Amount;
  ref1?: string;
  ref2?: string;
  ref3?: string;
  /** Shown to the customer on the payment page, at most 255 characters. */
  description?: string;
  customer?: Customer;
  metadata?: Metadata;
  /** Seconds until the Transfer deadline: 60 to 86400, default 900. */
  expiresIn?: number;
  /** https URL the customer returns to, as `{redirectUrl}?transactionId=…&orderId=…`. */
  redirectUrl?: string;
  /** https URL for this Order's webhooks; defaults to the store's URL for the mode. */
  webhookUrl?: string;
  /**
   * Apps only: the full origin the Customer is buying on, such as
   * `https://shop.example`. This Order's checkout may be embedded there as well
   * as on the store's Allowed origins. A store's own API key gets `VALIDATION_ERROR`.
   */
  embedOrigin?: string;
  /**
   * The Pay options the customer may use for this Order; defaults to `["BANK_SLIP"]`.
   * One the store cannot take now answers `VALIDATION_ERROR` on `paymentMethods`.
   */
  paymentMethods?: (PayOption | LegacyPaymentMethod)[];
}

/**
 * What `POST /v1/orders` accepts right now for the store: `GET /v1/pay-options`.
 * Ohnpay reads it from the same rules order creation applies, so an Order within
 * it is not refused on `paymentMethods` or `amount`.
 */
export interface StorePayOptions {
  /** `false` while the store is closed or not opened yet: `orders.create` gets `409 MERCHANT_CLOSED`. */
  acceptingOrders: boolean;
  limits: TotalAmountLimits;
  /** Each Pay option the store can take now, in a fixed order. Empty when it can take none. */
  payOptions: AvailablePayOption[];
  [field: string]: unknown;
}

/** The smallest and largest `totalAmount` (`amount + fee`) an Order of the store may have. */
export interface TotalAmountLimits {
  minTotalAmount: Amount;
  maxTotalAmount: Amount;
  [field: string]: unknown;
}

/** One Pay option the store can take now. Skip an `option` you do not know. */
export interface AvailablePayOption {
  option: PayOption;
  /** Pay options `paymentMethods` must also hold when it asks for this one: `TRUEMONEY_WALLET` needs `SLIP`. */
  requires: PayOption[];
  [field: string]: unknown;
}

/** What `POST /v1/orders` returns: enough to send the customer to pay. */
export interface CreatedOrder {
  transactionId: string;
  orderId: string;
  status: OrderStatus;
  totalAmount: Amount;
  /** Transfer deadline. The Order can still become `PAID` during the 10-minute Grace period after it. */
  expiresAt: string;
  paymentUrl: string;
  [field: string]: unknown;
}

/** The payment that passed verification, or the slip waiting in `REVIEW`. */
export interface Payment {
  /** Who verified the payment, such as `BANK_SLIP` or `BEAM_CHECKOUT`. */
  method: PaymentMethod;
  /** What the customer did, in the words `paymentMethods` uses. `null` for a provider payment type Ohnpay does not know yet. */
  payOption: PayOption | null;
  paidAmount: Amount;
  /** The issuer's reference: `transRef` for a bank slip, the charge ID for Beam. */
  reference: string;
  senderBank: string | null;
  /** The sender's name as the bank or provider gives it; most banks already hide part of it. */
  senderName: string | null;
  transferredAt: string;
  [field: string]: unknown;
}

/**
 * A receipt the store issued to its Customer through Ohnpay, in the store's own
 * name. Ohnpay only makes the document; the money went to the store's account.
 */
export interface OrderReceipt {
  /** The store's receipt number, `<prefix>-<year>-<6 digits>`, e.g. `RC-2026-000001`. */
  number: string;
  /**
   * A signed link to the PDF that needs no API key and works for 30 days from
   * when you got it. Ohnpay signs a new one on every Order read and every
   * webhook Delivery, so fetch the Order again for a fresh link rather than
   * storing this one or building your own. `null` when Ohnpay cannot sign
   * links for this mode.
   */
  url: string | null;
  [field: string]: unknown;
}

/** The full Order object, as `GET /v1/orders/…` and webhooks return it. */
export interface Order {
  transactionId: string;
  orderId: string;
  status: OrderStatus;
  description: string | null;
  source: OrderSource;
  /** The origin an App named for embedding this Order's checkout, or `null`. */
  embedOrigin: string | null;
  amount: Amount;
  fee: Amount;
  totalAmount: Amount;
  currency: Open<"THB">;
  ref1: string | null;
  ref2: string | null;
  ref3: string | null;
  products: Product[] | null;
  customer: Customer | null;
  metadata: Metadata | null;
  slipAttempts: number;
  /** `null` until a payment passes verification; set in `REVIEW` too. */
  payment: Payment | null;
  /**
   * Refunds of the Order's payments made through the store's own Payment
   * provider, oldest first; `[]` when there are none. A slip never has one.
   * Refunds never change `status`: a refunded Order stays `PAID`.
   */
  refunds: Refund[];
  /**
   * Sum of the `SUCCEEDED` Refunds of the payment in `payment` only. Compare it
   * with `payment.paidAmount` to tell a full refund from a partial one. A
   * refunded duplicate or late payment is listed in `refunds` but not counted here.
   */
  refundedAmount: Amount;
  /**
   * The store's receipt for this Order once it is `PAID` and the store turned
   * receipts on. `null` while it is being issued (usually seconds), when
   * receipts are off, or for an Order that is not paid; after a reissue in the
   * Merchant portal it is the new receipt. Missing from older responses: treat
   * that like `null`.
   */
  receipt?: OrderReceipt | null;
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  [field: string]: unknown;
}

/** Status of a Refund. `SUCCEEDED` and `FAILED` are final. */
export type RefundStatus = Open<"PENDING" | "SUCCEEDED" | "FAILED">;

/**
 * Money the store gave back for one payment, through its own Payment provider
 * account. Ohnpay asks the provider; the money goes from the store's account at
 * the provider back to the customer and never passes through Ohnpay.
 */
export interface Refund {
  /** Ohnpay's ID of the Refund, `rfd_…`. */
  refundId: string;
  /** `PENDING` until the provider confirms it. */
  status: RefundStatus;
  amount: Amount;
  currency: Open<"THB">;
  /** The store's Payment provider that refunds it, such as `beam`. */
  provider: string;
  /** The provider's ID of the Refund; `null` until the provider accepts the request. */
  reference: string | null;
  /** `reference` of the payment given back: `payment.reference`, or another value for a duplicate or late payment. */
  paymentReference: string;
  /** Why a Refund is `FAILED`: the provider's code, or `NOT_SENT`. `null` otherwise. */
  failureCode: string | null;
  createdAt: string;
  /** When the provider finished the Refund; `null` until `SUCCEEDED`. */
  refundedAt: string | null;
  [field: string]: unknown;
}

/** Body of `POST /v1/orders/{transactionId}/refunds`. */
export interface CreateRefundParams {
  /**
   * How much to give back, as a 2-decimal string. Several Refunds of one payment
   * never add up to more than was paid. Where the provider takes no partial
   * refund for the channel (Beam: anything but `CARD`), send the whole payment.
   */
  amount: Amount;
  /**
   * `reference` of the payment to give back. Leave it out for the payment that
   * paid the Order (`payment.reference`); name it for a duplicate or late payment.
   */
  paymentReference?: string;
}

/** Options of `orders.refunds.create` that are not part of the body. */
export interface CreateRefundOptions {
  /**
   * Sent as the `Idempotency-Key` header: the same key with the same body returns
   * the same Refund, so a retry never refunds twice; the same key with another
   * body answers `409 IDEMPOTENCY_KEY_CONFLICT`. 1 to 255 visible ASCII characters,
   * unique per store. Derive it from your own record of the refund and reuse it
   * on every retry. Left out, the SDK makes one with `crypto.randomUUID()`, which
   * covers only the SDK's own retries of this one call.
   */
  idempotencyKey?: string;
}

/** The merchant's decision on an Order in `REVIEW`. */
export interface ReviewOrderParams {
  /** `APPROVE` makes it `PAID`; `REJECT` returns it to `PENDING` for a new slip. */
  decision: "APPROVE" | "REJECT";
  note?: string;
}

/** One attempt to deliver a webhook Event. */
export interface WebhookDelivery {
  deliveryId: string;
  eventId: string;
  attempt: number;
  isRetry: boolean;
  isResend: boolean;
  sentAt: string | null;
  httpStatus: number | null;
  success: boolean;
  latencyMs: number | null;
  error: string | null;
  [field: string]: unknown;
}

/** What `POST /v1/orders/{transactionId}/webhooks/resend` returns. */
export interface WebhookResend {
  deliveryId: string;
  [field: string]: unknown;
}

/**
 * Type of a webhook Event. `order.refunded` is sent when a Refund becomes
 * `SUCCEEDED`; the Order's `status` does not change (it stays `PAID`), so read
 * `refunds` and `refundedAmount`. Answer `2xx` to types you do not know.
 */
export type WebhookEventType = Open<
  "order.review" | "order.paid" | "order.expired" | "order.cancelled" | "order.refunded"
>;

/** Fields every webhook Event has, whoever receives it. */
interface WebhookEventBase {
  /** Same on retries and resends: dedupe on it. */
  eventId: string;
  /** Mode of the Order or App connection. Check it when one endpoint takes both modes. */
  mode: Mode;
  createdAt: string;
  [field: string]: unknown;
}

/** `data` of an Order Event. */
export interface OrderEventData {
  /**
   * The Order as it was when the Event happened, not when it was sent. The
   * exception is `receipt`, filled in at each Delivery so its link works and
   * names the current receipt. `order.paid` waits up to 2 minutes for the
   * receipt, then is sent with `receipt: null`; read it later with
   * `orders.retrieve`.
   */
  order: Order;
  [field: string]: unknown;
}

/** A webhook Event to the store's own endpoint, after its signature checks out. */
export interface WebhookEvent extends WebhookEventBase {
  type: WebhookEventType;
  data: OrderEventData;
}

/**
 * Type of an Order Event to an App's webhook. Any `order.…` type counts, so a
 * new one still narrows apart from `app_connection.revoked`.
 */
export type OrderWebhookEventType =
  | "order.review"
  | "order.paid"
  | "order.expired"
  | "order.cancelled"
  | "order.refunded"
  | (`order.${string}` & {});

/**
 * An Event of an Order the App created, sent to the App's webhook because the
 * store granted `webhooks:receive`. The body is what the store gets, plus
 * `merchantId` and `appConnectionId`: one App webhook secret covers every store,
 * so these signed fields tell the stores apart.
 */
export interface AppOrderWebhookEvent extends WebhookEventBase {
  type: OrderWebhookEventType;
  /** The store the Order belongs to. */
  merchantId: string;
  /** The App connection that created the Order. */
  appConnectionId: string;
  data: OrderEventData;
}

/** The App connection a store revoked. */
export interface RevokedAppConnection {
  appConnectionId: string;
  merchantId: string;
  revokedAt: string;
  [field: string]: unknown;
}

/**
 * The store revoked the App connection: its tokens no longer work. Sent to the
 * App's webhook whatever scopes the store granted. Stop calling for this store
 * and drop its tokens; the Owner connects again to undo it.
 */
export interface AppConnectionRevokedEvent extends WebhookEventBase {
  type: "app_connection.revoked";
  merchantId: string;
  appConnectionId: string;
  data: {
    appConnection: RevokedAppConnection;
    [field: string]: unknown;
  };
}

/** A webhook Event to an App's webhook, after its signature checks out. Narrow it on `type`. */
export type AppWebhookEvent = AppOrderWebhookEvent | AppConnectionRevokedEvent;

/** Error codes of the Merchant API. */
export type ApiErrorCode = Open<
  | "VALIDATION_ERROR"
  | "AMOUNT_MISMATCH"
  | "INVALID_SIGNATURE"
  | "INSUFFICIENT_CREDIT"
  | "ORDER_NOT_FOUND"
  | "NOT_FOUND"
  | "ORDER_ID_CONFLICT"
  | "INVALID_STATE"
  | "MERCHANT_CLOSED"
  | "RATE_LIMITED"
  | "REFUNDS_NOT_ALLOWED"
  | "IDEMPOTENCY_KEY_CONFLICT"
  | "REFUND_LIMIT_EXCEEDED"
  | "INVALID_TOKEN"
  | "INSUFFICIENT_SCOPE"
  | "INTERNAL_ERROR"
>;

/**
 * What an App may do for a store, as it asks on the consent page:
 *
 * - `orders:write`: `orders.create`, `payOptions.list`, `orders.cancel`.
 * - `orders:read`: `orders.retrieve`, `orders.retrieveByOrderId`, `orders.webhooks.list`.
 * - `webhooks:receive`: the App's webhook gets Events of the Orders it created at
 *   this store; with `orders:read`, also `orders.webhooks.resend`.
 * - `offline_access`: a refresh token. Always ask for it: without one the App
 *   must send the Owner through the consent page again every 15 minutes.
 */
export type OAuthScope = Open<"orders:write" | "orders:read" | "webhooks:receive" | "offline_access">;

/** OAuth error codes (RFC 6749), plus `invalid_state` from the SDK's own `state` check. */
export type OAuthErrorCode = Open<
  | "invalid_state"
  | "invalid_request"
  | "invalid_client"
  | "invalid_grant"
  | "invalid_scope"
  | "unauthorized_client"
  | "unsupported_grant_type"
  | "access_denied"
  | "server_error"
  | "temporarily_unavailable"
>;

/** Tokens of one App connection: one store, one mode. */
export interface OAuthTokens {
  /** Send it as `accessToken` to `new OhnPay()`. Works for 15 minutes. */
  accessToken: string;
  /**
   * Gets the next tokens with `oauth.refresh`. Each one works once: save the new
   * one every time. `null` when the store did not grant `offline_access`.
   */
  refreshToken: string | null;
  /** `bearer`. */
  tokenType: string;
  /** Seconds the access token works for, counted from when it was issued. */
  expiresIn: number;
  /** When the access token stops working, by this server's clock, taken before the request was sent. */
  expiresAt: string;
  /** Scopes the store granted, which may be fewer than the App asked for. */
  scopes: OAuthScope[];
}
