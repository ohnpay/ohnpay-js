# @ohnpay/js

แสดงหน้าชำระเงินของ Ohnpay ในเว็บของร้าน (inline หรือ modal) หรือพาลูกค้าไปหน้าชำระเงินเต็มจอ (redirect)

ฝั่ง browser ไม่มี key และไม่ได้กำหนดยอดเงิน server ของร้านสร้าง Order ด้วย `POST /v1/orders` (ใช้ package `ohnpay`) แล้วส่ง `paymentUrl` มาให้หน้าเว็บ

> อย่ายืนยัน Order จาก `onStatus` เพราะใครก็ปลอมได้ผ่าน DevTools ให้ server ของร้านเรียก `GET /v1/orders/{transactionId}` หรือรอ webhook ที่ตรวจลายเซ็นแล้ว

ก่อนใช้แบบ inline หรือ modal ต้องเพิ่มเว็บของร้านใน Allowed origins ของ Merchant portal ก่อน

## ติดตั้งจาก npm

```ts
import { loadOhnPay } from "@ohnpay/js";

const ohnpay = await loadOhnPay({ locale: "th" }); // โหลด js.ohnpay.com/v1/ohnpay.js แค่ครั้งเดียว

const checkout = ohnpay.checkout({
  paymentUrl, // ได้มาจาก server ของร้าน
  mode: "inline", // 'inline' | 'modal' (ค่าเริ่มต้น) | 'redirect'
  container: "#pay",
  onStatus: ({ transactionId }) => confirmOnServer(transactionId),
  onError: (error) => console.error(error.code, error.message),
});

checkout.destroy(); // เรียกเมื่อเลิกใช้
```

package นี้เป็นแค่ตัวโหลดแบบเดียวกับ Stripe.js ส่วน SDK จริงโหลดจาก `js.ohnpay.com` ทุกครั้ง ร้านจึงได้แพตช์ความปลอดภัยโดยไม่ต้องอัปเดต package import ในโค้ดฝั่ง server (SSR) ได้ แต่ต้องเรียก `loadOhnPay()` ใน browser เท่านั้น ถ้าเว็บใช้ CSP ให้เพิ่ม `https://js.ohnpay.com` ใน `script-src`

## ใช้ผ่าน `<script>`

```html
<script src="https://js.ohnpay.com/v1/ohnpay.js"></script>
<script>
  const ohnpay = OhnPay({ locale: "th" });
  ohnpay.checkout({ paymentUrl, mode: "modal" });
</script>
```

## Callback และ error

| Callback | เรียกเมื่อ |
|---|---|
| `onReady` | หน้าชำระเงินโหลดเสร็จ |
| `onStatus` | สถานะเปลี่ยน รวมถึงครั้งแรกหลัง ready หลังจาก `PAID`, `EXPIRED` หรือ `CANCELLED` จะไม่เรียกอีก แต่ `REVIEW` ยังเปลี่ยนต่อได้ |
| `onClose` | modal ปิดลง ทั้งตอนลูกค้าปิดเองและตอนปิดเองหลังจ่ายสำเร็จ Order ไม่ได้ถูกยกเลิก |
| `onError` | ได้ `frame_load_timeout` (ส่วนใหญ่เพราะเว็บไม่อยู่ใน Allowed origins), `origin_not_allowed`, `order_not_found` หรือ `internal_error` |

ถ้าเรียก `checkout()` ผิด SDK จะ throw `Error` ที่มี `code` ทันที ได้แก่ `invalid_payment_url`, `invalid_options` และ `container_not_found`
