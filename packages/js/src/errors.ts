import type { OhnPayError, OhnPayErrorCode } from "./types.ts";

/** Thrown by `checkout()` for a mistake in the call; also the shape `onError` receives. */
export class OhnPayIntegrationError extends Error implements OhnPayError {
  readonly code: OhnPayErrorCode;

  constructor(code: OhnPayErrorCode, message: string) {
    super(message);
    this.name = "OhnPayError";
    this.code = code;
  }
}

/** A plain `{ code, message }` for `onError`. */
export function errorOf(code: OhnPayErrorCode, message: string): OhnPayError {
  return {
    code,
    message,
  };
}
