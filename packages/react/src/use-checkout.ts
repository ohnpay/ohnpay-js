import { useCallback, useEffect, useRef, useState } from "react";
import { mountCheckout, type MountedCheckout, type OrderStatus } from "@ohnpay/js";
import { useLatestCallbacks, type CheckoutCallbacks } from "./callbacks.ts";
import { settingsOf, type OhnPaySettings } from "./checkout.tsx";

/** Options of `useOhnPayCheckout`. */
export interface UseOhnPayCheckoutOptions extends OhnPaySettings, CheckoutCallbacks {}

/** What `useOhnPayCheckout` returns. */
export interface OhnPayModal {
  /** Open the modal for one Order. Opening again replaces the open one. */
  open(paymentUrl: string): void;
  /** Close the modal without calling `onClose`. */
  close(): void;
  isOpen: boolean;
  /** For display only. Confirm the Order on your server. */
  lastStatus: OrderStatus | null;
}

/**
 * The checkout as a modal opened from an event handler, such as a Pay button
 * after your server returned the `paymentUrl`. Closes itself on unmount.
 */
export function useOhnPayCheckout(options: UseOhnPayCheckoutOptions = {}): OhnPayModal {
  const callbacks = useLatestCallbacks(options);
  const settings = useRef(options);
  settings.current = options;

  const mounted = useRef<MountedCheckout | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [lastStatus, setLastStatus] = useState<OrderStatus | null>(null);

  const close = useCallback(() => {
    mounted.current?.destroy();
    mounted.current = null;
    setIsOpen(false);
  }, []);

  const open = useCallback(
    (paymentUrl: string) => {
      mounted.current?.destroy();
      setLastStatus(null);
      setIsOpen(true);

      const { locale, devCheckoutOrigins, scriptUrl } = settings.current;
      mounted.current = mountCheckout({
        ohnpay: settingsOf(locale, devCheckoutOrigins),
        loader: scriptUrl === undefined ? {} : { scriptUrl },
        checkout: {
          paymentUrl,
          mode: "modal",
          ...callbacks,
          onStatus(event) {
            setLastStatus(event.status);
            callbacks.onStatus(event);
          },
          onClose() {
            mounted.current = null;
            setIsOpen(false);
            callbacks.onClose();
          },
        },
      });
    },
    [callbacks],
  );

  useEffect(() => close, [close]);

  return {
    open,
    close,
    isOpen,
    lastStatus,
  };
}
