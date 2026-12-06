/**
 * Types of the Merchant API (Spec v2, `docs/04-api.md` of the ohnpay repo).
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
   * The Pay options the customer may use for this Order; defaults to `["BANK_SLIP"]`.
   * One the store cannot take now answers `VALIDATION_ERROR` on `paymentMethods`.
   */
  paymentMethods?: (PayOption | LegacyPaymentMethod)[];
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
  /** Always masked, e.g. `นาย ส***`. */
  senderName: string | null;
  transferredAt: string;
  [field: string]: unknown;
}

/** The full Order object, as `GET /v1/orders/…` and webhooks return it. */
export interface Order {
  transactionId: string;
  orderId: string;
  status: OrderStatus;
  description: string | null;
  source: OrderSource;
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
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  [field: string]: unknown;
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

/** Type of a webhook Event. */
export type WebhookEventType = Open<
  "order.review" | "order.paid" | "order.expired" | "order.cancelled"
>;

/** A webhook Event after its signature checks out. */
export interface WebhookEvent {
  /** Same on retries and resends: dedupe on it. */
  eventId: string;
  type: WebhookEventType;
  /** Mode of the Order. Check it when one endpoint takes both modes. */
  mode: Mode;
  createdAt: string;
  data: {
    /** The Order as it was when the Event happened, not when it was sent. */
    order: Order;
    [field: string]: unknown;
  };
  [field: string]: unknown;
}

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
  | "INTERNAL_ERROR"
>;
