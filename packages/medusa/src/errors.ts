import { MedusaError } from "@medusajs/framework/utils";
import {
  OhnPayAPIError,
  OhnPayAuthenticationError,
  OhnPayConnectionError,
  OhnPayRateLimitError,
} from "ohnpay";

/** Codes the merchant or customer can act on: the request was understood and refused. */
const INVALID_DATA_CODES = new Set(["VALIDATION_ERROR", "AMOUNT_MISMATCH"]);

/** True for an Ohnpay API error with this code. */
export function hasCode(error: unknown, code: string): boolean {
  return error instanceof OhnPayAPIError && error.code === code;
}

/**
 * Wrap an SDK error as a `MedusaError`, so Medusa answers the right status and logs
 * the request ID Ohnpay support asks for.
 */
export function toMedusaError(action: string, error: unknown): MedusaError {
  if (MedusaError.isMedusaError(error)) return error as MedusaError;

  const reason = error instanceof Error ? error.message : String(error);
  const requestId = error instanceof OhnPayAPIError ? error.requestId : null;
  const suffix = requestId ? ` (requestId ${requestId})` : "";

  return new MedusaError(errorType(error), `Ohnpay could not ${action}: ${reason}${suffix}`);
}

function errorType(error: unknown): string {
  if (error instanceof OhnPayAuthenticationError) return MedusaError.Types.UNEXPECTED_STATE;
  if (error instanceof OhnPayRateLimitError) return MedusaError.Types.UNEXPECTED_STATE;
  if (error instanceof OhnPayConnectionError) return MedusaError.Types.UNEXPECTED_STATE;

  if (error instanceof OhnPayAPIError) {
    if (INVALID_DATA_CODES.has(error.code)) return MedusaError.Types.INVALID_DATA;
    if (error.status < 500) return MedusaError.Types.NOT_ALLOWED;
  }

  return MedusaError.Types.UNEXPECTED_STATE;
}

/**
 * The payment session must stay: its Order is paid, being checked, or cannot be
 * proved closed. Medusa only logs other errors of a session delete and then changes
 * the cart's total anyway; this code is the one that stops it.
 */
export function sessionInUseError(reason: string): MedusaError {
  return new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    `The Ohnpay payment cannot be replaced: ${reason}`,
    MedusaError.Codes.PAYMENT_SESSION_ALREADY_PAID,
  );
}
