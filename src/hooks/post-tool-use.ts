/**
 * PostToolUse hook — runs after Edit/Write tool calls.
 *
 * Tracks filesChanged in session metadata, and attaches the IDE's session
 * (id + transcript_path from the hook event) to the current app session
 * so the LLM auditor can later read the full transcript.
 *
 * Input: JSON on stdin from the IDE's hooks system. Stdin shape varies by
 * IDE (Claude Code vs Cursor); the adapter in src/hooks/adapters/ handles
 * the per-IDE field renames before the handler core runs.
 *
 * Session ID: read from `<storage>/active-sessions/<ide-session-id>.txt`
 * (written by MCP server / earlier hooks), NOT from the IDE's session id
 * directly (which is a different ID space).
 */

import { ENV, STORAGE_DIR } from "../brand.js";
import { trackFileChanged, ensureAppSessionForClaude } from "../storage/sessions.js";
import { isOn } from "../storage/turned-on.js";
import type { IdeKind } from "../types.js";
import { claudeCodeInputAdapter } from "./adapters/claude-code.js";
import { cursorInputAdapter } from "./adapters/cursor.js";
import { codexInputAdapter } from "./adapters/codex.js";
import type { HookInputAdapter, NormalizedHookEvent } from "./adapters/types.js";

function inputAdapterFor(ide: IdeKind): HookInputAdapter {
  if (ide === "cursor") return cursorInputAdapter;
  if (ide === "codex") return codexInputAdapter;
  return claudeCodeInputAdapter;
}

function handlePostToolUse(workspacePath: string, event: NormalizedHookEvent): void {
  const tool_name = event.toolName ?? "";
  const tool_input = (event.toolInput ?? {}) as Record<string, any>;

  if (!isOn(workspacePath)) return;

  // Ensure the app session exists for this Claude session_id (lazy creation).
  // Without session_id we cannot route this hook call — silently skip.
  if (!event.sessionId || !event.transcriptPath) return;

  const appSessionId = ensureAppSessionForClaude(
    workspacePath,
    event.sessionId,
    event.transcriptPath,
    undefined,
    event.ide,
  );

  // filesChanged tracking only for mutation tools
  if (!["Edit", "Write", "NotebookEdit"].includes(tool_name)) return;

  // Codex's apply_patch may touch several files in one call — the adapter
  // lists them in event.filePaths. Claude Code / Cursor name one file.
  const single = tool_input.file_path || tool_input.path;
  const paths = event.filePaths ?? (typeof single === "string" && single ? [single] : []);
  for (const filePath of paths) {
    if (filePath.includes(STORAGE_DIR)) continue;
    trackFileChanged(workspacePath, appSessionId, filePath);
  }
}

/**
 * CLI entry point - reads JSON from stdin.
 * @param workspacePath - from --workspace CLI flag
 * @param ide - from --ide CLI flag (defaults to "claude-code")
 */
export async function runPostToolUseHook(workspacePath?: string, ide: IdeKind = "claude-code"): Promise<void> {
  // Skip entirely when we are running inside a subclaude audit worker
  // (see agent-options env: { ...process.env, ENV.SKIP_HOOKS: "1" }).
  // Without this early exit, every tool call the auditor makes would spawn
  // a ghost app session via ensureAppSessionForClaude (Bug F from PR#6).
  if (process.env[ENV.SKIP_HOOKS] === "1") return;

  try {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const raw = JSON.parse(Buffer.concat(chunks).toString("utf-8"));

    // Resolve workspace path: explicit --workspace flag > stdin
    // workspace_roots[0] > process.cwd(). See pre-tool-use.ts for rationale.
    if (!workspacePath) {
      const roots = (raw as { workspace_roots?: unknown })?.workspace_roots;
      if (Array.isArray(roots) && typeof roots[0] === "string") {
        workspacePath = roots[0];
      } else {
        workspacePath = process.cwd();
      }
    }
    if (!workspacePath) return;

    const event = inputAdapterFor(ide).parse(raw, "postToolUse");
    handlePostToolUse(workspacePath, event);
  } catch {
    // Hook failures must be silent: this is bookkeeping, not a safety check.
  }
}
