import { OhnPayInvalidRequestError } from "./errors.ts";
import type { HttpClient } from "./http.ts";
import { assertOrderAmounts } from "./money.ts";
import type {
  CreatedOrder,
  CreateOrderParams,
  Order,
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

/** Orders of the Merchant API: `ohnpay.orders`. */
export class Orders {
  readonly #http: HttpClient;
  readonly webhooks: OrderWebhooks;

  constructor(http: HttpClient) {
    this.#http = http;
    this.webhooks = new OrderWebhooks(http);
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

function assertPresent(field: string, value: unknown): void {
  if (typeof value === "string" && value !== "") return;

  throw new OhnPayInvalidRequestError(`${field} must be a non-empty string`);
}
