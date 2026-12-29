/**
 * SessionEnd hook — runs when Claude Code fires the SessionEnd lifecycle event.
 *
 * In practice this hook fires rarely and unreliably (especially in the VS Code
 * extension, where the MCP server is killed without the extension first running
 * SessionEnd — see anthropics/claude-code#1935 and #14760). The MCP server
 * queues its sessions too when it exits, and at its next start it queues the
 * ones both missed. The queue lists each session once.
 *
 * Workspace path: passed via --workspace flag (hardcoded at setup time).
 * Session ID: read from <storage>/active-session (if present).
 */

import { ENV } from "../brand.js";
import {
  ensureAppSessionForClaude,
  readClaudeSessionMapping,
  clearClaudeSessionMapping,
  loadSession,
} from "../storage/sessions.js";
import { queueEndedSession } from "../audit/queue.js";
import { waitingSessions } from "../audit/run-queue.js";
import { loadAuditorMode } from "../utils/auditor-mode.js";
import { isOn } from "../storage/turned-on.js";
import { logMissedLoads } from "./missed-loads.js";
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

function handleSessionEnd(workspacePath: string, event: NormalizedHookEvent): void {
  if (!isOn(workspacePath)) return;

  // Auditor-mode gate (v0.0.3+). When the user has opted into cooperative
  // mode in the Cursor extension sidebar, memories/decisions are saved
  // inline by the agent during chat — no background LLM should
  // fire and burn separately-billed tokens. "off" disables extraction
  // entirely. "background" preserves the historical (CLI-default) flow.
  const auditorMode = loadAuditorMode();
  if (auditorMode !== "background") return;

  // SessionEnd must know which IDE session is ending. If it does not,
  // there is nothing we can safely do — we cannot guess which of possibly
  // several parallel sessions is closing.
  if (!event.sessionId) return;

  // If PreToolUse / PostToolUse already created the app session for this
  // IDE session, we find it via the mapping. If not (e.g. the session only
  // made read-only MCP tool calls), create it now so the audit still runs
  // against whatever filesChanged/worklog we have.
  let appSessionId = readClaudeSessionMapping(workspacePath, event.sessionId);
  // The MCP server may have been first, and cleared the mapping. The session is
  // read from its file later, so once in the queue is enough.
  if (!appSessionId && waitingSessions(workspacePath).some((id) => loadSession(workspacePath, id)?.claudeSessions?.some((r) => r.id === event.sessionId))) return;
  if (!appSessionId && event.transcriptPath) {
    appSessionId = ensureAppSessionForClaude(
      workspacePath,
      event.sessionId,
      event.transcriptPath,
      undefined,
      event.ide,
    );
  }
  if (!appSessionId) return;

  // Only queue it. The audit itself runs later, with the `dream` command.
  queueEndedSession(workspacePath, appSessionId);
  // Clear this IDE session's mapping file — the session is over.
  clearClaudeSessionMapping(workspacePath, event.sessionId);
}

/**
 * CLI entry point — reads JSON from stdin.
 * @param workspacePath - from --workspace CLI flag
 * @param ide - from --ide CLI flag (defaults to "claude-code")
 */
export async function runSessionEndHook(workspacePath?: string, ide: IdeKind = "claude-code"): Promise<void> {
  // Skip entirely when running inside a subclaude audit worker (see
  // agent-options env: { ...process.env, ENV.SKIP_HOOKS: "1" }). Without
  // this, a subclaude that exits mid-audit could trigger SessionEnd against
  // an ephemeral Claude session id and recursively invoke runSessionCleanup
  // on a ghost app session (Bug F from PR#6 E2E).
  if (process.env[ENV.SKIP_HOOKS] === "1") return;

  try {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    let raw: unknown = {};
    try {
      raw = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
    } catch {
      // Empty/invalid stdin is fine — we'll proceed without transcript attachment
    }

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

    const event = inputAdapterFor(ide).parse(raw, "sessionEnd");
    if (ide === "claude-code" && event.sessionId && event.transcriptPath) {
      try { logMissedLoads(workspacePath, event.sessionId, event.transcriptPath); } catch { /* the session still has to be queued */ }
    }
    handleSessionEnd(workspacePath, event);
  } catch {
    // Hook failures must be silent: this is bookkeeping, not a safety check.
  }
}
