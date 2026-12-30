/**
 * Idempotent writers for Cursor-specific config files.
 *
 * Layout:
 *   .cursor/mcp.json            — Cursor's MCP server registration (mirrors .mcp.json)
 *   .cursor/hooks.json          — sessionStart / preToolUse / postToolUse / sessionEnd commands
 *   .cursor/rules/<bin>.mdc — auto-applied rule (Cursor's CLAUDE.md analogue)
 *
 * All three writers preserve user-added entries on re-run: the merge logic
 * filters out previous <bin> entries by string match on `<bin>` in the
 * command field, then re-adds fresh ones — exactly the pattern
 * configureHooks() uses for `.claude/settings.json`.
 *
 * D-080 forbids writing `.claude/CLAUDE.md`. Cursor's analogue is
 * `.cursor/rules/<rule>.mdc` with YAML frontmatter (`alwaysApply: true`).
 * The body content mirrors the Claude Code template but is reworded for
 * Cursor terminology ("Cursor session" not "Claude session").
 */

import { isOwnHookCommand } from "../utils/own-hooks.js";
import { BIN, ENV, FILES, MCP_SERVER, OLD_BIN, PRODUCT } from "../brand.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const HOOK_TIMEOUT_MS: Record<HookKind, number> = {
  sessionStart: 10,
  preToolUse: 15,
  postToolUse: 10,
  sessionEnd: 120,
};

type HookKind = "sessionStart" | "preToolUse" | "postToolUse" | "sessionEnd";

interface CursorHookEntry {
  command: string;
  type?: "command";
  timeout?: number;
  matcher?: string;
  failClosed?: boolean;
  loop_limit?: number | null;
  [key: string]: unknown;
}

interface CursorHooksFile {
  version?: number;
  hooks?: Partial<Record<HookKind, CursorHookEntry[]>>;
  [key: string]: unknown;
}

interface CursorMcpFile {
  mcpServers?: Record<string, { command: string; args?: string[] }>;
  [key: string]: unknown;
}

/**
 * Read a JSON file, returning `fallback` when it doesn't exist (or is empty)
 * and `null` when it exists but cannot be parsed. Callers MUST treat `null`
 * as "refuse to write": the previous behavior (fall back to `{}` on parse
 * error) silently replaced the user's hand-edited .cursor/mcp.json or
 * hooks.json — destroying their other MCP servers and their own hooks.
 */
function readJsonOr<T extends object>(path: string, fallback: T): T | null {
  if (!existsSync(path)) return fallback;
  try {
    const raw = readFileSync(path, "utf-8");
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJsonAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", "utf-8");
}

/**
 * Write `.cursor/mcp.json`, merging with any existing servers. Cursor reads
 * `.cursor/mcp.json` AND root `.mcp.json` — we always write the Cursor
 * one too, so a repo configured with `--ide=cursor` keeps working even
 * if the user later removes `.mcp.json`.
 *
 * With full paths: an app opened from the Dock may not find `<bin>`. And with the
 * project, because Cursor may start the server in another folder.
 */
export function writeCursorMcpJson(projectPath: string, serve: { command: string; args: string[] }): void {
  // When setup is spawned by the Cursor extension, the extension already
  // registers the MCP server via the cursor.mcp API on every activation.
  // Writing a project-level entry on top of that creates a same-name
  // duplicate whose command is either PATH-dependent (`<bin>` is not on
  // PATH for extension-only users) or pinned to a version-numbered extension
  // dir that goes stale on the next update. Skip the file entirely there.
  if (process.env[ENV.SETUP_FROM_EXTENSION]) return;
  const path = join(projectPath, ".cursor", "mcp.json");
  const cfg = readJsonOr<CursorMcpFile>(path, {});
  if (cfg === null) {
    console.error(`  ${path}: SKIPPED — existing file is not valid JSON. Fix or remove it, then re-run setup; refusing to overwrite user config.`);
    return;
  }
  if (!cfg.mcpServers) cfg.mcpServers = {};
  if (cfg.mcpServers[OLD_BIN]?.command === OLD_BIN) delete cfg.mcpServers[OLD_BIN];
  cfg.mcpServers[MCP_SERVER] = { command: serve.command, args: [...serve.args, "--workspace", projectPath] };
  writeJsonAtomic(path, cfg);
}

/**
 * Write `.cursor/hooks.json` with four event arrays. Each entry uses
 * `buildHookCommand()` with `--ide cursor` appended so the hook
 * subprocess can pick the right adapter without re-detecting.
 *
 * Idempotency: existing entries whose command contains "<bin>" are
 * dropped before re-insert; user-added entries are preserved verbatim.
 */
export function writeCursorHooksJson(
  projectPath: string,
  buildHookCommand: (hookName: string, projectPath: string) => string,
): void {
  // Extension installs user-level hooks (~/.cursor/hooks.json) itself and
  // rewrites them on every activation. A project-level copy written here
  // would (a) double-fire every hook and (b) embed the setup-time absolute
  // path of a version-numbered extension dir that nothing ever rewrites.
  if (process.env[ENV.SETUP_FROM_EXTENSION]) return;
  const path = join(projectPath, ".cursor", "hooks.json");
  const cfg = readJsonOr<CursorHooksFile>(path, { version: 1 });
  if (cfg === null) {
    console.error(`  ${path}: SKIPPED — existing file is not valid JSON. Fix or remove it, then re-run setup; refusing to overwrite user config.`);
    return;
  }
  if (!cfg.version) cfg.version = 1;
  if (!cfg.hooks) cfg.hooks = {};

  const hookKinds: HookKind[] = ["sessionStart", "preToolUse", "postToolUse", "sessionEnd"];
  const cliHookNames: Record<HookKind, string> = {
    sessionStart: "session-start",
    preToolUse: "pre-tool-use",
    postToolUse: "post-tool-use",
    sessionEnd: "session-end",
  };

  for (const kind of hookKinds) {
    const existing = cfg.hooks[kind] ?? [];
    const preserved = existing.filter((e) => !isOwnHookCommand(e.command));
    const fresh: CursorHookEntry = {
      command: `${buildHookCommand(cliHookNames[kind], projectPath)} --ide cursor`,
      type: "command",
      timeout: HOOK_TIMEOUT_MS[kind],
      ...(kind === "preToolUse" ? { failClosed: true } : {}),
    };
    cfg.hooks[kind] = [...preserved, fresh];
  }

  writeJsonAtomic(path, cfg);
}

const RULE_FRONTMATTER = `---
name: ${BIN}
description: ${PRODUCT} tools and safety reminders for Cursor
alwaysApply: true
---
`;

const RULE_BODY = `## ${PRODUCT}

Only the user turns this on or off. Don't run \`${BIN} init\` yourself.

### Tools
- \`recall\` finds approved rules and decisions. Use it before a choice that may be settled already.
- \`propose\` suggests a rule, decision or gotcha. It has no effect until the user accepts it.
- \`handoff\` notes where the session stopped.
- Only the user can change safety rules.
`;

/**
 * Write `.cursor/rules/<bin>.mdc` (Cursor's auto-applied rule format).
 * Always overwrites — the rule body is canonical and small. Frontmatter
 * `alwaysApply: true` makes Cursor inject this content into every chat
 * session's system context.
 */
export function writeCursorRulesMdc(projectPath: string, _isWorkspace: boolean): void {
  const path = join(projectPath, ".cursor", "rules", `${FILES}.mdc`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, RULE_FRONTMATTER + "\n" + RULE_BODY, "utf-8");
}
