import { expect, test } from "bun:test";

// No DOM in this file: importing the loader on a server must not throw.
test("importing @ohnpay/js without window does not throw", async () => {
  expect(typeof window).toBe("undefined");

  const module = await import("../src/index.ts");

  await expect(module.loadOhnPay()).rejects.toThrow(/browser only/);
});
