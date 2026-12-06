# @ohnpay/vue

The Ohnpay payment page for Vue 3. Wraps [`@ohnpay/js`](https://github.com/ohnpay/ohnpay-js/tree/main/packages/js), which loads the SDK from `js.ohnpay.com`.

Full documentation: [docs.ohnpay.com](https://docs.ohnpay.com/sdk/browser)

> Never confirm an Order from `@status`. Have the merchant's server call `GET /v1/orders/{transactionId}`, or wait for a webhook whose signature you verified.

## Install

```bash
npm install @ohnpay/vue
```

## Embed in the page (inline)

```vue
<script setup lang="ts">
import { OhnPayCheckout } from "@ohnpay/vue";
defineProps<{ paymentUrl: string }>();
</script>

<template>
  <OhnPayCheckout
    :payment-url="paymentUrl"
    locale="th"
    class="pay"
    @status="({ transactionId }) => confirmOnServer(transactionId)"
    @error="(error) => console.error(error.code)"
  />
</template>
```

- Changing `payment-url`, `mode` or `locale` remounts the checkout.
- With `mode="modal"`, the modal opens on mount and the component renders nothing in the page.
- With Nuxt, wrap it in `<ClientOnly>`.

## Open a modal from a button

```ts
import { useOhnPayCheckout } from "@ohnpay/vue";

const checkout = useOhnPayCheckout({
  onStatus: ({ transactionId }) => confirmOnServer(transactionId),
});
// checkout.open(paymentUrl), checkout.close(), checkout.isOpen.value, checkout.lastStatus.value
```

The modal closes when the component that opened it unmounts. Every error goes to `@error` or `onError`. If nothing listens, errors are written to `console.error`.
