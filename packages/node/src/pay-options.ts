import type { HttpClient } from "./http.ts";
import type { StorePayOptions } from "./types.ts";

/**
 * What the store can take in a new Order: `ohnpay.payOptions`. Build
 * `paymentMethods` from it instead of a hard-coded list, because it changes
 * whenever the store edits its accounts or providers in the dashboard.
 */
export class PayOptions {
  readonly #http: HttpClient;

  constructor(http: HttpClient) {
    this.#http = http;
  }

  /**
   * Whether the store takes Orders now, its `totalAmount` limits, and each Pay
   * option `orders.create` accepts in `paymentMethods`. A Live key reads Live,
   * a Sandbox key reads Sandbox. Caching it for a few minutes is fine.
   */
  async list(): Promise<StorePayOptions> {
    return this.#http.request({
      method: "GET",
      path: "/pay-options",
      retryable: true,
    });
  }
}
