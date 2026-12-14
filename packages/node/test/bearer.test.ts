import { describe, expect, test } from "bun:test";
import OhnPay, {
  BASE_URLS,
  OhnPayAuthenticationError,
  OhnPayInvalidRequestError,
  OhnPayPermissionError,
  type OhnPayOptions,
} from "../src/index.ts";
import { fail, fakeFetch, ok } from "./helpers.ts";

const ACCESS_TOKEN = "ory_at_Zm9yLXRlc3RzLW9ubHk.c2lnbmF0dXJl";

function appClient(fetch: typeof globalThis.fetch, mode: "live" | "test" = "test") {
  return new OhnPay({
    accessToken: ACCESS_TOKEN,
    mode,
    fetch,
    maxRetries: 2,
  });
}

describe("an App's access token", () => {
  test("is sent as Bearer, with none of the API key headers", async () => {
    const fake = fakeFetch(ok({ transactionId: "txn_1" }, 201));

    await appClient(fake.fetch).orders.create({
      orderId: "A001",
      amount: "500.00",
    });

    const request = fake.requests[0]!;
    expect(request.url.href).toBe(`${BASE_URLS.test}/orders`);
    expect(request.headers.get("authorization")).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(request.headers.get("x-api-key")).toBeNull();
    expect(request.headers.get("x-timestamp")).toBeNull();
    expect(request.headers.get("x-signature")).toBeNull();
    expect(request.body).toBe('{"orderId":"A001","amount":"500.00"}');
  });

  test("picks the base URL from mode, or baseUrl", async () => {
    const fake = fakeFetch(ok({}));

    await appClient(fake.fetch, "live").orders.retrieve("txn_1");
    await new OhnPay({
      accessToken: ACCESS_TOKEN,
      mode: "test",
      baseUrl: "http://localhost:3000/v1",
      fetch: fake.fetch,
    }).orders.retrieve("txn_1");

    expect(fake.requests.map((request) => request.url.href)).toEqual([
      `${BASE_URLS.live}/orders/txn_1`,
      "http://localhost:3000/v1/orders/txn_1",
    ]);
  });

  test("sends the same token on every retry", async () => {
    const fake = fakeFetch(fail(503, "INTERNAL_ERROR", { "Retry-After": "0" }), ok({ transactionId: "txn_1" }));

    await appClient(fake.fetch).orders.retrieve("txn_1");

    expect(fake.requests).toHaveLength(2);
    expect(fake.requests.map((request) => request.headers.get("authorization"))).toEqual([
      `Bearer ${ACCESS_TOKEN}`,
      `Bearer ${ACCESS_TOKEN}`,
    ]);
  });

  test("401 INVALID_TOKEN is an authentication error, never retried", async () => {
    const fake = fakeFetch(fail(401, "INVALID_TOKEN"));

    const error = await appClient(fake.fetch).orders.retrieve("txn_1").catch((caught) => caught);

    expect(error).toBeInstanceOf(OhnPayAuthenticationError);
    expect(error.code).toBe("INVALID_TOKEN");
    expect(fake.requests).toHaveLength(1);
  });

  test("a 401 without the envelope is INVALID_TOKEN, not INVALID_SIGNATURE", async () => {
    const fake = fakeFetch(new Response("Unauthorized", { status: 401 }));

    const error = await appClient(fake.fetch).orders.retrieve("txn_1").catch((caught) => caught);

    expect(error.code).toBe("INVALID_TOKEN");
  });

  test("403 INSUFFICIENT_SCOPE is a permission error", async () => {
    const fake = fakeFetch(fail(403, "INSUFFICIENT_SCOPE"));

    const error = await appClient(fake.fetch)
      .orders.refunds.create("txn_1", { amount: "100.00" })
      .catch((caught) => caught);

    expect(error).toBeInstanceOf(OhnPayPermissionError);
    expect(error.code).toBe("INSUFFICIENT_SCOPE");
  });

  const refusals: Array<[string, Record<string, unknown>]> = [
    ["an access token with an API key", { accessToken: ACCESS_TOKEN, mode: "test", apiKey: "test_abc", secretKey: "s" }],
    ["an access token with a secret key", { accessToken: ACCESS_TOKEN, mode: "test", secretKey: "s" }],
    ["an empty access token", { accessToken: "", mode: "test" }],
    ["an access token with a space", { accessToken: "ory_at_a b", mode: "test" }],
    ["an access token with a line break", { accessToken: "ory_at_a\r\nX-Api-Key: test_abc", mode: "test" }],
    ["an access token without mode", { accessToken: ACCESS_TOKEN }],
    ["an access token with an unknown mode", { accessToken: ACCESS_TOKEN, mode: "sandbox" }],
    ["no credentials", {}],
  ];

  for (const [name, options] of refusals) {
    test(`refuses ${name}`, () => {
      const fake = fakeFetch(ok({}));

      expect(() => new OhnPay({ ...options, fetch: fake.fetch } as unknown as OhnPayOptions)).toThrow(
        OhnPayInvalidRequestError,
      );
    });
  }
});
