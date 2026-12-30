/**
 * Works through the audit queue: reads each waiting session with the auditor
 * and adds what it proposes to the inbox. Memory itself is never changed here.
 */

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { STORAGE_DIR } from "../brand.js";
import { appendLine, readSafe } from "../storage/engine.js";
import { closeSession, isPidAlive, isRetryableError, loadSession, markAudited } from "../storage/sessions.js";
import { auditSession, type SessionAudit } from "./audit-session.js";
import type { CheckedProposal } from "./check-proposals.js";
import { addToInbox, readLines, type InboxProposal } from "./inbox.js";
import { queueOrphanSessions, readQueue } from "./queue.js";
import { isCodexSession } from "./transcript-copy.js";
import type { ClaudeSessionRef } from "../types.js";

export const MAX_ATTEMPTS = 2;
export const DEFAULT_BUDGET_USD = 5;
/** A lock this old is a leftover, even if its process id is in use again. */
const LOCK_STALE_MS = 6 * 60 * 60_000;

/** The session files that can be read, and why there are none. */
export function readableFiles(refs: ClaudeSessionRef[]): { readable: ClaudeSessionRef[]; reason: string } {
  const known = refs.filter((r) => ["claude-code", "codex"].includes(r.ide ?? "claude-code"));
  const there = known.filter((r) => existsSync(r.transcriptPath));
  const readable = there.filter((r) => r.ide !== "codex" || isCodexSession(readFileSync(r.transcriptPath, "utf-8")));
  const reason = !refs.length ? "no session file is known" : !known.length ? "only sessions of Claude Code and Codex can be read"
    : !there.length ? "the session file is gone" : "this version of Codex wrote it in a form that can't be read";
  return { readable, reason };
}

/** One line per step, so a run that is killed still leaves its attempt behind. */
interface Step {
  sessionId: string;
  at: string;
  /** `postponed`: the login, a limit or the network failed, not the session. Gives the attempt back. */
  status: "started" | "done" | "failed" | "postponed" | "skipped";
  reason?: string;
  model?: string;
  costUsd?: number;
  proposals?: number;
  dropped?: Array<{ title: string; reason: string }>;
  /** Per Claude session, the last line read, so a resumed session continues there. */
  readTo?: Record<string, number>;
}

export interface QueueReport {
  /** Sessions that were waiting when the run started. */
  waiting: number;
  audited: number;
  failed: number;
  skipped: number;
  /** Still waiting after the run. A failed session waits for its second attempt. */
  left: number;
  proposals: number;
  dropped: number;
  costUsd: number;
  /** Why the run ended before the queue was empty. */
  stopped?: string;
}

export const stepsPath = (projectPath: string) => join(projectPath, STORAGE_DIR, "queue", "steps.jsonl");
const lockPath = (projectPath: string) => join(projectPath, STORAGE_DIR, "queue", "run.lock");

export interface RunOptions {
  model?: string;
  budgetUsd?: number;
  limit?: number;
  log?: (line: string) => void;
  audit?: (transcriptPath: string, opts: { model?: string; afterLine?: number }) => Promise<SessionAudit>;
}

export async function runQueue(projectPath: string, opts: RunOptions = {}): Promise<QueueReport> {
  const unlock = lockQueue(projectPath);
  try {
    return await run(projectPath, opts);
  } finally {
    unlock();
  }
}

async function run(projectPath: string, opts: RunOptions): Promise<QueueReport> {
  const log = opts.log ?? (() => {});
  const audit = opts.audit ?? auditSession;
  const budget = opts.budgetUsd ?? DEFAULT_BUDGET_USD;
  queueOrphanSessions(projectPath);
  const waiting = waitingSessions(projectPath);
  const report: QueueReport = { waiting: waiting.length, audited: 0, failed: 0, skipped: 0, left: 0, proposals: 0, dropped: 0, costUsd: 0 };
  const step = (sessionId: string, s: Omit<Step, "sessionId" | "at">) => addStep(projectPath, sessionId, s);

  let tried = 0;
  for (const id of waiting) {
    if (opts.limit !== undefined && tried >= opts.limit) { report.stopped = `the limit of ${opts.limit} session(s)`; break; }
    if (report.costUsd >= budget) { report.stopped = `the budget of $${budget}`; break; }

    const refs = loadSession(projectPath, id)?.claudeSessions ?? [];
    const { readable, reason } = readableFiles(refs);
    if (readable.length === 0) {
      step(id, { status: "skipped", reason });
      report.skipped++;
      log(`${id.slice(0, 8)}  skipped: ${reason}`);
      continue;
    }

    tried++;
    step(id, { status: "started" });
    try {
      const done = { costUsd: 0, proposals: 0, model: "", dropped: [] as Array<{ title: string; reason: string }>, readTo: {} as Record<string, number> };
      const found: InboxProposal[] = [];
      const already = readTo(projectPath);
      for (const ref of readable) {
        const result = await audit(ref.transcriptPath, { model: opts.model, afterLine: already[ref.id] ?? 0 });
        report.costUsd += result.costUsd;
        done.costUsd += result.costUsd;
        done.model = result.model;
        done.readTo[ref.id] = result.lastLine;
        done.dropped.push(...result.dropped.map(({ title, reason }) => ({ title, reason })));
        found.push(...asProposals(result.kept, ref.id, result.model));
      }
      addToInbox(projectPath, found);
      done.proposals = found.length;
      finishSession(projectPath, id, done);
      report.audited++;
      report.proposals += found.length;
      report.dropped += done.dropped.length;
      log(`${id.slice(0, 8)}  ${found.length} proposals, $${done.costUsd.toFixed(2)}`);
    } catch (err) {
      const reason = (err as Error).message.split("\n")[0].slice(0, 300);
      if (notTheSessionsFault(reason)) {
        step(id, { status: "postponed", reason });
        report.stopped = reason;
        log(`${id.slice(0, 8)}  postponed: ${reason}`);
        break;
      }
      step(id, { status: "failed", reason });
      report.failed++;
      log(`${id.slice(0, 8)}  failed: ${reason}`);
    }
  }
  report.left = waitingSessions(projectPath).length;
  return report;
}

export function addStep(projectPath: string, sessionId: string, s: Omit<Step, "sessionId" | "at">): void {
  appendLine(stepsPath(projectPath), JSON.stringify({ sessionId, at: new Date().toISOString(), ...s } satisfies Step));
}

export function finishSession(projectPath: string, id: string, result: Omit<Step, "sessionId" | "at" | "status">): void {
  addStep(projectPath, id, { status: "done", ...result });
  if (!loadSession(projectPath, id)?.closedAt) closeSession(projectPath, id);
  markAudited(projectPath, id);
}

function asProposals(kept: CheckedProposal[], claudeId: string, model?: string): InboxProposal[] {
  const proposedAt = new Date().toISOString();
  return kept.map((p) => ({ id: randomUUID(), source: "audit" as const, session: claudeId, proposedAt, ...(model ? { model } : {}), ...p }));
}

/** Adds checked proposals to the inbox. Returns how many. */
export function toInbox(projectPath: string, kept: CheckedProposal[], claudeId: string): number {
  addToInbox(projectPath, asProposals(kept, claudeId));
  return kept.length;
}

/** Queued sessions with no result yet and an attempt left, oldest first. */
export function waitingSessions(projectPath: string): string[] {
  const attempts = new Map<string, number>();
  const finished = new Set<string>();
  for (const s of readSteps(projectPath)) {
    if (s.status === "started") attempts.set(s.sessionId, (attempts.get(s.sessionId) ?? 0) + 1);
    if (s.status === "postponed") attempts.set(s.sessionId, (attempts.get(s.sessionId) ?? 0) - 1);
    if (s.status === "done" || s.status === "skipped") finished.add(s.sessionId);
  }
  return readQueue(projectPath).map((e) => e.sessionId).filter((id) => !finished.has(id) && (attempts.get(id) ?? 0) < MAX_ATTEMPTS);
}

export function readTo(projectPath: string): Record<string, number> {
  return Object.assign({}, ...readSteps(projectPath).map((s) => s.readTo ?? {}));
}

const readSteps = (projectPath: string) => readLines<Step>(stepsPath(projectPath));

/** The next session would fail the same way, so the run stops and nobody loses an attempt. */
function notTheSessionsFault(reason: string): boolean {
  return isRetryableError(reason) || /usage limit|hit your .{0,20}limit|credit balance|log ?in|logged in|authenticat|not installed|\b(?:401|50[0-4]|529)\b/i.test(reason);
}

/** One audit at a time per project. Returns what releases it. */
export function lockQueue(projectPath: string): () => void {
  const path = lockPath(projectPath);
  mkdirSync(dirname(path), { recursive: true });
  for (let retry = true; ; retry = false) {
    try {
      const fd = openSync(path, "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return () => rmSync(path, { force: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const pid = Number(readSafe(path));
      if (!retry || (isPidAlive(pid) && Date.now() - statSync(path).mtimeMs < LOCK_STALE_MS)) {
        throw new Error(`Another audit is running for this project (process ${pid}).`);
      }
      rmSync(path, { force: true });
    }
  }
}
