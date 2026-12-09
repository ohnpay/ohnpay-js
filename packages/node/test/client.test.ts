import { afterEach, describe, expect, test } from "bun:test";
import OhnPay, {
  BASE_URLS,
  importHmacKey,
  OhnPayAPIError,
  OhnPayAuthenticationError,
  OhnPayConnectionError,
  OhnPayInvalidRequestError,
  OhnPayRateLimitError,
  signRequest,
} from "../src/index.ts";
import { fail, fakeFetch, ok, serverSignature } from "./helpers.ts";

const SECRET = "c2VjcmV0LWtleS1mb3ItdGVzdHMtb25seS0xMjM0NTY";

function client(fetch: typeof globalThis.fetch, apiKey = "test_abc") {
  return new OhnPay({
    apiKey,
    secretKey: SECRET,
    fetch,
    maxRetries: 2,
  });
}

const createdOrder = {
  transactionId: "txn_01JBX4",
  orderId: "A001",
  status: "PENDING",
  totalAmount: "500.00",
  expiresAt: "2026-11-01T16:45:00+07:00",
  paymentUrl: "https://sandbox-checkout.ohnpay.com/p/txn_01JBX4",
};

describe("request signing", () => {
  test("matches the server's HMAC for a body", async () => {
    const fake = fakeFetch(ok(createdOrder, 201));

    await client(fake.fetch).orders.create({
      orderId: "A001",
      amount: "500.00",
      description: "เสื้อยืด 2 ตัว",
    });

    const request = fake.requests[0]!;
    expect(request.url.href).toBe(`${BASE_URLS.test}/orders`);
    expect(request.headers.get("x-api-key")).toBe("test_abc");
    expect(request.headers.get("content-type")).toBe("application/json");
    expect(request.headers.get("x-signature")).toBe(serverSignature(SECRET, request));
  });

  test("signs the query string and an empty body", async () => {
    const fake = fakeFetch(ok({ orderId: "INV 1/2" }));

    await client(fake.fetch).orders.retrieveByOrderId("INV 1/2");

    const request = fake.requests[0]!;
    expect(request.url.pathname + request.url.search).toBe("/v1/orders?orderId=INV+1%2F2");
    expect(request.body).toBe("");
    expect(request.headers.get("content-type")).toBeNull();
    expect(request.headers.get("x-signature")).toBe(serverSignature(SECRET, request));
  });

  test("sends the exact bytes it signed", async () => {
    const fake = fakeFetch(ok({}));

    await client(fake.fetch).orders.review("txn_1", {
      decision: "APPROVE",
      note: "ขาด 1 บาท",
    });

    const request = fake.requests[0]!;
    expect(request.body).toBe('{"decision":"APPROVE","note":"ขาด 1 บาท"}');
    expect(request.headers.get("x-signature")).toBe(serverSignature(SECRET, request));
  });

  test("signRequest follows the Spec v2 message format", async () => {
    const signature = await signRequest(importHmacKey("secret"), {
      timestamp: 1793520600,
      method: "post",
      path: "/v1/orders",
      rawBody: '{"orderId":"INV-1001"}',
    });

    const expected = new Bun.CryptoHasher("sha256", "secret")
      .update('1793520600.POST./v1/orders.{"orderId":"INV-1001"}')
      .digest("hex");
    expect(signature).toBe(expected);
  });
});

describe("configuration", () => {
  const original = {
    window: (globalThis as Record<string, unknown>).window,
    document: (globalThis as Record<string, unknown>).document,
  };

  afterEach(() => {
    Object.assign(globalThis, original);
  });

  test("picks the base URL from the key prefix", async () => {
    const fake = fakeFetch(ok({}));

    await client(fake.fetch, "live_abc").orders.retrieve("txn_1");

    expect(fake.requests[0]!.url.href).toBe(`${BASE_URLS.live}/orders/txn_1`);
  });

  test("baseUrl overrides the prefix", async () => {
    const fake = fakeFetch(ok({}));
    const ohnpay = new OhnPay({
      apiKey: "staging_abc",
      secretKey: SECRET,
      baseUrl: "http://localhost:3000/v1/",
      fetch: fake.fetch,
    });

    await ohnpay.orders.retrieve("txn_1");

    expect(fake.requests[0]!.url.href).toBe("http://localhost:3000/v1/orders/txn_1");
  });

  test("refuses a key without a known prefix", () => {
    expect(() => client(fakeFetch(ok({})).fetch, "sk_abc")).toThrow(OhnPayInvalidRequestError);
  });

  test("refuses to run in a browser", () => {
    Object.assign(globalThis, {
      window: {},
      document: {},
    });

    expect(() => client(fakeFetch(ok({})).fetch)).toThrow(/server only/);
  });
});

describe("orders", () => {
  test("refuses an amount that is not a 2-decimal string before sending", async () => {
    const fake = fakeFetch(ok(createdOrder));
    const ohnpay = client(fake.fetch);

    for (const amount of [500, "500", "500.0", "10.005", "-1.00", "1,500.00"]) {
      await expect(
        ohnpay.orders.create({
          orderId: "A001",
          amount: amount as string,
        }),
      ).rejects.toThrow(OhnPayInvalidRequestError);
    }

    await expect(
      ohnpay.orders.create({
        orderId: "A001",
        products: [{ name: "x", unit: 1, pricePerUnit: "1" }],
      }),
    ).rejects.toThrow(/products\[0\]\.pricePerUnit/);

    expect(fake.requests).toHaveLength(0);
  });

  test("returns data of the envelope", async () => {
    const fake = fakeFetch(ok(createdOrder, 201));

    const order = await client(fake.fetch).orders.create({
      orderId: "A001",
      amount: "500.00",
    });

    expect(order).toEqual(createdOrder);
  });

  test("sends Pay options in paymentMethods as given", async () => {
    const fake = fakeFetch(ok(createdOrder, 201));

    await client(fake.fetch).orders.create({
      orderId: "A001",
      amount: "500.00",
      paymentMethods: ["SLIP", "PROMPTPAY_QR", "CARD"],
    });

    expect(JSON.parse(fake.requests[0]!.body)).toMatchObject({
      paymentMethods: ["SLIP", "PROMPTPAY_QR", "CARD"],
    });
  });

  test("encodes the Transaction ID into the path", async () => {
    const fake = fakeFetch(ok({}));

    await client(fake.fetch).orders.cancel("txn/../x");

    expect(fake.requests[0]!.url.pathname).toBe("/v1/orders/txn%2F..%2Fx/cancel");
  });

  test("calls each endpoint with its method and path", async () => {
    const fake = fakeFetch(ok({}));
    const ohnpay = client(fake.fetch);

    await ohnpay.orders.retrieve("txn_1");
    await ohnpay.orders.webhooks.list("txn_1");
    await ohnpay.orders.webhooks.resend("txn_1");

    const calls = fake.requests.map((request) => `${request.method} ${request.url.pathname}`);
    expect(calls).toEqual([
      "GET /v1/orders/txn_1",
      "GET /v1/orders/txn_1/webhooks",
      "POST /v1/orders/txn_1/webhooks/resend",
    ]);
  });
});

describe("payOptions", () => {
  const storePayOptions = {
    acceptingOrders: true,
    limits: {
      minTotalAmount: "0.01",
      maxTotalAmount: "49999.99",
    },
    payOptions: [
      { option: "SLIP", requires: [] },
      { option: "TRUEMONEY_WALLET", requires: ["SLIP"] },
      { option: "CARD", requires: [] },
    ],
  };

  test("reads GET /v1/pay-options, signed, with an empty body", async () => {
    const fake = fakeFetch(ok(storePayOptions));

    const answer = await client(fake.fetch).payOptions.list();

    const request = fake.requests[0]!;
    expect(`${request.method} ${request.url.pathname}`).toBe("GET /v1/pay-options");
    expect(request.body).toBe("");
    expect(request.headers.get("x-signature")).toBe(serverSignature(SECRET, request));
    expect(answer).toEqual(storePayOptions);
  });

  test("keeps fields and Pay options this SDK does not know", async () => {
    const future = {
      ...storePayOptions,
      openingSoon: true,
      payOptions: [{ option: "CRYPTO_QR", requires: [], minTotalAmount: "100.00" }],
    };
    const fake = fakeFetch(ok(future));

    expect(await client(fake.fetch).payOptions.list()).toEqual(future);
  });

  test("builds paymentMethods from the answer for orders.create", async () => {
    const fake = fakeFetch(ok(storePayOptions), ok(createdOrder, 201));
    const ohnpay = client(fake.fetch);

    const { payOptions } = await ohnpay.payOptions.list();
    const wanted = ["TRUEMONEY_WALLET", "PROMPTPAY_QR"];
    const paymentMethods = payOptions
      .filter((entry) => wanted.includes(entry.option))
      .flatMap((entry) => [...entry.requires, entry.option]);
    await ohnpay.orders.create({
      orderId: "A001",
      amount: "500.00",
      paymentMethods,
    });

    expect(JSON.parse(fake.requests[1]!.body)).toMatchObject({
      paymentMethods: ["SLIP", "TRUEMONEY_WALLET"],
    });
  });

  test("retries a 5xx like any other GET", async () => {
    const fake = fakeFetch(fail(503, "INTERNAL_ERROR"), ok(storePayOptions));

    expect(await client(fake.fetch).payOptions.list()).toEqual(storePayOptions);
    expect(fake.requests).toHaveLength(2);
  });
});

describe("errors", () => {
  test("maps the error envelope", async () => {
    const fake = fakeFetch(fail(404, "ORDER_NOT_FOUND"));

    const error = await client(fake.fetch).orders.retrieve("txn_1").catch((caught) => caught);

    expect(error).toBeInstanceOf(OhnPayAPIError);
    expect(error.status).toBe(404);
    expect(error.code).toBe("ORDER_NOT_FOUND");
    expect(error.requestId).toBe("req_test");
    expect(fake.requests).toHaveLength(1);
  });

  test("401 is an authentication error", async () => {
    const fake = fakeFetch(fail(401, "INVALID_SIGNATURE"));

    await expect(client(fake.fetch).orders.retrieve("txn_1")).rejects.toBeInstanceOf(
      OhnPayAuthenticationError,
    );
  });

  test("keeps an unknown error code", async () => {
    const fake = fakeFetch(fail(409, "SOMETHING_NEW"));

    const error = await client(fake.fetch).orders.cancel("txn_1").catch((caught) => caught);

    expect(error.code).toBe("SOMETHING_NEW");
  });

  test("an answer without the envelope still becomes an API error", async () => {
    const fake = fakeFetch(new Response("<html>Bad gateway</html>", { status: 502 }));

    const error = await client(fake.fetch).orders.cancel("txn_1").catch((caught) => caught);

    expect(error).toBeInstanceOf(OhnPayAPIError);
    expect(error.status).toBe(502);
    expect(error.code).toBe("INTERNAL_ERROR");
  });
});

describe("retries", () => {
  test("retries a GET after 5xx and 429, honouring Retry-After", async () => {
    const fake = fakeFetch(
      fail(503, "INTERNAL_ERROR", { "Retry-After": "0" }),
      fail(429, "RATE_LIMITED", { "Retry-After": "0" }),
      ok({ transactionId: "txn_1" }),
    );

    const order = await client(fake.fetch).orders.retrieve("txn_1");

    expect(order.transactionId).toBe("txn_1");
    expect(fake.requests).toHaveLength(3);
  });

  test("gives up after maxRetries with the last error", async () => {
    const fake = fakeFetch(fail(429, "RATE_LIMITED", { "Retry-After": "0" }));

    const error = await client(fake.fetch).orders.retrieve("txn_1").catch((caught) => caught);

    expect(error).toBeInstanceOf(OhnPayRateLimitError);
    expect(error.retryAfterSeconds).toBe(0);
    expect(fake.requests).toHaveLength(3);
  });

  test("retries orders.create after a network error, with the same body", async () => {
    const fake = fakeFetch(new TypeError("fetch failed"), ok(createdOrder));

    await client(fake.fetch).orders.create({
      orderId: "A001",
      amount: "500.00",
    });

    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[1]!.body).toBe(fake.requests[0]!.body);
    expect(fake.requests[1]!.headers.get("x-signature")).toBe(serverSignature(SECRET, fake.requests[1]!));
  });

  test("never retries cancel, review or resend", async () => {
    const fake = fakeFetch(fail(500, "INTERNAL_ERROR", { "Retry-After": "0" }));
    const ohnpay = client(fake.fetch);

    await expect(ohnpay.orders.cancel("txn_1")).rejects.toThrow(OhnPayAPIError);
    await expect(ohnpay.orders.review("txn_1", { decision: "REJECT" })).rejects.toThrow(OhnPayAPIError);
    await expect(ohnpay.orders.webhooks.resend("txn_1")).rejects.toThrow(OhnPayAPIError);

    expect(fake.requests).toHaveLength(3);
  });

  test("does not retry a 4xx", async () => {
    const fake = fakeFetch(fail(400, "VALIDATION_ERROR"));

    await expect(client(fake.fetch).orders.retrieve("txn_1")).rejects.toThrow(OhnPayAPIError);

    expect(fake.requests).toHaveLength(1);
  });

  test("does not wait for a Retry-After over 60 seconds", async () => {
    const fake = fakeFetch(fail(429, "RATE_LIMITED", { "Retry-After": "120" }));

    await expect(client(fake.fetch).orders.retrieve("txn_1")).rejects.toThrow(OhnPayRateLimitError);

    expect(fake.requests).toHaveLength(1);
  });

  test("a network error that persists is a connection error", async () => {
    const fake = fakeFetch(new TypeError("fetch failed"));
    const ohnpay = new OhnPay({
      apiKey: "test_abc",
      secretKey: SECRET,
      fetch: fake.fetch,
      maxRetries: 0,
    });

    await expect(ohnpay.orders.retrieve("txn_1")).rejects.toBeInstanceOf(OhnPayConnectionError);
  });

  test("times out a request that does not answer", async () => {
    const hanging = ((_input: unknown, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as typeof fetch;
    const ohnpay = new OhnPay({
      apiKey: "test_abc",
      secretKey: SECRET,
      fetch: hanging,
      timeoutMs: 20,
      maxRetries: 0,
    });

    await expect(ohnpay.orders.retrieve("txn_1")).rejects.toThrow(/within 20 ms/);
  });
});
