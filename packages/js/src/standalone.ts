/**
 * Entry of `ohnpay.js`, the IIFE served at `js.ohnpay.com/v1/ohnpay.js`.
 * Loading it twice keeps the first copy, so two scripts on one page agree.
 */
import { OhnPay } from "./ohnpay.ts";

const global = window as Window & { OhnPay?: typeof OhnPay };

global.OhnPay ??= OhnPay;
