# Ohnpay SDK

SDKs for connecting your store to [Ohnpay](https://ohnpay.com), the payment verification service for Thai merchants.

Customers transfer money straight to the merchant's own account. Ohnpay never receives or holds the money: it checks that the customer really paid and reports the result, so funds land in the merchant's account immediately with no payout cycle.

Full documentation: [docs.ohnpay.com](https://docs.ohnpay.com)

| Package | Runs on | Used for |
|---|---|---|
| [`ohnpay`](packages/node) | The merchant's server (Node 18+, Bun, Deno, Cloudflare Workers) | Creating and reading Orders, verifying webhook signatures, and connecting developer Apps to stores with OAuth |
| [`@ohnpay/js`](packages/js) | Browser | Showing the payment page in the merchant's website, or sending the customer to it |
| [`@ohnpay/react`](packages/react) | React 18+ | `<OhnPayCheckout>` and `useOhnPayCheckout()` |
| [`@ohnpay/vue`](packages/vue) | Vue 3 | `<OhnPayCheckout>` and `useOhnPayCheckout()` |
| [`@ohnpay/medusa`](packages/medusa) | Medusa 2.25+ | Payment provider for Medusa stores. Not on npm yet |

> The SDKs are at 0.x (release candidates), so some details may still change.

## How it works

```mermaid
sequenceDiagram
    actor C as Customer (browser)
    participant S as Merchant server
    participant O as Ohnpay

    C->>S: Click "Pay"
    S->>O: orders.create({ orderId, amount })
    O-->>S: paymentUrl
    S-->>C: paymentUrl
    C->>O: ohnpay.checkout() opens the payment page
    C->>O: Scan a QR, or transfer to the merchant and attach the slip
    Note over O: Verify the payment
    O-->>C: onStatus PAID (for the screen only)
    O->>S: webhook order.paid with X-Ohnpay-Signature
    Note over S: Verify the signature, read the Order again, then ship
    S-->>O: 200 ok
```

There is one rule to remember: **only ship from your server**, after a webhook whose signature you verified or your own call to `orders.retrieve()`. Never trust a status from the browser, whether `onStatus` or the `redirectUrl` query string, because customers can change it.

## Getting started

### 1. Set up the store in the Merchant portal

Go to [dashboard.ohnpay.com](https://dashboard.ohnpay.com) and start in test mode (Sandbox), which involves no real money.

| Value | Used for | Where to keep it |
|---|---|---|
| API key (`test_…` or `live_…`) | Identifies the merchant and the mode | Your server's env |
| Secret key | Signs requests sent to the API | Your server's env. Never send it to the browser |
| Webhook URL | Where Ohnpay sends Events. Must be `https://` and a hostname, not an IP | The portal |
| Webhook secret | Verifies webhook signatures. A different value from the secret key | Your server's env |
| Allowed origins | Websites that may show the payment page inline or as a modal, such as `https://shop.example` | The portal |

Each mode has its own set of values. Test mode accepts `http://localhost` and `http://127.0.0.1`; Live accepts only `https://`.

### 2. Install

```bash
npm install ohnpay @ohnpay/js
```

`bun add`, `pnpm add` and `yarn add` work too. With React, install `@ohnpay/react` instead of `@ohnpay/js`; with Vue, `@ohnpay/vue`.

```bash
# Server .env
OHNPAY_API_KEY=test_...
OHNPAY_SECRET_KEY=...
OHNPAY_WEBHOOK_SECRET=...
```

### 3. Create an Order on the server

```ts
import OhnPay from "ohnpay";

const ohnpay = new OhnPay({
  apiKey: process.env.OHNPAY_API_KEY!, // The prefix tells the SDK whether it is Live or Sandbox
  secretKey: process.env.OHNPAY_SECRET_KEY!,
});

// The store's POST /api/orders
export async function createPayment(cart: Cart) {
  const order = await ohnpay.orders.create({
    orderId: cart.id, // The store's own ID, unique per merchant. Resending the same body returns the same Order
    amount: cart.total, // A 2-decimal string such as "500.00", never a number
    description: "2 T-shirts",
    paymentMethods: ["SLIP", "PROMPTPAY_QR"], // Optional. See docs.ohnpay.com/payment-options
  });

  return { paymentUrl: order.paymentUrl };
}
```

The server sets the amount. The browser only ever gets the `paymentUrl` the server created.

### 4. Open the payment page in the browser

```ts
import { loadOhnPay } from "@ohnpay/js";

const ohnpay = await loadOhnPay({ locale: "th" });

document.querySelector("#pay")!.addEventListener("click", async () => {
  const { paymentUrl } = await fetch("/api/orders", { method: "POST" }).then((r) => r.json());

  ohnpay.checkout({
    paymentUrl,
    mode: "modal",
    onStatus: ({ transactionId, status }) => {
      if (status === "PAID") showThankYou(transactionId); // Only changes the screen. It does not confirm payment
    },
    onError: (error) => console.error(error.code, error.message),
  });
});
```

Without a bundler, use a `<script>` tag:

```html
<script src="https://js.ohnpay.com/v1/ohnpay.js"></script>
<script>
  const ohnpay = OhnPay({ locale: "th" });
  ohnpay.checkout({ paymentUrl, mode: "modal" });
</script>
```

For React or Vue, see [`@ohnpay/react`](packages/react) and [`@ohnpay/vue`](packages/vue).

### 5. Receive the webhook and ship

```ts
import { verifyWebhook, OhnPaySignatureError } from "ohnpay";

// POST /webhooks/ohnpay
export async function handleWebhook(request: Request): Promise<Response> {
  const rawBody = await request.text(); // Read the raw body. Do not parse JSON before verifying

  let event;
  try {
    event = await verifyWebhook(
      rawBody,
      request.headers.get("x-ohnpay-signature"),
      process.env.OHNPAY_WEBHOOK_SECRET!,
      { expectedMode: "test" }, // Switch to "live" when you go live
    );
  } catch (error) {
    if (error instanceof OhnPaySignatureError) {
      return new Response("invalid signature", { status: 400 });
    }
    throw error;
  }

  if (await alreadyHandled(event.eventId)) {
    return new Response("ok"); // Resends keep the same eventId
  }

  if (event.type === "order.paid") {
    const order = await ohnpay.orders.retrieve(event.data.order.transactionId);
    if (order.status === "PAID") {
      await shipOnce(order.orderId); // Must ship only once per Order, even if called again
    }
  }

  await markHandled(event.eventId);
  return new Response("ok");
}
```

- Answer `2xx` within 9 seconds. Queue slow work such as emails or stock updates.
- If you answer anything else or too late, Ohnpay resends after 1 minute, 5 minutes, 15 minutes, 1 hour, 6 hours and 24 hours. See the delivery history with `orders.webhooks.list()` and resend with `orders.webhooks.resend()`.
- Webhooks come from Cloudflare IPs shared by every Cloudflare customer, so an IP allowlist does not work. Always verify the signature.

### 6. Make a test payment

In test mode, the payment page has a **Simulate payment (Sandbox)** button. It opens a new tab where you choose to pay in full, underpay or overpay. The simulated slip passes every check like a real one. When you submit, the tab closes, the payment page shows the result, and Ohnpay sends the webhook just as in Live.

For a store that works end to end, see [`examples/html`](examples/html). How to run it is under [Developing the SDK](#developing-the-sdk).

## Building an App for many stores

If you build a shop plugin, a POS or an ERP that many stores use, do not ask each store for its API key. Create an App at [developer.ohnpay.com](https://developer.ohnpay.com) instead. Each store's Owner connects your App on Ohnpay's consent page, and your server calls the same Merchant API for that store with an access token:

```ts
import OhnPay, { OhnPayOAuth } from "ohnpay";

const oauth = new OhnPayOAuth({ clientId, clientSecret, mode: "live", redirectUri });
const { url, state, codeVerifier } = await oauth.authorizeUrl({
  scopes: ["orders:write", "orders:read", "webhooks:receive", "offline_access"],
});
// Redirect the Owner to url. When they come back:
const tokens = await oauth.exchangeCode(request.url, { state, codeVerifier });
const ohnpay = new OhnPay({ accessToken: tokens.accessToken, mode: "live" });
```

An App sees only the Orders it created, cannot refund, and gets Events on its own webhook. The access token works for 15 minutes. Each refresh returns a new refresh token that you must save, and refreshing one store from two places at once disconnects it. Read [Apps (OAuth)](packages/node#apps-oauth) before you write your refresh code.

## Order statuses

| Status | Meaning | Webhook |
|---|---|---|
| `PENDING` | Waiting for the customer to pay | |
| `VERIFYING` | Slip received, being verified | |
| `REVIEW` | Genuine slip but the amount does not match. The merchant decides with `orders.review()`: `APPROVE` makes it `PAID`, `REJECT` returns it to `PENDING` | `order.review` |
| `PAID` | Paid. Final | `order.paid` |
| `EXPIRED` | Past the transfer deadline and the 10-minute Grace period, or the slip failed 5 times. Final | `order.expired` |
| `CANCELLED` | Cancelled by the merchant with `orders.cancel()`. Final | `order.cancelled` |

A refund never changes the status: a refunded Order stays `PAID`. When a refund through the store's own Payment provider succeeds, Ohnpay sends `order.refunded` with the Order's `refunds` and `refundedAmount`. The server can ask for a refund with `orders.refunds.create()` once the Owner turns refunds on for that API key in the Merchant portal and sets a daily limit. Only payments made through a connected provider on a channel it refunds by API can be refunded, never a transfer slip. See [`packages/node`](packages/node#refunds).

When the store turns on receipts in the Merchant portal, a `PAID` Order also carries `receipt` (`{ number, url }`, or `null` until it is issued): the store's own receipt to the customer, issued through Ohnpay. `url` is a signed link that expires after 30 days, so read the Order again for a fresh one instead of storing it. See [`packages/node`](packages/node#receipts).

Set the transfer deadline with `expiresIn`, from 60 to 86400 seconds (default 900). A customer who transferred in time can still attach a slip for another 10 minutes, the Grace period.

## Display modes

| `mode` | Appearance | Needs Allowed origins |
|---|---|---|
| `"modal"` (default) | A centered 480×720 window, full screen on mobile. Close it with × or Esc. It closes itself 5 seconds after a successful payment | Yes |
| `"inline"` | Embedded in an element the merchant chooses (`container`), as tall as its content | Yes |
| `"redirect"` | Sends the customer to a full-screen payment page, then back to `redirectUrl` | No |

- Closing the modal does not cancel the Order. The customer can open the same `paymentUrl` until it expires and returns to the same step with the time left.
- If the website is not in Allowed origins, `onError` gets `origin_not_allowed` and the payment page shows no Order data.
- Some browsers block cookies in iframes as strict third-party cookie protection. The SDK then sends the customer to the full-screen payment page.
- `redirectUrl` receives only `?transactionId=…&orderId=…`, never the payment result. Ask your server for the status.

## Security checklist

- [ ] The secret key and webhook secret live only in the server's env. The Server SDK refuses to run in a browser.
- [ ] The server sets the amount and `orderId`. Never take them from the browser.
- [ ] Ship only after a verified webhook or `orders.retrieve()`, never because of `onStatus` or a visit to `redirectUrl`.
- [ ] Verify signatures over the raw body, and pass the `expectedMode` you use.
- [ ] Deduplicate by `eventId`, and ship only once per Order.
- [ ] In Live, use the Live API key, secret key and webhook secret. Never mix them with Sandbox.
- [ ] Apps: keep the Client Secret and every token on the server, check `state` with `oauth.exchangeCode()`, refresh each store under a lock, and save the new refresh token every time.
- [ ] With a Content Security Policy, add `https://js.ohnpay.com` to `script-src`, and `https://checkout.ohnpay.com` and `https://sandbox-checkout.ohnpay.com` to `frame-src`.

## Framework examples

### Express

```ts
import express from "express";
import OhnPay, { verifyWebhook, OhnPaySignatureError } from "ohnpay";

const app = express();
const ohnpay = new OhnPay({
  apiKey: process.env.OHNPAY_API_KEY!,
  secretKey: process.env.OHNPAY_SECRET_KEY!,
});

// The webhook route needs the raw body, so declare it with express.raw before express.json parses it
app.post("/webhooks/ohnpay", express.raw({ type: "application/json" }), async (req, res) => {
  try {
    const event = await verifyWebhook(req.body, req.get("x-ohnpay-signature"), process.env.OHNPAY_WEBHOOK_SECRET!, {
      expectedMode: "live",
    });
    await handleEvent(event); // Deduplicate, read the Order again, then ship
    res.sendStatus(200);
  } catch (error) {
    if (error instanceof OhnPaySignatureError) return res.sendStatus(400);
    throw error;
  }
});

app.use(express.json());

app.post("/api/orders", async (req, res) => {
  const cart = await loadCart(req); // Read the amount from the store's database, not from req.body
  const order = await ohnpay.orders.create({ orderId: cart.id, amount: cart.total });
  res.json({ paymentUrl: order.paymentUrl });
});
```

### Hono (Bun, Cloudflare Workers)

```ts
import { Hono } from "hono";
import { verifyWebhook, OhnPaySignatureError } from "ohnpay";

const app = new Hono<{ Bindings: Env }>();

app.post("/webhooks/ohnpay", async (c) => {
  try {
    const event = await verifyWebhook(await c.req.text(), c.req.header("x-ohnpay-signature"), c.env.OHNPAY_WEBHOOK_SECRET, {
      expectedMode: "live",
    });
    c.executionCtx.waitUntil(handleEvent(event)); // Answer first, then keep working in the background
    return c.text("ok");
  } catch (error) {
    if (error instanceof OhnPaySignatureError) return c.text("invalid signature", 400);
    throw error;
  }
});
```

### Next.js (App Router)

```ts
// app/api/orders/route.ts
import OhnPay from "ohnpay";

const ohnpay = new OhnPay({
  apiKey: process.env.OHNPAY_API_KEY!,
  secretKey: process.env.OHNPAY_SECRET_KEY!,
});

export async function POST() {
  const cart = await currentCart();
  const order = await ohnpay.orders.create({ orderId: cart.id, amount: cart.total });

  return Response.json({ paymentUrl: order.paymentUrl });
}
```

```ts
// app/api/webhooks/ohnpay/route.ts
import { verifyWebhook, OhnPaySignatureError } from "ohnpay";

export async function POST(request: Request) {
  try {
    const event = await verifyWebhook(
      await request.text(),
      request.headers.get("x-ohnpay-signature"),
      process.env.OHNPAY_WEBHOOK_SECRET!,
      { expectedMode: "live" },
    );
    await handleEvent(event);
    return new Response("ok");
  } catch (error) {
    if (error instanceof OhnPaySignatureError) return new Response("invalid signature", { status: 400 });
    throw error;
  }
}
```

```tsx
// app/checkout/pay-button.tsx
"use client";
import { useOhnPayCheckout } from "@ohnpay/react";

export function PayButton() {
  const checkout = useOhnPayCheckout({
    onStatus: ({ status }) => status === "PAID" && location.assign("/thank-you"),
  });

  async function pay() {
    const { paymentUrl } = await fetch("/api/orders", { method: "POST" }).then((r) => r.json());
    checkout.open(paymentUrl);
  }

  return <button onClick={pay}>Pay</button>;
}
```

The `/thank-you` page should read the status from the server again. Reaching it does not mean the customer paid.

## Before going live

1. Test everything in test mode: a successful payment, an amount mismatch that ends in `REVIEW`, an expired Order, and a webhook answered too late and resent.
2. In Live mode, set up the Receiving account, webhook URL and Allowed origins (`https://` only), then click **Open store**.
3. Switch your env to the Live API key (`live_…`), secret key and webhook secret, and set `expectedMode` to `"live"`.
4. Make a small real payment, then check that the webhook arrives and the store ships only once.

## Troubleshooting

| Symptom | Common cause |
|---|---|
| `onError` gets `frame_load_timeout` or `origin_not_allowed` | The website is not in Allowed origins for that mode. Check `http` vs `https`, `www` and the port |
| `OhnPayAuthenticationError` (`401 INVALID_SIGNATURE`) | The API key and secret key are not a pair, a key from the other mode, or the server clock is more than 5 minutes off |
| `OhnPayInvalidRequestError` | The amount is not a 2-decimal string, for example `500` or `"500"` instead of `"500.00"` |
| The webhook always gets `400` | The body was parsed as JSON before verifying (use `express.raw` in Express), the secret key was used instead of the webhook secret, or `expectedMode` does not match the mode |
| No webhooks arrive | No webhook URL set for that mode, or the URL is `http://`, `localhost` or an IP. While developing, open an https tunnel such as `cloudflared tunnel --url http://localhost:3000` |
| `loadOhnPay()` throws `script_load_failed` | CSP blocks `js.ohnpay.com`, or it was called during SSR. Call it after the page mounts |

## Developing the SDK

```bash
bun install
bun run typecheck
bun test
bun run build
```

The repo includes a sample store (`localhost:4000`, `/react`, `/vue`) and a mock payment page (`localhost:4001`) that run offline:

```bash
bun run --cwd examples/html dev
```

The mock payment page signs and sends webhooks to the sample store's `POST /webhooks/ohnpay`. To use the real API, put `OHNPAY_API_KEY` and `OHNPAY_SECRET_KEY` in `examples/html/.env`, and add `OHNPAY_BASE_URL` and `OHNPAY_WEBHOOK_SECRET` as needed.

The repo's rules are in [`CLAUDE.md`](CLAUDE.md). Report a vulnerability as [`SECURITY.md`](SECURITY.md) describes.

## License

[MIT](LICENSE)
