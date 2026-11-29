import { defineComponent, getCurrentInstance, h, onBeforeUnmount, onMounted, ref, watch, type PropType } from "vue";
import { mountCheckout, type Locale, type MountedCheckout, type OhnPayError, type StatusEvent } from "@ohnpay/js";

/** `OhnPay()` and loader options without keys set to `undefined`. */
export function settingsOf(locale: Locale | undefined, devCheckoutOrigins: string[] | undefined) {
  return {
    ...(locale === undefined ? {} : { locale }),
    ...(devCheckoutOrigins === undefined ? {} : { devCheckoutOrigins }),
  };
}

/**
 * `<OhnPayCheckout>`: the Ohnpay checkout of one Order. It mounts in
 * `onMounted` (browser only; in Nuxt wrap it in `<ClientOnly>`), remounts when
 * `paymentUrl`, `mode` or a setting changes, and destroys before unmount.
 *
 * `@status` is for display. Confirm the Order on your server.
 */
export const OhnPayCheckout = defineComponent({
  name: "OhnPayCheckout",
  props: {
    /** `paymentUrl` from your server's `POST /v1/orders`. */
    paymentUrl: {
      type: String,
      required: true,
    },
    /** Default `'inline'`. `'modal'` opens on mount and renders nothing in place. */
    mode: {
      type: String as PropType<"inline" | "modal">,
      default: "inline",
    },
    locale: {
      type: String as PropType<Locale>,
      default: undefined,
    },
    /** Development only: extra checkout origins. */
    devCheckoutOrigins: {
      type: Array as PropType<string[]>,
      default: undefined,
    },
    /** Development only: load the core from another URL. */
    scriptUrl: {
      type: String,
      default: undefined,
    },
  },
  emits: {
    ready: () => true,
    status: (_event: StatusEvent) => true,
    close: () => true,
    error: (_error: OhnPayError) => true,
  },
  setup(props, { emit }) {
    const container = ref<HTMLElement | null>(null);
    // Declared emits never reach attrs; the parent's listeners are on the current vnode.
    const instance = getCurrentInstance();
    let mounted: MountedCheckout | null = null;

    function mount(): void {
      mounted?.destroy();
      mounted = mountCheckout({
        ohnpay: settingsOf(props.locale, props.devCheckoutOrigins),
        loader: props.scriptUrl === undefined ? {} : { scriptUrl: props.scriptUrl },
        checkout: {
          paymentUrl: props.paymentUrl,
          mode: props.mode,
          ...(props.mode === "inline" && container.value ? { container: container.value } : {}),
          onReady: () => emit("ready"),
          onStatus: (event) => emit("status", event),
          onClose: () => emit("close"),
          onError: (error) => reportError(instance?.vnode.props?.onError !== undefined, error, (value) => emit("error", value)),
        },
      });
    }

    onMounted(mount);

    // One string key, compared by value: a getter returning an array is new on every run and would always remount.
    watch(
      () =>
        JSON.stringify([props.paymentUrl, props.mode, props.locale, props.devCheckoutOrigins, props.scriptUrl]),
      mount,
      { flush: "post" },
    );

    onBeforeUnmount(() => {
      mounted?.destroy();
      mounted = null;
    });

    return () => (props.mode === "modal" ? null : h("div", { ref: container }));
  },
});

/** Emit to a listener, or say it in the console rather than fail silently. */
export function reportError(hasListener: boolean, error: OhnPayError, emitError: (error: OhnPayError) => void): void {
  if (hasListener) {
    emitError(error);
    return;
  }

  console.error(`[ohnpay] ${error.code}: ${error.message}`);
}
