# @ohnpay/medusa

[Ohnpay](https://ohnpay.com) as a payment provider for [Medusa](https://medusajs.com) v2.

Customers transfer money straight to the merchant's own account. Ohnpay checks that the customer really paid, then Medusa places the order. Ohnpay never receives or holds the money.

> Not on npm yet. Tested with Medusa 2.25.

## How it works

1. The customer picks Ohnpay, and Medusa creates a payment session. The provider creates one Ohnpay Order for it.
2. The storefront sends the customer to the session's `data.paymentUrl`.
3. Ohnpay sends `order.paid` to Medusa. The provider verifies the signature, reads the Order again from the API, and Medusa places the order, even if the customer closed the browser.
4. The customer returns to your `redirectUrl`, and the storefront completes the cart. Whichever of 3 and 4 comes first places the order; the other finds it done.

## Set up

You need Medusa 2.25 or later, Node 22.22 or later, and a region that uses THB.

### 1. Register the provider

```ts
// medusa-config.ts
module.exports = defineConfig({
  // ...
  modules: [
    {
      resolve: "@medusajs/medusa/payment",
      options: {
        providers: [
          {
            resolve: "@ohnpay/medusa",
            id: "ohnpay",
            options: {
              apiKey: process.env.OHNPAY_API_KEY,
              secretKey: process.env.OHNPAY_SECRET_KEY,
              webhookSecret: process.env.OHNPAY_WEBHOOK_SECRET,
              redirectUrl: "https://shop.example/checkout/ohnpay",
            },
          },
        ],
      },
    },
  ],
});
```

| Option | Required | Meaning |
|---|---|---|
| `apiKey` | Yes | `test_…` for Sandbox, `live_…` for Live |
| `secretKey` | Yes | Issued with the API key |
| `webhookSecret` | Yes | Secret of the Webhook endpoint in step 2, not the secret key |
| `redirectUrl` | No | https page of your storefront the customer returns to |
| `paymentMethods` | No | Pay options to offer, such as `["SLIP", "PROMPTPAY_QR"]` |
| `expiresIn` | No | Seconds to pay, 60 to 86400. Default 900 |
| `description` | No | Text on the payment page, at most 255 characters |

Use the Sandbox keys until you go live, then change all three values together. With `NODE_ENV=production` and a Sandbox key, Medusa logs a warning when it starts.

### 2. Add the webhook

In the [Merchant portal](https://dashboard.ohnpay.com), add a Webhook endpoint for the same mode as your key:

```
https://your-medusa-server.example/hooks/payment/ohnpay_ohnpay
```

The part after `ohnpay_` is the `id` from step 1. Copy the endpoint's secret into `OHNPAY_WEBHOOK_SECRET`.

Run Medusa with the Redis Event Module in production. Medusa answers a webhook first and processes it seconds later; the default in-memory module loses it if the server restarts in between. If that happens, send the webhook again from the Merchant portal.

### 3. Turn it on

In Medusa Admin, open **Settings → Regions**, edit your THB region, and add Ohnpay to its payment providers.

## Storefront

Start a payment session, then send the customer to pay:

```ts
const { payment_collection } = await sdk.store.payment.initiatePaymentSession(cart, {
  provider_id: "pp_ohnpay_ohnpay",
});

const session = payment_collection.payment_sessions?.find(
  (session) => session.provider_id === "pp_ohnpay_ohnpay",
);

window.location.href = session.data.paymentUrl;
```

On the page at `redirectUrl`, complete the cart. Medusa refuses with an error until Ohnpay confirms the payment, so read the session to tell why:

```ts
type Result = { state: "paid"; orderId: string } | { state: "waiting" } | { state: "expired" };

export async function finishCheckout(cartId: string): Promise<Result> {
  try {
    const result = await sdk.store.cart.complete(cartId);
    if (result.type === "order") return { state: "paid", orderId: result.order.id };
  } catch {
    // Not paid yet, or expired: the session below says which.
  }

  const { cart } = await sdk.store.cart.retrieve(cartId, {
    fields: "id,*payment_collection.payment_sessions",
  });
  const session = cart.payment_collection?.payment_sessions?.[0];

  return { state: session?.status === "canceled" ? "expired" : "waiting" };
}
```

- `waiting`: the slip is being checked, or the amount did not match and the merchant has to decide. Call it again every few seconds, and tell the customer they may close the page.
- `expired`: create a new payment session to get a new `paymentUrl`.

Never treat a visit to `redirectUrl` as a payment. Its query string holds only IDs, and the customer can change it.

## What to know

- **Changing the cart.** An unpaid Order is cancelled and the next session gets a new one. Once the customer has sent a slip or paid, Medusa refuses changes to the cart's total. It also refuses while Ohnpay cannot be reached, because the Order may already be paid.
- **A customer who transferred but has not attached the slip** loses that Order if they change the cart. Ask them to finish paying first.
- **Refunds.** A transfer with a slip cannot be refunded through Ohnpay: the merchant transfers the money back. Cancelling such an order in Medusa Admin works, but does not return the money. Payments through a connected provider, such as Beam Checkout, can be refunded from Medusa Admin once the Owner turns refunds on for the API key.
- **Refunds finish later.** Medusa shows a refund as done when Ohnpay accepts it. If the provider then fails it, only the Merchant portal shows that.
- **Automatic refunds.** If a paid cart cannot become an order, for example because the stock ran out, Medusa asks for a refund by itself. With a slip, that fails and is logged, and the merchant has to contact the customer.
- **Rounding.** Medusa keeps fractions of a satang after tax and discounts. The customer pays the total rounded to 2 decimals.
