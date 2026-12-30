import {
  left_out
} from "./chunk-5WYI5UFI.mjs";
import {
  attachClaudeSession,
  closeSession,
  createSession,
  findOrphanSessions,
  isPidAlive,
  isRetryableError,
  loadSession,
  markAudited
} from "./chunk-DFOMS6PO.mjs";
import {
  addToInbox,
  isCodexSession,
  readLines
} from "./chunk-LYLELYCV.mjs";
import {
  appendLine,
  readSafe
} from "./chunk-LR3JQIFO.mjs";
import {
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/audit/run-queue.ts
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join as join2 } from "node:path";

// src/audit/queue.ts
import { join } from "node:path";
function queuePath(projectPath) {
  return join(projectPath, STORAGE_DIR, "queue", "sessions.jsonl");
}
function readQueue(projectPath) {
  const seen = /* @__PURE__ */ new Set();
  const entries = [];
  for (const line of readSafe(queuePath(projectPath)).split("\n")) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line);
      if (typeof entry.sessionId !== "string" || seen.has(entry.sessionId)) continue;
      seen.add(entry.sessionId);
      entries.push(entry);
    } catch {
    }
  }
  return entries;
}
function queueSession(projectPath, sessionId, reason) {
  if (readQueue(projectPath).some((e) => e.sessionId === sessionId)) return false;
  const entry = { sessionId, queuedAt: (/* @__PURE__ */ new Date()).toISOString(), reason };
  appendLine(queuePath(projectPath), JSON.stringify(entry));
  return true;
}
function queueEndedSession(projectPath, sessionId) {
  const session = loadSession(projectPath, sessionId);
  let id = sessionId;
  if (session?.auditedAt) {
    id = createSession(projectPath).id;
    for (const ref of session.claudeSessions ?? []) attachClaudeSession(projectPath, id, ref);
  }
  queueSession(projectPath, id, "ended");
  closeSession(projectPath, id);
}
function queueOrphanSessions(projectPath, skip = /* @__PURE__ */ new Set()) {
  const queued = new Set(readQueue(projectPath).map((e) => e.sessionId));
  const added = [];
  for (const orphan of findOrphanSessions(projectPath)) {
    if (skip.has(orphan.id) || queued.has(orphan.id)) continue;
    if (queueSession(projectPath, orphan.id, "found-at-start")) added.push(orphan.id);
  }
  return added;
}

// src/audit/run-queue.ts
var MAX_ATTEMPTS = 2;
var DEFAULT_BUDGET_USD = 5;
var LOCK_STALE_MS = 6 * 60 * 6e4;
function readableFiles(refs) {
  const known = refs.filter((r) => ["claude-code", "codex"].includes(r.ide ?? "claude-code"));
  const there = known.filter((r) => existsSync(r.transcriptPath));
  const readable = there.filter((r) => r.ide !== "codex" || isCodexSession(readFileSync(r.transcriptPath, "utf-8")));
  const reason = !refs.length ? "no session file is known" : !known.length ? "only sessions of Claude Code and Codex can be read" : !there.length ? "the session file is gone" : "this version of Codex wrote it in a form that can't be read";
  return { readable, reason };
}
var stepsPath = (projectPath) => join2(projectPath, STORAGE_DIR, "queue", "steps.jsonl");
var lockPath = (projectPath) => join2(projectPath, STORAGE_DIR, "queue", "run.lock");
async function runQueue(projectPath, opts = {}) {
  const unlock = lockQueue(projectPath);
  try {
    return await run(projectPath, opts);
  } finally {
    unlock();
  }
}
async function run(projectPath, opts) {
  const log = opts.log ?? (() => {
  });
  const audit = opts.audit ?? left_out;
  const budget = opts.budgetUsd ?? DEFAULT_BUDGET_USD;
  queueOrphanSessions(projectPath);
  const waiting = waitingSessions(projectPath);
  const report = { waiting: waiting.length, audited: 0, failed: 0, skipped: 0, left: 0, proposals: 0, dropped: 0, costUsd: 0 };
  const step = (sessionId, s) => addStep(projectPath, sessionId, s);
  let tried = 0;
  for (const id of waiting) {
    if (opts.limit !== void 0 && tried >= opts.limit) {
      report.stopped = `the limit of ${opts.limit} session(s)`;
      break;
    }
    if (report.costUsd >= budget) {
      report.stopped = `the budget of $${budget}`;
      break;
    }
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
      const done = { costUsd: 0, proposals: 0, model: "", dropped: [], readTo: {} };
      const found = [];
      const already = readTo(projectPath);
      for (const ref of readable) {
        const result = await audit(ref.transcriptPath, { model: opts.model, afterLine: already[ref.id] ?? 0 });
        report.costUsd += result.costUsd;
        done.costUsd += result.costUsd;
        done.model = result.model;
        done.readTo[ref.id] = result.lastLine;
        done.dropped.push(...result.dropped.map(({ title, reason: reason2 }) => ({ title, reason: reason2 })));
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
      const reason2 = err.message.split("\n")[0].slice(0, 300);
      if (notTheSessionsFault(reason2)) {
        step(id, { status: "postponed", reason: reason2 });
        report.stopped = reason2;
        log(`${id.slice(0, 8)}  postponed: ${reason2}`);
        break;
      }
      step(id, { status: "failed", reason: reason2 });
      report.failed++;
      log(`${id.slice(0, 8)}  failed: ${reason2}`);
    }
  }
  report.left = waitingSessions(projectPath).length;
  return report;
}
function addStep(projectPath, sessionId, s) {
  appendLine(stepsPath(projectPath), JSON.stringify({ sessionId, at: (/* @__PURE__ */ new Date()).toISOString(), ...s }));
}
function finishSession(projectPath, id, result) {
  addStep(projectPath, id, { status: "done", ...result });
  if (!loadSession(projectPath, id)?.closedAt) closeSession(projectPath, id);
  markAudited(projectPath, id);
}
function asProposals(kept, claudeId, model) {
  const proposedAt = (/* @__PURE__ */ new Date()).toISOString();
  return kept.map((p) => ({ id: randomUUID(), source: "audit", session: claudeId, proposedAt, ...model ? { model } : {}, ...p }));
}
function toInbox(projectPath, kept, claudeId) {
  addToInbox(projectPath, asProposals(kept, claudeId));
  return kept.length;
}
function waitingSessions(projectPath) {
  const attempts = /* @__PURE__ */ new Map();
  const finished = /* @__PURE__ */ new Set();
  for (const s of readSteps(projectPath)) {
    if (s.status === "started") attempts.set(s.sessionId, (attempts.get(s.sessionId) ?? 0) + 1);
    if (s.status === "postponed") attempts.set(s.sessionId, (attempts.get(s.sessionId) ?? 0) - 1);
    if (s.status === "done" || s.status === "skipped") finished.add(s.sessionId);
  }
  return readQueue(projectPath).map((e) => e.sessionId).filter((id) => !finished.has(id) && (attempts.get(id) ?? 0) < MAX_ATTEMPTS);
}
function readTo(projectPath) {
  return Object.assign({}, ...readSteps(projectPath).map((s) => s.readTo ?? {}));
}
var readSteps = (projectPath) => readLines(stepsPath(projectPath));
function notTheSessionsFault(reason) {
  return isRetryableError(reason) || /usage limit|hit your .{0,20}limit|credit balance|log ?in|logged in|authenticat|not installed|\b(?:401|50[0-4]|529)\b/i.test(reason);
}
function lockQueue(projectPath) {
  const path = lockPath(projectPath);
  mkdirSync(dirname(path), { recursive: true });
  for (let retry = true; ; retry = false) {
    try {
      const fd = openSync(path, "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return () => rmSync(path, { force: true });
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      const pid = Number(readSafe(path));
      if (!retry || isPidAlive(pid) && Date.now() - statSync(path).mtimeMs < LOCK_STALE_MS) {
        throw new Error(`Another audit is running for this project (process ${pid}).`);
      }
      rmSync(path, { force: true });
    }
  }
}

export {
  queueEndedSession,
  queueOrphanSessions,
  MAX_ATTEMPTS,
  DEFAULT_BUDGET_USD,
  readableFiles,
  stepsPath,
  runQueue,
  addStep,
  finishSession,
  toInbox,
  waitingSessions,
  readTo,
  lockQueue
};
