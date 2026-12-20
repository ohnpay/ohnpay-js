import type { CreatedOrder } from "ohnpay";

/**
 * What the provider keeps in the payment session's `data`. The Store API shows it
 * to the customer's browser, so it never holds a key. Every field is written by
 * the provider on creation, so a value the browser sent under the same name is lost.
 */
export interface OhnPaySessionData extends Record<string, unknown> {
  /** Medusa's payment session the Order pays for. */
  sessionId: string;
  transactionId: string;
  /** Send the customer here to pay. */
  paymentUrl: string;
  /** Amount to pay in baht, such as `"1500.00"`. */
  amount: string;
  /** When the time to pay runs out. Create a new payment session after it. */
  expiresAt: string;
}

/** Session data of an Order that was just created. */
export function sessionDataOf(sessionId: string, order: CreatedOrder): OhnPaySessionData {
  return {
    sessionId,
    transactionId: order.transactionId,
    paymentUrl: order.paymentUrl,
    amount: order.totalAmount,
    expiresAt: order.expiresAt,
  };
}

/** A string field of untyped session data, or `undefined` when it is missing or empty. */
export function readString(
  data: Record<string, unknown> | undefined,
  field: string,
): string | undefined {
  const value = data?.[field];

  return typeof value === "string" && value !== "" ? value : undefined;
}
