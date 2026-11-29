# ohnpay

Server SDK สำหรับ Ohnpay Merchant API (Node 18+, Bun, Deno, Cloudflare Workers) ไม่มี dependency

Ohnpay ตรวจการจ่ายเงินที่โอนเข้าบัญชีของร้านโดยตรงและรายงานผล ไม่รับหรือถือเงิน

> **ยืนยัน Order จาก server เท่านั้น** ใช้ `orders.retrieve()` หรือ webhook ที่ผ่าน `webhooks.verify()` แล้ว ห้ามเชื่อสถานะที่มาจาก browser

```ts
import OhnPay from "ohnpay";

const ohnpay = new OhnPay({
  apiKey: process.env.OHNPAY_API_KEY!, // live_… หรือ test_…
  secretKey: process.env.OHNPAY_SECRET_KEY!,
});

const order = await ohnpay.orders.create({
  orderId: "A001", // unique ต่อร้าน ยิงซ้ำด้วย body เดิมได้ Order เดิม
  amount: "500.00", // string ทศนิยม 2 ตำแหน่งเสมอ
  description: "เสื้อยืด 2 ตัว",
  redirectUrl: "https://shop.example/orders/A001",
});
// ส่ง order.paymentUrl ให้ลูกค้า หรือให้ @ohnpay/js เปิด

const current = await ohnpay.orders.retrieve(order.transactionId);
if (current.status === "PAID" && current.totalAmount === "500.00") {
  // ยืนยัน order ของร้าน (ทำให้ idempotent)
}
```

## Webhook

```ts
import { verifyWebhook, OhnPaySignatureError } from "ohnpay";

export async function POST(request: Request) {
  const rawBody = await request.text(); // body ดิบ ห้าม parse ก่อน
  try {
    const event = await verifyWebhook(
      rawBody,
      request.headers.get("x-ohnpay-signature"),
      process.env.OHNPAY_WEBHOOK_SECRET!, // คนละค่ากับ secret key
      { expectedMode: "live" },
    );
    // dedupe ด้วย event.eventId แล้วยืนยันด้วย orders.retrieve ก่อนส่งของ
    return new Response(null, { status: 200 });
  } catch (error) {
    if (error instanceof OhnPaySignatureError) return new Response(null, { status: 400 });
    throw error;
  }
}
```

- แต่ละโหมดมี webhook secret ของตัวเอง ถ้า endpoint เดียวรับทั้ง Live และ Sandbox ให้ตรวจด้วย secret ของโหมดนั้นและเช็ค `event.mode`
- ตอบ `2xx` ภายใน 9 วินาที งานหนักให้ทำต่อหลังตอบ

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

| Class | เมื่อไหร่ |
|---|---|
| `OhnPayInvalidRequestError` | SDK ปฏิเสธก่อนส่ง เช่น ยอดเงินไม่ใช่ string ทศนิยม 2 ตำแหน่ง |
| `OhnPayAPIError` | API ตอบ error มี `status`, `code`, `requestId`, `details` |
| `OhnPayAuthenticationError` | `401 INVALID_SIGNATURE`: key ผิด key ผิดโหมด หรือนาฬิกาของเครื่องเพี้ยนเกิน 5 นาที |
| `OhnPayRateLimitError` | `429` มี `retryAfterSeconds` |
| `OhnPayConnectionError` | ต่อไม่ได้หรือ timeout |
| `OhnPaySignatureError` | webhook ไม่ผ่านการตรวจ |

Retry อัตโนมัติ (`maxRetries` ค่าเริ่มต้น 2) เฉพาะ network error, 5xx และ 429 และเฉพาะ `GET` กับ `orders.create` ทุกครั้งที่ retry จะลงชื่อใหม่
