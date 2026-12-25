# ohnpay-sdk

SDKs for Ohnpay, the payment verification service for Thai merchants. Money goes straight to the merchant's own account; Ohnpay only verifies the payment and reports the result, so never call it a payment gateway.
The design spec is internal and stays out of this repo. The Merchant API contract is `docs/04-api.md` in the ohnpay repo (Spec v2). The SDKs wrap that API and never need a new endpoint.

## Packages

- `packages/node` — `ohnpay`, the Server SDK: signs Merchant API requests, `orders.*`, `webhooks.verify`. Runs on Node 18+, Bun, Deno and Cloudflare Workers.
- `packages/js` — `@ohnpay/js`. Two builds from one source: `dist/ohnpay.js` (IIFE, the core: inline, modal, redirect) served at `js.ohnpay.com/v1/`, and the npm package, which is only the loader `loadOhnPay()` plus types, like Stripe.js. Keep core code out of `src/index.ts`. `ohnpay.js` must stay under 5 KB min+gzip (`scripts/check-size.ts`).
- `packages/react`, `packages/vue` — thin wrappers over `@ohnpay/js` (`<OhnPayCheckout>` and `useOhnPayCheckout()`), built on its `mountCheckout()`. Builds keep `react`/`vue` and `@ohnpay/js` external; each stays under 1 KB min+gzip. The React build starts with `"use client"`.
- `packages/medusa` — `@ohnpay/medusa`, a Payment Module Provider for Medusa v2 on top of `ohnpay`; runs on the merchant's Medusa server (Node only). Test it in a real Medusa app of the current version before a release that changes it.
- `cdn/` — the Worker that serves `js.ohnpay.com` (production) and `js-uat.ohnpay.com` (staging) from static assets. `scripts/build-cdn.ts <staging|production>` writes `cdn/public`. The SDK source names only the Live and Sandbox checkout hosts; `cdn/environments.ts` adds hosts per deploy (Staging's own checkout hosts for staging, none for production), injected as `OHNPAY_EXTRA_CHECKOUT_ORIGINS`. The script reads the hosts back out of the built file and fails unless they match exactly.
- `examples/html` — a fake shop (`localhost:4000`, plus `/react` and `/vue`) and a mock checkout frame (`localhost:4001`) speaking the checkout postMessage protocol (`packages/js/src/protocol.ts`): `bun run --cwd examples/html dev`. `127.0.0.1:4000` is a site outside the Allowed origins.

## Rules

- Bun is the tool for this repo: `bun install`, `bun test`, `bun run`, `bunx`. Never npm/pnpm/yarn.
- Published code must not depend on Bun. Use only Web APIs available on every target: `fetch`, `crypto.subtle`, `TextEncoder`, `AbortSignal`. No `Bun.*`, no `node:*`, no `Buffer`.
- No runtime dependencies in `ohnpay` or `@ohnpay/js`. `react` and `vue` are peer dependencies of their wrappers.
- Money is a 2-decimal string (`"1500.00"`) in and out. Never a number, never rounded by the SDK.
- Workspace packages resolve to their source through `paths` in `tsconfig.base.json`, so tests need no build. `examples/` has its own tsconfig without them and uses the built packages.
- Browser tests use happy-dom registered per test file (`packages/js/test/dom.ts`), never in a preload: the Server SDK's tests share the process and must see no `window`. Vue reads `document` when it loads, so Vue tests import it after the DOM exists.
- The Server SDK refuses to run in a browser: the secret key must never reach a client.
- The browser SDK holds no key, never sets an amount, and is never the source of truth for payment status. Every doc and example says the merchant confirms an Order from its server (`orders.retrieve` or a verified webhook).
- No Ohnpay key, Sandbox or Live, in anything published. `scripts/keys.ts` checks the exact files in `build-cdn.ts` and `publish-npm.ts` and fails the release; never bypass or loosen it.
- Response types must accept unknown fields, enum values, error codes and event types: Spec v2 adds them without a new version.
- Use Ohnpay's names: `ohnpay.com`, `X-Ohnpay-Signature`. Vocabulary follows `GLOSSARY.md` of the ohnpay repo (Order, Transaction ID, Order ID, Live, Sandbox).

## Code style

Same as the ohnpay repo: 2-space indent, one statement per line, a blank line between steps, small named functions instead of dense expressions. Every exported function, class and interface gets a short comment saying what it is and why. Inside a function, comment only the reason, a spec rule or a security concern.

## Commands

- `bun run typecheck`, `bun test`, `bun run build`
- `bun scripts/version.ts check|set <version>`: one version for every package and VERSION constant
- `bun scripts/build-cdn.ts <staging|production>`, `bun scripts/publish-npm.ts --dry-run`
- Releases: `docs/11-sdk-release.md` in the ohnpay repo (internal; this repo may be public, so release and infra setup stays out of it). CI is `.github/workflows/`: `ci.yml` on every push, `deploy-cdn-staging.yml` on `main`, `release.yml` on a `v*` tag.
