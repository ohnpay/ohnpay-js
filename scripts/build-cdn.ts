// Build the files served at js.ohnpay.com (production) or staging-js.ohnpay.com
// (staging) into cdn/public, ready for `wrangler deploy --env <environment>`.
//   bun scripts/build-cdn.ts <staging|production>
import { cp, mkdir, rm } from "node:fs/promises";
import { VERSION } from "../packages/js/src/constants.ts";

const ENVIRONMENTS = ["staging", "production"] as const;
type Environment = (typeof ENVIRONMENTS)[number];

/** The core's min+gzip budget, the same as the package build (SPEC §9). */
const SIZE_BUDGET_BYTES = 5120;

const STAGING_HOST_MARKER = "staging-checkout.ohnpay.com";

const root = new URL("../", import.meta.url);
const outDir = new URL("cdn/public/", root);

const environment = readEnvironment(process.argv[2]);
const core = await buildCore(environment);

checkStagingHosts(core, environment);
checkSize(core);

await rm(outDir, { recursive: true, force: true });
await mkdir(new URL("v1/", outDir), { recursive: true });
await Bun.write(new URL("v1/ohnpay.js", outDir), core);
await cp(new URL("cdn/static/", root), outDir, { recursive: true });

console.log(`cdn/public: ohnpay.js ${VERSION} for ${environment}`);

function readEnvironment(value: string | undefined): Environment {
  if (!ENVIRONMENTS.includes(value as Environment)) {
    throw new Error("usage: bun scripts/build-cdn.ts <staging|production>");
  }

  return value as Environment;
}

/** The IIFE core with its version and environment in a banner, so a deployed file says what it is. */
async function buildCore(environment: Environment): Promise<string> {
  const result = await Bun.build({
    entrypoints: [new URL("packages/js/src/standalone.ts", root).pathname],
    target: "browser",
    format: "iife",
    minify: true,
    banner: `/*! ohnpay.js ${VERSION} (${environment}) */`,
    define: {
      OHNPAY_STAGING_BUILD: environment === "staging" ? "true" : "false",
    },
  });
  if (!result.success) {
    throw new AggregateError(result.logs, "ohnpay.js build failed");
  }

  return result.outputs[0]!.text();
}

/** The production core must never trust a Staging checkout host; the staging core must. */
function checkStagingHosts(core: string, environment: Environment): void {
  const trustsStaging = core.includes(STAGING_HOST_MARKER);

  if (environment === "production" && trustsStaging) {
    throw new Error("the production core trusts a Staging checkout host");
  }
  if (environment === "staging" && !trustsStaging) {
    throw new Error("the staging core does not trust the Staging checkout hosts");
  }
}

function checkSize(core: string): void {
  const gzipped = Bun.gzipSync(new TextEncoder().encode(core), { level: 9 }).length;

  console.log(`ohnpay.js: ${core.length} B min, ${gzipped} B min+gzip (budget ${SIZE_BUDGET_BYTES} B)`);

  if (gzipped > SIZE_BUDGET_BYTES) {
    throw new Error("ohnpay.js is over its size budget");
  }
}
