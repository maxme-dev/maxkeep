/**
 * Worklog - append-only JSONL event log.
 *
 * Location: <storage>/worklog.jsonl
 * Format: one JSON event per line, newest last.
 */

import { STORAGE_DIR } from "../brand.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { appendLine, pathExists } from "./engine.js";
import type { WorklogEvent, WorklogEventType } from "../types.js";

const WORKLOG_FILE = "worklog.jsonl";

function worklogPath(projectPath: string): string {
  return join(projectPath, STORAGE_DIR, WORKLOG_FILE);
}

/**
 * Append an event to the worklog.
 */
export function logEvent(
  projectPath: string,
  type: WorklogEventType,
  sessionId: string,
  data: Record<string, unknown> = {},
): void {
  const event: WorklogEvent = {
    timestamp: new Date().toISOString(),
    type,
    sessionId,
    data,
  };
  appendLine(worklogPath(projectPath), JSON.stringify(event));
}

/**
 * Read worklog events, newest first.
 */
export function readWorklog(
  projectPath: string,
  opts?: { limit?: number; type?: WorklogEventType },
): WorklogEvent[] {
  const path = worklogPath(projectPath);
  if (!pathExists(path)) return [];

  const lines = readFileSync(path, "utf-8").trim().split("\n").filter(Boolean);
  let events: WorklogEvent[] = lines
    .map(line => { try { return JSON.parse(line); } catch { return null; } })
    .filter((e): e is WorklogEvent => e !== null);

  if (opts?.type) events = events.filter(e => e.type === opts.type);
  events.reverse(); // newest first
  if (opts?.limit) return events.slice(0, opts.limit);
  return events;
}

// --- Convenience loggers ---

export function logSessionStart(projectPath: string, sessionId: string): void {
  logEvent(projectPath, "session_start", sessionId);
}

export function logSafetyBlock(
  projectPath: string, sessionId: string,
  tool: string, target: string, rule: string, reason: string,
): void {
  logEvent(projectPath, "safety_block", sessionId, { tool, target, rule, reason });
}

export function worklogStats(projectPath: string): {
  totalSessions: number;
  totalAudits: number;
  totalCostUsd: number;
  safetyBlocks: Array<{ tool: string; target: string; reason: string; timestamp: string }>;
  recentErrors: Array<{ error: string; timestamp: string }>;
} {
  const events = readWorklog(projectPath);
  let totalSessions = 0;
  let totalAudits = 0;
  let totalCostUsd = 0;
  const safetyBlocks: Array<{ tool: string; target: string; reason: string; timestamp: string }> = [];
  const recentErrors: Array<{ error: string; timestamp: string }> = [];

  for (const e of events) {
    switch (e.type) {
      case "session_start":
        totalSessions++;
        break;
      case "audit_complete":
        totalAudits++;
        totalCostUsd += (e.data.costUsd as number) ?? 0;
        break;
      case "safety_block":
        safetyBlocks.push({
          tool: e.data.tool as string,
          target: e.data.target as string,
          reason: e.data.reason as string,
          timestamp: e.timestamp,
        });
        break;
      case "error":
        recentErrors.push({
          error: e.data.error as string,
          timestamp: e.timestamp,
        });
        break;
    }
  }

  return { totalSessions, totalAudits, totalCostUsd, safetyBlocks, recentErrors: recentErrors.slice(0, 10) };
}
