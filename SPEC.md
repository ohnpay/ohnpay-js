# OhnPay Checkout SDK — SPEC (v1 draft)

> สถานะ: **Draft** · อัปเดต 2026-12-14 (เพิ่ม OAuth ของ App ใน §8)
> ที่มาและเหตุผลของการออกแบบอยู่ในโน้ต Obsidian `Projects/OhnPay/Checkout SDK.md`
> เอกสารนี้กำหนดว่า **SDK v1 ต้องทำอะไรได้บ้าง** และสัญญา (contract) ระหว่าง SDK ↔ หน้า checkout ↔ API
> สัญญาของ Merchant API มาจาก repo ohnpay (`docs/04-api.md`, Spec v2) SDK ห่อ API ที่มีอยู่แล้ว ไม่เพิ่ม endpoint ใหม่
> ส่วนที่ยังไม่ได้ตัดสินใจรวมไว้ที่ [§12 Open Questions](#12-open-questions) ส่วนที่เลื่อนไปหลัง v1 อยู่ที่ [§13](#13-หลัง-v1-หน้าบ้านสร้าง-order-publishable-key--checkout-link)

---

## 1. เป้าหมายและขอบเขต

### เป้าหมาย
ให้ร้านค้ารับชำระเงินด้วยการโอนเข้าบัญชีของร้าน + แนบสลิปได้ **บนหน้าเว็บของร้านเอง** (inline / modal) โดยไม่ต้องพาลูกค้าออกไปหน้าชำระเงิน และร้านทำขั้นตอนยืนยันการจ่ายฝั่ง server ได้ถูกต้องโดยไม่พลาดง่าย

OhnPay ไม่รับหรือถือเงิน เงินเข้าบัญชีร้านโดยตรง OhnPay ตรวจสลิปและรายงานผลเท่านั้น

v1 ใช้ทางเดียว: **server ของร้านสร้าง Order** (`POST /v1/orders`) แล้วส่ง `paymentUrl` ให้ SDK เปิด ยอดเงินจึงมาจาก server ของร้านเสมอ (ตัดสิน 2026-11-27 เพราะปลอดภัยกว่า: ไม่มี key ฝั่ง browser และ pay-web ไม่ต้องได้สิทธิ์สร้าง Order)

### อยู่ใน v1
| Package | หน้าที่ |
|---|---|
| `@ohnpay/js` | core ฝั่ง browser ไม่มี framework: inline, modal, redirect |
| `@ohnpay/react` | wrapper บาง ๆ สำหรับ React 18+ |
| `@ohnpay/vue` | wrapper บาง ๆ สำหรับ Vue 3 |
| `ohnpay` | Server SDK สำหรับ Node/Bun (TypeScript): ลงชื่อ request, orders, webhook verify และ OAuth ของ App (§8) |
| `ohnpay.js` (IIFE) | build ของ `@ohnpay/js` สำหรับใส่ `<script>` ตรง ๆ โฮสต์ที่ `js.ohnpay.com/v1/` |

### ไม่อยู่ใน v1
- หน้าบ้านสร้าง Order เอง (Publishable key + Checkout link) ดู §13
- Server SDK ภาษา PHP / Python
- WooCommerce plugin
- ให้ร้านปรับหน้าตา (theme) ของหน้าใน iframe ได้ละเอียด *(v1 มีแค่ `locale`)*
- Popup window (`window.open`)

### Non-goals (หลักที่ต้องยึด)
- SDK **ไม่** render ฟอร์มจ่ายเงินลง DOM ของร้าน ทุกอย่างอยู่ใน iframe ของหน้า checkout
- SDK ฝั่ง browser **ไม่** เป็นแหล่งความจริงของสถานะการจ่าย
- ฝั่ง browser **ไม่มี key** ใด ๆ และ **ไม่เคยกำหนดยอดเงิน**

---

## 2. คำศัพท์

ใช้คำเดียวกับ `GLOSSARY.md` ของ repo ohnpay

| คำ | ความหมาย |
|---|---|
| **Order** | รายการเรียกเก็บเงิน 1 รายการ สร้างโดย backend ร้านด้วย `POST /v1/orders` หรือสร้างใน Merchant portal (Payment Link) |
| **Transaction ID** (`txn_…`) | รหัสของ Order ที่ OhnPay ออกให้ เดาไม่ได้ ใช้เป็นกุญแจเปิดหน้าชำระเงิน |
| **Order ID** | รหัสที่ร้านตั้งเอง unique ต่อร้าน |
| **`paymentUrl`** | ลิงก์หน้าชำระเงินของ Order ที่ API คืนมา เช่น `https://checkout.ohnpay.com/p/txn_…` SDK รับค่านี้ |
| **API key** (`live_…` / `test_…`) + **secret key** | ใช้ฝั่ง server เท่านั้น ลงชื่อทุก request ด้วย HMAC |
| **Webhook secret** | คนละค่ากับ secret key ใช้ตรวจ `X-Ohnpay-Signature` |
| **Allowed origins** | รายการเว็บไซต์ที่ร้านระบุใน Merchant portal ว่าฝังหน้าชำระเงินได้ ไม่ระบุ = ฝังไม่ได้ |
| **Host page** | หน้าเว็บของร้านที่โหลด SDK |
| **Checkout frame** | iframe `https://checkout.ohnpay.com/e/{transactionId}?parent=…` |
| **Mode** | Live หรือ Sandbox แยกกันด้วยโดเมน (`checkout.` / `sandbox-checkout.`) SDK รู้จาก origin ของ `paymentUrl` |
| **Developer** | User ที่สร้าง App ที่ `developer.ohnpay.com` |
| **App** | OAuth client ของ Developer มี Client ID และ Client Secret แยกต่อโหมด ใช้ Merchant API แทนร้านที่อนุญาตแล้ว |
| **App connection** | การที่ Owner อนุญาตให้ App หนึ่งทำงานกับร้านหนึ่งในโหมดหนึ่งด้วย scope ที่ระบุ token หนึ่งสายต่อหนึ่ง App connection |
| **Access token** / **Refresh token** | token ของ App connection access token ส่งเป็น `Authorization: Bearer` อายุ 15 นาที refresh token ใช้ขอชุดใหม่และใช้ได้ครั้งเดียว |

---

## 3. Flow หลัก

```
Backend ร้าน              Frontend ร้าน (SDK)          checkout.ohnpay.com         api.ohnpay.com
    │ POST /v1/orders (API key + X-Signature) ────────────────────────────────────────▶│
    │◀──────────────────────── { transactionId, paymentUrl, totalAmount, expiresAt } ──│
    │── paymentUrl ──▶│
    │                 │── สร้าง iframe /e/{txn}?parent=… ─▶│
    │                 │◀── ready / resize / status ────────│
    │                 │                                    │── ลูกค้าโอน แนบสลิป → ตรวจผ่าน Slip2Sure
    │                 │◀── status { PAID } ────────────────│
    │◀─ transactionId ─│ (onStatus)
    │ GET /v1/orders/{transactionId} ─────────────────────────────────────────────────▶│
    │ ตรวจ status / totalAmount / orderId → ยืนยัน order (idempotent)
    │◀═══════════════════ webhook order.paid + X-Ohnpay-Signature (แหล่งความจริงหลัก) ══│
```

**กฎ:** ร้านต้องยืนยัน order จาก server เท่านั้น (ผล `GET /v1/orders/{transactionId}` หรือ webhook ที่ตรวจลายเซ็นแล้ว) ห้ามยืนยันจาก `onStatus` อย่างเดียว เพราะปลอมผ่าน DevTools ได้ Doc และตัวอย่างโค้ดทุกชิ้นต้องเขียนกฎนี้ไว้

**ทำไมไม่มี publishable key:** `transactionId` เดาไม่ได้อยู่แล้ว และเว็บไหนฝังได้ ตัดสินที่ server จาก Allowed origins ของร้านเจ้าของ Order key ฝั่ง browser จึงไม่ได้ช่วยอะไรเพิ่ม และ SDK รู้ Live/Sandbox จาก `paymentUrl` เอง

---

## 4. `@ohnpay/js` — Client SDK

### 4.1 การโหลด
```html
<script src="https://js.ohnpay.com/v1/ohnpay.js"></script>
<script> const ohnpay = OhnPay({ locale: 'th' }); </script>
```
```ts
import { loadOhnPay } from '@ohnpay/js';
const ohnpay = await loadOhnPay({ locale: 'th' }); // ใส่ <script> ให้และรอโหลดเสร็จ
```
- `@ohnpay/js` บน npm มีทั้ง **loader** (`loadOhnPay`) และ type definitions
- npm package เป็น **loader** แบบ Stripe (ตัดสิน 2026-11-29 เดิม Q1): `loadOhnPay()` ใส่ `<script>` ของ `js.ohnpay.com/v1/ohnpay.js` แล้วคืน instance ตัว core มีที่เดียวคือไฟล์บน CDN จึงแก้บั๊ก security ได้โดยร้านไม่ต้องอัปเดต และร้านที่ไม่มี bundler ใช้ `<script>` ตรง ๆ ได้แบบเดียวกัน
- ความผิดพลาดตอนเรียก `checkout()` (`invalid_payment_url`, `invalid_options`, `container_not_found`) **throw ทันที** เป็น `Error` ที่มี `code` เพราะเป็นบั๊กของโค้ดร้าน ไม่ใช่เหตุการณ์ระหว่างจ่าย error ที่เกิดหลังสร้าง iframe แล้วส่งทาง `onError`
- **การ import ต้องไม่แตะ `window` / `document`** (SSR-safe) จะแตะได้เฉพาะตอนเรียก `loadOhnPay()` หรือ `checkout()`

### 4.2 Public API

```ts
declare function OhnPay(options?: OhnPayOptions): OhnPayInstance;

interface OhnPayOptions {
  locale?: 'th' | 'en';          // default 'th'
  /** ใช้ตอน dev เท่านั้น เพิ่ม origin ของ checkout ที่ยอมรับ เช่น http://localhost:3000 */
  devCheckoutOrigins?: string[];
}

interface OhnPayInstance {
  checkout(options: CheckoutOptions): CheckoutHandle;
}

type CheckoutMode = 'inline' | 'modal' | 'redirect';

/** สถานะของ Order ตาม Spec v2 */
type OrderStatus = 'PENDING' | 'VERIFYING' | 'REVIEW' | 'PAID' | 'EXPIRED' | 'CANCELLED';

interface CheckoutOptions {
  paymentUrl: string;            // จาก POST /v1/orders
  mode?: CheckoutMode;           // default 'modal'
  container?: string | HTMLElement; // บังคับใส่เมื่อ mode = 'inline'
  onReady?: () => void;
  onStatus?: (event: { transactionId: string; status: OrderStatus }) => void;
  onClose?: () => void;          // ลูกค้าปิด modal (ไม่ได้ยกเลิก Order)
  onError?: (error: OhnPayError) => void;
}

interface CheckoutHandle {
  /** ลบ iframe / overlay และ listener ทั้งหมด เรียกซ้ำได้ (idempotent) */
  destroy(): void;
  readonly state: 'loading' | 'ready' | 'closed' | 'errored' | 'destroyed';
  /** สถานะล่าสุดที่ frame แจ้งมา ใช้แสดงผลเท่านั้น */
  readonly lastStatus: OrderStatus | null;
}

interface OhnPayError {
  code: OhnPayErrorCode;
  message: string;               // ข้อความสำหรับ dev ไม่ใช่สำหรับลูกค้า
}
```

`checkout()` ตรวจ `paymentUrl` ก่อนสร้าง iframe:
- ต้อง parse ได้ เป็น `https:` และ origin อยู่ในรายการ checkout ของ OhnPay ที่ฝังไว้ใน SDK (`checkout.ohnpay.com`, `sandbox-checkout.ohnpay.com`, `checkout-uat.ohnpay.com`, `sandbox-checkout-uat.ohnpay.com`) หรือใน `devCheckoutOrigins`
- path ต้องเป็น `/p/{transactionId}` SDK แปลงเป็น `/e/{transactionId}?parent={location.origin}&locale=…&mode=inline|modal`
- `checkoutOrigin` ของ handle = origin ของ `paymentUrl` ใช้ตรวจ message และ redirect ทุกครั้ง

### 4.3 พฤติกรรมแต่ละโหมด
| | inline | modal | redirect |
|---|---|---|---|
| UI | iframe ใน `container` กว้าง 100% | overlay เต็มจอ + iframe ตรงกลาง มีปุ่มปิด | `location.assign(paymentUrl)` |
| ความสูง | ปรับตาม `resize` | คงที่ 480×720px ไม่เกิน 90% ของจอ ไม่เปลี่ยนตาม `resize` หน้าข้างในล็อกส่วนหัวกับส่วนท้ายแล้วเลื่อนแค่ตรงกลาง | – |
| ปิดได้โดย | `destroy()` | ปุ่มปิด, `Esc`, `destroy()` → เรียก `onClose` | – |
| callbacks | ครบ | ครบ | ไม่มี (หน้าเปลี่ยนไปแล้ว) |
| มือถือ | – | เต็มจอ, ล็อก scroll ของ body ไว้ แล้วคืนค่าเดิมตอนปิด | – |

กฎร่วม:
- เรียก `checkout()` ซ้ำบน `container` เดิมโดยยังไม่ `destroy()` ตัวเก่า → SDK destroy ตัวเก่าให้ก่อน แล้ว `console.warn`
- ถ้า iframe ไม่ส่ง `ready` ภายใน **15 วินาที** → `onError({ code: 'frame_load_timeout' })` แต่ไม่ลบ iframe ทิ้ง (สาเหตุที่พบบ่อย: host page ไม่อยู่ใน Allowed origins ดู §12-Q4)
- `onStatus` เรียกทุกครั้งที่สถานะเปลี่ยน รวมครั้งแรกหลัง `ready` สถานะสุดท้ายคือ `PAID`, `EXPIRED`, `CANCELLED` หลังจากนั้นไม่มี `onStatus` อีก
- `REVIEW` ไม่ใช่สถานะสุดท้าย: สลิปจริงแต่ยอดไม่ตรง รอร้านตัดสิน (`APPROVE` → `PAID`, `REJECT` → กลับเป็น `PENDING` ให้ลูกค้าแนบใหม่)
- Order อาจเป็น `PAID` หลัง `expiresAt` ได้ เพราะมี Grace period 10 นาที ถือว่ายังเปิดอยู่จนกว่าจะได้ `EXPIRED`
- หลังสถานะสุดท้าย iframe ยังแสดงผลต่อไป ร้านเป็นคนตัดสินใจเองว่าจะ `destroy()` เมื่อไหร่
- ได้ `needs_redirect` จาก frame → SDK เปลี่ยนเป็นโหมด redirect เอง (`location.assign(paymentUrl)`)

### 4.4 Error codes (client)
| code | เมื่อไหร่ |
|---|---|
| `invalid_payment_url` | `paymentUrl` ไม่ใช่ลิงก์หน้าชำระเงินของ OhnPay |
| `invalid_options` | ใส่ option ผิด เช่น inline แต่ไม่มี `container` |
| `container_not_found` | หา selector ไม่เจอ |
| `frame_load_timeout` | ไม่ได้รับ `ready` ภายในเวลาที่กำหนด |
| `origin_not_allowed` | host page ไม่อยู่ใน Allowed origins ของร้าน *(ดู §12-Q4 ว่าตรวจเจอได้ยังไง)* |
| `order_not_found` | ไม่มี Order นี้ |
| `internal_error` | อื่น ๆ |

Order ที่ `PAID` / `EXPIRED` / `CANCELLED` อยู่แล้วตอนเปิด **ไม่ใช่ error** frame แสดงผลและส่ง `status` ตามปกติ

---

## 5. postMessage Protocol (checkout frame ↔ SDK)

### 5.1 Envelope
```ts
interface OhnPayMessage<T extends string = string, D = unknown> {
  source: 'ohnpay';
  version: 1;              // version ของ protocol แยกจาก version ของ npm package
  type: T;
  transactionId: string;
  data?: D;
}
```

### 5.2 Frame → SDK
| type | data | หมายเหตุ |
|---|---|---|
| `ready` | – | หน้า checkout พร้อมใช้งาน |
| `resize` | `{ height: number }` | px, SDK ปัดค่าและจำกัดไว้ในช่วง 200–4000 |
| `status` | `{ status: OrderStatus }` | ส่งครั้งแรกหลัง `ready` และทุกครั้งที่สถานะเปลี่ยน |
| `close` | – | ลูกค้ากดปิดในหน้า (modal) |
| `error` | `{ code: OhnPayErrorCode, message: string }` | |
| `needs_redirect` | – | ฝังไม่ได้ เช่น browser บล็อก cookie ของ frame ให้ SDK เปลี่ยนเป็นโหมด redirect |
| `redirect` | `{ url: string }` | ขอให้ SDK เปลี่ยนหน้าหลัก (ไปหน้าของ provider เมื่อเปิด popup ไม่ได้ หรือ `redirectUrl` ของร้านตอนจบ) ปกติ frame เปิดหน้าของ provider ใน popup เอง ไม่ส่ง message นี้ (adr/0045 ของ repo ohnpay) |

### 5.3 SDK → Frame
ไม่มีใน v1 ค่าที่ frame ต้องรู้ (`parent`, `locale`) ส่งทาง query string ส่วน `parent` server ตรวจกับ Allowed origins และ `frame-ancestors` บังคับอีกชั้น

### 5.4 กฎความปลอดภัยของ protocol (MUST)
1. SDK รับเฉพาะ message ที่ `event.origin === checkoutOrigin` **และ** `event.source === iframe.contentWindow` **และ** `data.source === 'ohnpay'` **และ** `data.transactionId` ตรงกับ Order ของ handle นี้
2. Frame ส่ง message ด้วย `targetOrigin` = `parent` ที่ server ตรวจแล้วว่าอยู่ใน Allowed origins **ห้ามใช้ `'*'`** (ยกเว้นหน้า `origin_not_allowed` ที่ไม่มีข้อมูลของ Order ดู §12-Q4)
3. `redirect`: SDK ทำ `new URL(url)` แล้วยอมเฉพาะเมื่อ `url.origin === checkoutOrigin` เป๊ะ ๆ ห้ามใช้ `endsWith` ถ้าไม่ผ่านให้ทิ้ง message แล้วเรียก `onError('internal_error')`
   - BYOK: frame ส่ง URL หน้าของ OhnPay ที่พาต่อไปหน้าของ provider
   - จบ Order แล้วร้านตั้ง `redirectUrl` ไว้: frame ส่ง `{checkoutOrigin}/p/{transactionId}` แล้วหน้า `/p/` พาไป `redirectTo` เอง frame จึงไม่ต้องส่ง URL ของร้านให้ SDK
4. Message ที่ `version` ไม่รู้จัก หรือ `type` ไม่รู้จัก → ทิ้งเงียบ ๆ (เพื่อ forward-compat)
5. iframe ใช้ `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"` **ไม่ใส่** `allow-top-navigation` (`allow-popups-to-escape-sandbox` ให้หน้าของ provider ใน popup ทำงานนอก sandbox ได้ ซึ่งฟอร์มบัตรและ 3-D Secure ต้องใช้ frame เปิด popup ได้แค่หน้าของ origin ตัวเอง) และใส่ `allow="clipboard-write"` *(ต้องทดสอบว่าอัปโหลดรูปจากกล้อง/แกลเลอรีบนมือถือได้ ดู §10)*
6. ข้อมูลใน `status` ใช้แสดงผลเท่านั้น ไม่มียอดเงินหรือข้อมูลผู้โอน

---

## 6. Checkout Frame (ฝั่ง pay-web ใน repo ohnpay) — สิ่งที่ SDK ต้องพึ่ง

ไม่ใช่โค้ดใน repo นี้ ทำแล้วใน repo ohnpay ตาม adr/0032 (branch `feat/checkout-embed`) และทดสอบกับ `examples/html` แบบ Order จริงแล้ว (ตั้ง `OHNPAY_API_KEY`, `OHNPAY_SECRET_KEY`, `OHNPAY_BASE_URL` ใน `examples/html/.env`)

### 6.1 โดเมน
- ทำแล้วตาม adr/0031 ของ repo ohnpay: pay-web ตัวเดียวมี 2 host ต่อโหมด Order จาก `POST /v1/orders` ได้ `paymentUrl` ที่ `checkout.ohnpay.com` (`PAYMENT_ORIGIN`) และ Payment Link ที่ร้านสร้างใน Merchant portal (รวม Top-up และการซื้อ Plan) อยู่ที่ `buy.ohnpay.com` (`PAYMENT_LINK_ORIGIN`) Sandbox ใช้ `sandbox-checkout` และ `sandbox-buy`
- SDK รับเฉพาะ host `checkout` เพราะ v1 เปิดได้แค่ Order ที่ server ของร้านสร้าง (§3) ลิงก์ `buy` ส่งให้ลูกค้าเปิดเองไม่ต้องผ่าน SDK
- `pay.ohnpay.com` เลิกใช้แล้ว host ของหน้าแชร์ Checkout link หลัง v1 (§13) ยังไม่ได้ตัดสิน และห้ามชนกับ `buy` ซึ่งเป็นของ Payment Link
- Staging: `checkout-uat.ohnpay.com`, `sandbox-checkout-uat.ohnpay.com` (ใช้แล้วตั้งแต่ 2026-11-29) และ `buy-uat`, `sandbox-buy-uat`

### 6.2 Route embed
- URL: `https://checkout.ohnpay.com/e/{transactionId}?parent={hostOrigin}&locale=th&mode=modal&popup=1` (`mode` ไม่มี = `inline`)
- `popup=1`: iframe มี `allow-popups-to-escape-sandbox` frame จึงเปิดหน้าของ provider ใน popup ได้ (`/p/{transactionId}/provider`) ไม่มี (SDK เก่า) หรือ browser บล็อก popup → frame ส่ง `redirect` แบบเดิม ดู adr/0045 ของ repo ohnpay
- แยกจาก `/p/` เพื่อให้หน้าเต็มยังมีกฎเข้มเหมือนเดิม (CSP, `X-Frame-Options`)
- ไม่มี header/footer, พื้นหลังโปร่งใส, ห้ามเปลี่ยนหน้าเอง ต้องส่ง `redirect` ให้ SDK
- ตอนโหลด server อ่าน Allowed origins ของร้านเจ้าของ Order แล้ว
  - `parent` อยู่ในรายการ → `Content-Security-Policy: frame-ancestors <parent เท่านั้น>` และไม่ส่ง `X-Frame-Options`
  - ไม่อยู่ → หน้า `origin_not_allowed` (ดู §12-Q4)
- กด `Esc` ขณะ focus อยู่ใน iframe จะไม่ถึงหน้าของร้าน frame จึงต้องฟัง `keydown` เองแล้วส่ง `close` (SDK ไม่สนใจ `close` ในโหมด inline frame จึงส่งได้เสมอ)
- มุมขวาบนของหน้า embed ต้องเว้นที่ราว 48×48 px ไว้ให้ปุ่มปิดของ modal ที่ SDK วางทับ
- สถานะอยู่ที่ Order บน server: ลูกค้าสลับไปแอปธนาคารแล้วแท็บ reload ก็กลับมาเห็นสถานะเดิม
- ส่ง `resize` ทุกครั้งที่ความสูงเนื้อหาเปลี่ยน (ใช้ `ResizeObserver` บน `body`) วัดความสูงของเนื้อหา เช่น `document.body.offsetHeight` ห้ามใช้ `document.documentElement.scrollHeight` เพราะไม่น้อยกว่าความสูงของ iframe ทำให้ frame ไม่หดลงเลย
- pay-web ต้องได้แค่สิทธิ์ `SELECT` บนตาราง Allowed origins (`packages/db/roles/pay-web.sql`) ไม่ต้องได้สิทธิ์สร้าง Order

### 6.3 Session ใน iframe
- Pay API ทุก request ต้องมี pay session cookie ที่ผูกกับ Transaction ID และ CSRF token ของหน้าเต็มเป็น `__Host-ohnpay-pay` แบบ `SameSite=Lax` ซึ่ง **browser ไม่ส่งเมื่ออยู่ใน iframe บนเว็บร้าน**
- Route embed ใช้ cookie แยก `__Host-ohnpay-pay-embed` แบบ `SameSite=None; Secure; Partitioned` (CHIPS) cookie ผูกกับเว็บร้านนั้นเท่านั้น
- CSRF token และการตรวจ `Origin` ใช้แบบเดิม เพราะ request จาก iframe มี Origin เป็น checkout origin เอง
- ถ้า browser ไม่เก็บ cookie → frame ส่ง `needs_redirect`

### 6.4 Allowed origins (Merchant portal)
- หน้าตั้งค่าบอกชัดว่า **"ต้องระบุเว็บไซต์ก่อน หน้าชำระเงินจึงจะแสดงในเว็บของคุณได้"**
- origin เต็ม (scheme + host + port) ไม่มี path ไม่มี wildcard · Live ต้อง `https` · `http://localhost:*` และ `http://127.0.0.1:*` ใส่ได้เฉพาะ Sandbox · ห้ามโดเมนของ OhnPay · ไม่เกิน 10 รายการต่อร้านต่อโหมด
- แยกค่าตามโหมด (ฐาน Live / Sandbox) แก้บน Live ต้องมี Step-up และลง audit log
- logic อยู่ใน `packages/core` และเพิ่ม grant ใน `packages/db/roles/merchant-portal.sql`

---

## 7. `@ohnpay/react` และ `@ohnpay/vue`

หลัก: เปลือกบาง ๆ ไม่มี logic ของตัวเอง, ใส่ `react` / `vue` เป็น `peerDependencies`, mount ฝั่ง client เท่านั้น และ destroy ตอน unmount

### 7.1 React
```tsx
'use client';
import { OhnPayCheckout } from '@ohnpay/react';

<OhnPayCheckout
  paymentUrl={paymentUrl}
  mode="inline"              // 'inline' | 'modal'
  locale="th"
  onReady={...}
  onStatus={({ transactionId, status }) => checkOrder(transactionId)}
  onClose={...}
  onError={...}
  className="..."            // ใส่ที่ div container
/>
```
- mount ใน `useEffect` แล้วคืน `handle.destroy` เป็น cleanup ต้องรองรับ StrictMode ที่ mount สองรอบ
- เปลี่ยน `paymentUrl` หรือ `mode` → destroy แล้ว mount ใหม่
- เปลี่ยน callback → **ไม่** mount ใหม่ (เก็บ callback ล่าสุดไว้ใน ref)
- `mode` ของ component ค่าเริ่มต้นคือ `"inline"` ส่วน `mode="modal"` ไม่ render อะไรให้เห็น เปิด modal ทันทีที่ mount
- modal ที่เปิดจากปุ่มใช้ hook `useOhnPayCheckout()` คืน `{ open(paymentUrl), close(), isOpen, lastStatus }` และปิดเองตอน unmount (ตัดสิน 2026-11-29 เดิม Q6: ทำทั้งสองแบบ)
- error ทุกอย่าง รวมถึงที่ `checkout()` throw และโหลด script ไม่ได้ (`script_load_failed`) ไปที่ `onError` เพราะหลัง `await` ไม่มีใครรับ throw ได้ ถ้าไม่มี `onError` จะเขียนลง `console.error`
- ทั้งสอง wrapper ใช้ `mountCheckout()` ของ `@ohnpay/js` ที่ยกเลิกได้ระหว่างโหลด build ของ React มี `"use client"` เป็นบรรทัดแรกสำหรับ Next.js App Router

### 7.2 Vue 3
```vue
<OhnPayCheckout
  :payment-url="paymentUrl"
  mode="inline"
  @ready="..." @status="({ transactionId }) => checkOrder(transactionId)" @close="..." @error="..."
/>
```
- mount ใน `onMounted` และ destroy ใน `onBeforeUnmount`, `watch` ค่า `paymentUrl` / `mode`
- Doc ต้องแนะนำร้านที่ใช้ Nuxt ให้ห่อด้วย `<ClientOnly>`
- ใช้ render function ไม่มี SFC จึงไม่ต้องมี compiler ของ Vue ตอน build และมี composable `useOhnPayCheckout()` แบบเดียวกับ React (`isOpen`, `lastStatus` เป็น ref)

---

## 8. `ohnpay` — Server SDK (Node / Bun)

```ts
import OhnPay from 'ohnpay';
const ohnpay = new OhnPay({
  apiKey: process.env.OHNPAY_API_KEY!,       // live_… หรือ test_…
  secretKey: process.env.OHNPAY_SECRET_KEY!,
  timeoutMs: 10_000,
  maxRetries: 2,
});

const order = await ohnpay.orders.create({
  orderId: 'A001',             // unique ต่อร้าน ยิงซ้ำด้วย body เดิมได้ Order เดิม
  amount: '500.00',            // string ทศนิยม 2 ตำแหน่ง ห้ามใช้ number
  description: 'เสื้อยืด 2 ตัว',
  redirectUrl: 'https://shop.example/orders/A001',
  metadata: { userId: '42' },
});
// → { transactionId: 'txn_…', orderId, status: 'PENDING', totalAmount, expiresAt, paymentUrl }

const current = await ohnpay.orders.retrieve(order.transactionId);
const byOrderId = await ohnpay.orders.retrieveByOrderId('A001');
await ohnpay.orders.cancel(order.transactionId);
await ohnpay.orders.review(order.transactionId, { decision: 'APPROVE', note: '...' });
await ohnpay.orders.webhooks.list(order.transactionId);
await ohnpay.orders.webhooks.resend(order.transactionId);

const refund = await ohnpay.orders.refunds.create(
  order.transactionId,
  { amount: '200.00' },                     // paymentReference ไม่บังคับ: ใส่เมื่อคืนการจ่ายซ้ำ
  { idempotencyKey: 'refund-A001-1' },      // ไม่ส่ง → SDK สร้างด้วย crypto.randomUUID()
);
// → 202 { refundId: 'rfd_…', status: 'PENDING', amount, currency, provider, reference, paymentReference, failureCode, createdAt, refundedAt }

const available = await ohnpay.payOptions.list();
// → { acceptingOrders: true, limits: { minTotalAmount: '0.01', maxTotalAmount: '49999.99' },
//     payOptions: [{ option: 'SLIP', requires: [] }, { option: 'TRUEMONEY_WALLET', requires: ['SLIP'] }] }

const event = await ohnpay.webhooks.verify(rawBody, request.headers.get('x-ohnpay-signature'), webhookSecret);
// → { eventId, type: 'order.paid' | 'order.review' | 'order.expired' | 'order.cancelled' | 'order.refunded', mode: 'live' | 'test', createdAt, data: { order } }
// ลายเซ็นผิด / t ห่างเกิน 5 นาที → throw OhnPaySignatureError
```

ข้อกำหนด:
- Base URL เลือกจาก prefix ของ API key: `live_` → `https://api.ohnpay.com/v1`, `test_` → `https://sandbox-api.ohnpay.com/v1` ส่ง `baseUrl` ทับได้ (Staging / dev)
- ถ้า `new OhnPay()` ถูกเรียกใน browser (`typeof window !== 'undefined'` และไม่ใช่ worker runtime) → throw ทันที กัน secret key หลุดไปฝั่ง client
- **ลงชื่อทุก request** ตาม Spec v2: header `X-Api-Key`, `X-Timestamp` (Unix วินาที), `X-Signature` = HMAC-SHA256 hex ด้วย secret key ของ `{timestamp}.{METHOD}.{path}.{rawBody}` โดย `{path}` รวม query string และ `{rawBody}` คือ byte ที่ส่งจริง (ไม่มี body = string ว่าง)
- SDK serialize body ครั้งเดียว แล้วใช้ string เดียวกันทั้งลงชื่อและส่ง
- ยอดเงินรับและคืนเป็น string `"1500.00"` เท่านั้น SDK ตรวจรูปแบบ ไม่ปัดเศษให้
- `paymentMethods` เป็น Pay option (adr/0039 ของ repo ohnpay): `SLIP`, `PROMPTPAY_QR`, `TRUEMONEY_WALLET`, `CARD`, `CARD_INSTALLMENTS`, `E_WALLET`, `MOBILE_BANKING`, `BUY_NOW_PAY_LATER` บอกสิ่งที่ลูกค้าทำ ไม่ใช่ provider ค่าเดิม `BANK_SLIP`, `BEAM_CHECKOUT`, `FEELFREEPAY_QR` ยังรับแต่ type ติด `@deprecated` ส่วน `payment.method` ยังบอกว่าใครยืนยัน และ `payment.payOption` บอก Pay option ที่จ่ายจริง
- `payOptions.list()` เรียก `GET /v1/pay-options` บอกว่า `orders.create` ของร้านรับอะไรได้ตอนนี้: `acceptingOrders` (`false` = ร้านปิดหรือยังไม่เปิด จะได้ `MERCHANT_CLOSED`), `limits` ของ `totalAmount` และ `payOptions` แต่ละตัวพร้อม `requires` ที่ต้องส่งคู่กัน (`TRUEMONEY_WALLET` ต้องมี `SLIP`) ไม่บอก provider type ต้องรับ field และ `option` ที่ไม่รู้จักได้ ร้านควรสร้าง `paymentMethods` จากคำตอบนี้แทนการเขียนรายการไว้ตายตัว
- แนะนำให้ใส่ `redirectUrl` ทุกครั้ง ถึงจะใช้โหมด inline (BYOK อาจต้อง redirect) ลูกค้าจะกลับมาที่ `{redirectUrl}?transactionId=…&orderId=…` โดยไม่มีผลลัพธ์ใน URL
- Retry อัตโนมัติเฉพาะ network error / 5xx / `429 RATE_LIMITED` (เคารพ `Retry-After`) และเฉพาะ `GET`, `POST /orders` (idempotent ด้วย `orderId` + body เดิม) และ `POST /orders/{transactionId}/refunds` (idempotent ด้วย `Idempotency-Key` + body เดิม ใช้ key เดิมทุกครั้งที่ retry) ลงชื่อใหม่ทุกครั้งที่ retry เพราะ timestamp เปลี่ยน `429 REFUND_LIMIT_EXCEEDED` ไม่ retry เอง
- Error มาจาก envelope `{ success: false, error: { code, message, requestId } }` เป็นคลาส: `OhnPayAPIError { status, code, requestId, details }`, `OhnPayAuthenticationError` (`401`), `OhnPayPermissionError` (`403` เช่น `REFUNDS_NOT_ALLOWED`), `OhnPayConflictError` (`409` เช่น `IDEMPOTENCY_KEY_CONFLICT`), `OhnPayRateLimitError` (`429`), `OhnPayRefundLimitError` (`429 REFUND_LIMIT_EXCEEDED` เป็น subclass ของ `OhnPayRateLimitError`), `OhnPaySignatureError` (webhook)
- type ของ `code` ครอบคลุม `VALIDATION_ERROR`, `AMOUNT_MISMATCH`, `INVALID_SIGNATURE`, `INSUFFICIENT_CREDIT`, `ORDER_NOT_FOUND`, `NOT_FOUND`, `ORDER_ID_CONFLICT`, `INVALID_STATE`, `MERCHANT_CLOSED`, `RATE_LIMITED`, `REFUNDS_NOT_ALLOWED`, `IDEMPOTENCY_KEY_CONFLICT`, `REFUND_LIMIT_EXCEEDED`, `INTERNAL_ERROR` และต้องรับ code ที่ไม่รู้จักได้
- **Refund** (adr/0044 ของ repo ohnpay) `orders.refunds.create` สั่ง Payment provider ของร้านคืนเงินด้วย credential ของร้านเอง เงินไม่ผ่าน Ohnpay คืนได้เฉพาะการจ่ายผ่าน Provider connection ในช่องทางที่ provider คืนผ่าน API ได้ ตามเงื่อนไขของแต่ละเจ้า (Beam คืนบางส่วนได้เฉพาะ `CARD`) สลิปคืนไม่ได้ key ทุกตัวปิดสิทธิ์คืนเงินไว้จนกว่า Owner จะเปิดและตั้งเพดานต่อวันใน Merchant portal Partner สั่งคืนแทนร้านไม่ได้ ตอบ `202` พร้อม Refund ที่ `PENDING` ร้านยืนยันผลจาก server (`orders.retrieve` หรือ webhook `order.refunded` ที่ตรวจลายเซ็นแล้ว) Order ยัง `PAID` และได้ `refunds[]` กับ `refundedAmount` ยอดเป็น string 2 ตำแหน่ง SDK ตรวจรูปแบบ ไม่ปัดเศษ
- **ใบเสร็จของร้าน** (adr/0052 ของ repo ohnpay) Order object และ `data.order` ของ webhook มี `receipt: { number, url } | null` คือใบเสร็จที่ร้านออกให้ลูกค้าผ่าน Ohnpay ในนามของร้านเอง มีเมื่อร้านเปิดการออกใบเสร็จและ Order เป็น `PAID` เป็น `null` ระหว่างที่ worker ออก (ปกติไม่กี่วินาที) หรือเมื่อไม่มีใบ `number` เป็น `<คำนำหน้า>-<ปี ค.ศ.>-<6 หลัก>` `url` เปิด PDF ได้โดยไม่ต้องมี API key ใช้ได้ 30 วัน ลงนามใหม่ทุกครั้งที่อ่าน Order และทุก Delivery (retry และ resend ได้ใบล่าสุดเสมอ) เป็น `null` เมื่อ Ohnpay ลงนามลิงก์ของโหมดนั้นไม่ได้ SDK ส่งต่อค่าตามที่ API คืน ห้าม cache หรือสร้าง `url` เอง `order.paid` รอใบเสร็จได้สูงสุด 2 นาที เกินนั้นส่ง `receipt: null` ให้ร้านอ่านภายหลังด้วย `orders.retrieve` response รุ่นก่อนที่ไม่มี field นี้ต้องไม่ throw (type เป็น `receipt?:` ถือว่าไม่มีเท่ากับ `null`)
- `Idempotency-Key` บังคับสำหรับ Refund (1–255 ตัวอักษร ASCII ที่มองเห็นได้) ไม่อยู่ในลายเซ็น ถ้าไม่ส่ง SDK สร้างด้วย `crypto.randomUUID()` ซึ่งกันซ้ำได้เฉพาะการ retry ของ SDK ในการเรียกครั้งนั้น ร้านที่อาจส่งคำขอเดิมซ้ำ (เช่นหลัง restart) ต้องส่ง key ของตัวเองและใช้ key เดิมทุกครั้ง
- type ของ response ต้องไม่พังเมื่อมี field, ค่า enum หรือ event type ใหม่ (Spec v2 เพิ่มได้โดยไม่ออกเวอร์ชันใหม่)
- `webhooks.verify` รับ header `X-Ohnpay-Signature: t=…,v1=…` คำนวณ `HMAC-SHA256(webhookSecret, "{t}.{rawBody}")` จาก raw body เทียบแบบ constant-time ปฏิเสธ `t` ที่ห่างเกิน 5 นาที ใช้ Web Crypto (`crypto.subtle`) ให้ทำงานได้ทั้ง Node 18+, Bun และ Cloudflare Workers
- Doc ต้องบอกว่าการ dedupe ด้วย `eventId` เป็นหน้าที่ของร้าน และก่อนส่งของควรยืนยันด้วย `orders.retrieve` อีกครั้ง
- Event มี `mode` (`"live"` หรือ `"test"`) อยู่ใต้ลายเซ็น (adr/0030 ของ repo ohnpay) แต่ละโหมดมี webhook secret ของตัวเอง ร้านที่รับสองโหมดใน endpoint เดียวต้องตรวจด้วย secret ของโหมดนั้นและเช็ค `mode` ก่อนส่งของ `webhooks.verify` รับ `expectedMode` ได้ ถ้าไม่ตรงจะ throw `OhnPaySignatureError`

### App ของ Developer (OAuth)

adr/0058 ของ repo ohnpay: นักพัฒนาที่ดูแลระบบให้หลายร้าน (ปลั๊กอินร้านค้า, POS, ERP) สร้าง App ที่ `developer.ohnpay.com` ได้ Client ID และ Client Secret ต่อโหมด Owner ของร้านกดอนุญาตที่หน้ายินยอมของ Ohnpay แล้ว App ได้ token ของ App connection ใช้เรียก `/v1` ชุดเดิมแทนร้านนั้นด้วย `Authorization: Bearer` แทน API key ร้านไม่ต้องส่ง API key ให้ใคร

```ts
import OhnPay, { OhnPayOAuth, verifyAppWebhook } from 'ohnpay';

const oauth = new OhnPayOAuth({
  clientId: process.env.OHNPAY_CLIENT_ID!,
  clientSecret: process.env.OHNPAY_CLIENT_SECRET!,
  mode: 'test',                                          // 'live' | 'test' ใช้หนึ่ง instance ต่อโหมด
  redirectUri: 'https://plugin.example/ohnpay/callback', // ตรงกับที่ลงทะเบียนทุกตัวอักษร
});

const { url, state, codeVerifier } = await oauth.authorizeUrl({
  scopes: ['orders:write', 'orders:read', 'webhooks:receive', 'offline_access'],
});
// เก็บ state กับ codeVerifier ใน session ฝั่ง server แล้ว redirect ไป url

const tokens = await oauth.exchangeCode(request.url, { state, codeVerifier }); // ตรวจ state ก่อน
// → { accessToken, refreshToken: string | null, tokenType, expiresIn, expiresAt, scopes }
const next = await oauth.refresh(tokens.refreshToken!);  // ต้องเก็บ next.refreshToken แทนตัวเดิมทุกครั้ง

const ohnpay = new OhnPay({ accessToken: next.accessToken, mode: 'test' });
await ohnpay.orders.create({ orderId: 'A001', amount: '500.00' });

const event = await verifyAppWebhook(rawBody, request.headers.get('x-ohnpay-signature'), appWebhookSecret);
// → AppOrderWebhookEvent (order.* + merchantId + appConnectionId) | AppConnectionRevokedEvent
```

ข้อกำหนด:
- OAuth server: Live `https://auth.ohnpay.com` Sandbox `https://sandbox-auth.ohnpay.com` ที่ path `/oauth2/auth` และ `/oauth2/token` ส่ง `authBaseUrl` ทับได้ (Staging / dev) token ไม่มี prefix บอกโหมดแบบ API key `new OhnPay({ accessToken })` จึงต้องมี `mode` (หรือ `baseUrl`)
- `authorizeUrl` สร้าง `state` และ code verifier ใหม่ทุกครั้งจาก `crypto.getRandomValues` 32 byte (base64url 43 ตัว) challenge เป็น `S256` เสมอ (server ไม่รับ `plain` และไม่ออก code ถ้าไม่มี PKCE) คืน `{ url, state, codeVerifier }` verifier ไม่อยู่ใน URL ร้านกำหนด `state` เองไม่ได้ ข้อมูลอื่นที่ต้องพาไปด้วยให้เก็บใน session คู่กับ `state`
- `exchangeCode(callback, { state, codeVerifier })` ตรวจ `state` ก่อนอย่างอื่นแบบ constant-time รวมถึงตอนที่ redirect กลับมาพร้อม `error` ไม่มี `state` ฝั่งใดฝั่งหนึ่ง (เช่น session หมดอายุ) ถือว่าไม่ผ่าน ไม่ใช่ข้ามการตรวจ → throw `OhnPayOAuthError` code `invalid_state` โดยไม่เรียก server จากนั้น `error` ที่ส่งกลับมา (เช่น `access_denied` เมื่อ Owner ไม่อนุญาต) เป็น `OhnPayOAuthError` callback รับ URL เต็ม, path พร้อม query (`req.originalUrl`), `URLSearchParams` หรือ query ที่ parse แล้ว (`req.query` โดย parameter ที่ส่งซ้ำถูกทิ้ง)
- client เป็น confidential แบบ `client_secret_basic` เท่านั้น: form-encode Client ID และ Client Secret ต่อด้วย `:` แล้ว base64 ใส่ `Authorization: Basic` ห้ามส่ง secret ใน body (server ตอบ `invalid_client`) `redirect_uri` ของการแลก code มาจาก option เดียวกับตอน authorize จึงตรงกันเสมอ ส่ง `redirect: "manual"` แบบเดียวกับ Merchant API
- scope เฟส 1: `orders:write` (`orders.create`, `payOptions.list`, `orders.cancel`), `orders:read` (`orders.retrieve`, `orders.retrieveByOrderId`, `orders.webhooks.list`), `webhooks:receive` (Event ของ Order ที่ App สร้างไปที่ webhook ของ App และคู่กับ `orders:read` ใช้ `orders.webhooks.resend` ได้) และ `offline_access` (ได้ refresh token) Doc ต้องบอกให้ขอ `offline_access` เสมอ ร้านติ๊ก `webhooks:receive` ออกได้ที่หน้ายินยอม App ต้องดู `tokens.scopes` type ของ scope รับค่าที่ไม่รู้จักได้
- access token อายุ 15 นาที (`expiresAt` คิดจากเวลาก่อนส่ง request จึงไม่ช้ากว่าของ server) refresh token หมุนทุกครั้งที่ใช้ ตัวเก่าใช้ไม่ได้ทันที และ**การใช้ refresh token ตัวเก่าซ้ำทำให้ server เพิกถอน token ทั้งสายของ App connection นั้น** ร้านต้องเชื่อม App ใหม่ Doc ต้องบอกชัดว่า **ต้องเก็บ refresh token ตัวใหม่ทุกครั้งก่อนใช้ access token ตัวใหม่** และ **ห้าม refresh connection เดียวกันพร้อมกัน** ให้ล็อกต่อ connection ข้าม process (เช่น `SELECT … FOR UPDATE`) แล้วอ่าน token อีกครั้งหลังได้ล็อก refresh token หมดอายุ 90 วันหลังออก
- SDK ไม่ retry การเรียก token endpoint เลย เพราะ code และ refresh token ใช้ได้ครั้งเดียว การ retry หลังคำตอบหายคือการใช้ซ้ำ ใน process เดียวกัน `refresh()` ที่ใช้ token เดียวกันพร้อมกันได้ request เดียวกัน แต่ไม่กันข้าม process หลัง `OhnPayConnectionError` ลองใหม่ได้ครั้งเดียวด้วย token เดิม ถ้าได้ `invalid_grant` แปลว่าต้องเชื่อมใหม่
- `new OhnPay({ accessToken, mode })` ส่ง `Authorization: Bearer` อย่างเดียว ไม่ส่ง `X-Api-Key`, `X-Timestamp`, `X-Signature` ส่งทั้ง `accessToken` และ `apiKey`/`secretKey` → throw ทันที (API ตอบ `401 INVALID_TOKEN` เมื่อได้ทั้งสองแบบ) token ต้องเป็น ASCII ที่มองเห็นได้และไม่มีช่องว่าง กฎ retry ของ Merchant API เหมือนเดิม `OhnPayOAuth` และ `OhnPay` ทั้งสองแบบ throw ถ้าถูกสร้างใน browser เพราะ Client Secret และ token ทำงานแทนร้านได้
- error ของ token: `401 INVALID_TOKEN` (`OhnPayAuthenticationError`) เหมือนกันทุกเหตุ (หมดอายุ ถูกเพิกถอน App ถูกระงับ โหมดผิด ส่งพร้อม API key) และ 401 ที่ไม่มี envelope ได้ code `INVALID_TOKEN` แทน `INVALID_SIGNATURE` `403 INSUFFICIENT_SCOPE` (`OhnPayPermissionError`) คืนเงินและ review ไม่มี scope ใดใช้ได้ แต่ SDK ไม่กันฝั่ง client เพราะ scope อาจเพิ่มในเฟสหลัง
- `OhnPayOAuthError { code, description, status }` code ตาม RFC 6749 (`invalid_grant`, `invalid_client`, `invalid_scope`, `access_denied`, `server_error`, …) บวก `invalid_state` ของ SDK และรับ code ที่ไม่รู้จักได้ `status` เป็น `null` เมื่อ error มาจาก redirect กลับหรือ SDK ตรวจเอง คำตอบที่ไม่มี `error` ได้ `server_error` (5xx) หรือ `invalid_request`
- App เห็นเฉพาะ Order ที่ App connection ของตัวเองสร้าง Order อื่นของร้านตอบ `404 ORDER_NOT_FOUND` `orderId` unique ต่อ (ร้าน, ผู้สร้าง) App ส่ง `webhookUrl` ไม่ได้ (`400 VALIDATION_ERROR`)
- webhook ของ App (PR 196 ของ repo ohnpay): URL และ secret หนึ่งชุดต่อ App ต่อโหมด body เหมือนที่ร้านได้บวก `merchantId` และ `appConnectionId` ระดับบนสุดใต้ลายเซ็น `app_connection.revoked` ส่งถึง App เสมอไม่ขึ้นกับ scope มี `data.appConnection: { appConnectionId, merchantId, revokedAt }` และไม่มี Order `verifyAppWebhook` (และ `webhooks.verifyApp`) ตรวจแบบเดียวกับ `verifyWebhook` แล้วปฏิเสธ Event ที่ไม่มีสอง field นั้น คืน `AppWebhookEvent` = `AppOrderWebhookEvent` (`type` เป็น `order.…` ใด ๆ) | `AppConnectionRevokedEvent` จึงแยกด้วย `type` ได้ใน TypeScript ส่วน `WebhookEvent` ของร้านไม่เปลี่ยน เพราะถ้าใส่ Event ที่ร้านไม่มีวันได้ลงไป โค้ดของร้านที่อ่าน `event.data.order` อยู่แล้วจะ compile ไม่ผ่าน
- คำตอบของ token endpoint ไม่บอกว่าเป็นของร้านไหน ดู §12-Q13

### API ที่ Server SDK ใช้ (มีอยู่แล้วใน Merchant API)
| Method | Path | SDK |
|---|---|---|
| `POST` | `/v1/orders` | `orders.create` |
| `GET` | `/v1/orders/{transactionId}` | `orders.retrieve` |
| `GET` | `/v1/orders?orderId={orderId}` | `orders.retrieveByOrderId` |
| `POST` | `/v1/orders/{transactionId}/cancel` | `orders.cancel` |
| `POST` | `/v1/orders/{transactionId}/review` | `orders.review` |
| `POST` | `/v1/orders/{transactionId}/refunds` | `orders.refunds.create` (adr/0044 ระยะ 3) |
| `GET` | `/v1/orders/{transactionId}/webhooks` | `orders.webhooks.list` |
| `POST` | `/v1/orders/{transactionId}/webhooks/resend` | `orders.webhooks.resend` |
| `GET` | `https://auth.ohnpay.com/oauth2/auth` (เปิดใน browser ของ Owner) | `oauth.authorizeUrl` สร้าง URL |
| `POST` | `https://auth.ohnpay.com/oauth2/token` | `oauth.exchangeCode` (`authorization_code`), `oauth.refresh` (`refresh_token`) |

ไม่ต้องเพิ่ม endpoint ใหม่ฝั่ง OhnPay (`/refunds` มาจาก adr/0044 ของ repo ohnpay และ OAuth server กับ Bearer ของ `/v1` มาจาก adr/0058 ไม่ได้เพิ่มเพื่อ SDK) Sandbox ใช้ `sandbox-auth.ohnpay.com`

---

## 9. Build, Package และ Release

```
ohnpay-sdk/
├─ packages/
│  ├─ js/       @ohnpay/js     ESM + CJS + .d.ts  และ IIFE → dist/ohnpay.js
│  ├─ react/    @ohnpay/react  peerDep react >=18
│  ├─ vue/      @ohnpay/vue    peerDep vue >=3.3
│  └─ node/     ohnpay         ESM + CJS + .d.ts
├─ examples/    html / next / nuxt (หน้าร้านปลอม + backend จำลอง)
└─ package.json "workspaces": ["packages/*", "examples/*"]
```
- ใช้ **Bun** workspaces + `bun test`
- Build JS ใช้ `bun build` ส่วน `.d.ts` ใช้ `tsc --emitDeclarationOnly` *(หรือใช้ tsup ดู §12-Q7)*
- ทุก package ใช้เวอร์ชันเดียวกันและ publish พร้อมกัน ตั้งด้วย `bun scripts/version.ts set` แล้ว push tag `vX.Y.Z` ไม่ใช้ changesets เพราะไม่มี package ไหนออกเวอร์ชันแยก ขั้นตอนอยู่ใน `docs/11-sdk-release.md` ของ repo ohnpay
- `ohnpay.js` ขึ้น `js.ohnpay.com/v1/ohnpay.js` (Cloudflare Workers static assets, `cdn/`) ทับไฟล์ใน `v1/` ได้เฉพาะการเปลี่ยนที่ไม่ทำให้ของเดิมพังเท่านั้น Staging ใช้ `js-uat.ohnpay.com` ซึ่งตาม `main` โค้ดของ SDK รู้จักแค่ host ของ Live กับ Sandbox ส่วน host ที่แต่ละ deploy เชื่อเพิ่มกำหนดใน `cdn/environments.ts` ตอน build (Staging เพิ่ม `checkout-uat` กับ `sandbox-checkout-uat` ส่วน Production ไม่เพิ่มอะไร) core บน `js.ohnpay.com` จึงไม่เชื่อ host ของ Staging
- **Size budget:** `ohnpay.js` min+gzip ไม่เกิน **5 KB** และ `@ohnpay/react` / `vue` (ไม่รวม core) ไม่เกิน **1 KB** ใช้ CI ตรวจขนาด
- Browser ที่รองรับ: Safari iOS 15+, Chrome Android 100+ และ desktop evergreen
- ห้ามมี runtime dependency ใน `@ohnpay/js` และ `ohnpay`

---

## 10. Acceptance Criteria / Test Plan

**Unit (`bun test` + happy-dom):**
- [ ] ปฏิเสธ `paymentUrl` ที่ไม่ใช่ของ OhnPay (`http:`, `evilohnpay.com`, `checkout.ohnpay.com.evil.io`, path ไม่ใช่ `/p/txn_…`)
- [ ] แปลง `/p/{txn}` เป็น `/e/{txn}?parent=…&locale=…` ถูกต้อง ทั้ง Live และ Sandbox
- [ ] ทิ้ง message ที่ origin ผิด / source ผิด / transactionId ผิด / `source !== 'ohnpay'`
- [ ] `redirect` ไป origin อื่นนอกจาก `checkoutOrigin` → ไม่เปลี่ยนหน้า
- [ ] `destroy()` ลบ iframe, overlay และ `message` listener ทั้งหมด เรียกซ้ำได้
- [ ] ไม่มี `onStatus` หลังสถานะสุดท้าย
- [ ] import `@ohnpay/js`, `@ohnpay/react`, `@ohnpay/vue` ในสภาพแวดล้อมที่ไม่มี `window` แล้วไม่ throw
- [ ] React StrictMode มี iframe แค่ 1 อัน
- [ ] `X-Signature` ตรงกับตัวอย่างใน Spec v2 (มี body / ไม่มี body / มี query string)
- [ ] `webhooks.verify` ถูกต้อง / ผิด / timestamp เก่า / header ผิดรูปแบบ
- [ ] ยอดเงินที่ไม่ใช่ string 2 ตำแหน่ง → throw ก่อนยิง
- [x] `oauth.authorizeUrl`: `state` และ verifier ใหม่ทุกครั้ง challenge = base64url(SHA-256(verifier)) verifier ไม่อยู่ใน URL
- [x] `oauth.exchangeCode` ปฏิเสธ `state` ผิด / ไม่มี / ไม่ได้เก็บไว้ โดยไม่เรียก server และตรวจ `state` ก่อน `error`
- [x] token request ใช้ `client_secret_basic` ไม่มี secret ใน body ไม่ retry และ `refresh()` พร้อมกันด้วย token เดียวกันได้ request เดียว
- [x] client ที่มี `accessToken` ส่งแค่ Bearer ไม่มี header ของ API key และปฏิเสธ credential สองแบบพร้อมกัน
- [x] `verifyAppWebhook` แยก `app_connection.revoked` ด้วย `type` ได้ และปฏิเสธ Event ของร้าน

**E2E (`examples/` + pay-web จริงบน Sandbox หรือ dev):**
- [ ] จ่ายสำเร็จ inline / modal บน html, Next.js (App Router) และ Nuxt 3
- [ ] ยอดไม่ตรง → `REVIEW` → ร้าน `APPROVE` → `PAID` และ `REJECT` → `PENDING`
- [ ] Order หมดอายุ / ถูกยกเลิกระหว่างเปิดอยู่
- [ ] ลูกค้าปิด modal / กด Esc
- [ ] ฝังจากโดเมนที่ไม่ได้ลงทะเบียน → ไม่แสดงหน้า และ SDK แจ้ง error
- [ ] Safari (macOS และ iOS) กับ cookie แบบ Partitioned และ fallback `needs_redirect`
- [ ] มือถือ: สลับไปแอปธนาคารแล้วกลับมา (มีหรือไม่มี tab reload ก็ได้), อัปโหลดสลิปจากแกลเลอรีและกล้องบน iOS Safari กับ Android Chrome
- [ ] BYOK: inline → popup → provider → popup ปิดเอง → `onStatus('PAID')` บนหน้าร้าน → backend ยืนยันได้
- [ ] BYOK เมื่อ popup ถูกบล็อก: inline → redirect → provider → `redirectUrl` → backend ยืนยันได้
- [ ] popup บนมือถือ: Safari iOS (เปิดเป็นแท็บใหม่), in-app browser ของ LINE และ Facebook, เด้งไปแอปธนาคารแล้วกลับมาที่แท็บของ popup

---

## 11. Milestones

| # | งาน | ขึ้นกับ |
|---|---|---|
| M0 | แปลง repo เป็น monorepo (Bun workspaces, tsconfig base, changesets, CI) | – |
| M1 | `@ohnpay/js` inline + modal + mock checkout frame ใน `examples/` → **ล็อก API §4 และ protocol §5** | M0 |
| M2 | ฝั่ง OhnPay: ย้ายโดเมนไป `checkout.`, ADR embed, route `/e/`, cookie embed, Allowed origins ใน Merchant portal, postMessage | §5, §6 |
| M3 | `@ohnpay/react` + `@ohnpay/vue` | M1 |
| M4 | Server SDK `ohnpay`: ลงชื่อ request + `orders.*` | – |
| M5 | `webhooks.verify()` | – |
| M6 | Deploy `js.ohnpay.com/v1/`, เขียน doc, publish `0.1.0` | M1–M5 |

---

## 12. Open Questions

| # | คำถาม | ข้อเสนอ |
|---|---|---|
| Q4 | ถ้า host page ไม่อยู่ใน Allowed origins SDK จะรู้ได้ยังไง (browser ไม่แจ้ง error ตอน `frame-ancestors` บล็อก) | หน้า `origin_not_allowed` ของ route `/e/` ไม่มีข้อมูลของ Order เลย จึงให้ฝังได้ทุกที่และส่ง `error { origin_not_allowed }` ด้วย `targetOrigin '*'` ได้ ส่วนกรณี `parent` ที่ส่งมาไม่ตรงกับหน้าจริง ใช้ `frame_load_timeout` |
| Q7 | Build `.d.ts` ด้วย `tsc` หรือ tsup | ใช้ `bun build` + `tsc` ได้ดีทุก package แล้ว ยังไม่ต้องใช้ tsup |
| Q11 | SDK ยอมรับ `paymentUrl` ของ `pay.ohnpay.com` เดิมด้วยไหม ช่วงที่ยังย้ายโดเมน | ไม่ยอม ย้ายโดเมนเสร็จแล้ว (Staging 2026-11-29) |
| Q12 | browser ที่บล็อก cookie แบบ Partitioned มีมากแค่ไหน (โดยเฉพาะ Safari) | ทดสอบใน M2 ถ้าเยอะ ให้ modal บนมือถือใช้ redirect เป็นค่าเริ่มต้น |
| Q13 | App รู้ได้อย่างไรว่า token ที่เพิ่งได้เป็นของร้านไหน คำตอบของ token endpoint ไม่มี `merchantId` หรือ `appConnectionId` และ `/v1` ไม่มี endpoint บอกตัวตน App จึงรู้สองค่านี้จาก Event แรกที่ webhook ของ App ได้เท่านั้น ร้านที่ไม่ให้ `webhooks:receive` App จะไม่รู้เลย และจับคู่ `app_connection.revoked` (ซึ่งมีแค่สองค่านี้) กับร้านในระบบของตัวเองไม่ได้ | ฝั่ง ohnpay ใส่สองค่านี้ในคำตอบของ token endpoint ถ้า OAuth server ทำได้ หรือมี endpoint ที่คืนค่าทั้งสองมากับ `store:read` (เฟส 2) ระหว่างนี้ doc ให้ App จับคู่ Event ด้วย `transactionId` ที่เก็บไว้ตอนสร้าง Order |

ตัดสินแล้ว (2026-11-27):
- ยอดเงินเป็น string ทศนิยม 2 ตำแหน่ง ตาม Spec v2 (เดิม Q2)
- Webhook signature: `X-Ohnpay-Signature: t=…,v1=…` HMAC-SHA256 ของ `{t}.{rawBody}` ยอมต่างได้ 5 นาที (เดิม Q3)
- ไม่มี publishable key ใน v1 ส่งค่าให้ frame ทาง query string (เดิม Q5)
- โดเมน: `api.ohnpay.com`, `checkout.ohnpay.com`, `js.ohnpay.com` (เดิม Q8)
- อายุ Order คือ `expiresIn` ของ Spec v2 (ค่าเริ่มต้น 900 วินาที สูงสุด 86400) + Grace period 10 นาที ไม่มี session แยก (เดิม Q9)
- ใช้ Bun (เดิม Q10)
- React modal ทำทั้ง component (`mode="modal"`) และ hook `useOhnPayCheckout()` (เดิม Q6 ตัดสิน 2026-11-29)
- `@ohnpay/js` บน npm เป็น loader ที่โหลด core จาก CDN แบบ Stripe (เดิม Q1 ตัดสิน 2026-11-29)
- v1 มีแค่ทาง "server ของร้านสร้าง Order" เพราะปลอดภัยกว่า ทางหน้าบ้านสร้าง Order เลื่อนไป §13

---

## 13. หลัง v1: หน้าบ้านสร้าง Order (Publishable key + Checkout link)

ยังไม่ทำ เก็บไว้เป็นแนวทางสำหรับร้านที่ไม่มี backend (สินค้าราคาเดียว มัดจำ บัตรงาน บริจาค) API ของ v1 ต้องไม่ปิดทางนี้: `OhnPay(options)` เพิ่ม `publishableKey` ได้ และ `checkout()` เพิ่ม `link` เป็นอีกแบบของ `CheckoutOptions` ได้โดยไม่พังของเดิม

**หลักการ (แบบ Stripe Price / Buy Button / `custom_unit_amount`)**
- browser ไม่เคยกำหนดยอด ยอดมาจาก **Checkout link** (`lnk_`) ที่ร้านตั้งไว้ใน Merchant portal เท่านั้น
  - `FIXED`: ราคาคงที่ × จำนวนในช่วง `minQuantity`–`maxQuantity`
  - `CUSTOMER_AMOUNT`: ลูกค้ากรอกยอดในช่วง `minimum`–`maximum` (มี `preset`) ช่องกรอกอยู่ใน iframe ของ OhnPay ไม่ใช่บนเว็บร้าน
- **Publishable key** (`pk_live_` / `pk_test_`) ไม่ใช่ความลับ ทำได้แค่เปิด Checkout link ของร้านตัวเองบนเว็บใน Allowed origins อ่าน Order หรือเรียก Merchant API ไม่ได้
- SDK: `OhnPay({ publishableKey }).checkout({ link: 'lnk_…', quantity })` → iframe `/b/{linkId}` → ลูกค้ากดจ่าย + Turnstile → frame เรียก Pay API ของ pay-web (origin เดียวกัน ไม่มี CORS) สร้าง Order → ส่ง `order_created { transactionId }` แล้วไปที่ `/e/{transactionId}`
- หน้าแชร์ลิงก์แบบเต็มหน้าที่ `<host ที่ยังไม่ตัดสิน>/l/{linkId}` ไม่ต้องใช้ key (`pay.ohnpay.com` เลิกใช้แล้ว และ `buy` เป็นของ Payment Link)
- Order ได้ `source: "LINK"`, Order ID ที่ระบบตั้ง (`LK-YYYYMMDD-XXXXXX`) และ field `link: { id, quantity }`

**ราคาที่ต้องจ่าย (เหตุผลที่ไม่ทำใน v1)**
- pay-web ซึ่งเปิดสู่สาธารณะมากที่สุดต้องได้สิทธิ์ `INSERT` บน `orders` และตารางที่การสร้าง Order เขียน
- key สาธารณะ + endpoint สร้าง Order เปิดช่องให้สแปม Order ต้องมี rate limit ต่อ IP / key / ลิงก์ และ Turnstile (Usage ไม่ถูกนับเพราะนับตอนมีสลิปจริง แต่ Order ค้างเต็มตาราง)
- ต้องมีตารางใหม่ 2 ตาราง (Publishable keys, Checkout links), หน้าใหม่ใน portal, คำใหม่ใน GLOSSARY ที่ไม่ชนกับ Payment Link และ ADR
