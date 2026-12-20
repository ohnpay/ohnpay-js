# @ohnpay/medusa

[Ohnpay](https://ohnpay.com) as a payment provider for [Medusa](https://medusajs.com) v2.

Customers transfer money straight to the merchant's own account. Ohnpay checks that the customer really paid, then Medusa places the order. Ohnpay never receives or holds the money.

> Not on npm yet. Tested with Medusa 2.25.

## How it works

1. The customer picks Ohnpay, and Medusa creates a payment session. The provider creates one Ohnpay Order for it.
2. The storefront opens the session's `data.paymentUrl` as a modal, inline or full-screen page.
3. Ohnpay sends `order.paid` to Medusa. The provider verifies the signature, reads the Order again from the API, and Medusa places the order, even if the customer closed the browser.
4. When the customer has paid, the storefront completes the cart. Whichever of 3 and 4 comes first places the order; the other finds it done.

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

Install the browser SDK in your storefront:

```bash
npm install @ohnpay/js
```

### Choose how the payment page appears

| `mode` | What the customer sees | Allowed origins |
|---|---|---|
| `"modal"` | A window over your checkout page | Needed |
| `"inline"` | The payment page inside an element of your checkout page | Needed |
| `"redirect"` | The full-screen payment page, then back to `redirectUrl` | Not needed |

For `modal` and `inline`, add your storefront's origin, such as `https://shop.example`, to Allowed origins in the Merchant portal. Set `redirectUrl` in every mode: for `redirect` it is the way back, and in the other two the SDK sends the customer to the full-screen page when the browser blocks cookies in frames.

### Start the payment

```ts
import { loadOhnPay, type CheckoutMode } from "@ohnpay/js";

const PROVIDER_ID = "pp_ohnpay_ohnpay";

/** Pick one for your store: "modal", "inline" or "redirect". */
const CHECKOUT_MODE: CheckoutMode = "modal";

export async function payWithOhnpay(cart: HttpTypes.StoreCart, onPaid: () => void) {
  const { payment_collection } = await sdk.store.payment.initiatePaymentSession(cart, {
    provider_id: PROVIDER_ID,
  });
  const session = payment_collection.payment_sessions?.find(
    (session) => session.provider_id === PROVIDER_ID,
  );

  const ohnpay = await loadOhnPay({ locale: "th" });

  return ohnpay.checkout({
    paymentUrl: session!.data.paymentUrl as string,
    mode: CHECKOUT_MODE,
    container: "#ohnpay", // Used by "inline" only
    onStatus: ({ status }) => {
      if (status === "PAID") onPaid(); // Only a hint: completeCart below asks the server
    },
    onError: (error) => console.error(error.code, error.message),
  });
}
```

### Finish the order

Call `completeCart` from `onPaid` with `modal` and `inline`, and on the page at `redirectUrl` with `redirect`. Medusa refuses with an error until Ohnpay confirms the payment:

```ts
type Result = { state: "paid"; orderId: string } | { state: "waiting" } | { state: "expired" };

export async function completeCart(cartId: string): Promise<Result> {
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

- `waiting`: the slip is being checked, or the amount did not match and the merchant has to decide. Tell the customer they may close the page: the webhook places the order.
- `expired`: create a new payment session to get a new `paymentUrl`.

To update the page while it waits, read the cart every few seconds. Once it has `completed_at`, the webhook has placed the order, and `completeCart` returns it:

```ts
export async function isCartCompleted(cartId: string): Promise<boolean> {
  const { cart } = await sdk.store.cart.retrieve(cartId, { fields: "id,completed_at" });

  return Boolean((cart as { completed_at?: string | null }).completed_at);
}
```

Do not call `completeCart` in a loop. Each refused call makes Medusa create an order and undo it, which uses up an order number and leaves gaps.

Never treat `onStatus` or a visit to `redirectUrl` as a payment: the customer can fake both.

## What to know

- **Changing the cart.** An unpaid Order is cancelled and the next session gets a new one. Once the customer has sent a slip or paid, Medusa refuses changes to the cart's total. It also refuses while Ohnpay cannot be reached, because the Order may already be paid.
- **A customer who transferred but has not attached the slip** loses that Order if they change the cart. Ask them to finish paying first.
- **Refunds.** A transfer with a slip cannot be refunded through Ohnpay: the merchant transfers the money back. Cancelling such an order in Medusa Admin works, but does not return the money. Payments through a connected provider, such as Beam Checkout, can be refunded from Medusa Admin once the Owner turns refunds on for the API key.
- **Refunds finish later.** Medusa shows a refund as done when Ohnpay accepts it. If the provider then fails it, only the Merchant portal shows that.
- **Automatic refunds.** If a paid cart cannot become an order, for example because the stock ran out, Medusa asks for a refund by itself. With a slip, that fails and is logged, and the merchant has to contact the customer.
- **Rounding.** Medusa keeps fractions of a satang after tax and discounts. The customer pays the total rounded to 2 decimals.
