// The same fake shop in Vue: inline with <OhnPayCheckout>, modal with useOhnPayCheckout().
import { createApp, defineComponent, h, ref } from "vue";
import { OhnPayCheckout, useOhnPayCheckout, type StatusEvent } from "@ohnpay/vue";

// Development only: the mock checkout and a local build of the core.
const DEV = {
  devCheckoutOrigins: ["http://localhost:4001", "http://localhost:3001"],
  scriptUrl: "/ohnpay.js",
};

/** The shop's backend creates the Order; the browser only gets the paymentUrl. */
async function createOrder(): Promise<string> {
  const response = await fetch("/api/orders", { method: "POST" });
  const { paymentUrl } = (await response.json()) as { paymentUrl: string };

  return paymentUrl;
}

const Shop = defineComponent({
  setup() {
    const paymentUrl = ref<string | null>(null);
    const confirmed = ref("");
    const log = ref<string[]>([]);

    function write(line: string) {
      log.value = [...log.value, line];
    }

    // Never trust status events: ask our own backend, which asks Ohnpay.
    async function confirmFromServer(transactionId: string) {
      const order = (await fetch(`/api/orders/${transactionId}`).then((response) => response.json())) as {
        orderId: string;
        status: string;
      };
      confirmed.value = `Backend ยืนยัน: ${order.orderId} = ${order.status}`;
    }

    const modal = useOhnPayCheckout({
      ...DEV,
      onReady: () => write("modal onReady"),
      onStatus: ({ transactionId, status }) => {
        write(`modal onStatus ${status}`);
        confirmFromServer(transactionId);
      },
      onClose: () => write("modal onClose"),
      onError: (error) => write(`modal onError ${error.code}`),
    });

    return () =>
      h("main", [
        h("h1", "Example Shop (Vue)"),
        h("p", "เสื้อยืด 2 ตัว · 500.00 บาท"),
        h("div", { class: "actions" }, [
          h("button", { id: "inline", onClick: async () => (paymentUrl.value = await createOrder()) }, "จ่ายในหน้านี้ (inline)"),
          h("button", { id: "modal", onClick: async () => modal.open(await createOrder()) }, "จ่ายใน modal"),
          h("button", { id: "remove", class: "secondary", onClick: () => (paymentUrl.value = null) }, "เอา inline ออก"),
        ]),
        h("p", { id: "modal-state" }, `modal: ${modal.isOpen.value ? `open ${modal.lastStatus.value ?? ""}` : "closed"}`),
        paymentUrl.value
          ? h(OhnPayCheckout, {
              ...DEV,
              class: "pay",
              paymentUrl: paymentUrl.value,
              onReady: () => write("inline onReady"),
              onStatus: ({ transactionId, status }: StatusEvent) => {
                write(`inline onStatus ${status}`);
                confirmFromServer(transactionId);
              },
              onError: (error: { code: string }) => write(`inline onError ${error.code}`),
            })
          : null,
        h("div", { class: "confirmed" }, confirmed.value),
        h("pre", { id: "log" }, log.value.join("\n")),
      ]);
  },
});

createApp(Shop).mount("#app");
