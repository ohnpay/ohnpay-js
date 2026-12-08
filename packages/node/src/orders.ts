import { OhnPayInvalidRequestError } from "./errors.ts";
import type { HttpClient } from "./http.ts";
import { assertOrderAmounts, assertRefundAmount } from "./money.ts";
import type {
  CreatedOrder,
  CreateOrderParams,
  CreateRefundOptions,
  CreateRefundParams,
  Order,
  Refund,
  ReviewOrderParams,
  WebhookDelivery,
  WebhookResend,
} from "./types.ts";

/** Webhook history of one Order: `ohnpay.orders.webhooks`. */
export class OrderWebhooks {
  readonly #http: HttpClient;

  constructor(http: HttpClient) {
    this.#http = http;
  }

  /** Every delivery attempt of the Order's Events, oldest first. */
  async list(transactionId: string): Promise<WebhookDelivery[]> {
    return this.#http.request({
      method: "GET",
      path: `${orderPath(transactionId)}/webhooks`,
      retryable: true,
    });
  }

  /**
   * Queue the Order's latest Event again (same `eventId`, same payload). Sent once,
   * with no automatic retry; the API allows 5 per minute per Order.
   */
  async resend(transactionId: string): Promise<WebhookResend> {
    return this.#http.request({
      method: "POST",
      path: `${orderPath(transactionId)}/webhooks/resend`,
      retryable: false,
    });
  }
}

/** Longest `Idempotency-Key` the API takes. */
const IDEMPOTENCY_KEY_MAX_LENGTH = 255;

/** Visible ASCII only, as the API requires of `Idempotency-Key`. */
const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7e]+$/;

/**
 * Refunds of an Order: `ohnpay.orders.refunds`. Read them on the Order
 * (`refunds`, `refundedAmount`); this asks for a new one.
 */
export class OrderRefunds {
  readonly #http: HttpClient;

  constructor(http: HttpClient) {
    this.#http = http;
  }

  /**
   * Ask the store's own Payment provider to give a payment back. Works only for
   * a payment made through that provider on a channel it refunds by API (never a
   * slip), and only with an API key the Owner turned refunds on for in the
   * Merchant portal, within the daily limit set there. Every call sends the Owner
   * an Alert.
   *
   * Answers the Refund as `PENDING`: the provider confirms it later. Learn the
   * result from a verified `order.refunded` webhook or `orders.retrieve`.
   *
   * Retried safely through `Idempotency-Key`. Pass your own `idempotencyKey` and
   * reuse it whenever you send the same refund again, even after a restart.
   */
  async create(
    transactionId: string,
    params: CreateRefundParams,
    options: CreateRefundOptions = {},
  ): Promise<Refund> {
    assertRefundAmount(params);

    const idempotencyKey = options.idempotencyKey ?? crypto.randomUUID();
    assertIdempotencyKey(idempotencyKey);

    return this.#http.request({
      method: "POST",
      path: `${orderPath(transactionId)}/refunds`,
      body: params,
      headers: { "Idempotency-Key": idempotencyKey },
      // One key for every attempt of this call: a retry finds the first Refund instead of making a second.
      retryable: true,
    });
  }
}

/** Orders of the Merchant API: `ohnpay.orders`. */
export class Orders {
  readonly #http: HttpClient;
  readonly webhooks: OrderWebhooks;
  readonly refunds: OrderRefunds;

  constructor(http: HttpClient) {
    this.#http = http;
    this.webhooks = new OrderWebhooks(http);
    this.refunds = new OrderRefunds(http);
  }

  /**
   * Create an Order and its `paymentUrl`. Sending the same `orderId` with the same
   * body returns the same Order, which is why this call retries safely; a
   * different body gets `409 ORDER_ID_CONFLICT`.
   */
  async create(params: CreateOrderParams): Promise<CreatedOrder> {
    assertOrderAmounts(params);

    return this.#http.request({
      method: "POST",
      path: "/orders",
      body: params,
      retryable: true,
    });
  }

  /** Read an Order by Transaction ID. Confirm payment with this before you ship. */
  async retrieve(transactionId: string): Promise<Order> {
    return this.#http.request({
      method: "GET",
      path: orderPath(transactionId),
      retryable: true,
    });
  }

  /** Read an Order by your own Order ID, when the Transaction ID was lost. */
  async retrieveByOrderId(orderId: string): Promise<Order> {
    assertPresent("orderId", orderId);

    return this.#http.request({
      method: "GET",
      path: "/orders",
      query: { orderId },
      retryable: true,
    });
  }

  /**
   * Cancel an Order in `PENDING` or `REVIEW`. Cancelling in `REVIEW` means the
   * customer already transferred: refund them outside Ohnpay.
   */
  async cancel(transactionId: string): Promise<Order> {
    return this.#http.request({
      method: "POST",
      path: `${orderPath(transactionId)}/cancel`,
      retryable: false,
    });
  }

  /** Decide an Order in `REVIEW`: a real slip whose amount did not match. */
  async review(transactionId: string, params: ReviewOrderParams): Promise<Order> {
    return this.#http.request({
      method: "POST",
      path: `${orderPath(transactionId)}/review`,
      body: params,
      retryable: false,
    });
  }
}

function orderPath(transactionId: string): string {
  assertPresent("transactionId", transactionId);

  return `/orders/${encodeURIComponent(transactionId)}`;
}

function assertIdempotencyKey(value: unknown): void {
  const valid = typeof value === "string"
    && value.length <= IDEMPOTENCY_KEY_MAX_LENGTH
    && IDEMPOTENCY_KEY_PATTERN.test(value);
  if (valid) return;

  throw new OhnPayInvalidRequestError(
    `idempotencyKey must be 1 to ${IDEMPOTENCY_KEY_MAX_LENGTH} visible ASCII characters`,
  );
}

function assertPresent(field: string, value: unknown): void {
  if (typeof value === "string" && value !== "") return;

  throw new OhnPayInvalidRequestError(`${field} must be a non-empty string`);
}
