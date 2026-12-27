#!/usr/bin/env node
/**
 * Cross-platform test runner. Enumerates test/*.test.ts and spawns tsx --test
 * with explicit file paths. Replaces the shell-glob pattern in the npm test
 * script, which fails on Windows because cmd.exe/PowerShell don't expand *.
 */

import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";

const testDir = resolve("test");
const files = readdirSync(testDir)
  .filter((f) => f.endsWith(".test.ts"))
  .sort()
  .map((f) => join(testDir, f));

if (files.length === 0) {
  console.error(`No .test.ts files found in ${testDir}`);
  process.exit(1);
}

// Tests must not read or change the real user's settings and credentials.
const home = mkdtempSync(join(tmpdir(), "test-home-"));
process.on("exit", () => rmSync(home, { recursive: true, force: true }));

const isWin = process.platform === "win32";
const tsx = isWin ? "npx.cmd" : "npx";
const child = spawn(tsx, ["tsx", "--test", ...files], {
  stdio: "inherit",
  env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, ".claude"), CLAUDE_PROJECT_DIR: "" },
  shell: isWin,
});

child.on("exit", (code) => {
  process.exit(code ?? 0);
});

child.on("error", (err) => {
  console.error(`Failed to start tsx: ${err.message}`);
  process.exit(1);
});
