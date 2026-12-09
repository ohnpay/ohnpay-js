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
 * the merchant's page itself; it asks the SDK with `redirect` (SPEC §5.4).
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

/**
 * Modal: a full-screen overlay with the iframe in the middle and a close button.
 * Esc and the button call `onClose`. Body scroll is locked while open and
 * restored, with focus, on remove. It fades and rises in on open and plays
 * that backwards on remove.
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
  Object.assign(dialog.style, {
    position: "relative",
    boxSizing: "border-box",
    background: "#fff",
    overflow: "hidden",
  });

  const closeButton = createCloseButton(locale);
  closeButton.addEventListener("click", onClose);

  dialog.append(closeButton, iframe);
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
      iframe.style.height = "100%";
      return;
    }

    Object.assign(dialog.style, {
      width: `calc(100% - ${DESKTOP_MARGIN * 2}px)`,
      height: "auto",
      maxWidth: "480px",
      borderRadius: "16px",
    });
    iframe.style.height = `${Math.min(MODAL_HEIGHT, Math.floor(window.innerHeight * MAX_MODAL_HEIGHT_SHARE))}px`;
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
    position: "absolute",
    top: "8px",
    right: "8px",
    zIndex: "1",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "36px",
    height: "36px",
    padding: "0",
    border: "0",
    borderRadius: "18px",
    background: "rgba(15, 23, 42, 0.08)",
    color: "#0f172a",
    cursor: "pointer",
  });

  return button;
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
