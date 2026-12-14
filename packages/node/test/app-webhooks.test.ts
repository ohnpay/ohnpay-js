import { describe, expect, test } from "bun:test";
import OhnPay, {
  OhnPaySignatureError,
  verifyAppWebhook,
  type AppWebhookEvent,
} from "../src/index.ts";
import { fakeFetch, webhookHeader } from "./helpers.ts";

const APP_SECRET = "YXBwLXdlYmhvb2stc2VjcmV0LWZvci10ZXN0cw";
const NOW = new Date("2026-12-14T10:00:00+07:00");
const T = Math.floor(NOW.getTime() / 1000);

const orderBody = JSON.stringify({
  eventId: "evt_01",
  type: "order.paid",
  mode: "live",
  createdAt: "2026-12-14T09:59:58+07:00",
  merchantId: "mch_01JBX1",
  appConnectionId: "apc_01JBX2",
  data: {
    order: {
      transactionId: "txn_01",
      orderId: "A001",
      status: "PAID",
      totalAmount: "500.00",
    },
  },
});

const revokedBody = JSON.stringify({
  eventId: "evt_02",
  type: "app_connection.revoked",
  mode: "live",
  createdAt: "2026-12-14T09:59:59+07:00",
  merchantId: "mch_01JBX1",
  appConnectionId: "apc_01JBX2",
  data: {
    appConnection: {
      appConnectionId: "apc_01JBX2",
      merchantId: "mch_01JBX1",
      revokedAt: "2026-12-14T09:59:59+07:00",
    },
  },
});

function verify(body: string) {
  return verifyAppWebhook(body, webhookHeader(APP_SECRET, body, T), APP_SECRET, {
    now: NOW,
    expectedMode: "live",
  });
}

/** What an App's handler does with each type; also checks at compile time that `type` narrows. */
function describeEvent(event: AppWebhookEvent): string {
  if (event.type === "app_connection.revoked") {
    return `revoked ${event.data.appConnection.appConnectionId} at ${event.data.appConnection.revokedAt}`;
  }

  return `${event.type} ${event.data.order.transactionId} of ${event.merchantId}`;
}

/** Compile-time only: the Order is out of reach until `type` rules out `app_connection.revoked`. */
export function orderWithoutNarrowing(event: AppWebhookEvent): unknown {
  // @ts-expect-error app_connection.revoked has no Order
  return event.data.order.transactionId;
}

describe("verifyAppWebhook", () => {
  test("returns an Order Event with the store and the App connection", async () => {
    const event = await verify(orderBody);

    expect(event.merchantId).toBe("mch_01JBX1");
    expect(event.appConnectionId).toBe("apc_01JBX2");
    expect(describeEvent(event)).toBe("order.paid txn_01 of mch_01JBX1");
  });

  test("returns app_connection.revoked, which has no Order", async () => {
    const event = await verify(revokedBody);

    expect(event.type).toBe("app_connection.revoked");
    expect(describeEvent(event)).toBe("revoked apc_01JBX2 at 2026-12-14T09:59:59+07:00");
    expect(event.data.order).toBeUndefined();
  });

  test("refuses a store's Event, which has no merchantId or appConnectionId", async () => {
    const storeBody = JSON.stringify({
      eventId: "evt_03",
      type: "order.paid",
      mode: "live",
      createdAt: "2026-12-14T09:59:58+07:00",
      data: { order: { transactionId: "txn_01", status: "PAID" } },
    });

    await expect(verify(storeBody)).rejects.toBeInstanceOf(OhnPaySignatureError);
  });

  test("refuses a signature made with another secret", async () => {
    const header = webhookHeader("a-store-webhook-secret", orderBody, T);

    await expect(verifyAppWebhook(orderBody, header, APP_SECRET, { now: NOW })).rejects.toBeInstanceOf(
      OhnPaySignatureError,
    );
  });

  test("is ohnpay.webhooks.verifyApp on a client too", async () => {
    const ohnpay = new OhnPay({
      accessToken: "ory_at_token",
      mode: "live",
      fetch: fakeFetch().fetch,
    });

    const event = await ohnpay.webhooks.verifyApp(orderBody, webhookHeader(APP_SECRET, orderBody, T), APP_SECRET, {
      now: NOW,
    });

    expect(event.appConnectionId).toBe("apc_01JBX2");
  });

  test("keeps an Order Event type it does not know", async () => {
    const futureBody = orderBody.replace('"order.paid"', '"order.something_new"');

    const event = await verify(futureBody);

    expect(describeEvent(event)).toBe("order.something_new txn_01 of mch_01JBX1");
  });
});
