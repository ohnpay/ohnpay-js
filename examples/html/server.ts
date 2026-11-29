/**
 * A fake shop and a mock Ohnpay checkout, on two origins like production:
 *
 * - http://localhost:4000 — the shop: its page, its backend (`/api/orders`) and
 *   the local build of `ohnpay.js`.
 * - http://localhost:4001 — the mock checkout: `/e/{txn}` for embedding and `/p/{txn}`
 *   for the full page, speaking the postMessage protocol of SPEC §5.
 *
 * Both share one in-memory store, standing in for Ohnpay's database. The shop
 * confirms an Order by reading that store from its backend, never from the
 * browser's `onStatus`. Open http://127.0.0.1:4000 to see a site that is not in
 * the Allowed origins.
 */
import OhnPay from "ohnpay";
import reactPage from "./react.html";
import vuePage from "./vue.html";

const SHOP_PORT = 4000;
const CHECKOUT_PORT = 4001;
const CHECKOUT_ORIGIN = `http://localhost:${CHECKOUT_PORT}`;

/** The mock store's Allowed origins (SPEC §6.4). */
const ALLOWED_ORIGINS = [`http://localhost:${SHOP_PORT}`];

interface MockOrder {
  transactionId: string;
  orderId: string;
  totalAmount: string;
  status: string;
}

const orders = new Map<string, MockOrder>();

/**
 * With OHNPAY_API_KEY and OHNPAY_SECRET_KEY set (and OHNPAY_BASE_URL for a
 * local merchant-api), the shop creates and reads real Orders through the
 * Server SDK instead of the mock, and the SDK opens the real pay-web.
 */
const realApi = process.env.OHNPAY_API_KEY
  ? new OhnPay({
      apiKey: process.env.OHNPAY_API_KEY,
      secretKey: process.env.OHNPAY_SECRET_KEY ?? "",
      ...(process.env.OHNPAY_BASE_URL ? { baseUrl: process.env.OHNPAY_BASE_URL } : {}),
    })
  : null;

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A Transaction ID in the real format, so the SDK's checks run for real. */
function newTransactionId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(26));
  const ulid = [...bytes].map((byte) => CROCKFORD[byte % 32]).join("");

  return `txn_${ulid}`;
}

Bun.serve({
  port: SHOP_PORT,
  routes: {
    // Served as a plain file, not a Bun HTML import, so the page loads ohnpay.js as a real merchant would.
    "/": () =>
      new Response(Bun.file(new URL("./shop.html", import.meta.url)), {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }),

    // The same shop in React and Vue, bundled by Bun from the built @ohnpay/react and @ohnpay/vue.
    "/react": reactPage,
    "/vue": vuePage,

    "/ohnpay.js": () => new Response(Bun.file(new URL("../../packages/js/dist/ohnpay.js", import.meta.url))),

    // The shop's backend. In production this calls POST /v1/orders with the Server SDK.
    "/api/orders": {
      POST: async () => {
        if (realApi) {
          const created = await realApi.orders.create({
            orderId: `SDK-E2E-${Date.now()}`,
            amount: "500.00",
            description: "Example Shop: เสื้อยืด 2 ตัว",
          });

          return Response.json({ transactionId: created.transactionId, paymentUrl: created.paymentUrl });
        }

        const order: MockOrder = {
          transactionId: newTransactionId(),
          orderId: `A${orders.size + 1001}`,
          totalAmount: "500.00",
          status: "PENDING",
        };
        orders.set(order.transactionId, order);

        return Response.json({
          transactionId: order.transactionId,
          paymentUrl: `${CHECKOUT_ORIGIN}/p/${order.transactionId}`,
        });
      },
    },

    // In production: GET /v1/orders/{transactionId} from the shop's server.
    "/api/orders/:transactionId": async (request) => {
      if (realApi) {
        return Response.json(await realApi.orders.retrieve(request.params.transactionId));
      }

      const order = orders.get(request.params.transactionId);

      return order ? Response.json(order) : Response.json({ error: "not found" }, { status: 404 });
    },
  },
});

Bun.serve({
  port: CHECKOUT_PORT,
  routes: {
    "/e/:transactionId": (request) => {
      const url = new URL(request.url);
      const parent = url.searchParams.get("parent") ?? "";
      const order = orders.get(request.params.transactionId);

      if (!ALLOWED_ORIGINS.includes(parent)) {
        // Holds no Order data, so it may be framed anywhere and post with "*" (SPEC §12-Q4).
        return html(originNotAllowedPage(request.params.transactionId), "*");
      }

      return html(embedPage(order, request.params.transactionId, parent), parent);
    },

    "/p/:transactionId": (request) => {
      const order = orders.get(request.params.transactionId);

      return new Response(
        `<!doctype html><meta charset="utf-8"><title>Ohnpay (mock)</title>
        <body style="font-family:system-ui;padding:32px">
        <h1>หน้าชำระเงินเต็มจอ (mock)</h1>
        <p>Order ${order?.orderId ?? "?"} · ${order?.totalAmount ?? "?"} บาท · ${order?.status ?? "not found"}</p>
        <p><a href="http://localhost:${SHOP_PORT}/">กลับไปที่ร้าน</a></p></body>`,
        { headers: { "Content-Type": "text/html; charset=utf-8", "X-Frame-Options": "DENY" } },
      );
    },

    // Stands in for the Pay API: the customer's action changes the Order on the server.
    "/mock/:transactionId/status": {
      POST: async (request) => {
        const order = orders.get(request.params.transactionId);
        if (!order) return new Response(null, { status: 404 });

        const { status } = (await request.json()) as { status: string };
        order.status = status;

        return Response.json(order);
      },
    },
  },
});

/** A page that only the given parent may frame. */
function html(body: string, frameAncestor: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `frame-ancestors ${frameAncestor}`,
    },
  });
}

function originNotAllowedPage(transactionId: string): string {
  return `<!doctype html><meta charset="utf-8">
  <body style="font-family:system-ui;margin:0;padding:24px;color:#b91c1c">
  เว็บไซต์นี้ยังไม่ได้รับอนุญาตให้แสดงหน้าชำระเงิน
  <script>
    parent.postMessage({ source: "ohnpay", version: 1, type: "error", transactionId: ${JSON.stringify(transactionId)},
      data: { code: "origin_not_allowed", message: "This site is not in the store's Allowed origins" } }, "*");
  </script></body>`;
}

function embedPage(order: MockOrder | undefined, transactionId: string, parent: string): string {
  return `<!doctype html><html lang="th"><meta charset="utf-8">
<style>
  body { margin: 0; font-family: system-ui, sans-serif; color: #0f172a; background: transparent; }
  /* Leave the top-right corner for the modal close button the SDK places over the frame (SPEC §6.2). */
  main { padding: 24px 56px 24px 24px; }
  h2 { margin: 0 0 4px; font-size: 18px; }
  .muted { color: #64748b; font-size: 14px; }
  .status { display: inline-block; margin: 12px 0; padding: 4px 10px; border-radius: 999px; background: #e2e8f0; font-weight: 600; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  button { padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; cursor: pointer; font: inherit; }
  button.primary { background: #0f766e; color: #fff; border-color: #0f766e; }
  #extra { display: none; margin-top: 16px; padding: 16px; background: #f1f5f9; border-radius: 8px; }
</style>
<main>
  <h2>ชำระเงิน Order ${order?.orderId ?? "?"} (mock checkout)</h2>
  <div class="muted">ยอดที่ต้องโอน ${order?.totalAmount ?? "?"} บาท</div>
  <div class="status" id="status">${order?.status ?? "NOT FOUND"}</div>
  <div class="actions">
    <button class="primary" data-status="PAID">แนบสลิป → PAID</button>
    <button data-status="VERIFYING">VERIFYING</button>
    <button data-status="REVIEW">REVIEW</button>
    <button data-status="PENDING">PENDING</button>
    <button data-status="EXPIRED">EXPIRED</button>
    <button id="grow">ขยายเนื้อหา</button>
    <button id="close">close</button>
    <button id="redirect">redirect /p/</button>
    <button id="evil">redirect evil.io</button>
    <button id="needs">needs_redirect</button>
  </div>
  <div id="extra">เนื้อหาเพิ่มเติม<br>เพื่อทดสอบ resize<br><br><br><br><br><br><br><br>จบ</div>
</main>
<script>
  const TXN = ${JSON.stringify(transactionId)};
  const PARENT = ${JSON.stringify(parent)};
  // Post only to the parent the server checked, never "*" (SPEC §5.4 rule 2).
  function send(type, data) {
    parent.postMessage({ source: "ohnpay", version: 1, type, transactionId: TXN, data }, PARENT);
  }
  async function setStatus(status) {
    const response = await fetch("/mock/" + TXN + "/status", { method: "POST", body: JSON.stringify({ status }) });
    const order = await response.json();
    document.getElementById("status").textContent = order.status;
    send("status", { status: order.status });
  }
  document.querySelectorAll("[data-status]").forEach((button) => {
    button.onclick = () => setStatus(button.dataset.status);
  });
  document.getElementById("grow").onclick = () => {
    const extra = document.getElementById("extra");
    extra.style.display = extra.style.display === "block" ? "none" : "block";
  };
  document.getElementById("close").onclick = () => send("close");
  // Esc inside the frame never reaches the merchant's page, so the frame forwards it (SPEC §6.2).
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") send("close");
  });
  document.getElementById("redirect").onclick = () => send("redirect", { url: location.origin + "/p/" + TXN });
  document.getElementById("evil").onclick = () => send("redirect", { url: "https://evil.io/steal" });
  document.getElementById("needs").onclick = () => send("needs_redirect");
  // Measure the content (body), not the document: the document is at least as tall as the iframe, so it would never shrink.
  new ResizeObserver(() => send("resize", { height: document.body.offsetHeight })).observe(document.body);
  send("ready");
  send("status", { status: document.getElementById("status").textContent });
</script></html>`;
}

console.log(`Shop:     http://localhost:${SHOP_PORT}  (not allowed: http://127.0.0.1:${SHOP_PORT})`);
console.log(`Checkout: ${realApi ? "real pay-web (OHNPAY_API_KEY is set)" : CHECKOUT_ORIGIN}`);
