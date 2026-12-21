import { INITIAL_FRAME_HEIGHT } from "./constants.ts";
import type { Locale } from "./types.ts";

/**
 * Where the checkout iframe lives on the merchant's page. Styles are set through
 * `element.style` (CSSOM), which a strict `style-src` CSP of the host page still
 * allows; a `<style>` tag or `style=""` attribute would be blocked.
 */
export interface Surface {
  readonly iframe: HTMLIFrameElement;
  setHeight(height: number): void;
  remove(): void;
}

/**
 * The iframe of the checkout. No `allow-top-navigation`: the frame cannot move
 * the merchant's page itself; it asks the SDK with `redirect`.
 * `allow-popups-to-escape-sandbox`: the popup the frame opens for a payment
 * provider's page runs that page without our sandbox, which card forms and
 * 3-D Secure need. The frame only ever opens a page of its own origin.
 */
export function createFrame(src: string, locale: Locale): HTMLIFrameElement {
  const iframe = document.createElement("iframe");
  iframe.src = src;
  iframe.title = locale === "th" ? "ชำระเงินด้วย Ohnpay" : "Pay with Ohnpay";
  iframe.setAttribute(
    "sandbox",
    "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox",
  );
  iframe.setAttribute("allow", "clipboard-write");
  iframe.setAttribute("allowtransparency", "true");

  Object.assign(iframe.style, {
    display: "block",
    width: "100%",
    height: `${INITIAL_FRAME_HEIGHT}px`,
    border: "0",
    background: "transparent",
    colorScheme: "normal",
  });

  return iframe;
}

/** Inline: the iframe fills the width of the merchant's container and grows with its content. */
export function mountInline(container: HTMLElement, iframe: HTMLIFrameElement): Surface {
  container.appendChild(iframe);

  return {
    iframe,
    setHeight(height) {
      iframe.style.height = `${height}px`;
    },
    remove() {
      iframe.remove();
    },
  };
}

/** Width below which the modal fills the screen. */
const MOBILE_QUERY = "(max-width: 640px)";

/** Space kept around the dialog on a large screen. */
const DESKTOP_MARGIN = 32;

/**
 * Size of the modal on a large screen: 720px tall, never more than 90% of the
 * viewport. It stays the same between the steps of the checkout, so the window
 * never jumps; the page inside keeps its header and footer fixed and scrolls
 * its middle.
 */
const MODAL_HEIGHT = 720;

const MAX_MODAL_HEIGHT_SHARE = 0.9;

/** Length of the modal's open and close animation, in milliseconds. */
const MODAL_ANIMATION_MS = 180;

/** Corner radius of the dialog on a large screen; the iframe takes it too. */
const DESKTOP_RADIUS = 16;

/** Height of the bar above the iframe on a phone, which holds the close button. */
const MOBILE_BAR_HEIGHT = 52;

/** Size of the round close button; 36px, with 44px of target on a phone through the bar. */
const CLOSE_BUTTON_SIZE = 36;

/**
 * Modal: a full-screen overlay with the iframe in the middle and a close button.
 * The button never covers the checkout (SPEC §6.2): on a large screen it floats
 * on the dialog's top-right corner, half outside it; on a phone, where the
 * dialog fills the screen, it sits in a bar above the iframe. Esc and the
 * button call `onClose`. Body scroll is locked while open and restored, with
 * focus, on remove. It fades and rises in on open and plays that backwards on
 * remove.
 */
export function mountModal(iframe: HTMLIFrameElement, locale: Locale, onClose: () => void): Surface {
  const previousFocus = document.activeElement as HTMLElement | null;
  const previousOverflow = document.body.style.overflow;
  const mobile = window.matchMedia(MOBILE_QUERY);

  const overlay = document.createElement("div");
  overlay.setAttribute("data-ohnpay-modal", "");
  Object.assign(overlay.style, {
    position: "fixed",
    inset: "0",
    zIndex: "2147483647",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "rgba(15, 23, 42, 0.6)",
  });

  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-label", iframe.title);
  // No `overflow: hidden`: the close button floats past the corner on a large screen.
  Object.assign(dialog.style, {
    position: "relative",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    background: "#fff",
  });

  const bar = document.createElement("div");
  Object.assign(bar.style, {
    flex: "none",
    alignItems: "center",
    justifyContent: "flex-end",
    boxSizing: "border-box",
    height: `${MOBILE_BAR_HEIGHT}px`,
    padding: "0 8px",
    borderBottom: "1px solid rgba(15, 23, 42, 0.08)",
  });

  const closeButton = createCloseButton(locale);
  closeButton.addEventListener("click", onClose);

  dialog.append(bar, iframe);
  overlay.append(dialog);
  document.body.append(overlay);
  document.body.style.overflow = "hidden";

  function layout(): void {
    if (mobile.matches) {
      Object.assign(dialog.style, {
        width: "100%",
        height: "100%",
        maxWidth: "none",
        borderRadius: "0",
      });
      bar.style.display = "flex";
      bar.append(closeButton);
      placeCloseButton(closeButton, "bar");
      Object.assign(iframe.style, {
        height: "auto",
        flex: "1 1 auto",
        minHeight: "0",
        borderRadius: "0",
      });
      return;
    }

    Object.assign(dialog.style, {
      width: `calc(100% - ${DESKTOP_MARGIN * 2}px)`,
      height: "auto",
      maxWidth: "480px",
      borderRadius: `${DESKTOP_RADIUS}px`,
    });
    bar.style.display = "none";
    dialog.append(closeButton);
    placeCloseButton(closeButton, "corner");
    Object.assign(iframe.style, {
      height: `${Math.min(MODAL_HEIGHT, Math.floor(window.innerHeight * MAX_MODAL_HEIGHT_SHARE))}px`,
      flex: "none",
      // The dialog no longer clips its children, so the iframe rounds its own corners.
      borderRadius: `${DESKTOP_RADIUS}px`,
    });
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === "Escape") onClose();
  }

  layout();
  mobile.addEventListener("change", layout);
  window.addEventListener("resize", layout);
  document.addEventListener("keydown", onKeyDown);
  iframe.focus();
  animateModal(overlay, dialog, "in");

  return {
    iframe,
    // A modal keeps one size across the checkout's steps; the page scrolls inside it.
    setHeight() {},
    remove() {
      mobile.removeEventListener("change", layout);
      window.removeEventListener("resize", layout);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();

      // The page is usable again at once; the overlay only lingers to fade out and takes no clicks.
      overlay.style.pointerEvents = "none";
      const animation = animateModal(overlay, dialog, "out");
      if (animation) {
        animation.onfinish = () => overlay.remove();
        animation.oncancel = () => overlay.remove();
      } else {
        overlay.remove();
      }
    },
  };
}

/**
 * Fades the overlay and lifts the dialog in, or plays it backwards. Uses the Web
 * Animations API, which a strict `style-src` CSP allows. Returns nothing, so the
 * caller acts at once, when the browser has no `animate` or the visitor asked
 * for reduced motion.
 */
function animateModal(overlay: HTMLElement, dialog: HTMLElement, direction: "in" | "out"): Animation | undefined {
  if (typeof overlay.animate !== "function" || prefersReducedMotion()) return undefined;

  const options: KeyframeAnimationOptions = {
    duration: MODAL_ANIMATION_MS,
    easing: direction === "in" ? "cubic-bezier(0.16, 1, 0.3, 1)" : "ease-in",
    direction: direction === "in" ? "normal" : "reverse",
    fill: "both",
  };

  dialog.animate(
    [
      {
        opacity: 0,
        transform: "translateY(16px) scale(0.98)",
      },
      {
        opacity: 1,
        transform: "none",
      },
    ],
    options,
  );

  return overlay.animate([{ opacity: 0 }, { opacity: 1 }], options);
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** SVG namespace, needed to create the close icon's elements. */
const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * The round close button. The cross is an SVG drawn in the middle of a flex box:
 * a "×" text glyph sits on the font's baseline and drops below centre in many fonts.
 */
function createCloseButton(locale: Locale): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", locale === "th" ? "ปิด" : "Close");
  button.append(createCrossIcon());

  Object.assign(button.style, {
    zIndex: "1",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: `${CLOSE_BUTTON_SIZE}px`,
    height: `${CLOSE_BUTTON_SIZE}px`,
    padding: "0",
    borderRadius: `${CLOSE_BUTTON_SIZE / 2}px`,
    color: "#0f172a",
    cursor: "pointer",
  });

  return button;
}

/**
 * Where the close button sits: floating on the dialog's corner, centred on it
 * and white with a shadow so it reads over the overlay; or in the phone's bar
 * as a plain grey circle.
 */
function placeCloseButton(button: HTMLButtonElement, place: "corner" | "bar"): void {
  const offset = `${-CLOSE_BUTTON_SIZE / 2 + 4}px`;

  if (place === "corner") {
    Object.assign(button.style, {
      position: "absolute",
      top: offset,
      right: offset,
      border: "1px solid rgba(15, 23, 42, 0.08)",
      background: "#fff",
      boxShadow: "0 4px 12px rgba(15, 23, 42, 0.18)",
    });
    return;
  }

  Object.assign(button.style, {
    position: "static",
    top: "",
    right: "",
    border: "0",
    background: "rgba(15, 23, 42, 0.08)",
    boxShadow: "none",
  });
}

function createCrossIcon(): SVGSVGElement {
  const icon = document.createElementNS(SVG_NS, "svg");
  icon.setAttribute("width", "16");
  icon.setAttribute("height", "16");
  icon.setAttribute("viewBox", "0 0 16 16");
  icon.setAttribute("aria-hidden", "true");

  const cross = document.createElementNS(SVG_NS, "path");
  cross.setAttribute("d", "M3 3l10 10M13 3L3 13");
  cross.setAttribute("stroke", "currentColor");
  cross.setAttribute("stroke-width", "2");
  cross.setAttribute("stroke-linecap", "round");

  icon.append(cross);
  return icon;
}
