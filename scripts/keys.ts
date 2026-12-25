// Finds Ohnpay keys in what a release is about to publish. The SDKs hold no key
// at all, so any key found, Sandbox or Live, is a mistake that must stop the release.
// build-cdn.ts and publish-npm.ts call it on the exact bytes they ship, so no
// deploy can go around it.

/** A key found in a file. It never carries the whole key: CI logs are public. */
export interface FoundKey {
  file: string;
  line: number;
  kind: string;
  hint: string;
}

/** How many characters of a key a message may show: the prefix, not the secret part. */
const HINT_LENGTH = 8;

/** The shapes Ohnpay issues, looser than the real lengths so a cut or changed key is still caught. */
const KEY_PATTERNS: readonly { kind: string; pattern: RegExp }[] = [
  { kind: "Sandbox API key", pattern: /(?<![A-Za-z0-9_])test_[A-Za-z0-9]{16,}/g },
  { kind: "Live API key", pattern: /(?<![A-Za-z0-9_])live_[A-Za-z0-9]{16,}/g },
  { kind: "access token", pattern: /(?<![A-Za-z0-9_])mcp_(?:test|live)_[A-Za-z0-9_-]{16,}/g },
];

/** Secret keys and webhook secrets have no prefix: 32 random bytes in base64url, as a whole string. */
const SECRET_PATTERN = /(?<=["'`=\s])[A-Za-z0-9_-]{43}(?=["'`\s]|$)/gm;

/** Every key in one file's text. */
export function findKeys(file: string, text: string): FoundKey[] {
  const prefixed = KEY_PATTERNS.flatMap(({ kind, pattern }) =>
    [...text.matchAll(pattern)].map((match) => describe(file, text, kind, match)),
  );
  const secrets = [...text.matchAll(SECRET_PATTERN)]
    .filter(([value]) => looksRandom(value))
    .map((match) => describe(file, text, "secret key or webhook secret", match));

  return [...prefixed, ...secrets];
}

/** Stop the build or publish when any of the files holds a key, or when there is nothing to check. */
export function assertNoKeys(files: ReadonlyMap<string, string>): void {
  if (files.size === 0) {
    throw new Error("no files to check for keys");
  }

  const found = [...files].flatMap(([file, text]) => findKeys(file, text));
  if (found.length === 0) return;

  const lines = found.map(({ file, line, kind, hint }) => `  ${file}:${line} ${kind} ${hint}`);
  throw new Error(`keys found in files about to be published:\n${lines.join("\n")}`);
}

function describe(file: string, text: string, kind: string, match: RegExpExecArray): FoundKey {
  return {
    file,
    line: text.slice(0, match.index).split("\n").length,
    kind,
    hint: `${match[0].slice(0, HINT_LENGTH)}…`,
  };
}

/** Random bytes mix all three; a long identifier or a CSS class does not. */
function looksRandom(value: string): boolean {
  return /[a-z]/.test(value) && /[A-Z]/.test(value) && /[0-9]/.test(value);
}
