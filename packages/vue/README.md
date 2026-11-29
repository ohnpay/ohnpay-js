# @ohnpay/vue

หน้าชำระเงินของ Ohnpay สำหรับ Vue 3 ครอบ [`@ohnpay/js`](../js) ซึ่งโหลด SDK จาก `js.ohnpay.com`

> อย่ายืนยัน Order จาก `@status` ให้ server ของร้านเรียก `GET /v1/orders/{transactionId}` หรือรอ webhook ที่ตรวจลายเซ็นแล้ว

## แสดงในหน้า (inline)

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

- เปลี่ยน `payment-url`, `mode` หรือ `locale` แล้ว component จะ mount ใหม่
- ถ้าใช้ `mode="modal"` modal จะเปิดทันทีที่ mount และ component จะไม่ render อะไรออกมาในหน้า
- ถ้าใช้ Nuxt ให้ห่อด้วย `<ClientOnly>`

## เปิด modal จากปุ่ม

```ts
import { useOhnPayCheckout } from "@ohnpay/vue";

const checkout = useOhnPayCheckout({
  onStatus: ({ transactionId }) => confirmOnServer(transactionId),
});
// checkout.open(paymentUrl), checkout.close(), checkout.isOpen.value, checkout.lastStatus.value
```

modal จะปิดเองเมื่อ component ที่เรียกใช้ unmount error ทุกอย่างส่งไปที่ `@error` หรือ `onError` ถ้าไม่ได้ฟังไว้จะเขียนลง `console.error` แทน
