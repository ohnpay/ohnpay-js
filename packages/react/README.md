# @ohnpay/react

หน้าชำระเงินของ Ohnpay สำหรับ React 18+ ครอบ [`@ohnpay/js`](../js) ซึ่งโหลด SDK จาก `js.ohnpay.com`

> อย่ายืนยัน Order จาก `onStatus` ให้ server ของร้านเรียก `GET /v1/orders/{transactionId}` หรือรอ webhook ที่ตรวจลายเซ็นแล้ว

## แสดงในหน้า (inline)

```tsx
import { OhnPayCheckout } from "@ohnpay/react";

<OhnPayCheckout
  paymentUrl={paymentUrl} // ได้มาจาก server ของร้าน (POST /v1/orders)
  locale="th"
  onStatus={({ transactionId }) => confirmOnServer(transactionId)}
  onError={(error) => console.error(error.code)}
  className="pay"
/>;
```

- ใช้ใน StrictMode ได้ จะมี iframe แค่อันเดียว
- เปลี่ยน `paymentUrl`, `mode` หรือ `locale` แล้ว component จะ mount ใหม่ แต่เปลี่ยน callback จะไม่ mount ใหม่
- ถ้าใช้ `mode="modal"` modal จะเปิดทันทีที่ mount และ component จะไม่ render อะไรออกมาในหน้า

## เปิด modal จากปุ่ม

```tsx
import { useOhnPayCheckout } from "@ohnpay/react";

function PayButton() {
  const checkout = useOhnPayCheckout({
    onStatus: ({ transactionId }) => confirmOnServer(transactionId),
    onClose: () => console.log("modal ปิดแล้ว (Order ไม่ได้ถูกยกเลิก)"),
  });

  return <button onClick={async () => checkout.open(await createOrderOnServer())}>จ่ายเงิน</button>;
}
```

hook นี้คืน `open(paymentUrl)`, `close()`, `isOpen` และ `lastStatus` ซึ่งใช้แสดงผลอย่างเดียว modal จะปิดเองเมื่อ component unmount

## Next.js

build ใส่ `"use client"` ไว้แล้ว จึงใช้ใน Server Component ได้เลย ส่วนการสร้าง Order ให้ทำใน Route Handler หรือ Server Action ด้วย package `ohnpay`

error ทุกอย่างส่งไปที่ `onError` ถ้าไม่ได้ใส่ `onError` จะเขียนลง `console.error` แทน
