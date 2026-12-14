# ohnpay

Server SDK for the Ohnpay Merchant API, for stores and for developer Apps that work for many stores. Runs on Node 18+, Bun, Deno and Cloudflare Workers, with zero dependencies.

Ohnpay verifies payments that customers make straight to the merchant's own account and reports the result. It never receives or holds the money.

Full documentation: [docs.ohnpay.com](https://docs.ohnpay.com)

> Confirm an Order from your server only: call `orders.retrieve()` or use a webhook that passed `verifyWebhook()`. Never trust a status sent from the browser.

## Install

```bash
npm install ohnpay
```

## Usage

```ts
import OhnPay from "ohnpay";

const ohnpay = new OhnPay({
  apiKey: process.env.OHNPAY_API_KEY!, // live_… or test_…
  secretKey: process.env.OHNPAY_SECRET_KEY!,
});

const order = await ohnpay.orders.create({
  orderId: "A001", // Unique per merchant. Resending the same body returns the same Order
  amount: "500.00", // Always a string with 2 decimals
  description: "2 T-shirts",
  redirectUrl: "https://shop.example/orders/A001",
  paymentMethods: ["SLIP", "PROMPTPAY_QR", "CARD"], // Leave out for slip upload only
});
// Send order.paymentUrl to the customer, or open it with @ohnpay/js

const current = await ohnpay.orders.retrieve(order.transactionId);
if (current.status === "PAID" && current.totalAmount === "500.00") {
  // Confirm the order in your system. Make this safe to run twice so goods ship only once
}
```

## Payment options

`paymentMethods` names what the customer does, not the provider. In the Dashboard, on the **Payment channels** page, the merchant picks which provider takes each option, so switching providers needs no code change.

| Value | What the customer does |
|---|---|
| `SLIP` | Transfers to the merchant's account and attaches the slip |
| `PROMPTPAY_QR` | Scans a PromptPay QR. Confirmed automatically, no slip needed |
| `TRUEMONEY_WALLET` | Pays from a TrueMoney Wallet. Confirmed automatically. Must be sent with `SLIP` |
| `CARD`, `CARD_INSTALLMENTS`, `E_WALLET`, `MOBILE_BANKING`, `BUY_NOW_PAY_LATER` | Pays on the page of a provider the merchant connected, which shows only the options the Order asks for |

An option the merchant cannot take yet throws `OhnPayAPIError` with `code` `VALIDATION_ERROR`. To avoid that, ask first with `payOptions.list()` and build `paymentMethods` from the answer instead of a fixed list:

```ts
const { acceptingOrders, limits, payOptions } = await ohnpay.payOptions.list();
// acceptingOrders: false while the store is closed: orders.create throws MERCHANT_CLOSED
// limits: { minTotalAmount: "0.01", maxTotalAmount: "49999.99" }
// payOptions: [{ option: "SLIP", requires: [] }, { option: "TRUEMONEY_WALLET", requires: ["SLIP"] }, ...]

const wanted = ["PROMPTPAY_QR", "TRUEMONEY_WALLET"];
const paymentMethods = payOptions
  .filter((entry) => wanted.includes(entry.option))
  .flatMap((entry) => [...entry.requires, entry.option]);
```

The answer changes when the merchant edits accounts or providers in the Dashboard, so read it again rather than storing it for good; caching it for a few minutes is fine. Skip any `option` you do not know: new ones may appear without a new API version. The old values `BANK_SLIP`, `BEAM_CHECKOUT` and `FEELFREEPAY_QR` still work but are deprecated. A paid Order has `payment.payOption` (how the customer paid) and `payment.method` (who verified it).

## Refunds

`orders.refunds.create()` asks the store's own Payment provider to give a payment back. The money goes from the store's account at the provider back to the customer. It never passes through Ohnpay.

- It works only for a payment made through a provider the store connected, on a channel that provider refunds by API. Each provider's own rules apply. For example, Beam refunds part of a payment only for `CARD`; for other channels, send the whole amount. A transfer slip can never be refunded this way, because the money sits in the store's bank account.
- Refunds are off for every API key. In the Merchant portal, the Owner turns them on for one key at a time and sets that key's daily limit. Each refund made through the API sends the Owner an Alert.
- The answer is a `PENDING` Refund. The provider confirms it later. The Order's `status` stays `PAID`; read `refunds` and `refundedAmount` on the Order.

```ts
const refund = await ohnpay.orders.refunds.create(
  order.transactionId,
  { amount: "200.00" }, // A 2-decimal string. Add paymentReference to refund a duplicate payment
  { idempotencyKey: `refund-${myRefund.id}` }, // Reuse the same key whenever you retry this refund
);
// refund.status === "PENDING"

// Later, from your server: a verified order.refunded webhook, or
const current = await ohnpay.orders.retrieve(order.transactionId);
current.refunds; // [{ refundId, status: "SUCCEEDED", amount: "200.00", ... }]
current.refundedAmount; // "200.00", compare with current.payment.paidAmount
```

`Idempotency-Key` is required. The same key with the same body returns the same Refund, so retrying never refunds twice. The same key with a different body throws `OhnPayConflictError` (`IDEMPOTENCY_KEY_CONFLICT`). If you leave `idempotencyKey` out, the SDK makes one with `crypto.randomUUID()`. That key only covers the SDK's own retries of this one call, so pass your own key if your code might send the same refund again.

## Receipts

When the store turns on receipts in the Merchant portal, it issues its own receipt to the customer through Ohnpay for each `PAID` Order. The Order then carries it as `receipt`:

```ts
const order = await ohnpay.orders.retrieve(transactionId);
order.receipt; // { number: "RC-2026-000001", url: "https://api.ohnpay.com/receipts/…pdf?expires=…&signature=…" }
```

- `receipt` is `null` while the receipt is being issued (usually a few seconds), when receipts are off, and for an Order that is not paid. Responses from before receipts have no `receipt` field; treat that like `null`.
- `url` opens the PDF without an API key and works for 30 days. Ohnpay signs a new link on every Order read and every webhook Delivery, so fetch the Order again when you need a link. Do not store it or build your own. It is `null` when Ohnpay cannot sign links for that mode.
- `order.paid` waits up to 2 minutes for the receipt. If it is not ready by then, the Event has `receipt: null`; read it later with `orders.retrieve()`. Retries and resends carry the current receipt, so after the store reissues one in the Merchant portal you get the new number.

## Webhooks

```ts
import { verifyWebhook, OhnPaySignatureError } from "ohnpay";

export async function POST(request: Request) {
  const rawBody = await request.text(); // Read the raw body. Do not parse it first
  try {
    const event = await verifyWebhook(
      rawBody,
      request.headers.get("x-ohnpay-signature"),
      process.env.OHNPAY_WEBHOOK_SECRET!, // Not the same value as the secret key
      { expectedMode: "live" },
    );
    // Deduplicate by event.eventId, then call orders.retrieve again before shipping
    return new Response(null, { status: 200 });
  } catch (error) {
    if (error instanceof OhnPaySignatureError) return new Response(null, { status: 400 });
    throw error;
  }
}
```

- `order.refunded` is sent when a Refund becomes `SUCCEEDED`. The Order's `status` does not change (usually `PAID`). Answer `2xx` to event types you do not know.
- Each mode has its own webhook secret. If one endpoint receives both Live and Sandbox, verify with the secret of that mode and check `event.mode`.
- Answer `2xx` within 9 seconds. Do slow work after you answer.

## Apps (OAuth)

A developer who builds for many stores, such as a shop plugin, a POS or an ERP, creates an App at [developer.ohnpay.com](https://developer.ohnpay.com) and gets a Client ID and a Client Secret for each mode. A store's Owner connects the App on Ohnpay's consent page. The App then calls the Merchant API for that store with an access token instead of an API key. The store never hands over an API key or a password, and can revoke the App at any time.

```ts
import OhnPay, { OhnPayOAuth, OhnPayOAuthError } from "ohnpay";

const oauth = new OhnPayOAuth({
  clientId: process.env.OHNPAY_CLIENT_ID!,
  clientSecret: process.env.OHNPAY_CLIENT_SECRET!,
  mode: "test", // "live" with the Live Client ID and Secret
  redirectUri: "https://plugin.example/ohnpay/callback", // Exactly as registered for this mode
});

// 1. The store clicks "Connect to Ohnpay" in your system
const { url, state, codeVerifier } = await oauth.authorizeUrl({
  scopes: ["orders:write", "orders:read", "webhooks:receive", "offline_access"],
});
session.ohnpay = { state, codeVerifier }; // Server-side session or encrypted HttpOnly cookie, never a URL
return Response.redirect(url);

// 2. GET /ohnpay/callback
let tokens;
try {
  tokens = await oauth.exchangeCode(request.url, session.ohnpay); // Checks state first
} catch (error) {
  if (error instanceof OhnPayOAuthError) return new Response(error.code, { status: 400 }); // invalid_state, access_denied, ...
  throw error;
}
delete session.ohnpay;
await saveConnection(shop.id, tokens); // accessToken, refreshToken, expiresAt, scopes

// 3. Call the API for that store
const ohnpay = new OhnPay({ accessToken: tokens.accessToken, mode: "test" });
const order = await ohnpay.orders.create({ orderId: "A001", amount: "500.00" });
```

- `exchangeCode` checks `state` before anything else. It throws `OhnPayOAuthError` with `invalid_state` when the redirect back carries no `state` or another one, or when the session lost the saved one. Do not catch that and exchange the code anyway: the check stops someone from connecting their own store to another person's account in your system.
- Always ask for `offline_access`. Without it there is no refresh token, and the Owner must approve again every time the access token expires.
- The Owner allows every scope you ask for or none, so ask only for the scopes your App uses.
- Only the store's Owner can connect an App, and on Live they confirm with two-factor authentication. The Owner picks the store on Ohnpay's page, so connect one store per authorization.
- An App may send `embedOrigin` to `orders.create`: the origin the Customer is buying on, where that Order's checkout may be embedded even if the store never added it to its Allowed origins. A store's own API key cannot send it.
- Use one `OhnPayOAuth` per mode. Live and Sandbox have their own Client ID, Client Secret and tokens, and a token of one mode never works in the other.

### Refreshing tokens

An access token works for 15 minutes (`tokens.expiresAt`). Get the next one with `oauth.refresh()`, then create a new `OhnPay` client with it:

```ts
const next = await oauth.refresh(connection.refreshToken);
await saveConnection(shop.id, next); // Save first: the old refresh token no longer works
```

Read these rules before you write your refresh code. Getting them wrong disconnects the store:

- **Every refresh returns a new refresh token, and the old one stops working at once.** Save the new tokens before you use the new access token. If you lose them, the Owner must connect the App again.
- **Never refresh the same connection twice at the same time.** Using a refresh token a second time makes Ohnpay revoke every token of that App connection, and the Owner must connect again. Two web requests or two workers that both see an expired token and both refresh will do exactly that. Hold a lock per connection, for example `SELECT … FOR UPDATE` on its row. Once you hold it, read the tokens again, because another process may have refreshed already. Refresh only if still needed, save, then release the lock. Within one process, `refresh()` calls with the same token share one request, but that does not protect you across processes or servers.
- The SDK never retries a token request. If `refresh()` throws `OhnPayConnectionError`, Ohnpay may or may not have used the token. Try once more with the same refresh token. If that throws `invalid_grant`, the store must connect again.
- Each refresh token expires 90 days after it was issued. Refresh at least once in that time, even for a quiet store.
- `invalid_grant` from `refresh()` means the token was used already, expired, or the store revoked the App. Stop calling for that store and ask its Owner to connect again.

### What an App can do

| Scope | Allows |
|---|---|
| `orders:write` | `orders.create`, `payOptions.list`, `orders.cancel` |
| `orders:read` | `orders.retrieve`, `orders.retrieveByOrderId`, `orders.webhooks.list` |
| `webhooks:receive` | Events of the App's Orders at this store go to the App's webhook. With `orders:read`, also `orders.webhooks.resend` |
| `offline_access` | A refresh token |

- An App sees only the Orders it created. Any other Order of the store, including those made with the store's API keys, answers `404 ORDER_NOT_FOUND`. `orderId` is unique per store and per creator, so the store's own `A001` and the App's `A001` are different Orders.
- No scope allows refunds or `orders.review`; they answer `403 INSUFFICIENT_SCOPE`. Receiving accounts, API keys, webhook endpoints, members and store settings are not in the Merchant API at all.
- An App cannot send `webhookUrl` to `orders.create` (`400 VALIDATION_ERROR`). Its Events go to the webhook registered for the App.
- A token that has expired, was revoked, belongs to a suspended App or to the other mode throws `OhnPayAuthenticationError` with `code` `INVALID_TOKEN`. Refresh once. If the refresh throws `invalid_grant` or the new token gets `INVALID_TOKEN` too, the connection is gone.
- Never send an API key and an access token together. `new OhnPay()` refuses both, and the API answers `401 INVALID_TOKEN`.

### The App's webhook

Set one webhook URL per mode for the App at developer.ohnpay.com. Its secret covers every store, so each Event also carries `merchantId` and `appConnectionId`, which are signed with the rest. Verify it with `verifyAppWebhook`:

```ts
import { verifyAppWebhook, OhnPaySignatureError } from "ohnpay";

export async function POST(request: Request) {
  let event;
  try {
    event = await verifyAppWebhook(
      await request.text(), // The raw body. Do not parse it first
      request.headers.get("x-ohnpay-signature"),
      process.env.OHNPAY_APP_WEBHOOK_SECRET!, // The App's secret for this mode
      { expectedMode: "live" },
    );
  } catch (error) {
    if (error instanceof OhnPaySignatureError) return new Response(null, { status: 400 });
    throw error;
  }

  if (event.type === "app_connection.revoked") {
    await forgetConnection(event.appConnectionId); // Its tokens no longer work
  } else if (event.type === "order.paid") {
    // Deduplicate by event.eventId, then confirm with orders.retrieve using this store's token
  }
  return new Response(null, { status: 200 });
}
```

- The App gets Events only of Orders it created, and only from stores that granted `webhooks:receive`. The store's own webhook endpoints get the same Events.
- `app_connection.revoked` arrives whatever scopes the store granted, and it has no Order: check `event.type` before you read `event.data.order`.
- The token answer does not say which store it is for. To match an Event to one of your connections, look up the `transactionId` you saved when you created the Order, and keep that Event's `merchantId` and `appConnectionId` with the connection. `app_connection.revoked` carries only those two.

## API

| Method | Endpoint |
|---|---|
| `orders.create(params)` | `POST /v1/orders` |
| `orders.retrieve(transactionId)` | `GET /v1/orders/{transactionId}` |
| `orders.retrieveByOrderId(orderId)` | `GET /v1/orders?orderId=` |
| `orders.cancel(transactionId)` | `POST /v1/orders/{transactionId}/cancel` |
| `orders.review(transactionId, { decision, note })` | `POST /v1/orders/{transactionId}/review` |
| `orders.refunds.create(transactionId, { amount, paymentReference? }, { idempotencyKey? })` | `POST /v1/orders/{transactionId}/refunds` |
| `orders.webhooks.list(transactionId)` | `GET /v1/orders/{transactionId}/webhooks` |
| `orders.webhooks.resend(transactionId)` | `POST /v1/orders/{transactionId}/webhooks/resend` |
| `payOptions.list()` | `GET /v1/pay-options` |
| `oauth.authorizeUrl({ scopes })` | `GET https://auth.ohnpay.com/oauth2/auth`, opened in the Owner's browser |
| `oauth.exchangeCode(callback, { state, codeVerifier })` | `POST https://auth.ohnpay.com/oauth2/token` (`authorization_code`) |
| `oauth.refresh(refreshToken)` | `POST https://auth.ohnpay.com/oauth2/token` (`refresh_token`) |

Sandbox uses `sandbox-api.ohnpay.com` and `sandbox-auth.ohnpay.com`. With `new OhnPay({ accessToken, mode })`, every Merchant API call sends `Authorization: Bearer` instead of `X-Api-Key`, `X-Timestamp` and `X-Signature`.

## Errors

| Class | Thrown when |
|---|---|
| `OhnPayInvalidRequestError` | The SDK rejects the input before sending, for example an amount that is not a 2-decimal string |
| `OhnPayAPIError` | The API returned an error. Has `status`, `code`, `requestId` and `details` |
| `OhnPayAuthenticationError` | `401`. `INVALID_SIGNATURE`: wrong keys, a key from the other mode, or a clock more than 5 minutes off. `INVALID_TOKEN`: an App's access token has expired, was revoked, or belongs to the other mode |
| `OhnPayPermissionError` | `403`. `REFUNDS_NOT_ALLOWED`: the Owner has not turned refunds on for this API key, or the key belongs to a Partner, who can never refund for a store. `INSUFFICIENT_SCOPE`: the store did not grant an App the scope this call needs, or no scope allows it |
| `OhnPayConflictError` | `409`. `code` says why: `IDEMPOTENCY_KEY_CONFLICT`, `ORDER_ID_CONFLICT`, `INVALID_STATE` or `MERCHANT_CLOSED` |
| `OhnPayRateLimitError` | `429`. `retryAfterSeconds` says how long to wait |
| `OhnPayRefundLimitError` | `429 REFUND_LIMIT_EXCEEDED`: this refund would take the key past its daily limit (Thai calendar day). A subclass of `OhnPayRateLimitError`; never retried by the SDK |
| `OhnPayConnectionError` | The API cannot be reached or the request timed out |
| `OhnPaySignatureError` | A webhook failed verification |
| `OhnPayOAuthError` | An App's OAuth step failed. `code` is `invalid_state`, `access_denied`, `invalid_grant`, `invalid_client` or another OAuth error code; `description` explains it |

The SDK retries on its own (`maxRetries`, default 2) on network errors, 5xx and `429 RATE_LIMITED`, and only for `GET` requests, `orders.create` and `orders.refunds.create` (which keeps the same `Idempotency-Key` on every attempt). Every retry is signed again. It never retries `oauth.exchangeCode` or `oauth.refresh`: a code or refresh token works only once.
