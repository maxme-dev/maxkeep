#!/usr/bin/env node
/**
 * Prepares a release and checks it. It never commits, pushes, tags or publishes:
 * at the end it prints the commands for a person to run.
 *
 *   node scripts/release.mjs 0.7.0-beta.1 --rehearse   in a temporary copy; changes nothing here
 *   node scripts/release.mjs 0.7.0-beta.1              prepares the files in this folder
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { freshRepoSteps, oldHistory, releaseSteps } from "./release-steps.mjs";

const version = process.argv[2] ?? "";
const rehearse = process.argv.includes("--rehearse");
const stop = (why) => { console.error(`Stopped: ${why}`); process.exit(1); };
if (!/^\d+\.\d+\.\d+(-beta\.\d+)?$/.test(version)) stop("give a version such as 0.7.0-beta.1");

const here = join(dirname(fileURLToPath(import.meta.url)), "..");
const run = (command, args, cwd, quiet = true) => spawnSync(command, args, { cwd, encoding: "utf-8", stdio: quiet ? "pipe" : "inherit", shell: process.platform === "win32" });
const git = (...args) => run("git", args, here).stdout.trim();
if (git("status", "--porcelain")) stop("there are changes that aren't committed");

const old = oldHistory(here);
if (old && !rehearse) stop(`${old}. Nothing was changed.\n\n${freshRepoSteps(version)}`);

let root = here;
if (rehearse) {
  root = mkdtempSync(join(tmpdir(), "release-"));
  process.on("exit", () => rmSync(root, { recursive: true, force: true }));
  if (run("git", ["clone", "-q", "--no-hardlinks", here, root], here).status !== 0) stop("the copy could not be made");
  symlinkSync(join(here, "node_modules"), join(root, "node_modules"), "junction");
}
const path = (...p) => join(root, ...p);
const text = (p) => readFileSync(path(p), "utf-8");
const json = (p) => JSON.parse(text(p));

// --- What has to be settled first ---

const notes = `release-notes/${version}.md`;
const open = [];
for (const f of ["README.md", "SECURITY.md", "PRIVACY.md", "CONTRIBUTING.md", "GUIDE.md", notes, "templates/plugin-README.md"]) {
  if (!existsSync(path(f))) { open.push(`${f} is missing`); continue; }
  text(f).split("\n").forEach((line, i) => { if (line.includes("TO DECIDE")) open.push(`${f}:${i + 1} ${line.trim().slice(0, 90)}`); });
}
const heading = /^## \[(.+)-dev\]$/m.exec(text("CHANGELOG.md"));
if (!heading || !version.startsWith(heading[1])) open.push(`CHANGELOG.md has no section [${version.split("-")[0]}-dev] at the top`);
if (open.length) {
  console.log(`Still open:\n${open.map((o) => `  - ${o}`).join("\n")}\n`);
  if (!rehearse) stop("settle these first. Nothing was changed");
}

// --- The files ---

const edit = (p, change) => { const doc = json(p); change(doc); writeFileSync(path(p), JSON.stringify(doc, null, 2) + "\n"); };
// `private` stays: npm then refuses to publish the package by accident.
edit("package.json", (d) => { d.version = version; });
edit("package-lock.json", (d) => { d.version = version; d.packages[""].version = version; });
edit(".claude-plugin/plugin.json", (d) => { d.version = version; });
// plugin/ is the last release until now, so the marketplace names the licence of that one.
edit(".claude-plugin/marketplace.json", (d) => { d.plugins[0].license = json(".claude-plugin/plugin.json").license; });
const today = new Date();
const date = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
if (heading) writeFileSync(path("CHANGELOG.md"), text("CHANGELOG.md").replace(heading[0], `## [${version}] - ${date}`));

// --- The checks ---

const claude = run("claude", ["--version"], root).status === 0;
const checks = [
  ["Plugin", "npm", ["run", "build:plugin"]],
  ["Types", "npm", ["run", "lint"]],
  ["Tests", "npm", ["test"]],
  ...(claude ? [["Marketplace", "claude", ["plugin", "validate", "--strict", "."]], ["Plugin manifest", "claude", ["plugin", "validate", "--strict", "plugin"]]] : []),
];
let failed = 0;
for (const [name, command, args] of checks) {
  const r = run(command, args, root);
  console.log(`${r.status === 0 ? "ok    " : "FAILED"} ${name}`);
  if (r.status !== 0) { failed++; console.log(`${r.stdout}\n${r.stderr}`.trim().split("\n").slice(-25).join("\n")); }
}
if (!claude) { failed++; console.log("FAILED Marketplace: Claude Code isn't installed here, so it wasn't checked"); }
if (json("plugin/.claude-plugin/plugin.json").version !== version) { failed++; console.log("FAILED plugin/ has another version"); }
if (failed) stop(`${failed} check(s) failed`);

console.log(releaseSteps({ version, rehearse, notes, old: Boolean(old) }));
