/**
 * `ohnpay`: Server SDK for the Ohnpay Merchant API.
 *
 * Ohnpay verifies payments that go straight to the merchant's own account; it
 * never holds money. Confirm an Order from your server, with `orders.retrieve`
 * or a webhook that passed `webhooks.verify`, never from the browser.
 *
 * Developer Apps connect to stores with `OhnPayOAuth` and call the same API
 * with `new OhnPay({ accessToken, mode })`.
 */
import { OhnPay } from "./client.ts";

export {
  OhnPay,
  BASE_URLS,
  type OhnPayOptions,
  type ApiKeyOptions,
  type AccessTokenOptions,
  type ClientOptionsBase,
} from "./client.ts";
export {
  OhnPayOAuth,
  AUTH_URLS,
  type OhnPayOAuthOptions,
  type AuthorizeUrlParams,
  type AuthorizationRequest,
  type AuthorizationChecks,
  type OAuthCallback,
} from "./oauth.ts";
export type { ModeName } from "./runtime.ts";
export {
  OhnPayError,
  OhnPayInvalidRequestError,
  OhnPayConnectionError,
  OhnPayAPIError,
  OhnPayAuthenticationError,
  OhnPayPermissionError,
  OhnPayConflictError,
  OhnPayRateLimitError,
  OhnPayRefundLimitError,
  OhnPaySignatureError,
  OhnPayOAuthError,
  type ApiErrorFields,
  type OAuthErrorFields,
} from "./errors.ts";
export { signRequest, type SignedParts } from "./http.ts";
export { importHmacKey } from "./crypto.ts";
export { isAmount } from "./money.ts";
export { Orders, OrderRefunds, OrderWebhooks } from "./orders.ts";
export { PayOptions } from "./pay-options.ts";
export {
  verifyWebhook,
  verifyAppWebhook,
  Webhooks,
  type RawBody,
  type VerifyWebhookOptions,
} from "./webhooks.ts";
export { VERSION } from "./version.ts";
export type * from "./types.ts";

export default OhnPay;
