import { describe, expect, test } from "bun:test";
import OhnPay, { verifyWebhook, type Order, type OrderReceipt } from "../src/index.ts";
import { fakeFetch, ok, webhookHeader } from "./helpers.ts";

const SECRET = "c2VjcmV0LWtleS1mb3ItdGVzdHMtb25seS0xMjM0NTY";
const WEBHOOK_SECRET = "d2ViaG9vay1zZWNyZXQtZm9yLXRlc3RzLW9ubHk";
const NOW = new Date("2026-12-10T10:00:00+07:00");
const T = Math.floor(NOW.getTime() / 1000);

const receipt = {
  number: "RC-2026-000001",
  url: "https://api.ohnpay.com/receipts/mdoc_01JBX9.pdf?expires=1767225600&signature=9f2c",
};

const paidOrder = {
  transactionId: "txn_1",
  status: "PAID",
  totalAmount: "500.00",
  refunds: [],
  refundedAmount: "0.00",
  paidAt: "2026-12-10T09:59:50+07:00",
};

function client(fetch: typeof globalThis.fetch) {
  return new OhnPay({
    apiKey: "test_abc",
    secretKey: SECRET,
    fetch,
  });
}

/** A signed `order.paid` webhook whose Order is `order`. */
function paidEvent(order: Record<string, unknown>) {
  const body = JSON.stringify({
    eventId: "evt_1",
    type: "order.paid",
    mode: "live",
    createdAt: "2026-12-10T09:59:55+07:00",
    data: { order },
  });

  return verifyWebhook(body, webhookHeader(WEBHOOK_SECRET, body, T), WEBHOOK_SECRET, { now: NOW });
}

describe("receipt on orders.retrieve", () => {
  test("returns the receipt as the API sent it", async () => {
    const fake = fakeFetch(ok({ ...paidOrder, receipt }));

    const order: Order = await client(fake.fetch).orders.retrieve("txn_1");
    const issued: OrderReceipt | null | undefined = order.receipt;

    expect(issued).toEqual(receipt);
  });

  test("returns receipt: null while it is not issued", async () => {
    const fake = fakeFetch(ok({ ...paidOrder, receipt: null }));

    const order = await client(fake.fetch).orders.retrieve("txn_1");

    expect(order.receipt).toBeNull();
  });

  test("returns url: null and fields it does not know", async () => {
    const fake = fakeFetch(ok({ ...paidOrder, receipt: { number: "RC-2026-000002", url: null, kind: "RECEIPT" } }));

    const order = await client(fake.fetch).orders.retrieve("txn_1");

    expect(order.receipt?.number).toBe("RC-2026-000002");
    expect(order.receipt?.url).toBeNull();
    expect(order.receipt?.kind).toBe("RECEIPT");
  });

  test("accepts an older response without the field", async () => {
    const fake = fakeFetch(ok(paidOrder));

    const order = await client(fake.fetch).orders.retrieve("txn_1");

    expect(order.status).toBe("PAID");
    expect(order.receipt ?? null).toBeNull();
  });
});

describe("receipt on webhooks.verify", () => {
  test("returns order.paid with a receipt", async () => {
    const event = await paidEvent({ ...paidOrder, receipt });

    expect(event.data.order.receipt).toEqual(receipt);
  });

  test("returns order.paid with receipt: null", async () => {
    const event = await paidEvent({ ...paidOrder, receipt: null });

    expect(event.data.order.receipt).toBeNull();
  });

  test("accepts an Event without the field", async () => {
    const event = await paidEvent(paidOrder);

    expect(event.data.order.status).toBe("PAID");
    expect(event.data.order.receipt ?? null).toBeNull();
  });
});
