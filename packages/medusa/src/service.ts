import {
  AbstractPaymentProvider,
  MedusaError,
  PaymentActions,
  PaymentSessionStatus,
} from "@medusajs/framework/utils";
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  Logger,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types";
import { OhnPay, type CreateOrderParams, type Order, type OrderStatus } from "ohnpay";
import { assertBaht, toOhnpayAmount } from "./amount.ts";
import { hasCode, sessionInUseError, toMedusaError } from "./errors.ts";
import { assertOptions, modeOfKey, type OhnPayProviderOptions } from "./options.ts";
import { readString, sessionDataOf, type OhnPaySessionData } from "./session-data.ts";

/** Key in the Order's metadata that leads a webhook back to its Medusa payment session. */
const SESSION_METADATA_KEY = "medusaSessionId";

/**
 * Medusa answers a webhook before this provider sees it, then may process it late
 * (a queue, a restart). Refusing it by then would lose a payment Ohnpay was told
 * had arrived. A replay gains nothing: the Order is always read again from the API.
 */
const WEBHOOK_TOLERANCE_SECONDS = 24 * 60 * 60;

/** Statuses in which no money can arrive any more, so the Order may be left behind. */
const CLOSED_STATUSES = new Set<OrderStatus>(["EXPIRED", "CANCELLED"]);

interface ProviderCradle extends Record<string, unknown> {
  logger?: Logger;
}

/**
 * Ohnpay as a Medusa payment provider. A payment session is one Ohnpay Order; the
 * customer pays it at `data.paymentUrl`, and it is captured once Ohnpay reports it
 * `PAID`. There is no separate authorize step: the money is already in the
 * merchant's own account by then.
 */
export class OhnPayProviderService extends AbstractPaymentProvider<OhnPayProviderOptions> {
  static override identifier = "ohnpay";

  readonly #options: OhnPayProviderOptions;
  readonly #ohnpay: OhnPay;

  static override validateOptions(options: Record<string, unknown>): void {
    assertOptions(options);
  }

  constructor(cradle: ProviderCradle, options: OhnPayProviderOptions) {
    super(cradle, options);

    this.#options = options;
    this.#ohnpay = new OhnPay({
      apiKey: options.apiKey,
      secretKey: options.secretKey,
      ...(options.baseUrl ? { baseUrl: options.baseUrl } : {}),
    });

    if (process.env.NODE_ENV === "production" && modeOfKey(options.apiKey) === "test") {
      cradle.logger?.warn("Ohnpay runs with a Sandbox key: orders are placed without real money.");
    }
  }

  /** Create the Order of a new payment session. */
  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    // Medusa sets session_id itself, over anything the browser sent.
    const sessionId = readString(input.data, "session_id");
    if (!sessionId) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Ohnpay needs a payment session ID");
    }

    const data = await this.#createOrder(sessionId, sessionId, input);

    return {
      id: data.transactionId,
      status: PaymentSessionStatus.PENDING,
      data,
    };
  }

  /**
   * An Order's amount never changes, so a new amount means closing the Order and
   * creating another. Medusa also calls this when only the browser's own `client`
   * data changed, which needs nothing from Ohnpay.
   */
  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    assertBaht(input.currency_code);

    if (readString(input.data, "amount") === toOhnpayAmount(input.amount)) {
      return { data: input.data ?? {} };
    }

    const sessionId = readString(input.data, "sessionId") ?? input.context?.session_id;
    if (!sessionId) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Ohnpay needs a payment session ID");
    }

    await this.#closeOrder(input.data);

    const orderId = `${sessionId}-${crypto.randomUUID().slice(0, 8)}`;
    const data = await this.#createOrder(sessionId, orderId, input);

    return {
      status: PaymentSessionStatus.PENDING,
      data: {
        ...input.data,
        ...data,
      },
    };
  }

  /** Medusa drops the session, such as when the cart's total changed: close its Order first. */
  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    await this.#closeOrder(input.data);

    return { data: input.data ?? {} };
  }

  /**
   * Called when the cart is completed, by the storefront or after a webhook. Only a
   * `PAID` Order lets Medusa place the order; until then the cart stays open.
   */
  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const order = await this.#retrieveOrder(input.data);
    const sessionId = input.context?.session_id;

    if (sessionId && order.metadata?.[SESSION_METADATA_KEY] !== sessionId) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Ohnpay Order ${order.transactionId} belongs to another payment session`,
      );
    }

    return {
      status: sessionStatusOf(order.status),
      data: input.data ?? {},
    };
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const order = await this.#retrieveOrder(input.data);

    return {
      status: sessionStatusOf(order.status),
      data: input.data ?? {},
    };
  }

  /** Nothing to collect: a paid Order is money already in the merchant's account. */
  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const order = await this.#retrieveOrder(input.data);
    if (order.status === "PAID") return { data: input.data ?? {} };

    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Ohnpay Order ${order.transactionId} is ${order.status}, not PAID`,
    );
  }

  /** Refuses a paid Order: Medusa would show the payment as cancelled while the merchant holds the money. */
  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    await this.#closeOrder(input.data);

    return { data: input.data ?? {} };
  }

  /**
   * Ask the store's own Payment provider to give the money back. A transfer slip
   * has none, so it fails here and the merchant transfers the money back themselves.
   */
  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const transactionId = requireTransactionId(input.data);
    const idempotencyKey = input.context?.idempotency_key;

    try {
      await this.#ohnpay.orders.refunds.create(
        transactionId,
        { amount: toOhnpayAmount(input.amount) },
        idempotencyKey ? { idempotencyKey } : {},
      );
    } catch (error) {
      if (hasCode(error, "INVALID_STATE")) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "Ohnpay cannot refund this payment. A transfer with a slip is given back by the merchant from their own bank account.",
        );
      }
      throw toMedusaError("refund the payment", error);
    }

    return { data: input.data ?? {} };
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    const order = await this.#retrieveOrder(input.data);

    return {
      data: {
        ...input.data,
        status: order.status,
        paidAt: order.paidAt,
      },
    };
  }

  /**
   * Only `order.paid` moves a payment in Medusa. The signed body says which Order to
   * look at; the answer comes from reading that Order again.
   */
  async getWebhookActionAndData(
    payload: ProviderWebhookPayload["payload"],
  ): Promise<WebhookActionResult> {
    const mode = modeOfKey(this.#options.apiKey);
    const event = await this.#ohnpay.webhooks.verify(
      payload.rawData,
      signatureHeader(payload.headers),
      this.#options.webhookSecret,
      {
        toleranceSeconds: WEBHOOK_TOLERANCE_SECONDS,
        ...(mode ? { expectedMode: mode } : {}),
      },
    );

    if (event.type !== "order.paid") return { action: PaymentActions.NOT_SUPPORTED };

    // The store's endpoint also gets Orders made elsewhere, such as Payment Links.
    const { transactionId, metadata } = event.data.order;
    if (!metadata?.[SESSION_METADATA_KEY]) return { action: PaymentActions.NOT_SUPPORTED };

    const order = await this.#retrieveOrder({ transactionId });
    const sessionId = order.metadata?.[SESSION_METADATA_KEY];
    if (order.status !== "PAID" || typeof sessionId !== "string") {
      return { action: PaymentActions.NOT_SUPPORTED };
    }

    return {
      action: PaymentActions.SUCCESSFUL,
      data: {
        session_id: sessionId,
        // Not paidAmount: a merchant who approves a short transfer accepts it as the full price.
        amount: Number(order.totalAmount),
      },
    };
  }

  async #createOrder(
    sessionId: string,
    orderId: string,
    input: Pick<InitiatePaymentInput, "amount" | "currency_code">,
  ): Promise<OhnPaySessionData> {
    assertBaht(input.currency_code);

    const params: CreateOrderParams = {
      orderId,
      amount: toOhnpayAmount(input.amount),
      metadata: { [SESSION_METADATA_KEY]: sessionId },
      ...orderOptions(this.#options),
    };

    try {
      const order = await this.#ohnpay.orders.create(params);

      return sessionDataOf(sessionId, order);
    } catch (error) {
      throw toMedusaError("create the payment", error);
    }
  }

  async #retrieveOrder(data: Record<string, unknown> | undefined): Promise<Order> {
    const transactionId = requireTransactionId(data);

    try {
      return await this.#ohnpay.orders.retrieve(transactionId);
    } catch (error) {
      throw toMedusaError("read the payment", error);
    }
  }

  /**
   * Make sure no money can still arrive for a session Medusa is about to drop, or
   * throw. The Order is read first because Ohnpay also lets a merchant cancel one in
   * `REVIEW`, when the customer has already transferred.
   */
  async #closeOrder(data: Record<string, unknown> | undefined): Promise<void> {
    const transactionId = readString(data, "transactionId");
    if (!transactionId) return;

    try {
      const order = await this.#ohnpay.orders.retrieve(transactionId);
      if (isSafeToLeave(order)) return;
      if (order.status !== "PENDING") {
        throw sessionInUseError(`its Order is ${order.status}`);
      }

      await this.#ohnpay.orders.cancel(transactionId);
    } catch (error) {
      // An Order of another store or mode, after the keys changed: not ours to close.
      if (hasCode(error, "ORDER_NOT_FOUND")) return;
      if (MedusaError.isMedusaError(error)) throw error;

      throw sessionInUseError(toMedusaError("close its Order", error).message);
    }
  }
}

/** The merchant's options that go into every Order. */
function orderOptions(options: OhnPayProviderOptions): Partial<CreateOrderParams> {
  const { redirectUrl, paymentMethods, expiresIn, description } = options;

  return {
    ...(redirectUrl ? { redirectUrl } : {}),
    ...(paymentMethods ? { paymentMethods } : {}),
    ...(expiresIn ? { expiresIn } : {}),
    ...(description ? { description } : {}),
  };
}

/**
 * Medusa's word for an Order's status. `VERIFYING` and `REVIEW` stay pending: the
 * customer sent a slip, but nobody has confirmed the payment.
 */
function sessionStatusOf(status: OrderStatus): PaymentSessionStatus {
  if (status === "PAID") return PaymentSessionStatus.CAPTURED;
  if (CLOSED_STATUSES.has(status)) return PaymentSessionStatus.CANCELED;

  return PaymentSessionStatus.PENDING;
}

/** Closed without payment, or paid and given back in full. */
function isSafeToLeave(order: Order): boolean {
  if (CLOSED_STATUSES.has(order.status)) return true;
  if (order.status !== "PAID" || !order.payment) return false;

  const reference = order.payment.reference;
  const refunded = order.refunds
    .filter((refund) => refund.paymentReference === reference && refund.status !== "FAILED")
    .reduce((total, refund) => total + toSatang(refund.amount), 0);

  return refunded >= toSatang(order.payment.paidAmount);
}

/** Whole satang of a 2-decimal amount, so sums stay exact. */
function toSatang(amount: string): number {
  return Number(amount.replace(".", ""));
}

function requireTransactionId(data: Record<string, unknown> | undefined): string {
  const transactionId = readString(data, "transactionId");
  if (transactionId) return transactionId;

  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    "The payment session has no Ohnpay Transaction ID",
  );
}

function signatureHeader(headers: Record<string, unknown>): string | undefined {
  const header = headers["x-ohnpay-signature"];

  return typeof header === "string" ? header : undefined;
}
