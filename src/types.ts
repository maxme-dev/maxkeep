/**
 * Shared types for the app MCP server.
 */

// --- Build-time constants (replaced by esbuild define) ---
declare const __VERSION__: string;
export const APP_VERSION: string = typeof __VERSION__ !== "undefined" ? __VERSION__ : "0.0.0-dev";
export const DEFAULT_AUDITOR_MODEL = "claude-sonnet-4-6";
export const DEFAULT_ANALYZE_MODEL = "claude-haiku-5-5";

// --- Workspace ---

export type WorkspaceType =
  | "vscode" | "dotnet" | "jetbrains" | "sublime"
  | "rush" | "pnpm" | "npm" | "yarn" | "lerna" | "nx"
  | "gradle" | "maven" | "submodules" | "multi-git" | "single";

export interface WorkspaceProject {
  path: string;
  name: string;
}

export interface WorkspaceInfo {
  type: WorkspaceType;
  root: string;
  projects: WorkspaceProject[];
  manifestPath: string | null;
}

// --- Decision Log ---

export type EnforceLevel = "required" | "advisory";
export type DecisionStatus = "active" | "superseded" | "deprecated" | "revoked";

export interface Decision {
  id: string;
  slug: string;
  title: string;
  decision: string;
  reasoning: string;
  date: string;
  source: "init-scan" | "session" | "manual" | "preset";
  sessionId: string | null;
  enforce: EnforceLevel | null;
  scope?: string[];
  /** Lifecycle status. Undefined treated as "active" for backward compat. */
  status?: DecisionStatus;
  /** ID of the decision that replaced this one (set when superseded). */
  supersededBy?: string;
  /** IDs of decisions this one replaces (set on the newer decision). */
  supersedes?: string[];
  /** ISO timestamp when revoked. */
  revokedAt?: string;
  /** Reason for revocation. */
  revokedReason?: string;
}

// --- Memory ---

export type MemoryType = "feedback" | "pattern";

export interface Memory {
  slug: string;
  type: MemoryType;
  title: string;
  description: string;
  keywords: string[];
  source: "init-scan" | "session" | "preset" | "manual";
  sessionId: string | null;
  date: string;
  body: string;
  scope?: string[];
}

// --- Safety ---

export interface SafetyRules {
  git: GitRules;
  bash: BashRules;
  filesystem: FilesystemRules;
}

export interface GitRules {
  protectedBranches: string[];
  allowForcePush: boolean;
  allowDirectPushToMain: boolean;
  requirePrForMain: boolean;
}

export interface BashRules {
  allowedPrefixes: string[];
  deniedPrefixes: string[];
  /** Like deniedPrefixes, but the user is asked instead. */
  askedPrefixes: string[];
  deniedCommands: string[];
}

export interface FilesystemRules {
  readOnlyPaths: string[];
  deniedPaths: string[];
}

// --- Worklog ---

export type WorklogEventType =
  | "session_start"
  | "session_end"
  | "session_orphan_audit_queued"
  | "safety_block"
  | "safety_updated"
  | "check_result"
  | "audit_complete"
  | "decision_saved"
  | "decision_superseded"
  | "memory_saved"
  | "error";

export interface WorklogEvent {
  timestamp: string;
  type: WorklogEventType;
  sessionId: string;
  data: Record<string, unknown>;
}

// --- Session ---

/**
 * A Claude Code (or future multi-agent) session attached to an app session.
 * One app session can have multiple attached Claude Code sessions when
 * tester/reviewer sub-agents join in later phases.
 */
export interface ClaudeSessionRef {
  /** Claude Code's own session_id (from hook event input) */
  id: string;
  /** Absolute path to the Claude Code transcript jsonl file */
  transcriptPath: string;
  /** ISO timestamp when this Claude session was first seen in a hook event */
  firstSeen: string;
  /** Role in the app session. Defaults to "main". Reserved for future multi-agent. */
  role?: string;
  /**
   * Which IDE produced this attached session. Optional for backward
   * compatibility with sessions created before Cursor support landed —
   * absent value is interpreted as "claude-code" by readers.
   */
  ide?: IdeKind;
}

/**
 * Which IDE the current session/hook event came from. Used to dispatch the
 * right hook stdin parser, deny-output emitter, and (later) LLM SDK adapter.
 */
export type IdeKind = "claude-code" | "cursor" | "codex";

/**
 * Status of the LLM audit lifecycle on this session. Used to prevent parallel
 * auditors racing on the same session without file locks.
 *
 * Lifecycle:
 *   undefined → "pending" (audit starts, auditStartedAt set)
 *   "pending" → "done"    (audit succeeded, auditFinishedAt + auditedAt set)
 *   "pending" → "failed"  (audit threw, lastAuditError set)
 *
 * A "pending" status older than 15 minutes is considered stale (crashed
 * auditor) and can be retried — this is the simple cross-process recovery
 * that replaces the old pending-audits/ marker files + file lock approach.
 */
export type AuditStatus = "pending" | "done" | "failed";

export interface SessionMeta {
  id: string;
  createdAt: string;
  closedAt: string | null;
  filesChanged: string[];
  /**
   * Absolute path to the directory where the MCP server was running when
   * this session was created. This is the authoritative "session origin"
   * and the parent of the <storage>/ directory that contains this session.
   *
   * Why we store it: an operator (or an agent that picked up the meta.json
   * directly instead of going through context) can look at this field
   * and know exactly which <storage>/ storage this session belongs to. In
   * a multi-repo workspace the workspace root and each child repo each
   * have their own <storage>/, and cwd-relative lookups are ambiguous.
   * `origin` removes the ambiguity: it is always absolute, always points to
   * the correct storage root (origin + "/<storage>"), and never changes
   * after session creation.
   *
   * Optional for backward compat with sessions created before this field
   * was added.
   */
  origin?: string;
  /** PID of the Claude Code process that owns this session. Used by orphan cleanup. Optional for backward compat. */
  pid?: number;
  /** ISO timestamp when LLM session audit completed. Used to dedupe auto-audit vs startup fallback. */
  auditedAt?: string;
  /** Claude Code sessions attached to this app session (populated by hooks). */
  claudeSessions?: ClaudeSessionRef[];
  /** Number of times the auditor has been invoked on this session. Capped by MAX_AUDIT_ATTEMPTS. */
  auditAttempts?: number;
  /** Error message from the most recent failed audit attempt, if any. Cleared on successful audit. */
  lastAuditError?: string;
  /** Audit lifecycle flag. Replaces the old pending-audits/ marker files. */
  auditStatus?: AuditStatus;
  /** ISO timestamp when the current audit attempt started (only meaningful when auditStatus === "pending"). */
  auditStartedAt?: string;
  /** ISO timestamp when the most recent audit attempt finished (success or failure). */
  auditFinishedAt?: string;
  /** True if the agent completed the close checklist (finalize_close called).
   *  When true, the auditor runs in verify-only mode instead of full extraction. */
  agentClosed?: boolean;
}

export interface ProjectConfig {
  /** Model that reads one finished session and proposes entries */
  analyzeModel: string;
  /** Model for the session auditor (extracts memories/decisions/safety at session end) */
  auditorModel: string;
  /** Require the GATE_MARKER tag, with PR number and repo, on git commit and push. */
  commitTag: boolean;
  /** Whether approved entries and their rule files are shared through git. */
  git: "on" | "off";
  /** Folders whose past sessions `recall` never searches. The user's own setting only. */
  historySkip: string[];
}

export const DEFAULT_PROJECT_CONFIG: ProjectConfig = {
  analyzeModel: DEFAULT_ANALYZE_MODEL,
  auditorModel: DEFAULT_AUDITOR_MODEL,
  commitTag: false,
  git: "on",
  historySkip: [],
};

export interface SessionHandoff {
  stoppedAt: string;
  inProgress: string;
  blockers: string;
  next: string;
  dirtyBranches: string;
  /** Enriched fields (optional for backward compat with auditor extraction). */
  sessionId?: string;
  date?: string;
  summary?: string;
  prs?: Array<{ url: string; title: string; status: string }>;
  testResults?: string;
  source?: "agent" | "auditor";
}

// --- Auth ---

/**
 * Authentication mode for LLM agent invocations.
 *
 * - `subscription`: Claude Code OAuth subscription. The factory deletes
 *   ANTHROPIC_API_KEY from the subprocess env so Claude Code doesn't pick
 *   an empty-balance key over OAuth.
 * - `api_key`: Direct ANTHROPIC_API_KEY in env, passed through unchanged.
 * - `cursor_sdk`: Cursor SDK API key issued at cursor.com (Integrations).
 *   The actual key is stored at ~/.config/<bin>/cursor.yaml (chmod 600);
 *   `auth.yaml` only carries the mode flag.
 */
export type AuthMode = "subscription" | "api_key" | "cursor_sdk";

export interface AuthConfig {
  mode: AuthMode;
  chosenAt: string;
}

/**
 * Cursor SDK API key payload, stored separately at
 * ~/.config/<bin>/cursor.yaml so the secret is not co-mingled with
 * the auth-mode flag and can be permission-locked (chmod 600) on its own.
 */
export interface CursorApiKeyConfig {
  apiKey: string;
  chosenAt: string;
}
