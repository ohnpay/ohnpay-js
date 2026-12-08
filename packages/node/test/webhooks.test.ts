import { describe, expect, test } from "bun:test";
import { OhnPaySignatureError, verifyWebhook } from "../src/index.ts";
import { webhookHeader } from "./helpers.ts";

const SECRET = "d2ViaG9vay1zZWNyZXQtZm9yLXRlc3RzLW9ubHk";
const NOW = new Date("2026-11-29T10:00:00+07:00");
const T = Math.floor(NOW.getTime() / 1000);

const body = JSON.stringify({
  eventId: "evt_01",
  type: "order.paid",
  mode: "test",
  createdAt: "2026-11-29T09:59:58+07:00",
  data: {
    order: {
      transactionId: "txn_01",
      status: "PAID",
      totalAmount: "500.00",
      note: "ภาษาไทย",
    },
  },
});

describe("verifyWebhook", () => {
  test("returns the Event for a valid signature", async () => {
    const event = await verifyWebhook(body, webhookHeader(SECRET, body, T), SECRET, { now: NOW });

    expect(event.eventId).toBe("evt_01");
    expect(event.mode).toBe("test");
    expect(event.data.order.status).toBe("PAID");
  });

  test("accepts the body as bytes", async () => {
    const bytes = new TextEncoder().encode(body);

    const event = await verifyWebhook(bytes, webhookHeader(SECRET, body, T), SECRET, { now: NOW });

    expect(event.type).toBe("order.paid");
  });

  test("accepts a timestamp up to 5 minutes away", async () => {
    const header = webhookHeader(SECRET, body, T - 300);

    await expect(verifyWebhook(body, header, SECRET, { now: NOW })).resolves.toBeDefined();
  });

  test("passes when any v1 matches and skips unknown parts", async () => {
    const valid = webhookHeader(SECRET, body, T);
    const header = `${valid},v1=${"0".repeat(64)},v2=future`;

    await expect(verifyWebhook(body, header, SECRET, { now: NOW })).resolves.toBeDefined();
  });

  const refusals: Array<[string, () => Promise<unknown>]> = [
    ["a wrong secret", () => verifyWebhook(body, webhookHeader("other", body, T), SECRET, { now: NOW })],
    ["a changed body", () => verifyWebhook(body.replace("500.00", "5.00"), webhookHeader(SECRET, body, T), SECRET, { now: NOW })],
    ["an old timestamp", () => verifyWebhook(body, webhookHeader(SECRET, body, T - 301), SECRET, { now: NOW })],
    ["a future timestamp", () => verifyWebhook(body, webhookHeader(SECRET, body, T + 301), SECRET, { now: NOW })],
    ["a missing header", () => verifyWebhook(body, null, SECRET, { now: NOW })],
    ["a header without v1", () => verifyWebhook(body, `t=${T}`, SECRET, { now: NOW })],
    ["a header without t", () => verifyWebhook(body, `v1=${"a".repeat(64)}`, SECRET, { now: NOW })],
    ["an uppercase signature", () => verifyWebhook(body, webhookHeader(SECRET, body, T).toUpperCase(), SECRET, { now: NOW })],
    ["an empty secret", () => verifyWebhook(body, webhookHeader(SECRET, body, T), "", { now: NOW })],
    ["parsed JSON", () => verifyWebhook(JSON.parse(body), webhookHeader(SECRET, body, T), SECRET, { now: NOW })],
    ["the other mode", () => verifyWebhook(body, webhookHeader(SECRET, body, T), SECRET, { now: NOW, expectedMode: "live" })],
  ];

  for (const [name, verify] of refusals) {
    test(`refuses ${name}`, async () => {
      await expect(verify()).rejects.toBeInstanceOf(OhnPaySignatureError);
    });
  }

  test("returns order.refunded with the Order still PAID", async () => {
    const refundedBody = JSON.stringify({
      eventId: "evt_02",
      type: "order.refunded",
      mode: "live",
      createdAt: "2026-11-29T09:59:58+07:00",
      data: {
        order: {
          transactionId: "txn_01",
          status: "PAID",
          totalAmount: "500.00",
          payment: { paidAmount: "500.00", reference: "ch_1" },
          refunds: [
            {
              refundId: "rfd_01",
              status: "SUCCEEDED",
              amount: "200.00",
              paymentReference: "ch_1",
              failureCode: null,
            },
          ],
          refundedAmount: "200.00",
        },
      },
    });

    const event = await verifyWebhook(refundedBody, webhookHeader(SECRET, refundedBody, T), SECRET, {
      now: NOW,
      expectedMode: "live",
    });

    expect(event.type).toBe("order.refunded");
    expect(event.data.order.status).toBe("PAID");
    expect(event.data.order.refundedAmount).toBe("200.00");
    expect(event.data.order.refunds[0]!.status).toBe("SUCCEEDED");
  });

  test("returns an event type it does not know", async () => {
    const futureBody = JSON.stringify({
      eventId: "evt_03",
      type: "order.something_new",
      mode: "test",
      createdAt: "2026-11-29T09:59:58+07:00",
      data: { order: { transactionId: "txn_01", status: "PAID" } },
    });

    const event = await verifyWebhook(futureBody, webhookHeader(SECRET, futureBody, T), SECRET, { now: NOW });

    expect(event.type).toBe("order.something_new");
  });
});
