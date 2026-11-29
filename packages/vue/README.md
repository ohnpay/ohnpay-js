# @ohnpay/vue

Vue 3 สำหรับหน้าชำระเงินของ Ohnpay ครอบ [`@ohnpay/js`](../js) ซึ่งโหลดตัว SDK จาก `js.ohnpay.com`

> **ห้ามยืนยัน Order จาก `@status`** ให้ server ของร้านเรียก `GET /v1/orders/{transactionId}` หรือรอ webhook ที่ตรวจลายเซ็นแล้ว

## Inline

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

- เปลี่ยน `payment-url`, `mode` หรือ `locale` แล้วจะ mount ใหม่
- `mode="modal"` เปิด modal ทันทีที่ mount และไม่ render อะไรในตำแหน่งของ component
- **Nuxt:** ห่อด้วย `<ClientOnly>`

## Modal จากปุ่ม

```ts
import { useOhnPayCheckout } from "@ohnpay/vue";

const checkout = useOhnPayCheckout({
  onStatus: ({ transactionId }) => confirmOnServer(transactionId),
});
// checkout.open(paymentUrl), checkout.close(), checkout.isOpen.value, checkout.lastStatus.value
```

modal ปิดเองเมื่อ component ที่เรียกใช้ unmount error ทุกอย่างไปที่ `@error` / `onError` ถ้าไม่ได้ฟังจะเขียนลง `console.error`
