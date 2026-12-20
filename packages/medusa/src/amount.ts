import { MathBN, MedusaError } from "@medusajs/framework/utils";
import type { BigNumberInput } from "@medusajs/framework/types";

/** bignumber.js's ROUND_HALF_UP, the rounding shoppers expect of a price. */
const ROUND_HALF_UP = 4;

/**
 * Turn a Medusa amount into Ohnpay's 2-decimal string. Both count in baht, but
 * Medusa keeps fractions of a satang after tax and discounts (`107.1893`), and
 * nobody can transfer those, so the amount to pay is rounded here.
 */
export function toOhnpayAmount(amount: BigNumberInput): string {
  return MathBN.convert(amount).toFixed(2, ROUND_HALF_UP);
}

/** Refuse a cart in another currency: Ohnpay takes Thai baht only. */
export function assertBaht(currencyCode: string): void {
  if (currencyCode.toLowerCase() === "thb") return;

  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `Ohnpay takes THB only, not ${currencyCode.toUpperCase()}`,
  );
}
