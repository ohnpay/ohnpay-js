# @ohnpay/js

แสดงหน้าชำระเงินของ Ohnpay บนเว็บของร้าน (inline หรือ modal) หรือพาลูกค้าไปหน้าชำระเงิน (redirect)

ฝั่ง browser ไม่มี key และไม่กำหนดยอดเงิน server ของร้านสร้าง Order ด้วย `POST /v1/orders` (ใช้ package `ohnpay`) แล้วส่ง `paymentUrl` มาให้หน้าเว็บ

> **ห้ามยืนยัน Order จาก `onStatus`** ใครก็ปลอมได้ผ่าน DevTools ให้ server ของร้านเรียก `GET /v1/orders/{transactionId}` หรือรอ webhook ที่ตรวจลายเซ็นแล้ว

ก่อนใช้ inline หรือ modal ต้องใส่เว็บไซต์ของร้านใน **Allowed origins** ของ Merchant portal

## npm

```ts
import { loadOhnPay } from "@ohnpay/js";

const ohnpay = await loadOhnPay({ locale: "th" }); // โหลด js.ohnpay.com/v1/ohnpay.js ครั้งเดียว

const checkout = ohnpay.checkout({
  paymentUrl, // จาก server ของร้าน
  mode: "inline", // 'inline' | 'modal' (ค่าเริ่มต้น) | 'redirect'
  container: "#pay",
  onStatus: ({ transactionId }) => confirmOnServer(transactionId),
  onError: (error) => console.error(error.code, error.message),
});

checkout.destroy(); // เมื่อเลิกใช้
```

package นี้เป็นแค่ loader เหมือน Stripe.js ตัว SDK จริงโหลดจาก `js.ohnpay.com` เสมอ จึงได้แพตช์ความปลอดภัยโดยไม่ต้องอัปเดต package import ฝั่ง server (SSR) ได้ แต่เรียก `loadOhnPay()` ได้เฉพาะใน browser ถ้าหน้าเว็บมี CSP ให้เพิ่ม `https://js.ohnpay.com` ใน `script-src`

## `<script>`

```html
<script src="https://js.ohnpay.com/v1/ohnpay.js"></script>
<script>
  const ohnpay = OhnPay({ locale: "th" });
  ohnpay.checkout({ paymentUrl, mode: "modal" });
</script>
```

## Callback และ error

| | |
|---|---|
| `onReady` | หน้าชำระเงินโหลดเสร็จ |
| `onStatus` | สถานะเปลี่ยน รวมครั้งแรกหลัง ready ไม่มีอีกหลัง `PAID` / `EXPIRED` / `CANCELLED` ส่วน `REVIEW` ยังไม่จบ |
| `onClose` | ลูกค้าปิด modal Order ไม่ได้ถูกยกเลิก |
| `onError` | `frame_load_timeout` (มักเป็นเพราะเว็บไม่อยู่ใน Allowed origins), `origin_not_allowed`, `order_not_found`, `internal_error` |

ความผิดพลาดในการเรียก `checkout()` throw ทันทีเป็น `Error` ที่มี `code`: `invalid_payment_url`, `invalid_options`, `container_not_found`
