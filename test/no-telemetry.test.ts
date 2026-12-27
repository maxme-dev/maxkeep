import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * The fork sends no usage data. This scans the shipped source so telemetry
 * cannot come back unnoticed, for example through an upstream cherry-pick.
 */

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? sourceFiles(p) : /\.(ts|mts|mjs)$/.test(e.name) ? [p] : [];
  });
}

const ROOT = process.cwd();
const files = sourceFiles(join(ROOT, "src"));

/** Every file allowed to open a network connection, and why. */
const NETWORK_ALLOWED = new Set<string>([
  "src/update-check.ts", // asks our own releases page for the newest version
]);

describe("no telemetry", () => {
  it("scans a real source tree", () => {
    assert.ok(files.length > 40, `only found ${files.length} files`);
  });

  it("has no telemetry code or endpoint", () => {
    const hits = files.filter((f) => /telemetry|cloud\.axme\.ai|machine-id/i.test(readFileSync(f, "utf-8")));
    assert.deepEqual(hits.map((f) => relative(ROOT, f)), []);
  });

  it("makes network calls only from the listed files", () => {
    const net = /\bfetch\(|from "(?:node:)?(?:https?|net|tls|dgram|http2)"|\bsendBeacon\b|new WebSocket/;
    const hits = files
      .filter((f) => net.test(readFileSync(f, "utf-8")))
      .map((f) => relative(ROOT, f).replace(/\\/g, "/"))
      .filter((f) => !NETWORK_ALLOWED.has(f));
    assert.deepEqual(hits, []);
  });
});
