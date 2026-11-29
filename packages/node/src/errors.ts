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

/** `429 RATE_LIMITED`. `retryAfterSeconds` comes from the `Retry-After` header. */
export class OhnPayRateLimitError extends OhnPayAPIError {
  readonly retryAfterSeconds: number | null;

  constructor(fields: ApiErrorFields & { retryAfterSeconds: number | null }) {
    super(fields);
    this.retryAfterSeconds = fields.retryAfterSeconds;
  }
}

/** A webhook did not pass `webhooks.verify`. Answer it with 400 and do not act on it. */
export class OhnPaySignatureError extends OhnPayError {}
