import { MedusaError } from "@medusajs/framework/utils";
import type { CreateOrderParams, Mode } from "ohnpay";

/** Options of the provider in `medusa-config.ts`. Read every key from env. */
export interface OhnPayProviderOptions {
  /** `live_…` for Live, `test_…` for Sandbox. */
  apiKey: string;
  /** Secret key issued with the API key. */
  secretKey: string;
  /** Secret of the Webhook endpoint that points at this Medusa server. Not the secret key. */
  webhookSecret: string;
  /** https page of your storefront the customer returns to after paying. */
  redirectUrl?: string;
  /** Pay options offered to the customer, such as `["SLIP", "PROMPTPAY_QR"]`. */
  paymentMethods?: CreateOrderParams["paymentMethods"];
  /** Seconds the customer has to pay: 60 to 86400. Ohnpay's default is 900. */
  expiresIn?: number;
  /** Shown to the customer on the payment page, at most 255 characters. */
  description?: string;
  /** Overrides the Merchant API's base URL, for tests. Include `/v1`. */
  baseUrl?: string;
}

const REQUIRED_OPTIONS = ["apiKey", "secretKey", "webhookSecret"] as const;

/** Stop Medusa from starting without a key, rather than failing at the first checkout. */
export function assertOptions(options: Record<string, unknown>): void {
  for (const name of REQUIRED_OPTIONS) {
    const value = options[name];
    if (typeof value === "string" && value !== "") continue;

    throw new MedusaError(
      MedusaError.Types.INVALID_ARGUMENT,
      `Ohnpay: the option ${name} is required in medusa-config.ts`,
    );
  }
}

/** Mode of an API key, or `undefined` for a key without a known prefix. */
export function modeOfKey(apiKey: string): Mode | undefined {
  if (apiKey.startsWith("live_")) return "live";
  if (apiKey.startsWith("test_")) return "test";

  return undefined;
}
