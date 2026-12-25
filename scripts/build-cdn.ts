// Build the files served at js.ohnpay.com (production) or js-uat.ohnpay.com
// (staging) into cdn/public, ready for `wrangler deploy --env <environment>`.
//   bun scripts/build-cdn.ts <environment in cdn/environments.ts>
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import { CDN_ENVIRONMENTS, coreDefine, type CdnEnvironment } from "../cdn/environments.ts";
import { VERSION } from "../packages/js/src/constants.ts";
import { assertNoKeys } from "./keys.ts";

/** The core's min+gzip budget, the same as the package build. */
const SIZE_BUDGET_BYTES = 5120;

/** Live and Sandbox: the hosts every build trusts. */
const BASE_CHECKOUT_ORIGINS = ["https://checkout.ohnpay.com", "https://sandbox-checkout.ohnpay.com"];

/** A checkout host as it appears in the built file. */
const CHECKOUT_ORIGIN_PATTERN = /https:\/\/[a-z0-9.-]*checkout[a-z0-9.-]*/g;

const root = new URL("../", import.meta.url);
const outDir = new URL("cdn/public/", root);

const environment = readEnvironment(process.argv[2]);
checkProductionHasNoExtras();

const core = await buildCore(environment);
checkTrustedOrigins(core, environment);
checkSize(core);

await rm(outDir, { recursive: true, force: true });
await mkdir(new URL("v1/", outDir), { recursive: true });
await Bun.write(new URL("v1/ohnpay.js", outDir), core);
await cp(new URL("cdn/static/", root), outDir, { recursive: true });
await checkNoKeys();

console.log(`cdn/public: ohnpay.js ${VERSION} for ${environment}`);

function readEnvironment(value: string | undefined): CdnEnvironment {
  const environments = Object.keys(CDN_ENVIRONMENTS);

  if (value === undefined || !environments.includes(value)) {
    throw new Error(`usage: bun scripts/build-cdn.ts <${environments.join("|")}>`);
  }

  return value as CdnEnvironment;
}

/** js.ohnpay.com is what merchants load: a host added to it by mistake would reach every store. */
function checkProductionHasNoExtras(): void {
  if (CDN_ENVIRONMENTS.production.extraCheckoutOrigins.length > 0) {
    throw new Error("cdn/environments.ts gives production extra checkout origins; only Live and Sandbox are allowed");
  }
}

/** The IIFE core with its version and environment in a banner, so a deployed file says what it is. */
async function buildCore(environment: CdnEnvironment): Promise<string> {
  const result = await Bun.build({
    entrypoints: [new URL("packages/js/src/standalone.ts", root).pathname],
    target: "browser",
    format: "iife",
    minify: true,
    banner: `/*! ohnpay.js ${VERSION} (${environment}) */`,
    define: coreDefine(environment),
  });
  if (!result.success) {
    throw new AggregateError(result.logs, "ohnpay.js build failed");
  }

  return result.outputs[0]!.text();
}

/** Read the hosts back out of the built file: they must be exactly Live, Sandbox and this environment's extras. */
function checkTrustedOrigins(core: string, environment: CdnEnvironment): void {
  const expected = new Set([...BASE_CHECKOUT_ORIGINS, ...CDN_ENVIRONMENTS[environment].extraCheckoutOrigins]);
  const found = new Set(core.match(CHECKOUT_ORIGIN_PATTERN));

  const missing = [...expected].filter((origin) => !found.has(origin));
  const unexpected = [...found].filter((origin) => !expected.has(origin));

  if (missing.length > 0 || unexpected.length > 0) {
    throw new Error(`ohnpay.js for ${environment} trusts the wrong checkout hosts: missing ${missing}, unexpected ${unexpected}`);
  }

  console.log(`trusts: ${[...found].join(", ")}`);
}

/** Every file in cdn/public goes to everyone who loads the core. A failure here stops the deploy step after it. */
async function checkNoKeys(): Promise<void> {
  const files = new Map<string, string>();

  for (const entry of await readdir(outDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;

    const path = `${entry.parentPath}/${entry.name}`;
    files.set(path, await Bun.file(path).text());
  }

  assertNoKeys(files);
  console.log(`cdn/public: no keys in ${files.size} files`);
}

function checkSize(core: string): void {
  const gzipped = Bun.gzipSync(new TextEncoder().encode(core), { level: 9 }).length;

  console.log(`ohnpay.js: ${core.length} B min, ${gzipped} B min+gzip (budget ${SIZE_BUDGET_BYTES} B)`);

  if (gzipped > SIZE_BUDGET_BYTES) {
    throw new Error("ohnpay.js is over its size budget");
  }
}
