# @ohnpay/react

React 18+ สำหรับหน้าชำระเงินของ Ohnpay ครอบ [`@ohnpay/js`](../js) ซึ่งโหลดตัว SDK จาก `js.ohnpay.com`

> **ห้ามยืนยัน Order จาก `onStatus`** ให้ server ของร้านเรียก `GET /v1/orders/{transactionId}` หรือรอ webhook ที่ตรวจลายเซ็นแล้ว

## Inline

```tsx
import { OhnPayCheckout } from "@ohnpay/react";

<OhnPayCheckout
  paymentUrl={paymentUrl} // จาก server ของร้าน (POST /v1/orders)
  locale="th"
  onStatus={({ transactionId }) => confirmOnServer(transactionId)}
  onError={(error) => console.error(error.code)}
  className="pay"
/>;
```

- ใช้ใน StrictMode ได้ จะมี iframe อันเดียว
- เปลี่ยน `paymentUrl`, `mode` หรือ `locale` แล้วจะ mount ใหม่ แต่เปลี่ยน callback แล้วไม่ mount ใหม่
- `mode="modal"` เปิด modal ทันทีที่ mount และไม่ render อะไรในตำแหน่งของ component

## Modal จากปุ่ม

```tsx
import { useOhnPayCheckout } from "@ohnpay/react";

function PayButton() {
  const checkout = useOhnPayCheckout({
    onStatus: ({ transactionId }) => confirmOnServer(transactionId),
    onClose: () => console.log("ลูกค้าปิด modal (Order ไม่ได้ถูกยกเลิก)"),
  });

  return <button onClick={async () => checkout.open(await createOrderOnServer())}>จ่ายเงิน</button>;
}
```

ได้ `open(paymentUrl)`, `close()`, `isOpen` และ `lastStatus` ซึ่งใช้แสดงผลเท่านั้น modal ปิดเองเมื่อ component unmount

## Next.js

build มี `"use client"` อยู่แล้ว ใช้ใน Server Component ได้เลย ส่วนการสร้าง Order ให้ทำใน Route Handler หรือ Server Action ด้วย package `ohnpay`

error ทุกอย่างไปที่ `onError` ถ้าไม่ได้ใส่ `onError` จะเขียนลง `console.error`
