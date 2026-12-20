import type { Order, OrderStatus, Refund } from "ohnpay";
import { fail, ok, serverSignature, webhookHeader } from "../../node/test/helpers.ts";

export const API_KEY = "test_medusa";
export const SECRET_KEY = "secret-key";
export const WEBHOOK_SECRET = "webhook-secret";

/** An in-memory Merchant API: the order rules the provider relies on, and nothing else. */
export class FakeOhnpay {
  readonly orders = new Map<string, Order>();
  readonly bodies: Record<string, any>[] = [];
  readonly calls: string[] = [];
  /** Answer every request with this error until cleared. */
  failure: { status: number; code: string } | null = null;

  readonly #server: ReturnType<typeof Bun.serve>;

  constructor(port = 0) {
    this.#server = Bun.serve({
      port,
      hostname: "127.0.0.1",
      fetch: (request) => this.#answer(request),
    });
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${this.#server.port}/v1`;
  }

  stop(): void {
    this.#server.stop(true);
  }

  order(transactionId: unknown): Order {
    return this.orders.get(String(transactionId))!;
  }

  /** Move an Order as a customer's payment would. */
  setStatus(transactionId: unknown, status: OrderStatus, method = "BANK_SLIP"): Order {
    const order = this.order(transactionId);
    order.status = status;

    if (status === "PAID" || status === "REVIEW") {
      order.paidAt = status === "PAID" ? new Date().toISOString() : null;
      order.payment = {
        method,
        payOption: null,
        paidAmount: order.totalAmount,
        reference: `ref_${order.transactionId}`,
        senderBank: null,
        senderName: null,
        transferredAt: new Date().toISOString(),
      };
    }

    return order;
  }

  /** A signed webhook, as merchant-api's worker sends it. */
  webhook(order: Order, type = "order.paid", secret = WEBHOOK_SECRET, sentAt = Date.now()) {
    const body = JSON.stringify({
      eventId: `evt_${crypto.randomUUID()}`,
      type,
      mode: "test",
      createdAt: new Date(sentAt).toISOString(),
      data: { order },
    });

    return {
      body,
      headers: {
        "content-type": "application/json",
        "x-ohnpay-signature": webhookHeader(secret, body, Math.floor(sentAt / 1000)),
      },
    };
  }

  async #answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const body = await request.text();
    this.calls.push(`${request.method} ${url.pathname.replace(/txn_[^/]+/, ":id")}`);

    const expected = serverSignature(SECRET_KEY, {
      method: request.method,
      url,
      headers: request.headers,
      body,
    });
    if (request.headers.get("x-signature") !== expected) return fail(401, "INVALID_SIGNATURE");
    if (this.failure) return fail(this.failure.status, this.failure.code);

    const [, , , transactionId, action] = url.pathname.split("/");
    if (!transactionId) return this.#create(JSON.parse(body));

    const order = this.orders.get(transactionId);
    if (!order) return fail(404, "ORDER_NOT_FOUND");
    if (action === "cancel") return this.#cancel(order);
    if (action === "refunds") return this.#refund(order, JSON.parse(body));

    return ok(order);
  }

  #create(body: Record<string, any>): Response {
    this.bodies.push(body);

    const taken = [...this.orders.values()].some((order) => order.orderId === body.orderId);
    if (taken) return fail(409, "ORDER_ID_CONFLICT");

    const transactionId = `txn_${crypto.randomUUID()}`;
    const order = {
      transactionId,
      orderId: body.orderId,
      status: "PENDING",
      totalAmount: body.amount,
      metadata: body.metadata,
      payment: null,
      refunds: [],
      paidAt: null,
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
    } as unknown as Order;
    this.orders.set(transactionId, order);

    return ok({ ...order, paymentUrl: `https://sandbox-checkout.ohnpay.com/${transactionId}` }, 201);
  }

  #cancel(order: Order): Response {
    if (order.status !== "PENDING" && order.status !== "REVIEW") return fail(409, "INVALID_STATE");
    order.status = "CANCELLED";

    return ok(order);
  }

  #refund(order: Order, body: { amount: string }): Response {
    if (order.payment?.method !== "BEAM_CHECKOUT") return fail(409, "INVALID_STATE");

    const refund = {
      refundId: `rfd_${order.refunds.length}`,
      status: "PENDING",
      amount: body.amount,
      paymentReference: order.payment.reference,
    } as unknown as Refund;
    order.refunds.push(refund);

    return ok(refund, 202);
  }
}
