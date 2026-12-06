# ohnpay

Server SDK for the Ohnpay Merchant API. Runs on Node 18+, Bun, Deno and Cloudflare Workers, with zero dependencies.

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

An option the merchant cannot take yet throws `OhnPayAPIError` with `code` `VALIDATION_ERROR`. The old values `BANK_SLIP`, `BEAM_CHECKOUT` and `FEELFREEPAY_QR` still work but are deprecated. A paid Order has `payment.payOption` (how the customer paid) and `payment.method` (who verified it).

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

- Each mode has its own webhook secret. If one endpoint receives both Live and Sandbox, verify with the secret of that mode and check `event.mode`.
- Answer `2xx` within 9 seconds. Do slow work after you answer.

## API

| Method | Endpoint |
|---|---|
| `orders.create(params)` | `POST /v1/orders` |
| `orders.retrieve(transactionId)` | `GET /v1/orders/{transactionId}` |
| `orders.retrieveByOrderId(orderId)` | `GET /v1/orders?orderId=` |
| `orders.cancel(transactionId)` | `POST /v1/orders/{transactionId}/cancel` |
| `orders.review(transactionId, { decision, note })` | `POST /v1/orders/{transactionId}/review` |
| `orders.webhooks.list(transactionId)` | `GET /v1/orders/{transactionId}/webhooks` |
| `orders.webhooks.resend(transactionId)` | `POST /v1/orders/{transactionId}/webhooks/resend` |

## Errors

| Class | Thrown when |
|---|---|
| `OhnPayInvalidRequestError` | The SDK rejects the input before sending, for example an amount that is not a 2-decimal string |
| `OhnPayAPIError` | The API returned an error. Has `status`, `code`, `requestId` and `details` |
| `OhnPayAuthenticationError` | `401 INVALID_SIGNATURE`: wrong keys, a key from the other mode, or a clock more than 5 minutes off |
| `OhnPayRateLimitError` | `429`. `retryAfterSeconds` says how long to wait |
| `OhnPayConnectionError` | The API cannot be reached or the request timed out |
| `OhnPaySignatureError` | A webhook failed verification |

The SDK retries on its own (`maxRetries`, default 2) on network errors, 5xx and 429, and only for `GET` requests and `orders.create`. Every retry is signed again.
