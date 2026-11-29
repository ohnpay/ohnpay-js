# Ohnpay SDK

SDK สำหรับต่อร้านค้าเข้ากับ [Ohnpay](https://ohnpay.com) บริการตรวจการชำระเงินสำหรับร้านค้าไทย

ลูกค้าโอนเงินเข้าบัญชีของร้านโดยตรง Ohnpay ไม่รับและไม่ถือเงิน แค่ตรวจว่าจ่ายจริงแล้วแจ้งผลให้ร้าน ร้านจึงได้เงินทันทีโดยไม่ต้องรอรอบโอน

| Package | ใช้ที่ | ทำอะไร |
|---|---|---|
| [`ohnpay`](packages/node) | server ของร้าน (Node 18+, Bun, Deno, Cloudflare Workers) | สร้างและอ่าน Order, ตรวจลายเซ็น webhook |
| [`@ohnpay/js`](packages/js) | browser | แสดงหน้าชำระเงินในเว็บของร้าน (inline, modal) หรือพาไปหน้าชำระเงิน (redirect) |
| [`@ohnpay/react`](packages/react) | React 18+ | `<OhnPayCheckout>` และ `useOhnPayCheckout()` |
| [`@ohnpay/vue`](packages/vue) | Vue 3 | `<OhnPayCheckout>` และ `useOhnPayCheckout()` |

> **สถานะ:** เวอร์ชัน 0.1.0 ยังไม่ publish ขึ้น npm และยังไม่ได้ deploy `js.ohnpay.com`

## ภาพรวม

```text
ลูกค้า (browser)            server ของร้าน                       Ohnpay
      │  กด "จ่ายเงิน"           │                                     │
      │ ───────────────────────▶ │  orders.create()  ────────────────▶ │
      │                          │ ◀──────────────── paymentUrl ────── │
      │ ◀──── paymentUrl ─────── │                                     │
      │  ohnpay.checkout()  ──── เปิดหน้าชำระเงิน (iframe หรือหน้าเต็ม) ──▶ │
      │  สแกน QR / โอน แล้วแนบสลิป ──────────────────────────────────────▶ │  ตรวจสลิป
      │ ◀──── onStatus PAID (ใช้เปลี่ยนหน้าจอเท่านั้น) ──────────────────── │
      │                          │ ◀══ webhook order.paid + ลายเซ็น ══ │
      │                          │  ตรวจลายเซ็น → ส่งของ                 │
```

กฎข้อเดียวที่ต้องจำ: **ส่งของจาก server เท่านั้น** ใช้ webhook ที่ตรวจลายเซ็นแล้ว หรือถาม `orders.retrieve()` เอง ห้ามเชื่อสถานะที่มาจาก browser (`onStatus`, query string ของ `redirectUrl`) เพราะลูกค้าแก้เองได้

## เริ่มต้นใช้งาน

### 1. ตั้งค่าร้านใน Merchant portal

ทำใน [dashboard.ohnpay.com](https://dashboard.ohnpay.com) โดยเริ่มจาก **โหมดทดสอบ** (Sandbox) ก่อน ไม่มีเงินจริงเกี่ยวข้อง

| ค่า | ใช้ทำอะไร | เก็บที่ |
|---|---|---|
| **API key** (`test_…` / `live_…`) | ระบุร้านและโหมด | env ของ server |
| **Secret key** | ลงชื่อ request ไป API | env ของ server ห้ามอยู่ใน browser |
| **Webhook URL** | ที่ Ohnpay ส่ง Event ไป ต้องเป็น `https://` ชื่อ host ไม่ใช่ IP | ตั้งใน portal |
| **Webhook secret** | ตรวจลายเซ็นของ webhook คนละค่ากับ secret key | env ของ server |
| **เว็บไซต์ที่ฝังหน้าชำระเงิน** (Allowed origins) | origin ที่แสดงหน้าชำระแบบ inline หรือ modal ได้ เช่น `https://shop.example` | ตั้งใน portal |

แต่ละโหมดมี key, secret, webhook URL และ Allowed origins แยกกัน โหมดทดสอบรับ `http://localhost` และ `http://127.0.0.1` ได้ โหมด Live รับเฉพาะ `https://`

### 2. ติดตั้ง

```bash
bun add ohnpay @ohnpay/js
```

ใช้ `npm install`, `pnpm add` หรือ `yarn add` ได้เหมือนกัน React ใช้ `@ohnpay/react` และ Vue ใช้ `@ohnpay/vue` แทน `@ohnpay/js`

```bash
# .env ของ server
OHNPAY_API_KEY=test_...
OHNPAY_SECRET_KEY=...
OHNPAY_WEBHOOK_SECRET=...
```

### 3. Server: สร้าง Order

```ts
import OhnPay from "ohnpay";

const ohnpay = new OhnPay({
  apiKey: process.env.OHNPAY_API_KEY!, // prefix เลือก Live หรือ Sandbox ให้เอง
  secretKey: process.env.OHNPAY_SECRET_KEY!,
});

// POST /api/orders ของร้าน
export async function createPayment(cart: Cart) {
  const order = await ohnpay.orders.create({
    orderId: cart.id, // ID ของร้าน unique ต่อร้าน ยิงซ้ำด้วย body เดิมได้ Order เดิม
    amount: cart.total, // string ทศนิยม 2 ตำแหน่ง เช่น "500.00" ห้ามเป็น number
    description: "เสื้อยืด 2 ตัว",
  });

  return { paymentUrl: order.paymentUrl };
}
```

ยอดเงินกำหนดที่ server เท่านั้น browser ส่งได้แค่ `paymentUrl` ที่ server สร้างให้

### 4. Browser: เปิดหน้าชำระเงิน

```ts
import { loadOhnPay } from "@ohnpay/js";

const ohnpay = await loadOhnPay({ locale: "th" });

document.querySelector("#pay")!.addEventListener("click", async () => {
  const { paymentUrl } = await fetch("/api/orders", { method: "POST" }).then((r) => r.json());

  ohnpay.checkout({
    paymentUrl,
    mode: "modal",
    onStatus: ({ transactionId, status }) => {
      if (status === "PAID") showThankYou(transactionId); // แค่เปลี่ยนหน้าจอ ไม่ใช่การยืนยัน
    },
    onError: (error) => console.error(error.code, error.message),
  });
});
```

ไม่ใช้ bundler ก็ได้:

```html
<script src="https://js.ohnpay.com/v1/ohnpay.js"></script>
<script>
  const ohnpay = OhnPay({ locale: "th" });
  ohnpay.checkout({ paymentUrl, mode: "modal" });
</script>
```

React และ Vue ดู [`@ohnpay/react`](packages/react) และ [`@ohnpay/vue`](packages/vue)

### 5. Server: รับ webhook แล้วส่งของ

```ts
import { verifyWebhook, OhnPaySignatureError } from "ohnpay";

// POST /webhooks/ohnpay
export async function handleWebhook(request: Request): Promise<Response> {
  const rawBody = await request.text(); // body ดิบ ห้าม parse เป็น JSON ก่อนตรวจ

  let event;
  try {
    event = await verifyWebhook(
      rawBody,
      request.headers.get("x-ohnpay-signature"),
      process.env.OHNPAY_WEBHOOK_SECRET!,
      { expectedMode: "test" }, // "live" เมื่อเปิดใช้จริง
    );
  } catch (error) {
    if (error instanceof OhnPaySignatureError) {
      return new Response("invalid signature", { status: 400 });
    }
    throw error;
  }

  if (await alreadyHandled(event.eventId)) {
    return new Response("ok"); // retry และ resend ใช้ eventId เดิม
  }

  if (event.type === "order.paid") {
    const order = await ohnpay.orders.retrieve(event.data.order.transactionId);
    if (order.status === "PAID") {
      await shipOnce(order.orderId); // ทำให้ idempotent: ส่งของครั้งเดียวต่อ Order
    }
  }

  await markHandled(event.eventId);
  return new Response("ok");
}
```

- ตอบ `2xx` ภายใน 9 วินาที งานหนัก (ส่งอีเมล, ตัดสต็อก) ให้เข้าคิวแล้วทำต่อทีหลัง
- ตอบอย่างอื่นหรือ timeout แล้ว Ohnpay จะส่งซ้ำหลัง 1 นาที, 5 นาที, 15 นาที, 1 ชั่วโมง, 6 ชั่วโมง และ 24 ชั่วโมง ร้านดูประวัติและสั่งส่งใหม่ได้ด้วย `orders.webhooks.list()` และ `orders.webhooks.resend()`
- webhook มาจาก IP ของ Cloudflare ซึ่งใช้ร่วมกับลูกค้าทุกรายของ Cloudflare ทำ IP allowlist ไม่ได้ ต้องตรวจลายเซ็นเสมอ

### 6. ลองจ่ายในโหมดทดสอบ

ใน Sandbox หน้าชำระเงินมีปุ่ม **จำลองชำระเงิน (Sandbox)** ซึ่งเปิดแท็บใหม่ให้เลือกผล (จ่ายครบ, ไม่ถึงยอด, เกินยอด) สลิปจำลองผ่านการตรวจจริงทุกขั้น ส่งผลแล้วแท็บจะปิดเอง หน้าชำระเงินจะแสดงผล และ webhook จะถูกส่งเหมือน Live

ตัวอย่างร้านที่รันได้ทันทีอยู่ที่ [`examples/html`](examples/html) (ดู [พัฒนา SDK](#พัฒนา-sdk))

## สถานะของ Order

| สถานะ | ความหมาย | Webhook |
|---|---|---|
| `PENDING` | รอลูกค้าโอนและแนบสลิป | |
| `VERIFYING` | ได้รับสลิปแล้ว กำลังตรวจ | |
| `REVIEW` | สลิปจริงแต่ยอดไม่ตรง รอร้านตัดสินด้วย `orders.review()` (`APPROVE` เป็น `PAID`, `REJECT` กลับเป็น `PENDING`) | `order.review` |
| `PAID` | จ่ายสำเร็จ **จบแล้ว** | `order.paid` |
| `EXPIRED` | เลยกำหนดโอนและ Grace period 10 นาที หรือแนบสลิปไม่ผ่านครบ 5 ครั้ง **จบแล้ว** | `order.expired` |
| `CANCELLED` | ร้านยกเลิกด้วย `orders.cancel()` **จบแล้ว** | `order.cancelled` |

กำหนดโอนตั้งได้ด้วย `expiresIn` (60 ถึง 86400 วินาที ค่าเริ่มต้น 900) ลูกค้าที่โอนทันก่อนกำหนดยังแนบสลิปได้อีก 10 นาที (Grace period)

## รูปแบบการแสดงหน้าชำระเงิน

| `mode` | หน้าตา | ต้องตั้ง Allowed origins |
|---|---|---|
| `"modal"` (ค่าเริ่มต้น) | หน้าต่างกลางจอ 480×720 เต็มจอบนมือถือ ลูกค้าปิดได้ด้วย × หรือ Esc จ่ายสำเร็จแล้วปิดเองใน 5 วินาที | ใช่ |
| `"inline"` | ฝังใน element ของร้าน (`container`) สูงตามเนื้อหา | ใช่ |
| `"redirect"` | พาไปหน้าชำระเงินเต็มจอ จบแล้วกลับมาที่ `redirectUrl` | ไม่ |

- **ปิด modal ไม่ได้ยกเลิก Order** ลูกค้าเปิด `paymentUrl` เดิมได้อีกจนหมดเวลา และกลับมาที่ขั้นเดิมกับเวลาที่เหลือเดิม
- เว็บที่ไม่อยู่ใน Allowed origins จะได้ `onError` ด้วย `origin_not_allowed` และหน้าชำระเงินจะไม่แสดงข้อมูลของ Order
- ถ้า browser ไม่เก็บ cookie ใน iframe (บาง browser ที่บล็อก third-party cookie แบบเข้ม) SDK จะพาลูกค้าไปหน้าชำระเงินเต็มจอเอง
- `redirectUrl` ได้แค่ `?transactionId=…&orderId=…` ไม่มีผลการจ่ายใน URL ร้านต้องถามสถานะจาก server

## ความปลอดภัย

- [ ] Secret key และ webhook secret อยู่ใน env ของ server เท่านั้น (Server SDK ไม่ยอมทำงานใน browser)
- [ ] ยอดเงินและ `orderId` มาจาก server ไม่รับจาก browser
- [ ] ส่งของจาก webhook ที่ตรวจลายเซ็นแล้ว หรือหลังเรียก `orders.retrieve()` ไม่ใช่จาก `onStatus` หรือ `redirectUrl`
- [ ] ตรวจลายเซ็นจาก raw body และส่ง `expectedMode` ให้ตรงกับโหมด
- [ ] dedupe ด้วย `eventId` และส่งของครั้งเดียวต่อ Order
- [ ] โหมด Live ใช้ API key, secret และ webhook secret ของ Live ไม่ปนกับ Sandbox
- [ ] ถ้าเว็บมี Content Security Policy ให้เพิ่ม `https://js.ohnpay.com` ใน `script-src` และ `https://checkout.ohnpay.com` กับ `https://sandbox-checkout.ohnpay.com` ใน `frame-src`

## ตัวอย่างตาม framework

### Express

```ts
import express from "express";
import OhnPay, { verifyWebhook, OhnPaySignatureError } from "ohnpay";

const app = express();
const ohnpay = new OhnPay({
  apiKey: process.env.OHNPAY_API_KEY!,
  secretKey: process.env.OHNPAY_SECRET_KEY!,
});

// webhook ต้องได้ body ดิบ: ใส่ express.raw ก่อน express.json จะ parse
app.post("/webhooks/ohnpay", express.raw({ type: "application/json" }), async (req, res) => {
  try {
    const event = await verifyWebhook(req.body, req.get("x-ohnpay-signature"), process.env.OHNPAY_WEBHOOK_SECRET!, {
      expectedMode: "live",
    });
    await handleEvent(event); // dedupe + orders.retrieve + ส่งของ
    res.sendStatus(200);
  } catch (error) {
    if (error instanceof OhnPaySignatureError) return res.sendStatus(400);
    throw error;
  }
});

app.use(express.json());

app.post("/api/orders", async (req, res) => {
  const cart = await loadCart(req); // ยอดจากฐานข้อมูลของร้าน ไม่ใช่จาก req.body
  const order = await ohnpay.orders.create({ orderId: cart.id, amount: cart.total });
  res.json({ paymentUrl: order.paymentUrl });
});
```

### Hono (Bun, Cloudflare Workers)

```ts
import { Hono } from "hono";
import { verifyWebhook, OhnPaySignatureError } from "ohnpay";

const app = new Hono<{ Bindings: Env }>();

app.post("/webhooks/ohnpay", async (c) => {
  try {
    const event = await verifyWebhook(await c.req.text(), c.req.header("x-ohnpay-signature"), c.env.OHNPAY_WEBHOOK_SECRET, {
      expectedMode: "live",
    });
    c.executionCtx.waitUntil(handleEvent(event)); // ตอบก่อน ทำงานต่อเบื้องหลัง
    return c.text("ok");
  } catch (error) {
    if (error instanceof OhnPaySignatureError) return c.text("invalid signature", 400);
    throw error;
  }
});
```

### Next.js (App Router)

```ts
// app/api/orders/route.ts
import OhnPay from "ohnpay";

const ohnpay = new OhnPay({
  apiKey: process.env.OHNPAY_API_KEY!,
  secretKey: process.env.OHNPAY_SECRET_KEY!,
});

export async function POST() {
  const cart = await currentCart();
  const order = await ohnpay.orders.create({ orderId: cart.id, amount: cart.total });

  return Response.json({ paymentUrl: order.paymentUrl });
}
```

```ts
// app/api/webhooks/ohnpay/route.ts
import { verifyWebhook, OhnPaySignatureError } from "ohnpay";

export async function POST(request: Request) {
  try {
    const event = await verifyWebhook(
      await request.text(),
      request.headers.get("x-ohnpay-signature"),
      process.env.OHNPAY_WEBHOOK_SECRET!,
      { expectedMode: "live" },
    );
    await handleEvent(event);
    return new Response("ok");
  } catch (error) {
    if (error instanceof OhnPaySignatureError) return new Response("invalid signature", { status: 400 });
    throw error;
  }
}
```

```tsx
// app/checkout/pay-button.tsx
"use client";
import { useOhnPayCheckout } from "@ohnpay/react";

export function PayButton() {
  const checkout = useOhnPayCheckout({
    onStatus: ({ status }) => status === "PAID" && location.assign("/thank-you"),
  });

  async function pay() {
    const { paymentUrl } = await fetch("/api/orders", { method: "POST" }).then((r) => r.json());
    checkout.open(paymentUrl);
  }

  return <button onClick={pay}>จ่ายเงิน</button>;
}
```

หน้า `/thank-you` ควรอ่านสถานะจาก server อีกครั้ง ไม่ใช่เชื่อว่าการมาถึงหน้านี้แปลว่าจ่ายแล้ว

## ก่อนเปิดใช้จริง

1. ทดสอบครบวงจรในโหมดทดสอบ: จ่ายสำเร็จ, ยอดไม่ตรง (`REVIEW`), หมดเวลา และ webhook ที่ตอบไม่ทันแล้วถูกส่งซ้ำ
2. ใน Live ตั้งบัญชีรับเงิน, webhook URL และ Allowed origins (`https://` เท่านั้น) แล้วกด **เปิดร้าน**
3. เปลี่ยน env เป็น `live_…` key, secret และ webhook secret ของ Live และเปลี่ยน `expectedMode` เป็น `"live"`
4. ลองจ่ายจริงด้วยยอดเล็ก ๆ แล้วดูว่า webhook มาถึงและส่งของครั้งเดียว

## แก้ปัญหา

| อาการ | สาเหตุที่พบบ่อย |
|---|---|
| `onError` `frame_load_timeout` หรือ `origin_not_allowed` | origin ของเว็บไม่อยู่ใน Allowed origins ของโหมดนั้น (เช็ค `http`/`https`, `www`, port) |
| `OhnPayAuthenticationError` (`401 INVALID_SIGNATURE`) | key กับ secret ไม่คู่กัน ใช้ key ผิดโหมด หรือนาฬิกาของ server เพี้ยนเกิน 5 นาที |
| `OhnPayInvalidRequestError` | ยอดเงินไม่ใช่ string ทศนิยม 2 ตำแหน่ง เช่นส่ง `500` หรือ `"500"` แทน `"500.00"` |
| webhook ได้ `400` ตลอด | body ถูก parse เป็น JSON ก่อนตรวจ (Express: ใช้ `express.raw`), ใช้ secret key แทน webhook secret, หรือ `expectedMode` ไม่ตรง |
| webhook ไม่มาเลย | ยังไม่ได้ตั้ง webhook URL ของโหมดนั้น, URL เป็น `http://`, `localhost` หรือ IP (ตอนพัฒนาใช้ https tunnel เช่น `cloudflared tunnel --url http://localhost:3000`) |
| `loadOhnPay()` throw `script_load_failed` | CSP บล็อก `js.ohnpay.com` หรือเรียกตอน SSR (เรียกหลังหน้าเว็บ mount แล้วเท่านั้น) |

## พัฒนา SDK

```bash
bun install
bun run typecheck
bun test
bun run build
```

ร้านตัวอย่าง (`localhost:4000`, `/react`, `/vue`) กับหน้าชำระเงินจำลอง (`localhost:4001`) รันได้โดยไม่ต้องต่อเน็ต:

```bash
bun run --cwd examples/html dev
```

หน้าชำระเงินจำลองเซ็นและส่ง webhook ไปที่ `POST /webhooks/ohnpay` ของร้านตัวอย่างเอง ใส่ `OHNPAY_API_KEY`, `OHNPAY_SECRET_KEY` (และ `OHNPAY_BASE_URL`, `OHNPAY_WEBHOOK_SECRET`) ใน `examples/html/.env` เพื่อใช้ API จริงแทน

สเปกของ SDK อยู่ใน [`SPEC.md`](SPEC.md) กฎของ repo อยู่ใน [`CLAUDE.md`](CLAUDE.md)
