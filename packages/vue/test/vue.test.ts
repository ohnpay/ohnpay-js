import { afterEach, beforeAll, describe, expect, mock, test } from "bun:test";
import type { App } from "vue";
import { OhnPay } from "../../js/src/ohnpay.ts";
import { CHECKOUT, closeAnimation, fakeFrameWindow, message, PAYMENT_URL, postFromFrame, useDom } from "../../js/test/dom.ts";
import type { OhnPayModal } from "../src/index.ts";

useDom();

// Vue's runtime-dom keeps `document` from the moment it loads, so load it after useDom() has registered one.
let vue: typeof import("vue");
let sdk: typeof import("../src/index.ts");

const OTHER_PAYMENT_URL = `${CHECKOUT}/p/txn_01JBX4ZZZZZZZZZZZZZZZZZZZZ`;

let app: App | null = null;
let host: HTMLElement;

beforeAll(async () => {
  vue = await import("vue");
  sdk = await import("../src/index.ts");
  // The core is "already loaded", so loadOhnPay() resolves without a script tag.
  (window as unknown as { OhnPay: typeof OhnPay }).OhnPay = OhnPay;
});

afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
});

/** Let mountCheckout's load promise and Vue's post-flush watchers run. */
async function settle(): Promise<void> {
  await vue.nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await vue.nextTick();
}

async function mount(component: Parameters<typeof vue.createApp>[0]): Promise<void> {
  host = document.createElement("div");
  document.body.append(host);
  app = vue.createApp(component);
  app.mount(host);
  await settle();
}

function frames(): HTMLIFrameElement[] {
  return [...document.querySelectorAll("iframe")];
}

describe("<OhnPayCheckout>", () => {
  test("mounts one iframe and emits status", async () => {
    const onStatus = mock(() => {});
    await mount(() => vue.h(sdk.OhnPayCheckout, { paymentUrl: PAYMENT_URL, onStatus }));

    const iframe = frames()[0]!;
    fakeFrameWindow(iframe);
    postFromFrame(iframe, message("status", { status: "PAID" }));

    expect(frames()).toHaveLength(1);
    expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ status: "PAID" }));
  });

  test("a new paymentUrl remounts; the same origins in a new array do not", async () => {
    const paymentUrl = vue.ref(PAYMENT_URL);
    const origins = vue.ref(["http://localhost:4001"]);
    await mount(() => vue.h(sdk.OhnPayCheckout, { paymentUrl: paymentUrl.value, devCheckoutOrigins: origins.value }));
    const iframe = frames()[0]!;

    origins.value = ["http://localhost:4001"];
    await settle();
    expect(frames()[0]).toBe(iframe);

    paymentUrl.value = OTHER_PAYMENT_URL;
    await settle();
    expect(frames()).toHaveLength(1);
    expect(frames()[0]!.src).toContain("txn_01JBX4ZZZZZZZZZZZZZZZZZZZZ");
  });

  test("unmount removes the iframe", async () => {
    await mount(() => vue.h(sdk.OhnPayCheckout, { paymentUrl: PAYMENT_URL }));

    app!.unmount();
    app = null;

    expect(frames()).toHaveLength(0);
  });

  test("a bad paymentUrl emits error instead of throwing", async () => {
    const onError = mock(() => {});

    await mount(() => vue.h(sdk.OhnPayCheckout, { paymentUrl: "https://evil.io/p/x", onError }));

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "invalid_payment_url" }));
  });

  test("without an error listener, the error goes to the console", async () => {
    const consoleError = mock(() => {});
    const original = console.error;
    console.error = consoleError;

    await mount(() => vue.h(sdk.OhnPayCheckout, { paymentUrl: "https://evil.io/p/x" }));

    console.error = original;
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining("invalid_payment_url"));
  });

  test("mode modal renders nothing in place and opens the overlay", async () => {
    await mount(() => vue.h(sdk.OhnPayCheckout, { paymentUrl: PAYMENT_URL, mode: "modal" }));

    expect(host.innerHTML).toBe("<!---->");
    expect(document.querySelectorAll("[data-ohnpay-modal]")).toHaveLength(1);
  });
});

describe("useOhnPayCheckout", () => {
  test("open, status, Esc and unmount", async () => {
    const onClose = mock(() => {});
    let modal!: OhnPayModal;
    const Shop = vue.defineComponent({
      setup() {
        modal = sdk.useOhnPayCheckout({ onClose });
        return () => vue.h("span", modal.isOpen.value ? `open ${modal.lastStatus.value ?? ""}` : "closed");
      },
    });
    await mount(Shop);

    modal.open(PAYMENT_URL);
    await settle();
    const iframe = document.querySelector<HTMLIFrameElement>("[data-ohnpay-modal] iframe")!;
    fakeFrameWindow(iframe);
    postFromFrame(iframe, message("status", { status: "REVIEW" }));
    await vue.nextTick();
    expect(host.textContent).toBe("open REVIEW");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await vue.nextTick();
    expect(host.textContent).toBe("closed");
    expect(onClose).toHaveBeenCalledTimes(1);

    modal.open(PAYMENT_URL);
    await settle();
    app!.unmount();
    app = null;
    await closeAnimation();
    expect(document.querySelector("[data-ohnpay-modal]")).toBeNull();
  });
});
