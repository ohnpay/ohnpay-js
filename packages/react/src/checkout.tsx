import { useEffect, useRef, type CSSProperties } from "react";
import { mountCheckout, type Locale } from "@ohnpay/js";
import { useLatestCallbacks, type CheckoutCallbacks } from "./callbacks.ts";

/** Options shared by the component and the hook. */
export interface OhnPaySettings {
  /** Default `'th'`. */
  locale?: Locale;
  /** Development only: extra checkout origins, e.g. `http://localhost:4001`. */
  devCheckoutOrigins?: string[];
  /** Development only: load the core from another URL. */
  scriptUrl?: string;
}

/** Props of `<OhnPayCheckout>`. */
export interface OhnPayCheckoutProps extends OhnPaySettings, CheckoutCallbacks {
  /** `paymentUrl` from your server's `POST /v1/orders`. */
  paymentUrl: string;
  /** Default `'inline'`. `'modal'` opens on mount and renders nothing in place. */
  mode?: "inline" | "modal";
  /** Set on the container `div` of `inline`. */
  className?: string;
  style?: CSSProperties;
}

/**
 * The Ohnpay checkout of one Order. It mounts in the browser only, survives
 * StrictMode's double mount with a single iframe, remounts when `paymentUrl`,
 * `mode` or a setting changes, and never for new callbacks.
 *
 * `onStatus` is for display. Confirm the Order on your server.
 */
export function OhnPayCheckout(props: OhnPayCheckoutProps) {
  const { paymentUrl, mode = "inline", locale, devCheckoutOrigins, scriptUrl, className, style } = props;
  const container = useRef<HTMLDivElement>(null);
  const callbacks = useLatestCallbacks(props);
  const originsKey = devCheckoutOrigins?.join(" ") ?? "";

  useEffect(() => {
    const mounted = mountCheckout({
      ohnpay: settingsOf(locale, devCheckoutOrigins),
      loader: scriptUrl === undefined ? {} : { scriptUrl },
      checkout: {
        paymentUrl,
        mode,
        ...(mode === "inline" && container.current ? { container: container.current } : {}),
        ...callbacks,
      },
    });

    return mounted.destroy;
    // devCheckoutOrigins is compared by value through originsKey, so a new array with the same origins does not remount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentUrl, mode, locale, originsKey, scriptUrl, callbacks]);

  if (mode === "modal") return null;

  return (
    <div
      ref={container}
      className={className}
      style={style}
    />
  );
}

/** `OhnPay()` options without keys set to `undefined`, which `exactOptionalPropertyTypes` would refuse. */
export function settingsOf(locale: Locale | undefined, devCheckoutOrigins: string[] | undefined) {
  return {
    ...(locale === undefined ? {} : { locale }),
    ...(devCheckoutOrigins === undefined ? {} : { devCheckoutOrigins }),
  };
}
