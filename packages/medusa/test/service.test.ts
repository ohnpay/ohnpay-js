import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { MedusaError } from "@medusajs/framework/utils";
import provider, { OhnPayProviderService, type OhnPayProviderOptions } from "../src/index.ts";
import { toOhnpayAmount } from "../src/amount.ts";
import { API_KEY, FakeOhnpay, SECRET_KEY, WEBHOOK_SECRET } from "./fake-ohnpay.ts";

const SESSION_ID = "payses_01JTEST";
const ALREADY_PAID = MedusaError.Codes.PAYMENT_SESSION_ALREADY_PAID;

let api: FakeOhnpay;
let service: OhnPayProviderService;

beforeEach(() => {
  api = new FakeOhnpay();
  service = createService();
});

afterEach(() => api.stop());

function createService(options: Partial<OhnPayProviderOptions> = {}): OhnPayProviderService {
  return new OhnPayProviderService(
    {},
    {
      apiKey: API_KEY,
      secretKey: SECRET_KEY,
      webhookSecret: WEBHOOK_SECRET,
      baseUrl: api.baseUrl,
      ...options,
    },
  );
}

async function startSession(amount = 1500, extra: Record<string, unknown> = {}) {
  const { data } = await service.initiatePayment({
    amount,
    currency_code: "thb",
    data: { ...extra, session_id: SESSION_ID },
  });

  return data!;
}

/** The error a promise rejects with; fails the test when it resolves. */
async function errorOf(promise: Promise<unknown>): Promise<MedusaError> {
  return promise.then(
    () => {
      throw new Error("expected a rejection");
    },
    (error) => error,
  );
}

function payloadOf(webhook: { body: string; headers: Record<string, string> }) {
  return {
    data: JSON.parse(webhook.body),
    rawData: Buffer.from(webhook.body),
    headers: webhook.headers,
  };
}

describe("setup", () => {
  test("exports a payment module provider named ohnpay", () => {
    expect(provider.module).toBe("payment");
    expect(provider.services).toEqual([OhnPayProviderService]);
    expect(OhnPayProviderService.identifier).toBe("ohnpay");
  });

  test.each(["apiKey", "secretKey", "webhookSecret"])("refuses to start without %s", (name) => {
    const options = { apiKey: "test_a", secretKey: "b", webhookSecret: "c", [name]: "" };

    expect(() => OhnPayProviderService.validateOptions(options)).toThrow(name);
  });
});

describe("amounts", () => {
  test.each([
    [1500, "1500.00"],
    ["0.1", "0.10"],
    [107.1893, "107.19"],
    [1.005, "1.01"],
    [{ value: "49999.99" }, "49999.99"],
  ])("%p is %s baht", (amount, expected) => {
    expect(toOhnpayAmount(amount)).toBe(expected);
  });
});

describe("initiatePayment", () => {
  test("creates an Order tied to the session, with the merchant's options", async () => {
    service = createService({
      redirectUrl: "https://shop.example/return",
      paymentMethods: ["SLIP"],
      expiresIn: 3600,
    });

    const data = await startSession();

    expect(api.bodies).toEqual([
      {
        orderId: SESSION_ID,
        amount: "1500.00",
        metadata: { medusaSessionId: SESSION_ID },
        redirectUrl: "https://shop.example/return",
        paymentMethods: ["SLIP"],
        expiresIn: 3600,
      },
    ]);
    expect(data.paymentUrl).toContain("https://sandbox-checkout.ohnpay.com/");
    expect(JSON.stringify(data)).not.toContain(SECRET_KEY);
  });

  test("ignores payment fields the browser sends", async () => {
    const data = await startSession(1500, {
      amount: "1.00",
      transactionId: "txn_other",
      redirectUrl: "https://evil.example",
    });

    expect(data.amount).toBe("1500.00");
    expect(data.transactionId).not.toBe("txn_other");
    expect(api.bodies[0]!.redirectUrl).toBeUndefined();
  });

  test("refuses another currency before calling Ohnpay", async () => {
    const error = await errorOf(
      service.initiatePayment({
        amount: 10,
        currency_code: "usd",
        data: { session_id: SESSION_ID },
      }),
    );

    expect(error.type).toBe(MedusaError.Types.INVALID_DATA);
    expect(api.calls).toEqual([]);
  });

  test("reports an API refusal with its request ID", async () => {
    api.failure = { status: 409, code: "MERCHANT_CLOSED" };

    const error = await errorOf(startSession());

    expect(error.type).toBe(MedusaError.Types.NOT_ALLOWED);
    expect(error.message).toContain("req_test");
  });
});

describe("updatePayment", () => {
  test("keeps the Order when only the browser's client data changed", async () => {
    const data = { ...(await startSession()), client: { note: "x" } };
    api.calls.length = 0;

    const result = await service.updatePayment({ amount: 1500, currency_code: "thb", data });

    expect(result.data).toEqual(data);
    expect(api.calls).toEqual([]);
  });

  test("closes the Order and creates another for a new amount", async () => {
    const data = await startSession();

    const result = await service.updatePayment({ amount: 900, currency_code: "thb", data });

    expect(api.order(data.transactionId).status).toBe("CANCELLED");
    expect(result.data!.transactionId).not.toBe(data.transactionId);
    expect(api.order(result.data!.transactionId).totalAmount).toBe("900.00");
    expect(api.bodies[1]!.orderId.length).toBeLessThanOrEqual(64);
  });
});

describe("dropping a session", () => {
  test("cancels an unpaid Order", async () => {
    const data = await startSession();

    await service.deletePayment({ data });

    expect(api.order(data.transactionId).status).toBe("CANCELLED");
  });

  test.each(["VERIFYING", "REVIEW", "PAID"])("is blocked while the Order is %s", async (status) => {
    const data = await startSession();
    api.setStatus(data.transactionId, status);

    const error = await errorOf(service.deletePayment({ data }));

    expect(error.code).toBe(ALREADY_PAID);
    expect(api.order(data.transactionId).status).toBe(status);
  });

  test.each(["EXPIRED", "CANCELLED"])("needs nothing once the Order is %s", async (status) => {
    const data = await startSession();
    api.setStatus(data.transactionId, status);

    await service.deletePayment({ data });

    expect(api.calls).not.toContain("POST /v1/orders/:id/cancel");
  });

  test("is blocked when Ohnpay cannot say whether the Order is paid", async () => {
    const data = await startSession();
    api.failure = { status: 400, code: "INTERNAL_ERROR" };

    const error = await errorOf(service.deletePayment({ data }));

    expect(error.code).toBe(ALREADY_PAID);
  });

  test("is allowed after a full refund, not a partial one", async () => {
    const data = await startSession();
    api.setStatus(data.transactionId, "PAID", "BEAM_CHECKOUT");

    await service.refundPayment({ amount: 500, data });
    expect((await errorOf(service.deletePayment({ data }))).code).toBe(ALREADY_PAID);

    await service.refundPayment({ amount: 1000, data });
    await service.deletePayment({ data });
  });

  test("ignores an Order this key cannot see", async () => {
    await service.deletePayment({ data: { transactionId: "txn_gone" } });
    await service.deletePayment({ data: {} });
  });

  test("never reports a paid payment as cancelled", async () => {
    const data = await startSession();
    api.setStatus(data.transactionId, "PAID");

    await expect(service.cancelPayment({ data })).rejects.toThrow("PAID");
  });
});

describe("authorizePayment", () => {
  test.each([
    ["PENDING", "pending"],
    ["VERIFYING", "pending"],
    ["REVIEW", "pending"],
    ["PAID", "captured"],
    ["EXPIRED", "canceled"],
    ["CANCELLED", "canceled"],
    ["SOMETHING_NEW", "pending"],
  ])("%s is %s", async (status, expected) => {
    const data = await startSession();
    api.setStatus(data.transactionId, status);

    const result = await service.authorizePayment({ data, context: { session_id: SESSION_ID } });

    expect(result.status as string).toBe(expected);
  });

  test("refuses a paid Order of another session", async () => {
    const data = await startSession();
    api.setStatus(data.transactionId, "PAID");

    const context = { session_id: "payses_other" };

    await expect(service.authorizePayment({ data, context })).rejects.toThrow("another payment session");
  });
});

describe("capture and refund", () => {
  test("captures only a paid Order", async () => {
    const data = await startSession();
    await expect(service.capturePayment({ data })).rejects.toThrow("not PAID");

    api.setStatus(data.transactionId, "PAID");
    expect(await service.capturePayment({ data })).toEqual({ data });
  });

  test("says a slip is refunded by the merchant", async () => {
    const data = await startSession();
    api.setStatus(data.transactionId, "PAID");

    await expect(service.refundPayment({ amount: 1500, data })).rejects.toThrow("own bank account");
  });
});

describe("getWebhookActionAndData", () => {
  test("captures the session of a paid Order", async () => {
    const data = await startSession();
    const order = api.setStatus(data.transactionId, "PAID");

    const result = await service.getWebhookActionAndData(payloadOf(api.webhook(order)));

    expect(result).toEqual({
      action: "captured",
      data: {
        session_id: SESSION_ID,
        amount: 1500,
      },
    });
  });

  test("believes the API over the webhook's copy of the Order", async () => {
    const data = await startSession();
    const webhook = api.webhook({ ...api.order(data.transactionId), status: "PAID" });

    const result = await service.getWebhookActionAndData(payloadOf(webhook));

    expect(result.action).toBe("not_supported");
  });

  test.each(["order.review", "order.expired", "order.cancelled", "order.refunded", "order.new"])(
    "does nothing for %s",
    async (type) => {
      const data = await startSession();
      const webhook = api.webhook(api.order(data.transactionId), type);

      expect((await service.getWebhookActionAndData(payloadOf(webhook))).action).toBe("not_supported");
    },
  );

  test("skips an Order that did not come from Medusa", async () => {
    const data = await startSession();
    const order = api.setStatus(data.transactionId, "PAID");
    order.metadata = null;

    const result = await service.getWebhookActionAndData(payloadOf(api.webhook(order)));

    expect(result.action).toBe("not_supported");
  });

  test("refuses a wrong secret, a changed body and a missing signature", async () => {
    const data = await startSession();
    const order = api.setStatus(data.transactionId, "PAID");
    const good = payloadOf(api.webhook(order));

    const forged = payloadOf(api.webhook(order, "order.paid", "other-secret"));
    const changed = { ...good, rawData: Buffer.from(good.rawData.toString().replace("1500", "1501")) };
    const unsigned = { ...good, headers: {} };

    for (const payload of [forged, changed, unsigned]) {
      await expect(service.getWebhookActionAndData(payload)).rejects.toThrow();
    }
  });

  test("accepts a webhook Medusa processes an hour late", async () => {
    const data = await startSession();
    const order = api.setStatus(data.transactionId, "PAID");
    const webhook = api.webhook(order, "order.paid", WEBHOOK_SECRET, Date.now() - 3_600_000);

    expect((await service.getWebhookActionAndData(payloadOf(webhook))).action).toBe("captured");
  });
});
