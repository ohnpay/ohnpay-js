import { afterEach, describe, expect, test } from "bun:test";
import { loadOhnPay, OhnPayLoadError } from "../src/index.ts";
import { OhnPay } from "../src/ohnpay.ts";
import { useDom } from "./dom.ts";

useDom();

const SCRIPT_URL = "https://js.ohnpay.com/v1/ohnpay.js";

type TestWindow = Window & {
  OhnPay?: unknown;
  happyDOM: { settings: { handleDisabledFileLoadingAsSuccess: boolean } };
};

/** happy-dom fires `load` (or `error`) the moment a script is appended; choose which. */
function scriptsWill(outcome: "load" | "error"): void {
  (window as unknown as TestWindow).happyDOM.settings.handleDisabledFileLoadingAsSuccess = outcome === "load";
}

/** Make `window.OhnPay` appear only once a script tag is on the page, like the real CDN file. */
function defineOnScriptLoad(): void {
  Object.defineProperty(window, "OhnPay", {
    configurable: true,
    // head.children, not querySelector: happy-dom's selector cache misses a script during its own load event.
    get: () => (document.head.children.length > 0 ? OhnPay : undefined),
  });
}

afterEach(() => {
  delete (window as unknown as TestWindow).OhnPay;
  document.head.innerHTML = "";
});

function injectedScripts(): HTMLScriptElement[] {
  return [...document.querySelectorAll<HTMLScriptElement>("script")];
}

describe("loadOhnPay", () => {
  test("adds one script for many calls and resolves once it loads", async () => {
    scriptsWill("load");
    defineOnScriptLoad();

    const first = loadOhnPay();
    const second = loadOhnPay({ locale: "en" });

    expect(injectedScripts()).toHaveLength(1);
    expect(injectedScripts()[0]!.src).toBe(SCRIPT_URL);
    expect(injectedScripts()[0]!.async).toBe(true);
    expect(typeof (await first).checkout).toBe("function");
    expect(typeof (await second).checkout).toBe("function");
  });

  test("uses window.OhnPay when the script is already loaded", async () => {
    (window as unknown as TestWindow).OhnPay = OhnPay;

    await loadOhnPay();

    expect(injectedScripts()).toHaveLength(0);
  });

  test("a failed load rejects, removes its tag and can be retried", async () => {
    scriptsWill("error");
    const url = "https://js.ohnpay.com/v1/broken.js";

    await expect(loadOhnPay(undefined, { scriptUrl: url })).rejects.toBeInstanceOf(OhnPayLoadError);
    expect(injectedScripts()).toHaveLength(0);

    scriptsWill("load");
    defineOnScriptLoad();
    await expect(loadOhnPay(undefined, { scriptUrl: url })).resolves.toBeDefined();
  });

  test("a script that defines nothing rejects", async () => {
    scriptsWill("load");

    await expect(loadOhnPay(undefined, { scriptUrl: "https://js.ohnpay.com/v1/empty.js" })).rejects.toThrow(
      /did not define window.OhnPay/,
    );
  });
});
