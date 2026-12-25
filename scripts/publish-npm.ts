// Publish every package to npm at the version in its package.json. Run after
// `bun run build`. Safe to run again: a version already on npm is skipped.
//   bun scripts/publish-npm.ts [--dry-run]
//
// `bun pm pack` turns `workspace:^` into a real range; `npm publish` then
// uploads that tarball, adding provenance when NPM_CONFIG_PROVENANCE is true.
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { $ } from "bun";
import { assertNoKeys } from "./keys.ts";

/** A package after those it depends on: react and vue need js, medusa needs node. */
const PACKAGES = ["packages/js", "packages/node", "packages/react", "packages/vue", "packages/medusa"];

const dryRun = process.argv.includes("--dry-run");
const root = new URL("../", import.meta.url).pathname;
const packDir = await mkdtemp(join(tmpdir(), "ohnpay-pack-"));

try {
  for (const dir of PACKAGES) {
    await publish(join(root, dir));
  }
} finally {
  await rm(packDir, { recursive: true, force: true });
}

async function publish(dir: string): Promise<void> {
  const { name, version } = await Bun.file(join(dir, "package.json")).json();

  // Checked before the skip, so CI checks every package on every push.
  const tarball = await pack(dir);
  await checkNoWorkspaceRanges(tarball, name);
  await checkNoKeys(tarball, name);

  if (await isPublished(name, version)) {
    console.log(`${name}@${version} is on npm already, skipped`);
    return;
  }

  // A prerelease such as 1.2.0-beta.1 must not become `latest` for everyone.
  const tag = version.includes("-") ? "next" : "latest";
  const flags = dryRun ? ["--dry-run"] : [];

  await $`npm publish ${tarball} --access public --tag ${tag} ${flags}`;
  console.log(`${dryRun ? "would publish" : "published"} ${name}@${version} (${tag})`);
}

async function isPublished(name: string, version: string): Promise<boolean> {
  const result = await $`npm view ${`${name}@${version}`} version`.quiet().nothrow();

  return result.exitCode === 0 && result.text().trim() === version;
}

/** Pack into an empty folder of its own, so the one file in it is this package's tarball. */
async function pack(dir: string): Promise<string> {
  const destination = await mkdtemp(join(packDir, "pkg-"));
  await $`bun pm pack --destination ${destination} --quiet`.cwd(dir);

  const [file] = await readdir(destination);
  if (!file) {
    throw new Error(`bun pm pack wrote nothing for ${dir}`);
  }

  return join(destination, file);
}

/** A `workspace:` range left in the tarball would make the package impossible to install. */
async function checkNoWorkspaceRanges(tarball: string, name: string): Promise<void> {
  const manifest = await $`tar -xOzf ${tarball} package/package.json`.text();

  if (manifest.includes("workspace:")) {
    throw new Error(`${name} still has a workspace: range after packing`);
  }
}

/** Read every file back out of the tarball: these are the bytes npm would serve to everyone. */
async function checkNoKeys(tarball: string, name: string): Promise<void> {
  const directory = await mkdtemp(join(packDir, "check-"));
  await $`tar -xzf ${tarball} -C ${directory}`;

  const files = new Map<string, string>();
  for (const entry of await readdir(directory, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;

    const path = join(entry.parentPath, entry.name);
    files.set(`${name}/${relative(join(directory, "package"), path)}`, await Bun.file(path).text());
  }

  assertNoKeys(files);
  console.log(`${name}: no keys in ${files.size} files`);
}
