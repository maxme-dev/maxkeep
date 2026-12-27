import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { queueOrphanSessions, queuePath, queueSession, readQueue } from "../src/audit/queue.js";
import { createSession, markAudited, writeSession } from "../src/storage/sessions.js";

/** A pid no process has: larger than any the system hands out. */
const DEAD_PID = 2 ** 30;

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "queue-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function deadSession(): string {
  const session = createSession(dir);
  writeSession(dir, { ...session, pid: DEAD_PID });
  return session.id;
}

describe("audit queue", () => {
  it("lists a session once, however often it is added", () => {
    assert.equal(queueSession(dir, "a", "ended"), true);
    assert.equal(queueSession(dir, "a", "ended"), false);
    assert.equal(queueSession(dir, "b", "ended"), true);
    assert.deepEqual(readQueue(dir).map(e => e.sessionId), ["a", "b"]);
    assert.equal(readFileSync(queuePath(dir), "utf-8").trim().split("\n").length, 2);
  });

  it("is empty when there is no queue file", () => {
    assert.deepEqual(readQueue(dir), []);
  });

  it("skips lines it cannot read and repeats written by another process", () => {
    queueSession(dir, "a", "ended");
    appendFileSync(queuePath(dir), "not json\n" + JSON.stringify({ sessionId: "a", queuedAt: "x", reason: "ended" }) + "\n");
    assert.deepEqual(readQueue(dir).map(e => e.sessionId), ["a"]);
  });
});

describe("sessions that never reached the queue", () => {
  it("are queued once across any number of server starts", () => {
    const id = deadSession();
    assert.deepEqual(queueOrphanSessions(dir), [id]);
    for (let start = 0; start < 5; start++) assert.deepEqual(queueOrphanSessions(dir), []);
    assert.equal(readQueue(dir).length, 1);
    assert.equal(readQueue(dir)[0].reason, "found-at-start");
  });

  it("leaves out sessions that are still running, audited or owned by this server", () => {
    createSession(dir); // pid of this test run: alive
    const audited = deadSession();
    markAudited(dir, audited);
    const owned = deadSession();
    const orphan = deadSession();
    assert.deepEqual(queueOrphanSessions(dir, new Set([owned])), [orphan]);
  });
});
