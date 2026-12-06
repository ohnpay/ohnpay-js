import { afterEach, beforeAll, describe, expect, mock, test } from "bun:test";
import { act, StrictMode, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { OhnPay } from "../../js/src/ohnpay.ts";
import { CHECKOUT, closeAnimation, fakeFrameWindow, message, PAYMENT_URL, postFromFrame, useDom } from "../../js/test/dom.ts";
import { OhnPayCheckout, useOhnPayCheckout, type OhnPayModal } from "../src/index.ts";

useDom();

const OTHER_PAYMENT_URL = `${CHECKOUT}/p/txn_01JBX4ZZZZZZZZZZZZZZZZZZZZ`;

let root: Root | null = null;
let host: HTMLElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // The core is "already loaded", so loadOhnPay() resolves without a script tag.
  (window as unknown as { OhnPay: typeof OhnPay }).OhnPay = OhnPay;
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

/** Render and let loadOhnPay() settle. */
async function render(node: ReactNode): Promise<void> {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<StrictMode>{node}</StrictMode>));
}

async function rerender(node: ReactNode): Promise<void> {
  await act(async () => root!.render(<StrictMode>{node}</StrictMode>));
}

function frames(): HTMLIFrameElement[] {
  return [...document.querySelectorAll("iframe")];
}

describe("<OhnPayCheckout>", () => {
  test("StrictMode's double mount leaves one iframe, inside the component's div", async () => {
    await render(<OhnPayCheckout paymentUrl={PAYMENT_URL} className="pay" />);

    expect(frames()).toHaveLength(1);
    expect(frames()[0]!.parentElement!.className).toBe("pay");
  });

  test("new callbacks do not remount, and the latest one is called", async () => {
    const first = mock(() => {});
    const second = mock(() => {});
    await render(<OhnPayCheckout paymentUrl={PAYMENT_URL} onStatus={first} />);
    const iframe = frames()[0]!;

    await rerender(<OhnPayCheckout paymentUrl={PAYMENT_URL} onStatus={second} />);
    fakeFrameWindow(iframe);
    postFromFrame(iframe, message("status", { status: "PAID" }));

    expect(frames()[0]).toBe(iframe);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(expect.objectContaining({ status: "PAID" }));
  });

  test("a new devCheckoutOrigins array with the same origins does not remount", async () => {
    await render(<OhnPayCheckout paymentUrl={PAYMENT_URL} devCheckoutOrigins={["http://localhost:4001"]} />);
    const iframe = frames()[0]!;

    await rerender(<OhnPayCheckout paymentUrl={PAYMENT_URL} devCheckoutOrigins={["http://localhost:4001"]} />);

    expect(frames()[0]).toBe(iframe);
  });

  test("a new paymentUrl remounts", async () => {
    await render(<OhnPayCheckout paymentUrl={PAYMENT_URL} />);

    await rerender(<OhnPayCheckout paymentUrl={OTHER_PAYMENT_URL} />);

    expect(frames()).toHaveLength(1);
    expect(frames()[0]!.src).toContain("txn_01JBX4ZZZZZZZZZZZZZZZZZZZZ");
  });

  test("unmount removes the iframe", async () => {
    await render(<OhnPayCheckout paymentUrl={PAYMENT_URL} />);

    await act(async () => root!.unmount());
    root = null;

    expect(frames()).toHaveLength(0);
  });

  test("a bad paymentUrl goes to onError instead of throwing", async () => {
    const onError = mock(() => {});

    await render(<OhnPayCheckout paymentUrl="https://evil.io/p/x" onError={onError} />);

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "invalid_payment_url" }));
    expect(frames()).toHaveLength(0);
  });

  test("mode modal renders nothing in place and opens the overlay", async () => {
    await render(<OhnPayCheckout paymentUrl={PAYMENT_URL} mode="modal" />);

    expect(host.innerHTML).toBe("");
    expect(document.querySelectorAll("[data-ohnpay-modal]")).toHaveLength(1);
  });
});

describe("useOhnPayCheckout", () => {
  let modal: OhnPayModal;

  function Shop(props: { onClose?: () => void }) {
    modal = useOhnPayCheckout(props);
    return <span>{modal.isOpen ? `open ${modal.lastStatus ?? ""}` : "closed"}</span>;
  }

  test("open shows the modal; status and Esc update the state", async () => {
    const onClose = mock(() => {});
    await render(<Shop onClose={onClose} />);

    await act(async () => modal.open(PAYMENT_URL));
    const iframe = document.querySelector<HTMLIFrameElement>("[data-ohnpay-modal] iframe")!;
    fakeFrameWindow(iframe);
    await act(async () => postFromFrame(iframe, message("status", { status: "REVIEW" })));

    expect(host.textContent).toBe("open REVIEW");

    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));

    expect(host.textContent).toBe("closed");
    expect(onClose).toHaveBeenCalledTimes(1);
    await closeAnimation();
    expect(document.querySelector("[data-ohnpay-modal]")).toBeNull();
  });

  test("close() removes the modal without onClose; unmount closes it too", async () => {
    const onClose = mock(() => {});
    await render(<Shop onClose={onClose} />);

    await act(async () => modal.open(PAYMENT_URL));
    await act(async () => modal.close());

    await closeAnimation();

    expect(document.querySelector("[data-ohnpay-modal]")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => modal.open(PAYMENT_URL));
    await act(async () => root!.unmount());
    root = null;

    await closeAnimation();

    expect(document.querySelector("[data-ohnpay-modal]")).toBeNull();
  });
});
