# @ohnpay/js

Shows the Ohnpay payment page inside the merchant's website (inline or modal), or sends the customer to the full-screen payment page (redirect).

The browser holds no key and never sets an amount. The merchant's server creates the Order with `POST /v1/orders` (using the `ohnpay` package) and passes the `paymentUrl` to the page.

Full documentation: [docs.ohnpay.com](https://docs.ohnpay.com/sdk/browser)

> Never confirm an Order from `onStatus`: anyone can fake it in DevTools. Have the merchant's server call `GET /v1/orders/{transactionId}`, or wait for a webhook whose signature you verified.

Before using inline or modal, add the merchant's website to Allowed origins in the Merchant portal.

## Install from npm

```bash
npm install @ohnpay/js
```

```ts
import { loadOhnPay } from "@ohnpay/js";

const ohnpay = await loadOhnPay({ locale: "th" }); // Loads js.ohnpay.com/v1/ohnpay.js once

const checkout = ohnpay.checkout({
  paymentUrl, // From the merchant's server
  mode: "inline", // 'inline' | 'modal' (default) | 'redirect'
  container: "#pay",
  onStatus: ({ transactionId }) => confirmOnServer(transactionId),
  onError: (error) => console.error(error.code, error.message),
});

checkout.destroy(); // When you no longer need it
```

Like Stripe.js, this package is only a loader. The SDK itself always loads from `js.ohnpay.com`, so merchants get security fixes without updating the package. You can import it in server-side (SSR) code, but call `loadOhnPay()` only in the browser. If the website uses a CSP, add `https://js.ohnpay.com` to `script-src`.

## Use with `<script>`

```html
<script src="https://js.ohnpay.com/v1/ohnpay.js"></script>
<script>
  const ohnpay = OhnPay({ locale: "th" });
  ohnpay.checkout({ paymentUrl, mode: "modal" });
</script>
```

## Callbacks and errors

| Callback | Called when |
|---|---|
| `onReady` | The payment page has loaded |
| `onStatus` | The status changes, including once right after ready. Not called again after `PAID`, `EXPIRED` or `CANCELLED`, but `REVIEW` can still change |
| `onClose` | The modal closes, whether the customer closed it or it closed itself after payment. The Order is not cancelled |
| `onError` | `frame_load_timeout` (usually because the website is not in Allowed origins), `origin_not_allowed`, `order_not_found` or `internal_error` |

If `checkout()` is called incorrectly, the SDK throws an `Error` with a `code` right away: `invalid_payment_url`, `invalid_options` or `container_not_found`.
