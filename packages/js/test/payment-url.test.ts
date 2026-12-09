import { describe, expect, test } from "bun:test";
import { CHECKOUT_ORIGINS } from "../src/constants.ts";
import { checkDevOrigins, embedUrl, parsePaymentUrl } from "../src/payment-url.ts";

const TXN = "txn_01JBX4ABCDEFGHJKMNPQRSTVWX";

describe("parsePaymentUrl", () => {
  test("accepts Live and Sandbox checkout URLs", () => {
    for (const origin of ["https://checkout.ohnpay.com", "https://sandbox-checkout.ohnpay.com"]) {
      const target = parsePaymentUrl(`${origin}/p/${TXN}`, CHECKOUT_ORIGINS);

      expect(target.checkoutOrigin).toBe(origin);
      expect(target.transactionId).toBe(TXN);
    }
  });

  const rejected = [
    `http://checkout.ohnpay.com/p/${TXN}`,
    `https://evilohnpay.com/p/${TXN}`,
    `https://checkout.ohnpay.com.evil.io/p/${TXN}`,
    `https://evil.io/https://checkout.ohnpay.com/p/${TXN}`,
    `https://checkout.ohnpay.com:8443/p/${TXN}`,
    `https://buy.ohnpay.com/p/${TXN}`,
    `https://pay.ohnpay.com/p/${TXN}`,
    `https://checkout.ohnpay.com/e/${TXN}`,
    `https://checkout.ohnpay.com/p/${TXN}/x`,
    "https://checkout.ohnpay.com/p/txn_short",
    "https://checkout.ohnpay.com/p/txn_01jbx4abcdefghjkmnpqrstvwx",
    "not a url",
    "",
  ];

  for (const url of rejected) {
    test(`rejects ${url || "an empty string"}`, () => {
      expect(() => parsePaymentUrl(url, CHECKOUT_ORIGINS)).toThrow(
        expect.objectContaining({ code: "invalid_payment_url" }),
      );
    });
  }

  test("rejects a non-string", () => {
    expect(() => parsePaymentUrl(undefined, CHECKOUT_ORIGINS)).toThrow(/must be a string/);
  });

  test("accepts a dev origin only when listed", () => {
    const url = `http://localhost:4001/p/${TXN}`;

    expect(() => parsePaymentUrl(url, CHECKOUT_ORIGINS)).toThrow();
    expect(parsePaymentUrl(url, [...CHECKOUT_ORIGINS, "http://localhost:4001"]).checkoutOrigin).toBe(
      "http://localhost:4001",
    );
  });
});

describe("embedUrl", () => {
  test("turns /p/ into /e/ with parent and locale", () => {
    const target = parsePaymentUrl(`https://sandbox-checkout.ohnpay.com/p/${TXN}`, CHECKOUT_ORIGINS);

    expect(embedUrl(target, "https://shop.example", "en", "modal")).toBe(
      `https://sandbox-checkout.ohnpay.com/e/${TXN}?parent=https%3A%2F%2Fshop.example&locale=en&mode=modal&popup=1`,
    );
  });
});

describe("checkDevOrigins", () => {
  test("refuses anything that is not an exact origin", () => {
    for (const origin of ["http://localhost:4001/", "http://localhost:4001/p", "localhost:4001", 4001]) {
      expect(() => checkDevOrigins([origin])).toThrow(expect.objectContaining({ code: "invalid_options" }));
    }
  });
});
