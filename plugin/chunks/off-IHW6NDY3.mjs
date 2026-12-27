import {
  rulesDir,
  syncRuleFiles
} from "./chunk-BOPDFTDB.mjs";
import {
  isOff,
  offFile
} from "./chunk-MTXSS2MU.mjs";
import {
  applyGitSetting,
  dropRulesIgnore
} from "./chunk-IGWGNZVK.mjs";
import "./chunk-S77ASKRF.mjs";
import "./chunk-LEXWVZLY.mjs";
import "./chunk-LNTKUHOU.mjs";
import {
  howTo
} from "./chunk-LMGET7CT.mjs";
import {
  withoutOwnHooks
} from "./chunk-WRAB3NTU.mjs";
import {
  BIN,
  MCP_SERVER,
  PRODUCT,
  STORAGE_DIR
} from "./chunk-SPPRDQP3.mjs";
import {
  atomicWrite
} from "./chunk-LR3JQIFO.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/tools/off.ts
import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
function turnOff(projectPath, print) {
  let clean = true;
  const step = (name, work) => {
    try {
      const done = work();
      if (done) print(`  ${name}: ${done}`);
    } catch (err) {
      clean = false;
      print(`  ${name}: NOT CHANGED, ${err.message}`);
    }
  };
  const again = isOff(projectPath);
  atomicWrite(offFile(projectPath), `Turned off on this machine. To turn it on again: ${howTo("init")}
`);
  print(`${PRODUCT} is ${again ? "already " : ""}turned off in ${projectPath}.`);
  step(`${STORAGE_DIR}/.gitignore`, () => {
    applyGitSetting(projectPath);
    return null;
  });
  step(`.claude/rules/${BIN}/`, () => {
    const { removed } = syncRuleFiles(projectPath);
    dropRulesIgnore(projectPath);
    removeEmpty(rulesDir(projectPath));
    removeEmpty(join(projectPath, ".claude", "rules"));
    return removed.length ? `${removed.length} rule ${removed.length === 1 ? "file" : "files"} removed` : null;
  });
  step(".claude/settings.json", () => removeProjectHooks(projectPath) ? "hooks removed" : null);
  removeEmpty(join(projectPath, ".claude"));
  step(".mcp.json", () => edit(join(projectPath, ".mcp.json"), withoutServer) ? "server removed" : null);
  const others = [".cursor", ".codex"].filter((d) => mentionsUs(join(projectPath, d)));
  if (others.length) {
    clean = false;
    print(`  ${others.join(" and ")}: still names ${PRODUCT}. Its hooks do nothing now; take the lines out yourself if you want them gone.`);
  }
  print(`
Your approved rules stay in ${STORAGE_DIR}/. The safety gate no longer checks anything here. To turn it on again: ${howTo("init")}`);
  return clean;
}
function removeProjectHooks(projectPath) {
  const done = edit(join(projectPath, ".claude", "settings.json"), withoutHooks);
  if (done) removeEmpty(join(projectPath, ".claude"));
  return done;
}
function withoutHooks(settings) {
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
function withoutServer(config) {
  if (!isMap(config.mcpServers) || config.mcpServers[MCP_SERVER]?.command !== BIN) return;
  delete config.mcpServers[MCP_SERVER];
  if (Object.keys(config.mcpServers).length === 0) delete config.mcpServers;
}
function edit(path, change) {
  if (!existsSync(path)) return false;
  const text = readFileSync(path, "utf-8");
  if (!text.trim()) return false;
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (err) {
    throw new Error(`it is not valid JSON (${err.message}). Take the ${PRODUCT} lines out yourself.`);
  }
  if (!isMap(doc)) return false;
  const before = JSON.stringify(doc);
  change(doc);
  if (JSON.stringify(doc) === before) return false;
  if (Object.keys(doc).length === 0) rmSync(path);
  else writeFileSync(path, JSON.stringify(doc, null, 2) + "\n");
  return true;
}
var isMap = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function removeEmpty(dir) {
  try {
    rmdirSync(dir);
  } catch {
  }
}
function mentionsUs(dir) {
  try {
    return readdirSync(dir, { recursive: true, withFileTypes: true }).some((f) => f.isFile() && /^(mcp\.json|hooks\.json|config\.toml)$/.test(f.name) && readFileSync(join(f.parentPath, f.name), "utf-8").includes(`${BIN}`));
  } catch {
    return false;
  }
}
export {
  removeProjectHooks,
  turnOff
};
