# @ohnpay/react

The Ohnpay payment page for React 18+. Wraps [`@ohnpay/js`](https://github.com/ohnpay/ohnpay-js/tree/main/packages/js), which loads the SDK from `js.ohnpay.com`.

Full documentation: [docs.ohnpay.com](https://docs.ohnpay.com/sdk/browser)

> Never confirm an Order from `onStatus`. Have the merchant's server call `GET /v1/orders/{transactionId}`, or wait for a webhook whose signature you verified.

## Install

```bash
npm install @ohnpay/react
```

## Embed in the page (inline)

```tsx
import { OhnPayCheckout } from "@ohnpay/react";

<OhnPayCheckout
  paymentUrl={paymentUrl} // From the merchant's server (POST /v1/orders)
  locale="th"
  onStatus={({ transactionId }) => confirmOnServer(transactionId)}
  onError={(error) => console.error(error.code)}
  className="pay"
/>;
```

- Works in StrictMode with a single iframe.
- Changing `paymentUrl`, `mode` or `locale` remounts the checkout. Changing a callback does not.
- With `mode="modal"`, the modal opens on mount and the component renders nothing in the page.

## Open a modal from a button

```tsx
import { useOhnPayCheckout } from "@ohnpay/react";

function PayButton() {
  const checkout = useOhnPayCheckout({
    onStatus: ({ transactionId }) => confirmOnServer(transactionId),
    onClose: () => console.log("Modal closed (the Order was not cancelled)"),
  });

  return <button onClick={async () => checkout.open(await createOrderOnServer())}>Pay</button>;
}
```

The hook returns `open(paymentUrl)`, `close()`, `isOpen` and `lastStatus` (for display only). The modal closes when the component unmounts.

## Next.js

The build already starts with `"use client"`, so you can render it from a Server Component. Create the Order in a Route Handler or Server Action with the `ohnpay` package.

Every error goes to `onError`. Without `onError`, errors are written to `console.error`.
