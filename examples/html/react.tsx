// The same fake shop in React: inline with <OhnPayCheckout>, modal with useOhnPayCheckout().
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { OhnPayCheckout, useOhnPayCheckout } from "@ohnpay/react";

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

function Shop() {
  const [paymentUrl, setPaymentUrl] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState("");
  const [log, setLog] = useState<string[]>([]);

  function write(line: string) {
    setLog((lines) => [...lines, line]);
  }

  // Never trust onStatus: ask our own backend, which asks Ohnpay.
  async function confirmFromServer(transactionId: string) {
    const order = (await fetch(`/api/orders/${transactionId}`).then((response) => response.json())) as {
      orderId: string;
      status: string;
    };
    setConfirmed(`Backend ยืนยัน: ${order.orderId} = ${order.status}`);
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

  return (
    <main>
      <h1>Example Shop (React)</h1>
      <p>เสื้อยืด 2 ตัว · 500.00 บาท</p>
      <div className="actions">
        <button id="inline" onClick={async () => setPaymentUrl(await createOrder())}>
          จ่ายในหน้านี้ (inline)
        </button>
        <button id="modal" onClick={async () => modal.open(await createOrder())}>
          จ่ายใน modal
        </button>
        <button id="remove" className="secondary" onClick={() => setPaymentUrl(null)}>
          เอา inline ออก
        </button>
      </div>
      <p id="modal-state">modal: {modal.isOpen ? `open ${modal.lastStatus ?? ""}` : "closed"}</p>

      {paymentUrl && (
        <OhnPayCheckout
          {...DEV}
          className="pay"
          paymentUrl={paymentUrl}
          onReady={() => write("inline onReady")}
          onStatus={({ transactionId, status }) => {
            write(`inline onStatus ${status}`);
            confirmFromServer(transactionId);
          }}
          onError={(error) => write(`inline onError ${error.code}`)}
        />
      )}

      <div className="confirmed">{confirmed}</div>
      <pre id="log">{log.join("\n")}</pre>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Shop />
  </StrictMode>,
);
