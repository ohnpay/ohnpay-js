# Ohnpay SDK

ชุด SDK สำหรับเชื่อมร้านค้าของคุณกับ [Ohnpay](https://ohnpay.com) บริการตรวจการชำระเงินสำหรับร้านค้าไทย

ลูกค้าโอนเงินเข้าบัญชีของร้านโดยตรง Ohnpay ไม่ได้รับหรือถือเงินไว้ เราแค่ตรวจว่าลูกค้าจ่ายจริงแล้วแจ้งผลให้ร้าน เงินจึงเข้าบัญชีร้านทันทีโดยไม่ต้องรอรอบโอน

| Package | ใช้ที่ไหน | ใช้ทำอะไร |
|---|---|---|
| [`ohnpay`](packages/node) | server ของร้าน (Node 18+, Bun, Deno, Cloudflare Workers) | สร้างและอ่าน Order ตรวจลายเซ็น webhook |
| [`@ohnpay/js`](packages/js) | browser | แสดงหน้าชำระเงินในเว็บของร้าน หรือพาลูกค้าไปหน้าชำระเงิน |
| [`@ohnpay/react`](packages/react) | React 18+ | `<OhnPayCheckout>` และ `useOhnPayCheckout()` |
| [`@ohnpay/vue`](packages/vue) | Vue 3 | `<OhnPayCheckout>` และ `useOhnPayCheckout()` |

> ตอนนี้เป็นเวอร์ชัน 0.1.0 ยังไม่ได้ขึ้น npm และ `js.ohnpay.com` ยังไม่เปิดใช้งาน

## ภาพรวม

```mermaid
sequenceDiagram
    actor C as ลูกค้า (browser)
    participant S as server ของร้าน
    participant O as Ohnpay

    C->>S: กด "จ่ายเงิน"
    S->>O: orders.create({ orderId, amount })
    O-->>S: paymentUrl
    S-->>C: paymentUrl
    C->>O: ohnpay.checkout() เปิดหน้าชำระเงิน
    C->>O: สแกน QR หรือโอนเข้าบัญชีร้าน แล้วแนบสลิป
    Note over O: ตรวจสลิป
    O-->>C: onStatus PAID (ใช้เปลี่ยนหน้าจอเท่านั้น)
    O->>S: webhook order.paid พร้อม X-Ohnpay-Signature
    Note over S: ตรวจลายเซ็น อ่าน Order ซ้ำ แล้วส่งของ
    S-->>O: 200 ok
```

มีกฎข้อเดียวที่ต้องจำ คือ **สั่งส่งของจาก server เท่านั้น** ให้ใช้ webhook ที่ตรวจลายเซ็นแล้ว หรือเรียก `orders.retrieve()` เอง อย่าเชื่อสถานะที่มาจาก browser ไม่ว่าจะเป็น `onStatus` หรือ query string ของ `redirectUrl` เพราะลูกค้าแก้เองได้

## เริ่มต้นใช้งาน

### 1. ตั้งค่าร้านใน Merchant portal

เข้า [dashboard.ohnpay.com](https://dashboard.ohnpay.com) แล้วเริ่มจากโหมดทดสอบ (Sandbox) ก่อน โหมดนี้ไม่มีเงินจริงเกี่ยวข้อง

| ค่า | ใช้ทำอะไร | เก็บไว้ที่ไหน |
|---|---|---|
| API key (`test_…` หรือ `live_…`) | บอกว่าเป็นร้านไหน โหมดไหน | env ของ server |
| Secret key | ลงชื่อ request ที่ส่งไป API | env ของ server อย่าส่งไป browser |
| Webhook URL | ปลายทางที่ Ohnpay ส่ง Event ไป ต้องเป็น `https://` และใช้ชื่อ host ไม่ใช่ IP | ตั้งใน portal |
| Webhook secret | ใช้ตรวจลายเซ็นของ webhook เป็นคนละค่ากับ secret key | env ของ server |
| เว็บไซต์ที่ฝังหน้าชำระเงิน (Allowed origins) | เว็บที่แสดงหน้าชำระเงินแบบ inline หรือ modal ได้ เช่น `https://shop.example` | ตั้งใน portal |

ค่าทั้งหมดนี้แยกกันในแต่ละโหมด โหมดทดสอบใส่ `http://localhost` และ `http://127.0.0.1` ได้ ส่วนโหมด Live ใส่ได้เฉพาะ `https://`

### 2. ติดตั้ง

```bash
bun add ohnpay @ohnpay/js
```

จะใช้ `npm install`, `pnpm add` หรือ `yarn add` ก็ได้ ถ้าใช้ React ให้ติดตั้ง `@ohnpay/react` และถ้าใช้ Vue ให้ติดตั้ง `@ohnpay/vue` แทน `@ohnpay/js`

```bash
# .env ของ server
OHNPAY_API_KEY=test_...
OHNPAY_SECRET_KEY=...
OHNPAY_WEBHOOK_SECRET=...
```

### 3. สร้าง Order ที่ server

```ts
import OhnPay from "ohnpay";

const ohnpay = new OhnPay({
  apiKey: process.env.OHNPAY_API_KEY!, // SDK ดูจาก prefix ว่าเป็น Live หรือ Sandbox
  secretKey: process.env.OHNPAY_SECRET_KEY!,
});

// POST /api/orders ของร้าน
export async function createPayment(cart: Cart) {
  const order = await ohnpay.orders.create({
    orderId: cart.id, // ID ที่ร้านตั้งเอง ห้ามซ้ำในร้าน ส่งซ้ำด้วย body เดิมจะได้ Order เดิมกลับมา
    amount: cart.total, // เป็น string ทศนิยม 2 ตำแหน่ง เช่น "500.00" ไม่ใช่ number
    description: "เสื้อยืด 2 ตัว",
  });

  return { paymentUrl: order.paymentUrl };
}
```

server เป็นคนกำหนดยอดเงิน browser ได้แค่ `paymentUrl` ที่ server สร้างให้

### 4. เปิดหน้าชำระเงินใน browser

```ts
import { loadOhnPay } from "@ohnpay/js";

const ohnpay = await loadOhnPay({ locale: "th" });

document.querySelector("#pay")!.addEventListener("click", async () => {
  const { paymentUrl } = await fetch("/api/orders", { method: "POST" }).then((r) => r.json());

  ohnpay.checkout({
    paymentUrl,
    mode: "modal",
    onStatus: ({ transactionId, status }) => {
      if (status === "PAID") showThankYou(transactionId); // แค่เปลี่ยนหน้าจอ ยังไม่ได้ยืนยันว่าจ่ายแล้ว
    },
    onError: (error) => console.error(error.code, error.message),
  });
});
```

ถ้าไม่ได้ใช้ bundler ก็ใส่ `<script>` ได้เลย

```html
<script src="https://js.ohnpay.com/v1/ohnpay.js"></script>
<script>
  const ohnpay = OhnPay({ locale: "th" });
  ohnpay.checkout({ paymentUrl, mode: "modal" });
</script>
```

ถ้าใช้ React หรือ Vue ดูวิธีใช้ใน [`@ohnpay/react`](packages/react) และ [`@ohnpay/vue`](packages/vue)

### 5. รับ webhook แล้วส่งของ

```ts
import { verifyWebhook, OhnPaySignatureError } from "ohnpay";

// POST /webhooks/ohnpay
export async function handleWebhook(request: Request): Promise<Response> {
  const rawBody = await request.text(); // อ่าน body แบบดิบ อย่า parse เป็น JSON ก่อนตรวจ

  let event;
  try {
    event = await verifyWebhook(
      rawBody,
      request.headers.get("x-ohnpay-signature"),
      process.env.OHNPAY_WEBHOOK_SECRET!,
      { expectedMode: "test" }, // เปลี่ยนเป็น "live" ตอนเปิดใช้จริง
    );
  } catch (error) {
    if (error instanceof OhnPaySignatureError) {
      return new Response("invalid signature", { status: 400 });
    }
    throw error;
  }

  if (await alreadyHandled(event.eventId)) {
    return new Response("ok"); // ตอนส่งซ้ำ Ohnpay ใช้ eventId เดิม
  }

  if (event.type === "order.paid") {
    const order = await ohnpay.orders.retrieve(event.data.order.transactionId);
    if (order.status === "PAID") {
      await shipOnce(order.orderId); // ต้องส่งของได้แค่ครั้งเดียวต่อ Order แม้จะถูกเรียกซ้ำ
    }
  }

  await markHandled(event.eventId);
  return new Response("ok");
}
```

- ตอบ `2xx` กลับไปภายใน 9 วินาที ส่วนงานที่ใช้เวลานาน เช่น ส่งอีเมลหรือตัดสต็อก ให้ใส่คิวไว้ทำทีหลัง
- ถ้าตอบอย่างอื่นหรือตอบไม่ทัน Ohnpay จะส่งซ้ำหลัง 1 นาที 5 นาที 15 นาที 1 ชั่วโมง 6 ชั่วโมง และ 24 ชั่วโมง ดูประวัติการส่งได้ด้วย `orders.webhooks.list()` และสั่งส่งใหม่ได้ด้วย `orders.webhooks.resend()`
- webhook ส่งมาจาก IP ของ Cloudflare ซึ่งลูกค้าทุกรายของ Cloudflare ใช้ร่วมกัน จึงกรองด้วย IP allowlist ไม่ได้ ต้องตรวจลายเซ็นทุกครั้ง

### 6. ลองจ่ายในโหมดทดสอบ

ในโหมดทดสอบ หน้าชำระเงินมีปุ่ม "จำลองชำระเงิน (Sandbox)" กดแล้วจะเปิดแท็บใหม่ให้เลือกผลว่าจะจ่ายครบ จ่ายไม่ถึงยอด หรือจ่ายเกินยอด สลิปจำลองผ่านการตรวจเหมือนสลิปจริงทุกขั้น พอส่งผลแล้วแท็บจะปิดเอง หน้าชำระเงินจะแสดงผล และ Ohnpay จะส่ง webhook มาเหมือนโหมด Live

ถ้าอยากเห็นร้านตัวอย่างที่ทำงานครบวงจร ดูที่ [`examples/html`](examples/html) วิธีรันอยู่ในหัวข้อ [พัฒนา SDK](#พัฒนา-sdk)

## สถานะของ Order

| สถานะ | ความหมาย | Webhook |
|---|---|---|
| `PENDING` | รอลูกค้าโอนและแนบสลิป | |
| `VERIFYING` | ได้สลิปแล้ว กำลังตรวจ | |
| `REVIEW` | สลิปจริงแต่ยอดไม่ตรง รอร้านตัดสินใจด้วย `orders.review()` ถ้า `APPROVE` จะเป็น `PAID` ถ้า `REJECT` จะกลับไปเป็น `PENDING` | `order.review` |
| `PAID` | จ่ายสำเร็จ เป็นสถานะสุดท้าย | `order.paid` |
| `EXPIRED` | เลยกำหนดโอนและ Grace period 10 นาทีแล้ว หรือแนบสลิปไม่ผ่านครบ 5 ครั้ง เป็นสถานะสุดท้าย | `order.expired` |
| `CANCELLED` | ร้านยกเลิกด้วย `orders.cancel()` เป็นสถานะสุดท้าย | `order.cancelled` |

ตั้งกำหนดโอนได้ด้วย `expiresIn` ตั้งแต่ 60 ถึง 86400 วินาที ค่าเริ่มต้นคือ 900 วินาที ลูกค้าที่โอนทันกำหนดยังแนบสลิปต่อได้อีก 10 นาที ช่วงนี้เรียกว่า Grace period

## รูปแบบการแสดงหน้าชำระเงิน

| `mode` | หน้าตา | ต้องตั้ง Allowed origins ไหม |
|---|---|---|
| `"modal"` (ค่าเริ่มต้น) | หน้าต่างกลางจอขนาด 480×720 บนมือถือจะเต็มจอ ลูกค้าปิดได้ด้วยปุ่ม × หรือ Esc และจะปิดเองหลังจ่ายสำเร็จ 5 วินาที | ต้อง |
| `"inline"` | ฝังอยู่ใน element ที่ร้านกำหนด (`container`) และสูงตามเนื้อหา | ต้อง |
| `"redirect"` | พาลูกค้าไปหน้าชำระเงินเต็มจอ จ่ายเสร็จแล้วกลับมาที่ `redirectUrl` | ไม่ต้อง |

- การปิด modal ไม่ได้ยกเลิก Order ลูกค้าเปิด `paymentUrl` เดิมได้อีกจนกว่าจะหมดเวลา และจะกลับมาที่ขั้นเดิมพร้อมเวลาที่เหลืออยู่
- ถ้าเว็บไม่อยู่ใน Allowed origins จะได้ `onError` ด้วย code `origin_not_allowed` และหน้าชำระเงินจะไม่แสดงข้อมูลของ Order
- บาง browser ไม่ยอมเก็บ cookie ใน iframe เพราะบล็อก third-party cookie แบบเข้มงวด กรณีนี้ SDK จะพาลูกค้าไปหน้าชำระเงินเต็มจอให้เอง
- `redirectUrl` ได้รับแค่ `?transactionId=…&orderId=…` ไม่มีผลการจ่ายใน URL ร้านต้องถามสถานะจาก server เอง

## ความปลอดภัย

- [ ] เก็บ secret key และ webhook secret ไว้ใน env ของ server เท่านั้น ถ้าเผลอเรียก Server SDK ใน browser มันจะไม่ยอมทำงาน
- [ ] ให้ server เป็นคนกำหนดยอดเงินและ `orderId` อย่ารับค่าเหล่านี้จาก browser
- [ ] สั่งส่งของจาก webhook ที่ตรวจลายเซ็นแล้ว หรือหลังเรียก `orders.retrieve()` เท่านั้น อย่าส่งของเพราะได้ `onStatus` หรือเพราะลูกค้ากลับมาที่ `redirectUrl`
- [ ] ตรวจลายเซ็นจาก body ดิบ และส่ง `expectedMode` ให้ตรงกับโหมดที่ใช้
- [ ] กันการทำซ้ำด้วย `eventId` และส่งของได้แค่ครั้งเดียวต่อ Order
- [ ] ในโหมด Live ใช้ API key, secret key และ webhook secret ของ Live ทั้งหมด อย่าปนกับของ Sandbox
- [ ] ถ้าเว็บใช้ Content Security Policy ให้เพิ่ม `https://js.ohnpay.com` ใน `script-src` และเพิ่ม `https://checkout.ohnpay.com` กับ `https://sandbox-checkout.ohnpay.com` ใน `frame-src`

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

// route ของ webhook ต้องได้ body ดิบ จึงประกาศด้วย express.raw ก่อนที่ express.json จะ parse
app.post("/webhooks/ohnpay", express.raw({ type: "application/json" }), async (req, res) => {
  try {
    const event = await verifyWebhook(req.body, req.get("x-ohnpay-signature"), process.env.OHNPAY_WEBHOOK_SECRET!, {
      expectedMode: "live",
    });
    await handleEvent(event); // กันทำซ้ำ อ่าน Order ซ้ำ แล้วส่งของ
    res.sendStatus(200);
  } catch (error) {
    if (error instanceof OhnPaySignatureError) return res.sendStatus(400);
    throw error;
  }
});

app.use(express.json());

app.post("/api/orders", async (req, res) => {
  const cart = await loadCart(req); // อ่านยอดจากฐานข้อมูลของร้าน ไม่ใช่จาก req.body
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
    c.executionCtx.waitUntil(handleEvent(event)); // ตอบกลับก่อน แล้วค่อยทำงานต่อเบื้องหลัง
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

หน้า `/thank-you` ควรอ่านสถานะจาก server อีกรอบ การที่ลูกค้ามาถึงหน้านี้ไม่ได้แปลว่าจ่ายแล้ว

## ก่อนเปิดใช้จริง

1. ทดสอบให้ครบในโหมดทดสอบ ทั้งจ่ายสำเร็จ จ่ายยอดไม่ตรงจนเข้า `REVIEW` ปล่อยให้หมดเวลา และ webhook ที่ตอบไม่ทันจนถูกส่งซ้ำ
2. ในโหมด Live ตั้งบัญชีรับเงิน webhook URL และ Allowed origins (`https://` เท่านั้น) แล้วกด "เปิดร้าน"
3. เปลี่ยน env ไปใช้ API key (`live_…`), secret key และ webhook secret ของ Live แล้วเปลี่ยน `expectedMode` เป็น `"live"`
4. ลองจ่ายจริงด้วยยอดเล็ก ๆ แล้วเช็คว่า webhook มาถึง และร้านส่งของแค่ครั้งเดียว

## แก้ปัญหา

| อาการ | สาเหตุที่เจอบ่อย |
|---|---|
| `onError` ได้ `frame_load_timeout` หรือ `origin_not_allowed` | เว็บไม่อยู่ใน Allowed origins ของโหมดนั้น ลองเช็คว่า `http` กับ `https`, `www` และ port ตรงกันไหม |
| `OhnPayAuthenticationError` (`401 INVALID_SIGNATURE`) | API key กับ secret key ไม่ใช่คู่เดียวกัน ใช้ key ผิดโหมด หรือนาฬิกาของ server คลาดเกิน 5 นาที |
| `OhnPayInvalidRequestError` | ยอดเงินไม่ใช่ string ทศนิยม 2 ตำแหน่ง เช่น ส่ง `500` หรือ `"500"` แทน `"500.00"` |
| webhook ได้ `400` ทุกครั้ง | body ถูก parse เป็น JSON ไปก่อนตรวจ (ใน Express ให้ใช้ `express.raw`) ใช้ secret key แทน webhook secret หรือ `expectedMode` ไม่ตรงกับโหมด |
| webhook ไม่มาเลย | ยังไม่ได้ตั้ง webhook URL ของโหมดนั้น หรือ URL เป็น `http://`, `localhost` หรือ IP ระหว่างพัฒนาให้เปิด https tunnel เช่น `cloudflared tunnel --url http://localhost:3000` |
| `loadOhnPay()` throw `script_load_failed` | CSP บล็อก `js.ohnpay.com` หรือเรียกระหว่าง SSR ต้องเรียกหลังหน้าเว็บ mount แล้ว |

## พัฒนา SDK

```bash
bun install
bun run typecheck
bun test
bun run build
```

repo นี้มีร้านตัวอย่าง (`localhost:4000`, `/react`, `/vue`) และหน้าชำระเงินจำลอง (`localhost:4001`) ที่รันได้โดยไม่ต้องต่อเน็ต

```bash
bun run --cwd examples/html dev
```

หน้าชำระเงินจำลองจะลงชื่อและส่ง webhook ไปที่ `POST /webhooks/ohnpay` ของร้านตัวอย่างเอง ถ้าอยากต่อกับ API จริง ให้ใส่ `OHNPAY_API_KEY` และ `OHNPAY_SECRET_KEY` ใน `examples/html/.env` แล้วเพิ่ม `OHNPAY_BASE_URL` และ `OHNPAY_WEBHOOK_SECRET` ตามที่ต้องใช้

สเปกของ SDK อยู่ใน [`SPEC.md`](SPEC.md) และกฎของ repo อยู่ใน [`CLAUDE.md`](CLAUDE.md)
