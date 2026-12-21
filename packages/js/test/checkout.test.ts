import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { OhnPay } from "../src/ohnpay.ts";
import type { CheckoutOptions } from "../src/types.ts";
import { closeAnimation, fakeFrameWindow, HOST_ORIGIN, message, PAYMENT_URL, postFromFrame, TXN, trapNavigation, useDom } from "./dom.ts";

useDom();

let container: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '<div id="pay"></div>';
  container = document.getElementById("pay")!;
});

afterEach(() => {
  document.body.innerHTML = "";
  document.body.style.overflow = "";
});

function inline(overrides: Partial<CheckoutOptions> = {}) {
  const callbacks = {
    onReady: mock(() => {}),
    onStatus: mock((_event: unknown) => {}),
    onClose: mock(() => {}),
    onError: mock((_error: unknown) => {}),
  };
  const handle = OhnPay().checkout({
    paymentUrl: PAYMENT_URL,
    mode: "inline",
    container: "#pay",
    ...callbacks,
    ...overrides,
  });
  const iframe = container.querySelector("iframe")!;
  fakeFrameWindow(iframe);

  return {
    handle,
    iframe,
    ...callbacks,
  };
}

describe("inline", () => {
  test("embeds /e/ with this page as parent and a locked-down sandbox", () => {
    const { iframe } = inline();

    expect(iframe.src).toBe(`https://checkout.ohnpay.com/e/${TXN}?parent=${encodeURIComponent(HOST_ORIGIN)}&locale=th&mode=inline&popup=1`);
    expect(iframe.getAttribute("sandbox")).toBe(
      "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox",
    );
    expect(iframe.getAttribute("sandbox")).not.toContain("top-navigation");
  });

  test("ready, resize and status reach the callbacks", () => {
    const { handle, iframe, onReady, onStatus } = inline();

    postFromFrame(iframe, message("ready"));
    postFromFrame(iframe, message("resize", { height: 640.4 }));
    postFromFrame(iframe, message("status", { status: "VERIFYING" }));

    expect(onReady).toHaveBeenCalledTimes(1);
    expect(handle.state).toBe("ready");
    expect(iframe.style.height).toBe("640px");
    expect(onStatus).toHaveBeenCalledWith({ transactionId: TXN, status: "VERIFYING" });
    expect(handle.lastStatus).toBe("VERIFYING");
  });

  test("clamps resize to 200–4000 px", () => {
    const { iframe } = inline();

    postFromFrame(iframe, message("resize", { height: 10 }));
    expect(iframe.style.height).toBe("200px");

    postFromFrame(iframe, message("resize", { height: 1e9 }));
    expect(iframe.style.height).toBe("4000px");
  });

  const forged: Array<[string, (iframe: HTMLIFrameElement) => void]> = [
    ["another origin", (iframe) => postFromFrame(iframe, message("ready"), { origin: "https://evil.io" })],
    ["another window", (iframe) => postFromFrame(iframe, message("ready"), { source: window })],
    ["another Order", (iframe) => postFromFrame(iframe, { ...message("ready"), transactionId: "txn_other" })],
    ["no ohnpay source", (iframe) => postFromFrame(iframe, { ...message("ready"), source: "other" })],
    ["an unknown version", (iframe) => postFromFrame(iframe, { ...message("ready"), version: 2 })],
    ["an unknown type", (iframe) => postFromFrame(iframe, message("dance"))],
    ["a string", (iframe) => postFromFrame(iframe, "ready")],
  ];

  for (const [name, post] of forged) {
    test(`ignores a message from ${name}`, () => {
      const { handle, iframe, onReady } = inline();

      post(iframe);

      expect(onReady).not.toHaveBeenCalled();
      expect(handle.state).toBe("loading");
    });
  }

  test("no onStatus after a final status", () => {
    const { iframe, onStatus } = inline();

    postFromFrame(iframe, message("status", { status: "PAID" }));
    postFromFrame(iframe, message("status", { status: "PENDING" }));

    expect(onStatus).toHaveBeenCalledTimes(1);
  });

  test("a repeated ready or unchanged status is not reported again", () => {
    const { iframe, onReady, onStatus } = inline();

    postFromFrame(iframe, message("ready"));
    postFromFrame(iframe, message("status", { status: "PENDING" }));
    postFromFrame(iframe, message("ready"));
    postFromFrame(iframe, message("status", { status: "PENDING" }));

    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onStatus).toHaveBeenCalledTimes(1);
  });

  test("REVIEW is not final", () => {
    const { iframe, onStatus } = inline();

    postFromFrame(iframe, message("status", { status: "REVIEW" }));
    postFromFrame(iframe, message("status", { status: "PENDING" }));

    expect(onStatus).toHaveBeenCalledTimes(2);
  });

  test("redirect to the checkout origin moves the page", () => {
    const assign = trapNavigation();
    const { iframe } = inline();

    postFromFrame(iframe, message("redirect", { url: PAYMENT_URL }));

    expect(assign).toHaveBeenCalledWith(PAYMENT_URL);
  });

  test("redirect to another origin is dropped and reported", () => {
    const assign = trapNavigation();
    const { iframe, onError } = inline();

    for (const url of ["https://evil.io/x", "https://checkout.ohnpay.com.evil.io/", "javascript:alert(1)", "/relative"]) {
      postFromFrame(iframe, message("redirect", { url }));
    }

    expect(assign).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(4);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "internal_error" }));
  });

  test("needs_redirect opens the full payment page", () => {
    const assign = trapNavigation();
    const { iframe } = inline();

    postFromFrame(iframe, message("needs_redirect"));

    expect(assign).toHaveBeenCalledWith(PAYMENT_URL);
  });

  test("error from the frame reaches onError", () => {
    const { handle, iframe, onError } = inline();

    postFromFrame(iframe, message("error", { code: "origin_not_allowed", message: "not allowed" }));

    expect(onError).toHaveBeenCalledWith({ code: "origin_not_allowed", message: "not allowed" });
    expect(handle.state).toBe("errored");
  });

  test("destroy removes the iframe and stops listening, twice is fine", () => {
    const { handle, iframe, onReady } = inline();

    handle.destroy();
    handle.destroy();
    postFromFrame(iframe, message("ready"));

    expect(container.querySelector("iframe")).toBeNull();
    expect(handle.state).toBe("destroyed");
    expect(onReady).not.toHaveBeenCalled();
  });

  test("a second checkout in the same container replaces the first", () => {
    const warn = mock(() => {});
    const originalWarn = console.warn;
    console.warn = warn;

    const first = inline();
    const second = inline();

    console.warn = originalWarn;
    expect(first.handle.state).toBe("destroyed");
    expect(container.querySelectorAll("iframe")).toHaveLength(1);
    expect(second.handle.state).toBe("loading");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test("reports frame_load_timeout without removing the iframe", () => {
    const realSetTimeout = globalThis.setTimeout;
    let fire: (() => void) | undefined;
    globalThis.setTimeout = ((callback: () => void) => {
      fire = callback;
      return 0;
    }) as unknown as typeof setTimeout;

    const { handle, onError } = inline();
    globalThis.setTimeout = realSetTimeout;
    fire!();

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "frame_load_timeout" }));
    expect(handle.state).toBe("errored");
    expect(container.querySelector("iframe")).not.toBeNull();
  });
});

describe("modal", () => {
  function modal() {
    const onClose = mock(() => {});
    const handle = OhnPay({ locale: "en" }).checkout({
      paymentUrl: PAYMENT_URL,
      onClose,
    });

    const iframe = document.querySelector("[data-ohnpay-modal] iframe") as HTMLIFrameElement;
    fakeFrameWindow(iframe);

    return {
      handle,
      onClose,
      overlay: () => document.querySelector("[data-ohnpay-modal]"),
      iframe,
    };
  }

  test("is the default mode, locks scroll and has a labelled close button", () => {
    const { overlay } = modal();

    expect(overlay()).not.toBeNull();
    expect(document.body.style.overflow).toBe("hidden");
    expect(overlay()!.querySelector("button")!.getAttribute("aria-label")).toBe("Close");
  });

  test("keeps one size whatever the frame reports, so steps never make it jump", () => {
    const { iframe } = modal();
    const before = iframe.style.height;

    postFromFrame(iframe, message("resize", { height: 300 }));
    postFromFrame(iframe, message("resize", { height: 1400 }));

    expect(iframe.src).toContain("mode=modal");
    expect(iframe.style.height).toBe(before);
  });

  test("Esc closes it, calls onClose and restores scroll", async () => {
    const { handle, onClose, overlay } = modal();

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(handle.state).toBe("closed");
    expect(document.body.style.overflow).toBe("");

    // The overlay stays only for its close animation and lets clicks through meanwhile.
    expect((overlay() as HTMLElement | null)?.style.pointerEvents ?? "none").toBe("none");
    await closeAnimation();
    expect(overlay()).toBeNull();
  });

  test("skips the animations when the visitor asks for reduced motion", () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      ...matchMedia.call(window, query),
      matches: query.includes("reduce"),
      addEventListener() {},
      removeEventListener() {},
    })) as typeof window.matchMedia;

    try {
      const { handle, overlay } = modal();
      handle.destroy();

      expect(overlay()).toBeNull();
    } finally {
      window.matchMedia = matchMedia;
    }
  });

  test("on a large screen the close button floats on the dialog's corner, clear of the checkout", () => {
    const { iframe, overlay } = modal();
    const button = overlay()!.querySelector("button") as HTMLButtonElement;
    const dialog = overlay()!.querySelector("[role=dialog]") as HTMLElement;

    expect(button.parentElement).toBe(dialog);
    expect(button.style.position).toBe("absolute");
    expect(button.style.top).toBe("-14px");
    expect(button.style.right).toBe("-14px");
    // Nothing clips it, so the iframe rounds its own corners.
    expect(dialog.style.overflow).toBe("");
    expect(iframe.style.borderRadius).toBe("16px");
  });

  test("on a phone the close button sits in a bar above the iframe, never over it", () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      ...matchMedia.call(window, query),
      matches: query.includes("max-width"),
      addEventListener() {},
      removeEventListener() {},
    })) as typeof window.matchMedia;

    try {
      const { iframe, overlay } = modal();
      const button = overlay()!.querySelector("button") as HTMLButtonElement;
      const bar = button.parentElement as HTMLElement;

      expect(bar.getAttribute("role")).toBeNull();
      expect(bar.style.display).toBe("flex");
      expect(bar.nextElementSibling).toBe(iframe);
      expect(button.style.position).toBe("static");
    } finally {
      window.matchMedia = matchMedia;
    }
  });

  test("the close button and a close message close it once", () => {
    const { iframe, onClose, overlay } = modal();

    (overlay()!.querySelector("button") as HTMLButtonElement).click();
    postFromFrame(iframe, message("close"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("destroy removes the overlay without calling onClose", async () => {
    const { handle, onClose, overlay } = modal();

    handle.destroy();
    await closeAnimation();

    expect(overlay()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("checkout() mistakes throw", () => {
  test("bad paymentUrl", () => {
    expect(() => OhnPay().checkout({ paymentUrl: "https://evil.io/p/x" })).toThrow(
      expect.objectContaining({ code: "invalid_payment_url" }),
    );
  });

  test("inline without container, unknown container, bad mode, bad locale", () => {
    expect(() => OhnPay().checkout({ paymentUrl: PAYMENT_URL, mode: "inline" })).toThrow(
      expect.objectContaining({ code: "invalid_options" }),
    );
    expect(() => OhnPay().checkout({ paymentUrl: PAYMENT_URL, mode: "inline", container: "#nope" })).toThrow(
      expect.objectContaining({ code: "container_not_found" }),
    );
    expect(() => OhnPay().checkout({ paymentUrl: PAYMENT_URL, mode: "popup" as "modal" })).toThrow(
      expect.objectContaining({ code: "invalid_options" }),
    );
    expect(() => OhnPay({ locale: "jp" as "th" })).toThrow(expect.objectContaining({ code: "invalid_options" }));
  });

  test("redirect mode moves the page and renders nothing", () => {
    const assign = trapNavigation();

    OhnPay().checkout({ paymentUrl: PAYMENT_URL, mode: "redirect" });

    expect(assign).toHaveBeenCalledWith(PAYMENT_URL);
    expect(document.querySelector("iframe")).toBeNull();
  });
});
