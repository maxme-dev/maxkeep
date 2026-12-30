/**
 * PreToolUse hook - HARD safety enforcement.
 *
 * Intercepts tool calls BEFORE execution and blocks violations.
 * Uses checkCommand and checkFilePath from storage/safety.ts.
 *
 * IDE-specific stdin/stdout shapes are handled by adapters in
 * src/hooks/adapters/*. The safety-checking core in handlePreToolUse is
 * IDE-agnostic — it consumes a NormalizedHookEvent and emits a deny
 * verdict that the calling IDE adapter formats correctly.
 */

import { BIN, ENV, NAMES, PRODUCT } from "../brand.js";
import { defaultRules, loadMergedSafetyRules, checkCommand, checkFilePath } from "../storage/safety.js";
import { isOn, projectAt } from "../storage/turned-on.js";
import { readConfig } from "../storage/config.js";
import { ensureAppSessionForClaude, readClaudeSessionMapping } from "../storage/sessions.js";
import { logSafetyBlock } from "../storage/worklog.js";
import { runsOwnCommand } from "../utils/own-command.js";
import { checkToolWrite, protectedPlaces } from "../utils/self-protection.js";
import { detectWorkspace } from "../utils/workspace-detector.js";
import { dirname, join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import type { IdeKind, SafetyRules } from "../types.js";
import type { SafetyVerdict } from "../storage/safety.js";
import { claudeCodeInputAdapter, claudeCodeOutputAdapter } from "./adapters/claude-code.js";
import { cursorInputAdapter, cursorOutputAdapter } from "./adapters/cursor.js";
import { codexInputAdapter, codexOutputAdapter } from "./adapters/codex.js";
import { hookInput } from "./hook-input.js";
import type { DenyResult, HookInputAdapter, HookOutputAdapter, NormalizedHookEvent } from "./adapters/types.js";
import { inApp, terminalLine } from "../utils/how-to-run.js";
import { hostApp } from "../utils/ide-detect.js";

function adaptersFor(ide: IdeKind): { input: HookInputAdapter; output: HookOutputAdapter } {
  if (ide === "cursor") return { input: cursorInputAdapter, output: cursorOutputAdapter };
  if (ide === "codex") return { input: codexInputAdapter, output: codexOutputAdapter };
  return { input: claudeCodeInputAdapter, output: claudeCodeOutputAdapter };
}

function deny(reason: string, output: HookOutputAdapter): number {
  return emit(output.emitDeny(reason, "preToolUse"));
}

function emit(result: DenyResult): number {
  process.stdout.write(result.stdout);
  return result.exitCode;
}

/**
 * Walk up from a file path looking for the nearest git repo root.
 * Stops at the workspace boundary. Returns the workspace itself if no
 * containing repo is found (falls back to workspace-level rules).
 */
function findContainingRepo(filePath: string, workspaceRoot: string): string {
  let dir = resolve(filePath);
  // If it's a file (not a directory), start from its directory
  try {
    const stat = existsSync(dir);
    if (!stat) {
      // Path doesn't exist yet (e.g. a file about to be written) — use parent
      dir = dirname(dir);
    }
  } catch {
    dir = dirname(dir);
  }

  const rootResolved = resolve(workspaceRoot);
  while (dir.startsWith(rootResolved) && dir !== rootResolved) {
    if (existsSync(join(dir, ".git"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return rootResolved;
}

/** The plugin's subagent that reads finished sessions. */
const READER = "session-reader";

/** What to tell an agent that tried a command which is for a person. */
function onlyTheUser(command: string): string {
  if (command.startsWith("/")) return `Only the user can run this, by typing ${command} in Claude Code.`;
  const args = command.slice(BIN.length + 1);
  if (args === "serve") return "Only the user can run this. Claude Code starts the server itself.";
  const typed = inApp(args.split(" ").slice(0, /^(?:personal|retire|automatic) /.test(args) ? 2 : 1).join(" "));
  return typed ? `Only the user can run this. Ask them to type ${typed.how} ${typed.app}.` : `Only the user can run this. Ask them to run it in their own terminal: ${terminalLine(args)}`;
}

/** The gate's answer for one tool call. Reads the rules, changes nothing. */
export function decide(sessionOrigin: string, event: NormalizedHookEvent): SafetyVerdict {
  const tool_name = event.toolName ?? "";
  const tool_input = (event.toolInput ?? {}) as Record<string, any>;

  // Determine if the session origin is a workspace (multi-repo) or a single repo.
  // For multi-repo workspaces, safety rules are merged from workspace-level +
  // the specific repo being touched. For single repos, only one level exists.
  const workspaceInfo = detectWorkspace(sessionOrigin);
  const isWorkspace = workspaceInfo.type !== "single";
  const workspaceRoot = isWorkspace ? sessionOrigin : undefined;

  // Resolve the target repo for file-based tool calls. For Bash we use the
  // workspace-level rules (commands are not tied to a specific repo).
  // Only a project that is turned on brings rules and settings. `hook test` also
  // asks for other folders, and a workspace may hold a repo that was only cloned.
  const on = isOn(sessionOrigin);
  function loadRulesForFile(filePath: string): SafetyRules {
    if (!on) return defaultRules();
    if (!isWorkspace) return loadMergedSafetyRules(sessionOrigin);
    const repo = findContainingRepo(filePath, workspaceRoot!);
    return loadMergedSafetyRules(isOn(repo) ? repo : sessionOrigin, workspaceRoot);
  }

  function loadRulesForBash(): SafetyRules {
    return on ? loadMergedSafetyRules(sessionOrigin, workspaceRoot) : defaultRules();
  }

  // The app's own files and commands first: no rule in rules.yaml can lift this.
  const projects = [sessionOrigin, ...(isWorkspace ? workspaceInfo.projects.map((p) => resolve(sessionOrigin, p.path)) : [])];
  const cwd = typeof event.raw.cwd === "string" && event.raw.cwd ? event.raw.cwd : sessionOrigin;
  const ownCommand = typeof tool_input.command === "string" && !event.filePaths ? runsOwnCommand(tool_input.command) : null;
  const own: SafetyVerdict = ownCommand
    ? { allowed: false, reason: onlyTheUser(ownCommand) }
    : checkToolWrite({ tool: tool_name, input: tool_input, cwd, places: protectedPlaces(projects), filePaths: event.filePaths });

  if (!own.allowed) return own;

  const ownTool = NAMES.some((n) => tool_name.includes(n));
  // Reading finished sessions is for the user to start, with the plugin's command.
  const starts = (tool_name === "Agent" || tool_name === "Task") && new RegExp(`(?:^|:)${READER}$`).test(String(tool_input.subagent_type ?? ""));
  const reads = /^mcp__.*__(?:read_session|submit_proposals)$/.test(tool_name) && ownTool && !NAMES.some((n) => event.raw.agent_type === `${n}:${READER}`);
  // In Codex the agent passes on what the person typed, and the server checks that they did.
  if (/^mcp__.*__user_form$/.test(tool_name) && ownTool && event.ide !== "codex") return { allowed: false, reason: hostApp() !== "claude-code" ? `Only the user can open this form, and only in Claude Code. Here, ask them to run this in their own terminal: ${terminalLine("review")}` : `Only the user can open this form, by typing /${BIN}:review, /${BIN}:start, /${BIN}:off, /${BIN}:personal, /${BIN}:automatic or /${BIN}:retire.` };
  if (starts || reads) return { allowed: false, reason: `Only the user can start reading finished sessions, by typing /${BIN}:dream in Claude Code.` };

  switch (tool_name) {
    case "Bash": {
      const command = (tool_input.command as string) ?? "";
      const rules = loadRulesForBash();
      return checkCommand(rules, command, { cwd, commitTag: readConfig(on ? sessionOrigin : homedir()).commitTag });
    }
    case "Read":
    case "Glob":
    case "Grep": {
      const filePath = (tool_input.file_path || tool_input.path) as string;
      if (filePath) {
        const rules = loadRulesForFile(filePath);
        return checkFilePath(rules, filePath, "read");
      }
      break;
    }
    case "Edit":
    case "Write":
    case "NotebookEdit": {
      // Codex reports every file of an apply_patch call in event.filePaths;
      // Claude Code and Cursor name exactly one file in tool_input. Check
      // each path — the first denial wins.
      const single = (tool_input.file_path || tool_input.notebook_path || tool_input.path) as string | undefined;
      const paths = event.filePaths ?? (single ? [single] : []);
      for (const filePath of paths) {
        const rules = loadRulesForFile(filePath);
        const verdict = checkFilePath(rules, filePath, "write");
        if (!verdict.allowed) return verdict;
      }
      break;
    }
  }
  return { allowed: true };
}

function handlePreToolUse(
  sessionOrigin: string,
  event: NormalizedHookEvent,
  output: HookOutputAdapter,
): number {
  const tool_name = event.toolName ?? "";
  const tool_input = (event.toolInput ?? {}) as Record<string, any>;

  if (!isOn(sessionOrigin)) return 0;

  // Ensure an app session exists for this Claude session (lazy creation).
  // The first hook call with a given Claude session_id creates the app
  // session and writes the mapping file. Subsequent calls for the same
  // Claude session reuse the mapping. This is how multi-window isolation
  // works: each VS Code window has its own Claude session_id → its own
  // the app session → no last-writer-wins on a shared pointer file.
  //
  // We do this in PreToolUse (not only PostToolUse) so the app session
  // exists before any safety denial — we want the audit trail even for
  // blocked tool calls.
  // This is bookkeeping, so its failure must not block the call.
  if (event.sessionId && event.transcriptPath) {
    try {
      ensureAppSessionForClaude(sessionOrigin, event.sessionId, event.transcriptPath, tool_name, event.ide);
    } catch (err) {
      process.stderr.write(`${PRODUCT}: could not record the session: ${(err as Error).message}\n`);
    }
  }

  const verdict = decide(sessionOrigin, event);

  if (!verdict.allowed) {
    // Log safety block to worklog for audit trail
    try {
      const mapping = event.sessionId ? readClaudeSessionMapping(sessionOrigin, event.sessionId) : null;
      const appSessionId = mapping ?? "unknown";
      const target = tool_name === "Bash"
        ? (tool_input.command as string ?? "").slice(0, 120)
        : ((tool_input.file_path || tool_input.path) as string | undefined)
          ?? (event.filePaths ?? []).join(",");
      logSafetyBlock(sessionOrigin, appSessionId, tool_name, target, verdict.ask ? "ask" : "safety_rule", verdict.reason);
    } catch {}
    return verdict.ask ? emit(output.emitAsk(verdict.reason, "preToolUse")) : deny(verdict.reason, output);
  }
  return 0;
}

/**
 * CLI entry point - reads JSON from stdin.
 * @param workspacePath - from --workspace CLI flag
 * @param ide - from --ide CLI flag (defaults to "claude-code")
 */
export async function runPreToolUseHook(workspacePath?: string, ide: IdeKind = "claude-code"): Promise<void> {
  // Subclaude audit workers run with
  // ENV.SKIP_HOOKS=1 in their environment. Their tool calls trigger any
  // PreToolUse hooks that may still be registered (via .claude/settings.json
  // or other means) — each such fire would call ensureAppSessionForClaude
  // and create a short-lived "ghost" the app session for the subclaude. Early-
  // exit here breaks that recursion and leaves the main session's the app
  // bookkeeping intact.
  if (process.env[ENV.SKIP_HOOKS] === "1") return;

  const { input, output } = adaptersFor(ide);
  try {
    const raw = JSON.parse(await hookInput());

    // Resolve workspace path. Precedence: explicit --workspace flag > stdin
    // workspace_roots[0] (Cursor common-base field, present in every event)
    // > process.cwd() (last-resort fallback). User-level hooks installed by
    // the VS Code extension at ~/.cursor/hooks.json cannot hard-code a
    // workspace path because they apply machine-wide, so they omit the flag
    // and rely on stdin instead.
    if (!workspacePath) {
      const roots = (raw as { workspace_roots?: unknown })?.workspace_roots;
      workspacePath = Array.isArray(roots) && typeof roots[0] === "string" ? roots[0] : process.cwd();
    }

    process.exitCode = handlePreToolUse(workspacePath, input.parse(raw, "preToolUse"), output);
  } catch (err) {
    // A gate that cannot check must not wave things through.
    process.exitCode = deny(gateFailure(err), output);
  }
}

/** `hook test`: the answer for a shell command and the rule behind it, without running or recording anything. */
export function explainCommand(command: string, cwd: string): string {
  const project = projectAt(cwd);

  let verdict: SafetyVerdict;
  try {
    verdict = decide(project ?? cwd, { kind: "preToolUse", ide: "claude-code", toolName: "Bash", toolInput: { command }, raw: { cwd } });
  } catch (err) {
    verdict = { allowed: false, reason: gateFailure(err) };
  }
  const answer = verdict.allowed ? "allow: no rule matches." : `${verdict.ask ? "ask" : "block"}: ${verdict.reason}`;
  return project ? answer
    : `${answer}\nThis is with the standard rules. The gate is not turned on in ${cwd}, so nothing is checked there.`;
}

/** Why everything is blocked, and the way out, which needs a person. */
export function gateFailure(err: unknown): string {
  return `The safety check failed, so this was not run. ${(err as Error)?.message ?? err}\n` +
    `Do not look for a way around it. Ask the user to fix the cause, or to remove the ${PRODUCT} PreToolUse hook from the project's hook settings.`;
}
