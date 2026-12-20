/**
 * `@ohnpay/medusa`: Ohnpay as a Payment Module Provider of Medusa v2.
 *
 * Ohnpay verifies payments that go straight to the merchant's own account; it
 * never holds money. Register this package under the Payment Module's
 * `providers` in `medusa-config.ts`.
 */
import { ModuleProvider, Modules } from "@medusajs/framework/utils";
import { OhnPayProviderService } from "./service.ts";

export { OhnPayProviderService } from "./service.ts";
export type { OhnPayProviderOptions } from "./options.ts";
export type { OhnPaySessionData } from "./session-data.ts";

const provider: ReturnType<typeof ModuleProvider> = ModuleProvider(Modules.PAYMENT, {
  services: [OhnPayProviderService],
});

export default provider;
