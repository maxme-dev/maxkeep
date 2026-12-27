/**
 * The audit queue: one line per finished session that still needs an audit.
 *
 * Adding to the queue starts nothing. A session is listed once, however many
 * times it is offered, so a session that cannot be audited is never offered
 * to a worker again on every server start.
 */

import { join } from "node:path";
import { STORAGE_DIR } from "../brand.js";
import { appendLine, readSafe } from "../storage/engine.js";
import { attachClaudeSession, closeSession, createSession, findOrphanSessions, loadSession } from "../storage/sessions.js";

export interface QueueEntry {
  sessionId: string;
  queuedAt: string;
  /** Why it was queued, e.g. "ended" or "found-at-start". */
  reason: string;
}

export function queuePath(projectPath: string): string {
  return join(projectPath, STORAGE_DIR, "queue", "sessions.jsonl");
}

/** The queue, oldest first, one entry per session. Unreadable lines are skipped. */
export function readQueue(projectPath: string): QueueEntry[] {
  const seen = new Set<string>();
  const entries: QueueEntry[] = [];
  for (const line of readSafe(queuePath(projectPath)).split("\n")) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line) as QueueEntry;
      if (typeof entry.sessionId !== "string" || seen.has(entry.sessionId)) continue;
      seen.add(entry.sessionId);
      entries.push(entry);
    } catch {}
  }
  return entries;
}

/** Add a session to the queue. Returns false if it is already there. */
export function queueSession(projectPath: string, sessionId: string, reason: string): boolean {
  if (readQueue(projectPath).some(e => e.sessionId === sessionId)) return false;
  const entry: QueueEntry = { sessionId, queuedAt: new Date().toISOString(), reason };
  appendLine(queuePath(projectPath), JSON.stringify(entry));
  return true;
}

/**
 * Close a session and queue it. One that was already audited, because it was
 * resumed after a crash, is queued under a new id: its old one is spent, and
 * what was said since would never be read.
 */
export function queueEndedSession(projectPath: string, sessionId: string): void {
  const session = loadSession(projectPath, sessionId);
  let id = sessionId;
  if (session?.auditedAt) {
    id = createSession(projectPath).id;
    for (const ref of session.claudeSessions ?? []) attachClaudeSession(projectPath, id, ref);
  }
  queueSession(projectPath, id, "ended");
  closeSession(projectPath, id);
}

/**
 * Queue finished sessions that never reached the queue, because a crash or a
 * killed process skipped the hook that adds them. Returns the ids newly added.
 */
export function queueOrphanSessions(projectPath: string, skip: ReadonlySet<string> = new Set()): string[] {
  const queued = new Set(readQueue(projectPath).map(e => e.sessionId));
  const added: string[] = [];
  for (const orphan of findOrphanSessions(projectPath)) {
    if (skip.has(orphan.id) || queued.has(orphan.id)) continue;
    if (queueSession(projectPath, orphan.id, "found-at-start")) added.push(orphan.id);
  }
  return added;
}
