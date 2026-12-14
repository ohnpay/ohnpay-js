import type { ApiErrorCode, OAuthErrorCode } from "./types.ts";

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
 * `401`. With an API key the code is `INVALID_SIGNATURE`, and the API does not
 * say which part is wrong: the API key, the secret key, a key of the other mode,
 * or a clock more than 5 minutes off. With an App's access token it is
 * `INVALID_TOKEN`, whatever the reason: expired, revoked by the store, the App
 * suspended, or a token of the other mode.
 */
export class OhnPayAuthenticationError extends OhnPayAPIError {}

/**
 * `403`: the caller may not do this. For `orders.refunds.create` with an API key
 * the code is `REFUNDS_NOT_ALLOWED`: the Owner has not turned refunds on for this
 * key in the Merchant portal, or the key is a Partner's, which never refunds for
 * a store. With an App's access token it is `INSUFFICIENT_SCOPE`: the store did
 * not grant a scope this call needs, or no scope allows it (refunds, review).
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

/** Details of an OAuth error, from the token endpoint or the redirect back to the App. */
export interface OAuthErrorFields {
  code: OAuthErrorCode;
  /** `error_description` of the answer, for the developer, not the store. */
  description: string | null;
  /** HTTP status of the token endpoint; `null` for an error in the redirect back or found by the SDK. */
  status: number | null;
}

/**
 * The OAuth flow of an App failed. `code` is the OAuth error code:
 *
 * - `invalid_state`: the redirect back has no `state`, or not the one saved for
 *   this browser, or none was saved. Never exchange the code: answer 400.
 * - `access_denied`: the Owner declined, or the App cannot connect more stores.
 * - `invalid_grant`: the code or refresh token is used, expired or revoked. For a
 *   refresh token the store must connect the App again.
 * - `invalid_client`: wrong Client ID or Client Secret, or those of the other mode.
 */
export class OhnPayOAuthError extends OhnPayError {
  readonly code: OAuthErrorCode;
  readonly description: string | null;
  readonly status: number | null;

  constructor(fields: OAuthErrorFields) {
    super(fields.description === null ? fields.code : `${fields.code}: ${fields.description}`);
    this.code = fields.code;
    this.description = fields.description;
    this.status = fields.status;
  }
}
