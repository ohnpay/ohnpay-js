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
 *
 * The shop also receives webhooks at `POST /webhooks/ohnpay`, the one place it
 * ships an Order. In mock mode the mock checkout signs and sends them itself;
 * with a real API key, point the store's webhook URL at this route through an
 * https tunnel and set OHNPAY_WEBHOOK_SECRET.
 */
import OhnPay, { OhnPaySignatureError, verifyWebhook } from "ohnpay";
import type { Mode, WebhookEvent } from "ohnpay";
import { coreDefine } from "../../cdn/environments";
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

/**
 * The core this shop serves at /ohnpay.js. Against Ohnpay's Staging the shop
 * needs the core built as staging-js.ohnpay.com builds it, the only one that
 * trusts the Staging checkout hosts (cdn/environments.ts); everywhere else it
 * serves the package build, as js.ohnpay.com would.
 */
const coreScript = process.env.OHNPAY_BASE_URL?.includes("staging")
  ? await buildStagingCore()
  : Bun.file(new URL("../../packages/js/dist/ohnpay.js", import.meta.url));

async function buildStagingCore(): Promise<string> {
  const result = await Bun.build({
    entrypoints: [new URL("../../packages/js/src/standalone.ts", import.meta.url).pathname],
    target: "browser",
    format: "iife",
    define: coreDefine("staging"),
  });
  if (!result.success) {
    throw new AggregateError(result.logs, "staging core build failed");
  }

  return result.outputs[0]!.text();
}

/** Only for the mock checkout, which signs its webhooks with it. A real secret comes from the Merchant portal. */
const MOCK_WEBHOOK_SECRET = "whsec_mock_example_only";

/** Each mode has its own webhook secret; the mock is always Sandbox. */
const WEBHOOK_SECRET = realApi ? (process.env.OHNPAY_WEBHOOK_SECRET ?? "") : MOCK_WEBHOOK_SECRET;
const WEBHOOK_MODE: Mode = process.env.OHNPAY_API_KEY?.startsWith("live_") ? "live" : "test";

/** Events already handled. Ohnpay retries and resends with the same `eventId`. */
const handledEvents = new Set<string>();

/** Orders the shop has shipped, by Transaction ID. A real shop keeps this in its database. */
const shipped = new Map<string, string>();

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

    "/ohnpay.js": () => new Response(coreScript, { headers: { "Content-Type": "text/javascript; charset=utf-8" } }),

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
      const transactionId = request.params.transactionId;
      const order = realApi ? await realApi.orders.retrieve(transactionId) : orders.get(transactionId);

      if (!order) {
        return Response.json({ error: "not found" }, { status: 404 });
      }

      // `shippedAt` is the shop's own record, set only by the webhook below.
      return Response.json({ ...order, shippedAt: shipped.get(transactionId) ?? null });
    },

    "/webhooks/ohnpay": {
      POST: (request) => receiveWebhook(request),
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
        void sendMockWebhook(order);

        return Response.json(order);
      },
    },
  },
});

/**
 * The shop's webhook endpoint. Verify the signature on the raw body before
 * parsing anything, skip an Event already handled, then ship only after
 * reading the Order back from Ohnpay. Answer 2xx quickly: anything else is
 * retried.
 */
async function receiveWebhook(request: Request): Promise<Response> {
  // The raw text, not request.json(): the signature covers the exact bytes.
  const rawBody = await request.text();

  let event: WebhookEvent;
  try {
    event = await verifyWebhook(rawBody, request.headers.get("x-ohnpay-signature"), WEBHOOK_SECRET, {
      expectedMode: WEBHOOK_MODE,
    });
  } catch (error) {
    if (error instanceof OhnPaySignatureError) {
      console.warn(`[webhook] rejected: ${error.message}`);
      return new Response("invalid signature", { status: 400 });
    }
    throw error;
  }

  if (handledEvents.has(event.eventId)) {
    console.log(`[webhook] ${event.eventId} already handled`);
    return new Response("ok");
  }
  handledEvents.add(event.eventId);

  const transactionId = event.data.order.transactionId;
  console.log(`[webhook] ${event.type} ${transactionId} (${event.mode})`);

  // Guard on the Order as well as the Event, so nothing ships twice even if the Event log is lost.
  if (event.type === "order.paid" && !shipped.has(transactionId) && (await isPaid(transactionId))) {
    shipped.set(transactionId, new Date().toISOString());
    console.log(`[webhook] shipped ${event.data.order.orderId}`);
  }

  return new Response("ok");
}

/** Read the Order back before shipping, as the Server SDK's docs ask. */
async function isPaid(transactionId: string): Promise<boolean> {
  const order = realApi ? await realApi.orders.retrieve(transactionId) : orders.get(transactionId);

  return order?.status === "PAID";
}

/** Statuses that send a webhook, and the Event type each one sends. */
const MOCK_EVENT_TYPES: Record<string, string> = {
  PAID: "order.paid",
  REVIEW: "order.review",
  EXPIRED: "order.expired",
  CANCELLED: "order.cancelled",
};

/**
 * Stands in for Ohnpay's worker: send a signed Event to the shop, signed the
 * Spec v2 way (`X-Ohnpay-Signature: t=…,v1=HMAC-SHA256("{t}.{rawBody}")`).
 */
async function sendMockWebhook(order: MockOrder): Promise<void> {
  const type = MOCK_EVENT_TYPES[order.status];
  if (!type) {
    return;
  }

  const body = JSON.stringify({
    eventId: `evt_${newTransactionId().slice(4)}`,
    type,
    mode: "test",
    createdAt: new Date().toISOString(),
    data: { order },
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = await hmacHex(MOCK_WEBHOOK_SECRET, `${timestamp}.${body}`);

  await fetch(`http://localhost:${SHOP_PORT}/webhooks/ohnpay`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Ohnpay-Signature": `t=${timestamp},v1=${signature}`,
    },
    body,
  });
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));

  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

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
console.log(`Webhooks: POST http://localhost:${SHOP_PORT}/webhooks/ohnpay (${WEBHOOK_MODE})`);
if (realApi && !WEBHOOK_SECRET) {
  console.warn("Webhooks: set OHNPAY_WEBHOOK_SECRET, or every webhook is rejected");
}
