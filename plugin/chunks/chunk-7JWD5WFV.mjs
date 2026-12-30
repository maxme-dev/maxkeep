import {
  appendLine,
  pathExists
} from "./chunk-LR3JQIFO.mjs";
import {
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/storage/worklog.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
var WORKLOG_FILE = "worklog.jsonl";
function worklogPath(projectPath) {
  return join(projectPath, STORAGE_DIR, WORKLOG_FILE);
}
function logEvent(projectPath, type, sessionId, data = {}) {
  const event = {
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    type,
    sessionId,
    data
  };
  appendLine(worklogPath(projectPath), JSON.stringify(event));
}
function readWorklog(projectPath, opts) {
  const path = worklogPath(projectPath);
  if (!pathExists(path)) return [];
  const lines = readFileSync(path, "utf-8").trim().split("\n").filter(Boolean);
  let events = lines.map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return null;
    }
  }).filter((e) => e !== null);
  if (opts?.type) events = events.filter((e) => e.type === opts.type);
  events.reverse();
  if (opts?.limit) return events.slice(0, opts.limit);
  return events;
}
function logSessionStart(projectPath, sessionId) {
  logEvent(projectPath, "session_start", sessionId);
}
function logSafetyBlock(projectPath, sessionId, tool, target, rule, reason) {
  logEvent(projectPath, "safety_block", sessionId, { tool, target, rule, reason });
}
function worklogStats(projectPath) {
  const events = readWorklog(projectPath);
  let totalSessions = 0;
  let totalAudits = 0;
  let totalCostUsd = 0;
  const safetyBlocks = [];
  const recentErrors = [];
  for (const e of events) {
    switch (e.type) {
      case "session_start":
        totalSessions++;
        break;
      case "audit_complete":
        totalAudits++;
        totalCostUsd += e.data.costUsd ?? 0;
        break;
      case "safety_block":
        safetyBlocks.push({
          tool: e.data.tool,
          target: e.data.target,
          reason: e.data.reason,
          timestamp: e.timestamp
        });
        break;
      case "error":
        recentErrors.push({
          error: e.data.error,
          timestamp: e.timestamp
        });
        break;
    }
  }
  return { totalSessions, totalAudits, totalCostUsd, safetyBlocks, recentErrors: recentErrors.slice(0, 10) };
}

export {
  logEvent,
  readWorklog,
  logSessionStart,
  logSafetyBlock,
  worklogStats
};
