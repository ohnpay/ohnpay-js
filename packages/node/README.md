# ohnpay

Server SDK สำหรับ Ohnpay Merchant API ใช้ได้กับ Node 18+, Bun, Deno และ Cloudflare Workers และไม่มี dependency

Ohnpay ตรวจการชำระเงินที่ลูกค้าโอนเข้าบัญชีของร้านโดยตรง แล้วแจ้งผลให้ร้าน เราไม่ได้รับหรือถือเงินไว้

> ยืนยัน Order จาก server เท่านั้น ใช้ `orders.retrieve()` หรือ webhook ที่ผ่าน `webhooks.verify()` แล้ว อย่าเชื่อสถานะที่ส่งมาจาก browser

```ts
import OhnPay from "ohnpay";

const ohnpay = new OhnPay({
  apiKey: process.env.OHNPAY_API_KEY!, // live_… หรือ test_…
  secretKey: process.env.OHNPAY_SECRET_KEY!,
});

const order = await ohnpay.orders.create({
  orderId: "A001", // ห้ามซ้ำในร้าน ส่งซ้ำด้วย body เดิมจะได้ Order เดิมกลับมา
  amount: "500.00", // เป็น string ทศนิยม 2 ตำแหน่งเสมอ
  description: "เสื้อยืด 2 ตัว",
  redirectUrl: "https://shop.example/orders/A001",
  paymentMethods: ["SLIP", "PROMPTPAY_QR", "CARD"], // ไม่ส่งคือแนบสลิปอย่างเดียว
});
// ส่ง order.paymentUrl ให้ลูกค้า หรือให้ @ohnpay/js เปิดหน้าชำระเงิน

const current = await ohnpay.orders.retrieve(order.transactionId);
if (current.status === "PAID" && current.totalAmount === "500.00") {
  // ยืนยัน order ในระบบของร้าน ทำให้เรียกซ้ำได้โดยไม่ส่งของซ้ำ
}
```

## ช่องทางที่ลูกค้าจ่ายได้

`paymentMethods` บอกสิ่งที่ลูกค้าทำ ไม่ใช่ผู้ให้บริการ ร้านเลือกในหน้า "ช่องทางรับชำระ" ของ dashboard ว่าผู้ให้บริการไหนรับแต่ละช่องทาง เปลี่ยนผู้ให้บริการได้โดยไม่ต้องแก้โค้ด

| ค่า | ลูกค้าทำอะไร |
|---|---|
| `SLIP` | โอนเข้าบัญชีของร้าน แล้วแนบสลิป |
| `PROMPTPAY_QR` | สแกน QR พร้อมเพย์ ยืนยันอัตโนมัติ ไม่ต้องแนบสลิป |
| `TRUEMONEY_WALLET` | จ่ายจาก TrueMoney Wallet ยืนยันอัตโนมัติ ต้องส่งคู่กับ `SLIP` |
| `CARD`, `CARD_INSTALLMENTS`, `E_WALLET`, `MOBILE_BANKING`, `BUY_NOW_PAY_LATER` | จ่ายในหน้าของผู้ให้บริการที่ร้านเชื่อมไว้ ซึ่งเปิดเฉพาะช่องทางที่ Order ขอ |

ช่องทางที่ร้านยังรับไม่ได้จะได้ `OhnPayAPIError` ที่ `code` เป็น `VALIDATION_ERROR` ค่าเดิม `BANK_SLIP`, `BEAM_CHECKOUT`, `FEELFREEPAY_QR` ยังใช้ได้แต่เลิกใช้แล้ว Order ที่จ่ายแล้วมี `payment.payOption` บอกช่องทางที่ลูกค้าจ่ายจริง และ `payment.method` บอกว่าใครยืนยัน

## Webhook

```ts
import { verifyWebhook, OhnPaySignatureError } from "ohnpay";

export async function POST(request: Request) {
  const rawBody = await request.text(); // อ่าน body แบบดิบ อย่า parse ก่อน
  try {
    const event = await verifyWebhook(
      rawBody,
      request.headers.get("x-ohnpay-signature"),
      process.env.OHNPAY_WEBHOOK_SECRET!, // เป็นคนละค่ากับ secret key
      { expectedMode: "live" },
    );
    // กันทำซ้ำด้วย event.eventId แล้วเรียก orders.retrieve อีกครั้งก่อนส่งของ
    return new Response(null, { status: 200 });
  } catch (error) {
    if (error instanceof OhnPaySignatureError) return new Response(null, { status: 400 });
    throw error;
  }
}
```

- แต่ละโหมดมี webhook secret ของตัวเอง ถ้าใช้ endpoint เดียวรับทั้ง Live และ Sandbox ให้ตรวจด้วย secret ของโหมดนั้นและเช็ค `event.mode` ด้วย
- ตอบ `2xx` กลับไปภายใน 9 วินาที งานที่ใช้เวลานานให้ทำต่อหลังตอบแล้ว

## API

| Method | Endpoint |
|---|---|
| `orders.create(params)` | `POST /v1/orders` |
| `orders.retrieve(transactionId)` | `GET /v1/orders/{transactionId}` |
| `orders.retrieveByOrderId(orderId)` | `GET /v1/orders?orderId=` |
| `orders.cancel(transactionId)` | `POST /v1/orders/{transactionId}/cancel` |
| `orders.review(transactionId, { decision, note })` | `POST /v1/orders/{transactionId}/review` |
| `orders.webhooks.list(transactionId)` | `GET /v1/orders/{transactionId}/webhooks` |
| `orders.webhooks.resend(transactionId)` | `POST /v1/orders/{transactionId}/webhooks/resend` |

## Error

| Class | เกิดเมื่อ |
|---|---|
| `OhnPayInvalidRequestError` | SDK ปฏิเสธตั้งแต่ก่อนส่ง เช่น ยอดเงินไม่ใช่ string ทศนิยม 2 ตำแหน่ง |
| `OhnPayAPIError` | API ตอบ error กลับมา มี `status`, `code`, `requestId` และ `details` |
| `OhnPayAuthenticationError` | ได้ `401 INVALID_SIGNATURE` เพราะ key ผิด ใช้ key ผิดโหมด หรือนาฬิกาของเครื่องคลาดเกิน 5 นาที |
| `OhnPayRateLimitError` | ได้ `429` ดูว่าต้องรอกี่วินาทีจาก `retryAfterSeconds` |
| `OhnPayConnectionError` | ต่อ API ไม่ได้หรือรอนานเกินกำหนด |
| `OhnPaySignatureError` | webhook ไม่ผ่านการตรวจ |

SDK ลองใหม่ให้เอง (`maxRetries` ค่าเริ่มต้นคือ 2) เฉพาะตอนเครือข่ายมีปัญหา ได้ 5xx หรือได้ 429 และลองใหม่เฉพาะ `GET` กับ `orders.create` เท่านั้น ทุกครั้งที่ลองใหม่ SDK จะลงชื่อ request ใหม่
