// One version for every package and for the VERSION constants in the code.
//   bun scripts/version.ts check [expected]   fails when they differ (CI, release tag)
//   bun scripts/version.ts set <version>      writes the version everywhere
const PACKAGES = ["packages/js", "packages/node", "packages/react", "packages/vue", "packages/medusa"];

/** Files with a `VERSION = "x.y.z"` constant that the code sends or exposes. */
const VERSION_CONSTANTS = ["packages/js/src/constants.ts", "packages/node/src/version.ts"];

const VERSION_CONSTANT_PATTERN = /export const VERSION = "([^"]+)";/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

const root = new URL("../", import.meta.url);
const [command, value] = process.argv.slice(2);

if (command === "check") {
  await check(value);
} else if (command === "set" && value) {
  await set(value);
} else {
  throw new Error("usage: bun scripts/version.ts check [expected] | set <version>");
}

async function check(expected: string | undefined): Promise<void> {
  const found = await readVersions();
  const distinct = new Set(Object.values(found));

  if (distinct.size !== 1) {
    console.error(found);
    throw new Error("packages and VERSION constants disagree; run bun scripts/version.ts set <version>");
  }

  const [version] = distinct;
  if (expected !== undefined && version !== expected) {
    throw new Error(`version is ${version}, expected ${expected}`);
  }

  console.log(`version ${version}`);
}

async function set(version: string): Promise<void> {
  if (!SEMVER_PATTERN.test(version)) {
    throw new Error(`${version} is not a version such as 1.2.0 or 1.2.0-beta.1`);
  }

  for (const dir of PACKAGES) {
    const file = new URL(`${dir}/package.json`, root);
    const manifest = await Bun.file(file).json();
    manifest.version = version;
    await Bun.write(file, `${JSON.stringify(manifest, null, 2)}\n`);
  }

  for (const path of VERSION_CONSTANTS) {
    const file = new URL(path, root);
    const source = await Bun.file(file).text();
    await Bun.write(file, source.replace(VERSION_CONSTANT_PATTERN, `export const VERSION = "${version}";`));
  }

  await check(version);
}

/** The version of every package.json and every VERSION constant, by file. */
async function readVersions(): Promise<Record<string, string>> {
  const found: Record<string, string> = {};

  for (const dir of PACKAGES) {
    found[`${dir}/package.json`] = (await Bun.file(new URL(`${dir}/package.json`, root)).json()).version;
  }

  for (const path of VERSION_CONSTANTS) {
    const match = (await Bun.file(new URL(path, root)).text()).match(VERSION_CONSTANT_PATTERN);
    found[path] = match?.[1] ?? "(missing)";
  }

  return found;
}
