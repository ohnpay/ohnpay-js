// Fails a build when a bundle grows past its min+gzip budget (SPEC §9).
// bun scripts/check-size.ts <entry> <budget bytes> [external…]
const [entry, budget, ...external] = process.argv.slice(2);
if (!entry || !budget) throw new Error("usage: check-size.ts <entry> <budget bytes> [external…]");

const result = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  minify: true,
  external,
});
if (!result.success) throw new AggregateError(result.logs, "size check build failed");

const bytes = new Uint8Array(await result.outputs[0]!.arrayBuffer());
const gzipped = Bun.gzipSync(bytes, { level: 9 }).length;
const limit = Number(budget);

console.log(`${entry}: ${bytes.length} B min, ${gzipped} B min+gzip (budget ${limit} B)`);

if (gzipped > limit) {
  console.error(`${entry} is over its size budget`);
  process.exit(1);
}
