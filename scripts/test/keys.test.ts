import { describe, expect, test } from "bun:test";
import { assertNoKeys, findKeys } from "../keys.ts";

// Built here, never written out, so secret scanners do not take them for real keys.
const HEX = "0123456789abcdef".repeat(3);
const SECRET = `aB3${"xY7-".repeat(10)}`;

describe("findKeys", () => {
  test.each([
    ["Sandbox API key", `const key="test_${HEX}";`],
    ["Live API key", `const key="live_${HEX}";`],
    ["access token", `const token="mcp_test_${SECRET}";`],
    ["secret key or webhook secret", `const secret="${SECRET}";`],
    ["secret key or webhook secret", `OHNPAY_SECRET_KEY=${SECRET}`],
  ])("finds a %s", (kind, text) => {
    expect(findKeys("a.js", text).map((found) => found.kind)).toEqual([kind]);
  });

  test.each([
    ["the prefixes in code", 'if (key.startsWith("test_")) return "test";'],
    ["a placeholder in a README", "OHNPAY_API_KEY=test_... or `live_…`"],
    ["a longer name", `const latest_${HEX} = 1;`],
    ["a long identifier", `"${"exactOptionalPropertyTypes".repeat(2).slice(0, 43)}"`],
  ])("leaves %s alone", (_name, text) => {
    expect(findKeys("a.js", text)).toEqual([]);
  });

  test("names the line but not the key", () => {
    const [found] = findKeys("a.js", `one\ntwo "live_${HEX}"`);

    expect(found).toEqual({ file: "a.js", line: 2, kind: "Live API key", hint: "live_012…" });
  });
});

describe("assertNoKeys", () => {
  test("throws with the file of every key", () => {
    const files = new Map([
      ["clean.js", "ok"],
      ["bad.js", `"test_${HEX}"`],
    ]);

    expect(() => assertNoKeys(files)).toThrow("bad.js:1 Sandbox API key test_012…");
  });

  test("throws when there is nothing to check", () => {
    expect(() => assertNoKeys(new Map())).toThrow("no files");
  });

  test("passes clean files", () => {
    expect(() => assertNoKeys(new Map([["clean.js", "ok"]]))).not.toThrow();
  });
});
