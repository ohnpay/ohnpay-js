import { describe, expect, test } from "bun:test";
import OhnPay, {
  BASE_URLS,
  OhnPayAPIError,
  OhnPayConflictError,
  OhnPayInvalidRequestError,
  OhnPayPermissionError,
  OhnPayRateLimitError,
  OhnPayRefundLimitError,
  type Order,
} from "../src/index.ts";
import { fail, fakeFetch, ok, serverSignature } from "./helpers.ts";

const SECRET = "c2VjcmV0LWtleS1mb3ItdGVzdHMtb25seS0xMjM0NTY";

function client(fetch: typeof globalThis.fetch) {
  return new OhnPay({
    apiKey: "test_abc",
    secretKey: SECRET,
    fetch,
    maxRetries: 2,
  });
}

const pendingRefund = {
  refundId: "rfd_01JBY2",
  status: "PENDING",
  amount: "200.00",
  currency: "THB",
  provider: "beam",
  reference: null,
  paymentReference: "ch_34duZsgq",
  failureCode: null,
  createdAt: "2026-12-08T10:00:05+07:00",
  refundedAt: null,
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("orders.refunds.create", () => {
  test("signs a POST to the Order's refunds with the body and Idempotency-Key", async () => {
    const fake = fakeFetch(ok(pendingRefund, 202));

    const refund = await client(fake.fetch).orders.refunds.create(
      "txn_01JBX4",
      { amount: "200.00" },
      { idempotencyKey: "refund-A001-1" },
    );

    const request = fake.requests[0]!;
    expect(request.method).toBe("POST");
    expect(request.url.href).toBe(`${BASE_URLS.test}/orders/txn_01JBX4/refunds`);
    expect(request.body).toBe('{"amount":"200.00"}');
    expect(request.headers.get("content-type")).toBe("application/json");
    expect(request.headers.get("idempotency-key")).toBe("refund-A001-1");
    expect(request.headers.get("x-signature")).toBe(serverSignature(SECRET, request));
    expect(refund).toEqual(pendingRefund);
  });

  test("sends paymentReference for a duplicate payment, and the amount as given", async () => {
    const fake = fakeFetch(ok(pendingRefund, 202));

    await client(fake.fetch).orders.refunds.create("txn_1", {
      amount: "1500.50",
      paymentReference: "ch_second",
    });

    expect(fake.requests[0]!.body).toBe('{"amount":"1500.50","paymentReference":"ch_second"}');
  });

  test("makes an Idempotency-Key with crypto.randomUUID when none is given", async () => {
    const fake = fakeFetch(ok(pendingRefund, 202));
    const refunds = client(fake.fetch).orders.refunds;

    await refunds.create("txn_1", { amount: "200.00" });
    await refunds.create("txn_1", { amount: "200.00" });

    const first = fake.requests[0]!.headers.get("idempotency-key");
    const second = fake.requests[1]!.headers.get("idempotency-key");
    expect(first).toMatch(UUID_PATTERN);
    expect(second).toMatch(UUID_PATTERN);
    expect(first).not.toBe(second);
  });

  test("retries with the same Idempotency-Key and body, signed again", async () => {
    const fake = fakeFetch(new TypeError("fetch failed"), fail(503, "INTERNAL_ERROR"), ok(pendingRefund, 202));

    const refund = await client(fake.fetch).orders.refunds.create("txn_1", { amount: "200.00" });

    expect(refund.refundId).toBe("rfd_01JBY2");
    expect(fake.requests).toHaveLength(3);

    const keys = new Set(fake.requests.map((request) => request.headers.get("idempotency-key")));
    const bodies = new Set(fake.requests.map((request) => request.body));
    expect(keys.size).toBe(1);
    expect(bodies.size).toBe(1);

    for (const request of fake.requests) {
      expect(request.headers.get("x-signature")).toBe(serverSignature(SECRET, request));
    }
  });

  test("refuses an amount that is not a 2-decimal string before sending", async () => {
    const fake = fakeFetch(ok(pendingRefund, 202));
    const refunds = client(fake.fetch).orders.refunds;

    for (const amount of [200, "200", "200.0", "200.005", "-1.00", undefined]) {
      const params = { amount } as unknown as { amount: string };

      await expect(refunds.create("txn_1", params)).rejects.toBeInstanceOf(OhnPayInvalidRequestError);
    }

    expect(fake.requests).toHaveLength(0);
  });

  test("refuses an Idempotency-Key the API would not take", async () => {
    const fake = fakeFetch(ok(pendingRefund, 202));
    const refunds = client(fake.fetch).orders.refunds;

    for (const idempotencyKey of ["", "has space", "ไทย", "x".repeat(256)]) {
      await expect(
        refunds.create("txn_1", { amount: "1.00" }, { idempotencyKey }),
      ).rejects.toBeInstanceOf(OhnPayInvalidRequestError);
    }

    expect(fake.requests).toHaveLength(0);
  });

  test("refuses an empty Transaction ID", async () => {
    const fake = fakeFetch(ok(pendingRefund, 202));

    await expect(
      client(fake.fetch).orders.refunds.create("", { amount: "1.00" }),
    ).rejects.toBeInstanceOf(OhnPayInvalidRequestError);
  });
});

describe("refund errors", () => {
  test("403 REFUNDS_NOT_ALLOWED is a permission error, not retried", async () => {
    const fake = fakeFetch(fail(403, "REFUNDS_NOT_ALLOWED"));

    const error = await client(fake.fetch)
      .orders.refunds.create("txn_1", { amount: "1.00" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(OhnPayPermissionError);
    expect(error).toBeInstanceOf(OhnPayAPIError);
    expect(error).toMatchObject({
      status: 403,
      code: "REFUNDS_NOT_ALLOWED",
      requestId: "req_test",
    });
    expect(fake.requests).toHaveLength(1);
  });

  test("409 IDEMPOTENCY_KEY_CONFLICT is a conflict error, not retried", async () => {
    const fake = fakeFetch(fail(409, "IDEMPOTENCY_KEY_CONFLICT"));

    const error = await client(fake.fetch)
      .orders.refunds.create("txn_1", { amount: "1.00" }, { idempotencyKey: "k1" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(OhnPayConflictError);
    expect(error).toMatchObject({
      status: 409,
      code: "IDEMPOTENCY_KEY_CONFLICT",
    });
    expect(fake.requests).toHaveLength(1);
  });

  test("409 INVALID_STATE for an Order with no provider payment is a conflict error too", async () => {
    const fake = fakeFetch(fail(409, "INVALID_STATE"));

    const error = await client(fake.fetch)
      .orders.refunds.create("txn_1", { amount: "1.00" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(OhnPayConflictError);
    expect(error).toMatchObject({ code: "INVALID_STATE" });
  });

  test("429 REFUND_LIMIT_EXCEEDED is a refund limit error, never waited out", async () => {
    const fake = fakeFetch(fail(429, "REFUND_LIMIT_EXCEEDED", { "Retry-After": "30" }), ok(pendingRefund, 202));

    const error = await client(fake.fetch)
      .orders.refunds.create("txn_1", { amount: "1.00" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(OhnPayRefundLimitError);
    expect(error).toBeInstanceOf(OhnPayRateLimitError);
    expect(error).toMatchObject({
      status: 429,
      code: "REFUND_LIMIT_EXCEEDED",
      retryAfterSeconds: 30,
    });
    expect(fake.requests).toHaveLength(1);
  });

  test("429 RATE_LIMITED on a refund is still retried with the same key", async () => {
    const fake = fakeFetch(fail(429, "RATE_LIMITED", { "Retry-After": "0" }), ok(pendingRefund, 202));

    await client(fake.fetch).orders.refunds.create("txn_1", { amount: "1.00" }, { idempotencyKey: "k2" });

    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[1]!.headers.get("idempotency-key")).toBe("k2");
  });
});

describe("Refunds on the Order", () => {
  test("orders.retrieve returns refunds and refundedAmount as strings, unrounded", async () => {
    const refunded = {
      transactionId: "txn_1",
      status: "PAID",
      totalAmount: "500.00",
      refunds: [
        {
          ...pendingRefund,
          status: "SUCCEEDED",
          reference: "re_1",
          refundedAt: "2026-12-08T10:00:03+07:00",
        },
        {
          ...pendingRefund,
          refundId: "rfd_2",
          status: "PARTIALLY_REVERSED",
          failureCode: null,
          note: "a field this SDK does not know",
        },
      ],
      refundedAmount: "200.00",
    };
    const fake = fakeFetch(ok(refunded));

    const order: Order = await client(fake.fetch).orders.retrieve("txn_1");

    expect(order.status).toBe("PAID");
    expect(order.refundedAmount).toBe("200.00");
    expect(order.refunds[0]!.status).toBe("SUCCEEDED");
    expect(order.refunds[1]!.status).toBe("PARTIALLY_REVERSED");
    expect(order.refunds[1]!.note).toBe("a field this SDK does not know");
  });
});
