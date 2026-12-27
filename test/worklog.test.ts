import { STORAGE_DIR } from "../src/brand.js";
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { rmSync, mkdirSync } from "node:fs";
import {
  logEvent,
  readWorklog,
  logSessionStart,
  logSafetyBlock,
  worklogStats,
} from "../src/storage/worklog.js";

const ROOT = "/tmp/app-worklog-test";
const KB_DIR = `${ROOT}/${STORAGE_DIR}`;

describe("worklog store", () => {
  beforeEach(() => {
    rmSync(ROOT, { recursive: true, force: true });
    mkdirSync(KB_DIR, { recursive: true });
  });

  afterEach(() => {
    rmSync(ROOT, { recursive: true, force: true });
  });

  it("logEvent + readWorklog round-trip (type, sessionId, data present)", () => {
    logEvent(ROOT, "session_start", "sess-001", { foo: "bar" });
    const events = readWorklog(ROOT);
    assert.equal(events.length, 1);
    assert.equal(events[0].type, "session_start");
    assert.equal(events[0].sessionId, "sess-001");
    assert.equal(events[0].data.foo, "bar");
    assert.ok(events[0].timestamp);
  });

  it("readWorklog newest first", () => {
    logEvent(ROOT, "session_start", "sess-a");
    logEvent(ROOT, "session_end", "sess-b");
    logEvent(ROOT, "error", "sess-c");
    const events = readWorklog(ROOT);
    assert.equal(events.length, 3);
    // Last logged event should be first in results (newest first)
    assert.equal(events[0].type, "error");
    assert.equal(events[2].type, "session_start");
  });

  it("readWorklog with limit=2", () => {
    logEvent(ROOT, "session_start", "s1");
    logEvent(ROOT, "session_end", "s2");
    logEvent(ROOT, "error", "s3");
    const events = readWorklog(ROOT, { limit: 2 });
    assert.equal(events.length, 2);
  });

  it("readWorklog filtered by type", () => {
    logEvent(ROOT, "session_start", "s1");
    logEvent(ROOT, "error", "s2");
    logEvent(ROOT, "session_start", "s3");
    const events = readWorklog(ROOT, { type: "session_start" });
    assert.equal(events.length, 2);
    assert.ok(events.every(e => e.type === "session_start"));
  });

  it("logSessionStart creates session_start event", () => {
    logSessionStart(ROOT, "start-sess");
    const events = readWorklog(ROOT, { type: "session_start" });
    assert.equal(events.length, 1);
    assert.equal(events[0].sessionId, "start-sess");
  });

  it("logSafetyBlock records tool/target/reason", () => {
    logSafetyBlock(ROOT, "sb-sess", "bash", "rm -rf /", "denied-prefix", "destructive command");
    const events = readWorklog(ROOT, { type: "safety_block" });
    assert.equal(events.length, 1);
    assert.equal(events[0].data.tool, "bash");
    assert.equal(events[0].data.target, "rm -rf /");
    assert.equal(events[0].data.reason, "destructive command");
    assert.equal(events[0].data.rule, "denied-prefix");
  });

  it("worklogStats counts sessions and audits", () => {
    logSessionStart(ROOT, "s1");
    logSessionStart(ROOT, "s2");
    logEvent(ROOT, "audit_complete", "s1", { costUsd: 0.1, memories: 0, decisions: 0, safety: 0, durationMs: 100 });
    const stats = worklogStats(ROOT);
    assert.equal(stats.totalSessions, 2);
    assert.equal(stats.totalAudits, 1);
  });

  it("worklogStats sums costUsd", () => {
    logEvent(ROOT, "audit_complete", "s1", { costUsd: 0.25, memories: 0, decisions: 0, safety: 0, durationMs: 100 });
    logEvent(ROOT, "audit_complete", "s2", { costUsd: 0.75, memories: 0, decisions: 0, safety: 0, durationMs: 200 });
    const stats = worklogStats(ROOT);
    assert.equal(stats.totalCostUsd, 1.0);
  });

  it("worklogStats collects safety blocks", () => {
    logSafetyBlock(ROOT, "s1", "bash", "rm -rf /", "denied", "dangerous");
    logSafetyBlock(ROOT, "s1", "git", "force push", "denied", "protected branch");
    const stats = worklogStats(ROOT);
    assert.equal(stats.safetyBlocks.length, 2);
    assert.equal(stats.safetyBlocks[0].tool, "git"); // newest first
    assert.equal(stats.safetyBlocks[1].tool, "bash");
  });

  it("worklogStats collects recent errors (max 10)", () => {
    for (let i = 0; i < 15; i++) {
      logEvent(ROOT, "error", "s1", { error: `Error ${i}` });
    }
    const stats = worklogStats(ROOT);
    assert.equal(stats.recentErrors.length, 10);
  });

  it("empty worklog: readWorklog returns []", () => {
    const events = readWorklog(ROOT);
    assert.deepEqual(events, []);
  });
});
