import type { ApiErrorCode } from "./types.ts";

/** Base class of every error this SDK throws, so one `instanceof` catches them all. */
export class OhnPayError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** The request was refused before it was sent, e.g. an amount that is not a 2-decimal string. */
export class OhnPayInvalidRequestError extends OhnPayError {}

/** The request never got an answer: network failure or timeout. Safe to retry for `GET` and `orders.create`. */
export class OhnPayConnectionError extends OhnPayError {}

/** Details of an error answer, from the envelope `{ success: false, error: { … } }`. */
export interface ApiErrorFields {
  status: number;
  code: ApiErrorCode;
  message: string;
  requestId: string | null;
  /** Field errors of `VALIDATION_ERROR`; whatever else the API sends for other codes. */
  details: unknown;
}

/** The Merchant API answered with an error. `requestId` is what Ohnpay support asks for. */
export class OhnPayAPIError extends OhnPayError {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly requestId: string | null;
  readonly details: unknown;

  constructor(fields: ApiErrorFields) {
    super(fields.message);
    this.status = fields.status;
    this.code = fields.code;
    this.requestId = fields.requestId;
    this.details = fields.details;
  }
}

/**
 * `401 INVALID_SIGNATURE`. The API does not say which part is wrong: the API key,
 * the secret key, a key of the other mode, or a clock more than 5 minutes off.
 */
export class OhnPayAuthenticationError extends OhnPayAPIError {}

/**
 * `403`: the API key may not do this. For `orders.refunds.create` the code is
 * `REFUNDS_NOT_ALLOWED`: the Owner has not turned refunds on for this key in the
 * Merchant portal, or the key is a Partner's, which never refunds for a store.
 */
export class OhnPayPermissionError extends OhnPayAPIError {}

/**
 * `409`: the request clashes with what Ohnpay already has. `code` tells which:
 * `IDEMPOTENCY_KEY_CONFLICT` (the key was used with another body),
 * `ORDER_ID_CONFLICT`, `INVALID_STATE` or `MERCHANT_CLOSED`. Sending it again unchanged will not help.
 */
export class OhnPayConflictError extends OhnPayAPIError {}

/** `429 RATE_LIMITED`. `retryAfterSeconds` comes from the `Retry-After` header. */
export class OhnPayRateLimitError extends OhnPayAPIError {
  readonly retryAfterSeconds: number | null;

  constructor(fields: ApiErrorFields & { retryAfterSeconds: number | null }) {
    super(fields);
    this.retryAfterSeconds = fields.retryAfterSeconds;
  }
}

/**
 * `429 REFUND_LIMIT_EXCEEDED`: this Refund would take the API key past the daily
 * limit the Owner set, counted per Thai calendar day (Asia/Bangkok).
 * `retryAfterSeconds` is the time until that day ends. The SDK never retries it
 * by itself: refunding later, or from the Merchant portal, is your decision.
 */
export class OhnPayRefundLimitError extends OhnPayRateLimitError {}

/** A webhook did not pass `webhooks.verify`. Answer it with 400 and do not act on it. */
export class OhnPaySignatureError extends OhnPayError {}
