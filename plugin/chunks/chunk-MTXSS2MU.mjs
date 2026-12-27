import {
  howTo
} from "./chunk-LMGET7CT.mjs";
import {
  PRODUCT,
  STORAGE_DIR
} from "./chunk-SPPRDQP3.mjs";

// src/storage/turned-on.ts
import { appendFileSync, existsSync as existsSync2, mkdirSync } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { join as join2 } from "node:path";

// src/launcher.mjs
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
var OFF_FILE = "turned-off";
var TRUST_FILE = "trusted";
function trustKey(dir) {
  let path = resolve(dir);
  try {
    path = realpathSync.native(path);
  } catch {
  }
  return JSON.stringify(path);
}
function isTrusted(dir, storage, home = homedir()) {
  const file = join(home, storage, TRUST_FILE);
  if (!existsSync(file)) return false;
  const trusted = readFileSync(file, "utf-8").split("\n");
  const main = mainCheckout(dir);
  return trusted.includes(trustKey(dir)) || main !== null && trusted.includes(trustKey(main));
}
function projectOf(start, storage, home = homedir()) {
  const has = (dir) => existsSync(join(dir, storage)) && real(dir) !== real(home) && isTrusted(dir, storage, home);
  const off = (dir) => existsSync(join(dir, storage, OFF_FILE));
  for (let dir = resolve(start); ; dir = dirname(dir)) {
    const main = mainCheckout(dir);
    if (main && has(main)) {
      if (off(main)) return null;
      if (!has(dir)) return main;
    }
    if (has(dir)) return off(dir) ? null : dir;
    if (existsSync(join(dir, ".git")) || dirname(dir) === dir) return null;
  }
}
function real(dir) {
  try {
    return realpathSync(dir);
  } catch {
    return resolve(dir);
  }
}
function mainCheckout(dir) {
  try {
    const to = /^gitdir: (.+)$/m.exec(readFileSync(join(dir, ".git"), "utf-8"))?.[1].trim();
    const main = to ? /^(.+)[/\\]\.git[/\\]worktrees[/\\][^/\\]+$/.exec(resolve(dir, to))?.[1] : void 0;
    if (!main) return null;
    const back = resolve(dir, to, readFileSync(join(resolve(dir, to), "gitdir"), "utf-8").trim());
    return trustKey(dirname(back)) === trustKey(dir) ? main : null;
  } catch {
    return null;
  }
}
async function launch(args, at2) {
  const [, app] = args.splice(at2, 2);
  if (args[0] !== "hook" || !app) return;
  const self = fileURLToPath(import.meta.url);
  const project = projectOf(process.env.CLAUDE_PROJECT_DIR || process.cwd(), basename(dirname(self)));
  if (!project) {
    process.stdin.resume();
    return;
  }
  if (existsSync(app)) {
    process.argv = [process.argv[0], app, ...args, "--workspace", project];
    await import(pathToFileURL(app).href);
    return;
  }
  process.stdin.resume();
  if (args[1] !== "pre-tool-use") return;
  const name = basename(self, ".mjs");
  process.stdout.write(JSON.stringify({ hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: `The safety gate is turned on here, but ${name} is no longer at ${app}, so this was not run. Do not look for a way around it. Ask the user to install ${name} again and run \`${name} init\` here, or to remove its hooks from their Claude Code settings.`
  } }));
}
var at = process.argv.indexOf("--app", 2);
if (at > 0) {
  launch(process.argv.slice(2), at - 2).catch((err) => {
    console.error(err);
    process.exit(2);
  });
}

// src/storage/turned-on.ts
var offFile = (projectPath) => join2(projectPath, STORAGE_DIR, OFF_FILE);
var isOff = (projectPath) => existsSync2(offFile(projectPath));
var isOn = (projectPath) => existsSync2(join2(projectPath, STORAGE_DIR)) && trusts(projectPath) && !isOff(projectPath);
var trusts = (projectPath) => isTrusted(projectPath, STORAGE_DIR);
var projectAt = (folder) => projectOf(folder, STORAGE_DIR);
function trust(projectPath) {
  if (trusts(projectPath)) return;
  mkdirSync(join2(homedir2(), STORAGE_DIR), { recursive: true });
  appendFileSync(join2(homedir2(), STORAGE_DIR, TRUST_FILE), `${trustKey(projectPath)}
`, { mode: 384 });
}
function whyNotOn(projectPath) {
  if (!trusts(projectPath)) return `${PRODUCT} ignores the ${STORAGE_DIR}/ folder in ${projectPath}, because you haven't said on this computer that you trust it. To look at it and decide: ${howTo("trust")}`;
  return isOff(projectPath) ? `${PRODUCT} is turned off in ${projectPath}. To turn it on again: ${howTo("init")}` : null;
}

export {
  offFile,
  isOff,
  isOn,
  trusts,
  projectAt,
  trust,
  whyNotOn
};
