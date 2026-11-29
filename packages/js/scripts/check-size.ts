// Fails the build when ohnpay.js grows past its budget (SPEC §9: 5 KB min+gzip).
const BUDGET_BYTES = 5 * 1024;

const bytes = await Bun.file(new URL("../dist/ohnpay.js", import.meta.url)).bytes();
const gzipped = Bun.gzipSync(bytes, { level: 9 }).length;

console.log(`ohnpay.js: ${bytes.length} B minified, ${gzipped} B gzip (budget ${BUDGET_BYTES} B)`);

if (gzipped > BUDGET_BYTES) {
  console.error("ohnpay.js is over its size budget");
  process.exit(1);
}
