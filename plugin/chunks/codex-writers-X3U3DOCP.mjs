import {
  withoutOwnHooks
} from "./chunk-GWIXZRR5.mjs";
import {
  ANY_BIN,
  MCP_SERVER,
  PRODUCT,
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/setup/codex-writers.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
var HOOK_TIMEOUT_S = {
  SessionStart: 10,
  PreToolUse: 15,
  PostToolUse: 10,
  SessionEnd: 3
};
var CLI_HOOK_NAME = {
  SessionStart: "session-start",
  PreToolUse: "pre-tool-use",
  PostToolUse: "post-tool-use",
  SessionEnd: "session-end"
};
var POST_TOOL_USE_MATCHER = "apply_patch|Edit|Write";
function readJsonOr(path, fallback) {
  if (!existsSync(path)) return fallback;
  try {
    const raw = readFileSync(path, "utf-8");
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
function writeText(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}
function writeCodexHooksJson(projectPath, buildHookCommand) {
  const path = join(projectPath, ".codex", "hooks.json");
  const cfg = readJsonOr(path, {});
  if (cfg === null) {
    console.error(`  ${path}: SKIPPED \u2014 existing file is not valid JSON. Fix or remove it, then re-run setup; refusing to overwrite user config.`);
    return;
  }
  if (!cfg.hooks) cfg.hooks = {};
  const events = ["SessionStart", "PreToolUse", "PostToolUse", "SessionEnd"];
  for (const event of events) {
    const existing = cfg.hooks[event] ?? [];
    const preserved = withoutOwnHooks(existing);
    const fresh = {
      hooks: [{
        type: "command",
        command: `${buildHookCommand(CLI_HOOK_NAME[event], projectPath)} --ide codex`,
        timeout: HOOK_TIMEOUT_S[event]
      }]
    };
    if (event === "PostToolUse") fresh.matcher = POST_TOOL_USE_MATCHER;
    cfg.hooks[event] = [...preserved, fresh];
  }
  writeText(path, JSON.stringify(cfg, null, 2) + "\n");
}
function tomlString(s) {
  return JSON.stringify(s);
}
function mcpServerTable(serve) {
  return [
    `[mcp_servers.${MCP_SERVER}]`,
    `command = ${tomlString(serve.command)}`,
    `args = [${serve.args.map(tomlString).join(", ")}]`,
    `# ${PRODUCT} tools only read/write this project's ${STORAGE_DIR}/ knowledge base:`,
    "# run them without a per-call approval prompt (required under `codex exec`).",
    'default_tools_approval_mode = "approve"',
    ""
  ].join("\n");
}
var MCP_TABLE_HEADER = new RegExp(String.raw`^\[mcp_servers\.${ANY_BIN}\]\s*$`);
var ANY_TABLE_HEADER = /^\s*\[/;
function writeCodexConfigToml(projectPath, serve) {
  const path = join(projectPath, ".codex", "config.toml");
  const table = mcpServerTable(serve);
  const existing = existsSync(path) ? readFileSync(path, "utf-8") : "";
  if (!existing.trim()) {
    writeText(path, table);
    return;
  }
  const lines = existing.split("\n");
  const start = lines.findIndex((l) => MCP_TABLE_HEADER.test(l));
  if (start === -1) {
    const sep = existing.endsWith("\n") ? "\n" : "\n\n";
    writeText(path, existing + sep + table);
    return;
  }
  let end = start + 1;
  while (end < lines.length && !ANY_TABLE_HEADER.test(lines[end])) end++;
  const tail = lines.slice(end);
  const replaced = [...lines.slice(0, start), ...table.trimEnd().split("\n"), ...tail.length ? ["", ...tail] : [""]];
  writeText(path, replaced.join("\n"));
}
export {
  writeCodexConfigToml,
  writeCodexHooksJson
};
