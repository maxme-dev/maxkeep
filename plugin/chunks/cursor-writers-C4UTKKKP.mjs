import {
  isOwnHookCommand
} from "./chunk-GWIXZRR5.mjs";
import {
  BIN,
  ENV,
  FILES,
  MCP_SERVER,
  OLD_BIN,
  PRODUCT
} from "./chunk-YAFGQ22W.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/setup/cursor-writers.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
var HOOK_TIMEOUT_MS = {
  sessionStart: 10,
  preToolUse: 15,
  postToolUse: 10,
  sessionEnd: 120
};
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
function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", "utf-8");
}
function writeCursorMcpJson(projectPath, serve) {
  if (process.env[ENV.SETUP_FROM_EXTENSION]) return;
  const path = join(projectPath, ".cursor", "mcp.json");
  const cfg = readJsonOr(path, {});
  if (cfg === null) {
    console.error(`  ${path}: SKIPPED \u2014 existing file is not valid JSON. Fix or remove it, then re-run setup; refusing to overwrite user config.`);
    return;
  }
  if (!cfg.mcpServers) cfg.mcpServers = {};
  if (cfg.mcpServers[OLD_BIN]?.command === OLD_BIN) delete cfg.mcpServers[OLD_BIN];
  cfg.mcpServers[MCP_SERVER] = { command: serve.command, args: [...serve.args, "--workspace", projectPath] };
  writeJsonAtomic(path, cfg);
}
function writeCursorHooksJson(projectPath, buildHookCommand) {
  if (process.env[ENV.SETUP_FROM_EXTENSION]) return;
  const path = join(projectPath, ".cursor", "hooks.json");
  const cfg = readJsonOr(path, { version: 1 });
  if (cfg === null) {
    console.error(`  ${path}: SKIPPED \u2014 existing file is not valid JSON. Fix or remove it, then re-run setup; refusing to overwrite user config.`);
    return;
  }
  if (!cfg.version) cfg.version = 1;
  if (!cfg.hooks) cfg.hooks = {};
  const hookKinds = ["sessionStart", "preToolUse", "postToolUse", "sessionEnd"];
  const cliHookNames = {
    sessionStart: "session-start",
    preToolUse: "pre-tool-use",
    postToolUse: "post-tool-use",
    sessionEnd: "session-end"
  };
  for (const kind of hookKinds) {
    const existing = cfg.hooks[kind] ?? [];
    const preserved = existing.filter((e) => !isOwnHookCommand(e.command));
    const fresh = {
      command: `${buildHookCommand(cliHookNames[kind], projectPath)} --ide cursor`,
      type: "command",
      timeout: HOOK_TIMEOUT_MS[kind],
      ...kind === "preToolUse" ? { failClosed: true } : {}
    };
    cfg.hooks[kind] = [...preserved, fresh];
  }
  writeJsonAtomic(path, cfg);
}
var RULE_FRONTMATTER = `---
name: ${BIN}
description: ${PRODUCT} tools and safety reminders for Cursor
alwaysApply: true
---
`;
var RULE_BODY = `## ${PRODUCT}

Only the user turns this on or off. Don't run \`${BIN} init\` yourself.

### Tools
- \`recall\` finds approved rules and decisions. Use it before a choice that may be settled already.
- \`propose\` suggests a rule, decision or gotcha. It has no effect until the user accepts it.
- \`handoff\` notes where the session stopped.
- Only the user can change safety rules.
`;
function writeCursorRulesMdc(projectPath, _isWorkspace) {
  const path = join(projectPath, ".cursor", "rules", `${FILES}.mdc`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, RULE_FRONTMATTER + "\n" + RULE_BODY, "utf-8");
}
export {
  writeCursorHooksJson,
  writeCursorMcpJson,
  writeCursorRulesMdc
};
