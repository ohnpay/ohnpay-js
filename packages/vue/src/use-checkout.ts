import { getCurrentInstance, onBeforeUnmount, readonly, ref, type Ref } from "vue";
import {
  mountCheckout,
  type CheckoutOptions,
  type Locale,
  type MountedCheckout,
  type OrderStatus,
} from "@ohnpay/js";
import { settingsOf } from "./checkout.ts";

/** Options of `useOhnPayCheckout`. */
export interface UseOhnPayCheckoutOptions extends Pick<CheckoutOptions, "onReady" | "onStatus" | "onClose" | "onError"> {
  locale?: Locale;
  /** Development only: extra checkout origins. */
  devCheckoutOrigins?: string[];
  /** Development only: load the core from another URL. */
  scriptUrl?: string;
}

/** What `useOhnPayCheckout` returns. */
export interface OhnPayModal {
  /** Open the modal for one Order. Opening again replaces the open one. */
  open(paymentUrl: string): void;
  /** Close the modal without calling `onClose`. */
  close(): void;
  isOpen: Readonly<Ref<boolean>>;
  /** For display only. Confirm the Order on your server. */
  lastStatus: Readonly<Ref<OrderStatus | null>>;
}

/**
 * The checkout as a modal opened from an event handler, such as a Pay button
 * after your server returned the `paymentUrl`. Closes itself when the calling
 * component unmounts.
 */
export function useOhnPayCheckout(options: UseOhnPayCheckoutOptions = {}): OhnPayModal {
  let mounted: MountedCheckout | null = null;
  const isOpen = ref(false);
  const lastStatus = ref<OrderStatus | null>(null);

  function close(): void {
    mounted?.destroy();
    mounted = null;
    isOpen.value = false;
  }

  function open(paymentUrl: string): void {
    mounted?.destroy();
    lastStatus.value = null;
    isOpen.value = true;

    mounted = mountCheckout({
      ohnpay: settingsOf(options.locale, options.devCheckoutOrigins),
      loader: options.scriptUrl === undefined ? {} : { scriptUrl: options.scriptUrl },
      checkout: {
        paymentUrl,
        mode: "modal",
        ...(options.onReady ? { onReady: options.onReady } : {}),
        ...(options.onError ? { onError: options.onError } : {}),
        onStatus(event) {
          lastStatus.value = event.status;
          options.onStatus?.(event);
        },
        onClose() {
          mounted = null;
          isOpen.value = false;
          options.onClose?.();
        },
      },
    });
  }

  if (getCurrentInstance()) {
    onBeforeUnmount(close);
  }

  return {
    open,
    close,
    isOpen: readonly(isOpen),
    lastStatus: readonly(lastStatus),
  };
}
