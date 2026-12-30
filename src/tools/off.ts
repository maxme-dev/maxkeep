/**
 * `off`: takes out of a project what `init` and the review put there, and stops
 * the hooks here. Those in the user's settings stay, for other projects, and do
 * nothing here. The storage stays, with the approved entries in it, so `init` can
 * turn it on again. A file that can't be changed is named, and the rest goes on.
 */

import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FILES, NAMES, PRODUCT, STORAGE_DIR } from "../brand.js";
import { rulesDir, syncRuleFiles } from "../entries/rule-files.js";
import { atomicWrite } from "../storage/engine.js";
import { applyGitSetting, dropRulesIgnore } from "../storage/git-share.js";
import { isOff, offFile } from "../storage/turned-on.js";
import { withoutOwnHooks } from "../utils/own-hooks.js";
import { howTo } from "../utils/how-to-run.js";

type Json = Record<string, any>;

/** Returns false if something is left that a person has to take out. */
export function turnOff(projectPath: string, print: (text: string) => void): boolean {
  let clean = true;
  const step = (name: string, work: () => string | null) => {
    try {
      const done = work();
      if (done) print(`  ${name}: ${done}`);
    } catch (err) {
      clean = false;
      print(`  ${name}: NOT CHANGED, ${(err as Error).message}`);
    }
  };

  const again = isOff(projectPath);
  // This first: from here on every hook is silent, whatever happens below.
  atomicWrite(offFile(projectPath), `Turned off on this machine. To turn it on again: ${howTo("init")}\n`);
  print(`${PRODUCT} is ${again ? "already " : ""}turned off in ${projectPath}.`);

  step(`${STORAGE_DIR}/.gitignore`, () => { applyGitSetting(projectPath); return null; });
  step(`.claude/rules/${FILES}/`, () => {
    const { removed } = syncRuleFiles(projectPath);
    dropRulesIgnore(projectPath);
    removeEmpty(rulesDir(projectPath));
    removeEmpty(join(projectPath, ".claude", "rules"));
    return removed.length ? `${removed.length} rule ${removed.length === 1 ? "file" : "files"} removed` : null;
  });
  step(".claude/settings.json", () => (removeProjectHooks(projectPath) ? "hooks removed" : null));
  removeEmpty(join(projectPath, ".claude"));
  step(".mcp.json", () => (edit(join(projectPath, ".mcp.json"), withoutServer) ? "server removed" : null));

  const others = [".cursor", ".codex"].filter((d) => mentionsUs(join(projectPath, d)));
  if (others.length) {
    clean = false;
    print(`  ${others.join(" and ")}: still names ${PRODUCT}. Its hooks do nothing now; take the lines out yourself if you want them gone.`);
  }
  print(`\nYour approved rules stay in ${STORAGE_DIR}/. The safety gate no longer checks anything here. To turn it on again: ${howTo("init")}`);
  return clean;
}

/** The hooks that older versions put in the project's own settings. True if there were any. */
export function removeProjectHooks(projectPath: string): boolean {
  const done = edit(join(projectPath, ".claude", "settings.json"), withoutHooks);
  if (done) removeEmpty(join(projectPath, ".claude"));
  return done;
}

function withoutHooks(settings: Json): void {
  if (!isMap(settings.hooks)) return;
  for (const [event, groups] of Object.entries(settings.hooks)) {
    if (!Array.isArray(groups)) continue;
    const kept = withoutOwnHooks(groups);
    if (kept.length === groups.length && kept.every((g, i) => g === groups[i])) continue;
    if (kept.length) settings.hooks[event] = kept;
    else delete settings.hooks[event];
  }
  if (Object.keys(settings.hooks).length === 0) delete settings.hooks;
}

function withoutServer(config: Json): void {
  if (!isMap(config.mcpServers)) return;
  const ours = NAMES.filter((n) => config.mcpServers[n]?.command === n);
  if (!ours.length) return;
  for (const n of ours) delete config.mcpServers[n];
  if (Object.keys(config.mcpServers).length === 0) delete config.mcpServers;
}

/** Changes a JSON file, or removes it if nothing is left in it. Doesn't touch it if there is nothing to change. */
function edit(path: string, change: (doc: Json) => void): boolean {
  if (!existsSync(path)) return false;
  const text = readFileSync(path, "utf-8");
  if (!text.trim()) return false;
  let doc: unknown;
  try { doc = JSON.parse(text); } catch (err) { throw new Error(`it is not valid JSON (${(err as Error).message}). Take the ${PRODUCT} lines out yourself.`); }
  if (!isMap(doc)) return false;
  const before = JSON.stringify(doc);
  change(doc);
  if (JSON.stringify(doc) === before) return false;
  if (Object.keys(doc).length === 0) rmSync(path);
  else writeFileSync(path, JSON.stringify(doc, null, 2) + "\n");
  return true;
}

const isMap = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

function removeEmpty(dir: string): void {
  try { rmdirSync(dir); } catch { /* not there, or somebody else's files are in it */ }
}

function mentionsUs(dir: string): boolean {
  try {
    return readdirSync(dir, { recursive: true, withFileTypes: true }).some((f) =>
      f.isFile() && /^(mcp\.json|hooks\.json|config\.toml)$/.test(f.name) && NAMES.some((n) => readFileSync(join(f.parentPath, f.name), "utf-8").includes(n)));
  } catch { return false; }
}
