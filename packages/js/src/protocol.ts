import { MAX_FRAME_HEIGHT, MIN_FRAME_HEIGHT, PROTOCOL_VERSION } from "./constants.ts";
import type { OhnPayError, OrderStatus } from "./types.ts";

/** A message from the checkout frame that passed every check of SPEC §5.4, with its data typed. */
export type FrameMessage =
  | { type: "ready" }
  | { type: "resize"; height: number }
  | { type: "status"; status: OrderStatus }
  | { type: "close" }
  | { type: "error"; error: OhnPayError }
  | { type: "needs_redirect" }
  | { type: "redirect"; url: string };

/** Who a message must come from to be trusted. */
export interface ExpectedSender {
  checkoutOrigin: string;
  frameWindow: Window | null;
  transactionId: string;
}

/**
 * Read a `message` event from the checkout frame. Returns `null` for anything
 * not from our frame for our Order, or with an unknown version or type, which
 * is dropped silently so a newer frame never breaks an older SDK.
 */
export function readFrameMessage(event: MessageEvent, expected: ExpectedSender): FrameMessage | null {
  // Origin and source together: another frame of the same origin cannot speak for this one.
  if (event.origin !== expected.checkoutOrigin) return null;
  if (expected.frameWindow === null || event.source !== expected.frameWindow) return null;

  const message = event.data as Record<string, unknown> | null;
  if (typeof message !== "object" || message === null) return null;
  if (message.source !== "ohnpay") return null;
  if (message.version !== PROTOCOL_VERSION) return null;
  if (message.transactionId !== expected.transactionId) return null;

  const data = (message.data ?? {}) as Record<string, unknown>;

  switch (message.type) {
    case "ready":
    case "close":
    case "needs_redirect":
      return { type: message.type };

    case "resize":
      return readResize(data);

    case "status":
      return typeof data.status === "string" ? { type: "status", status: data.status } : null;

    case "error":
      return readError(data);

    case "redirect":
      return typeof data.url === "string" ? { type: "redirect", url: data.url } : null;

    default:
      return null;
  }
}

/** Round and clamp the height to 200–4000 px. */
export function clampHeight(height: number): number {
  return Math.min(MAX_FRAME_HEIGHT, Math.max(MIN_FRAME_HEIGHT, Math.round(height)));
}

function readResize(data: Record<string, unknown>): FrameMessage | null {
  const height = data.height;
  if (typeof height !== "number" || !Number.isFinite(height)) return null;

  return {
    type: "resize",
    height: clampHeight(height),
  };
}

function readError(data: Record<string, unknown>): FrameMessage | null {
  if (typeof data.code !== "string") return null;

  return {
    type: "error",
    error: {
      code: data.code,
      message: typeof data.message === "string" ? data.message : data.code,
    },
  };
}
