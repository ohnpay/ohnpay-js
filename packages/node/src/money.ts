import { OhnPayInvalidRequestError } from "./errors.ts";
import type { CreateOrderParams, CreateRefundParams } from "./types.ts";

const AMOUNT_PATTERN = /^\d+\.\d{2}$/;

/** True for a 2-decimal amount string such as `"1500.00"`, the only form the API accepts. */
export function isAmount(value: unknown): value is string {
  return typeof value === "string" && AMOUNT_PATTERN.test(value);
}

/**
 * Refuse a bad amount before sending. The API would answer `VALIDATION_ERROR`
 * anyway; failing here points at the field and catches `500` passed as a number.
 * The SDK never rounds: `"10.005"` is the caller's bug, not something to fix silently.
 */
export function assertOrderAmounts(params: CreateOrderParams): void {
  assertAmount("amount", params.amount);
  assertAmount("fee", params.fee);

  params.products?.forEach((product, index) => {
    assertAmount(`products[${index}].pricePerUnit`, product.pricePerUnit);
  });
}

/** Same check for a Refund, whose `amount` is required. */
export function assertRefundAmount(params: CreateRefundParams): void {
  if (params.amount === undefined) {
    throw new OhnPayInvalidRequestError('amount is required, such as "200.00"');
  }

  assertAmount("amount", params.amount);
}

function assertAmount(field: string, value: unknown): void {
  if (value === undefined) return;
  if (isAmount(value)) return;

  throw new OhnPayInvalidRequestError(
    `${field} must be a string with 2 decimals, such as "1500.00"; got ${JSON.stringify(value)}`,
  );
}
