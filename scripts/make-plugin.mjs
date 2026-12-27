#!/usr/bin/env node
/**
 * Makes plugin/, the folder that .claude-plugin/marketplace.json offers. People
 * who add the marketplace get what is in the repo, so a release commits it.
 *
 *   node scripts/make-plugin.mjs [--to <dir>]     default: plugin/ in the repo
 */

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const at = process.argv.indexOf("--to");
const to = at > 0 ? resolve(process.argv[at + 1]) : join(root, "plugin");
// It is replaced as a whole, so a wrong --to must not empty some other folder.
if (existsSync(to) && !existsSync(join(to, ".claude-plugin", "plugin.json"))) {
  console.error(`${to} is there already and holds no plugin. Nothing was changed.`);
  process.exit(1);
}
const tmp = mkdtempSync(join(tmpdir(), "make-plugin-"));
try {
  const r = spawnSync(process.execPath, ["build.mjs", "--public", "--out", tmp], { cwd: root, stdio: "inherit" });
  if (r.status !== 0) process.exit(1);
  rmSync(to, { recursive: true, force: true });
  cpSync(join(tmp, "plugin"), to, { recursive: true });
  console.log(`The plugin is in ${to}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
