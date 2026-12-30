import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auditSession, type SessionAudit } from "../src/audit/audit-session.js";
import { queueEndedSession, queueSession, readQueue } from "../src/audit/queue.js";
import { inboxPath, readInbox } from "../src/audit/inbox.js";
import { runQueue, stepsPath, waitingSessions } from "../src/audit/run-queue.js";
import { ENV, STORAGE_DIR } from "../src/brand.js";
import { attachClaudeSession, createSession, loadSession, writeClaudeSessionMapping } from "../src/storage/sessions.js";
import type { AgentSdk } from "../src/utils/agent-sdk.js";
import { makeStorage } from "./storage-helper.js";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dream-")); makeStorage(dir, dir); }); // some of these use it as the home folder too
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const line = (text: string) => JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n";

/** A queued session with a session file of its own, or of `claudeId`. */
function queued(claudeId: string, text = "always use tabs", ide?: "codex"): string {
  const path = join(dir, `${claudeId}.jsonl`);
  if (!existsSync(path)) writeFileSync(path, line(text));
  const { id } = createSession(dir);
  attachClaudeSession(dir, id, { id: claudeId, transcriptPath: path, ...(ide ? { ide } : {}) });
  queueSession(dir, id, "ended");
  return id;
}

const answer = (over: Partial<SessionAudit> = {}): SessionAudit => ({
  model: "m", costUsd: 1, parts: 1, lastLine: 1, dropped: [{ title: "x", reason: "missing fields", text: "private detail" }],
  kept: [{ kind: "rule", title: "Tabs", text: "Use tabs.", basis: "user", evidence: [{ line: 1, quote: "always use tabs", from: "user" }] }], ...over,
});
const fails = (message: string) => async (): Promise<SessionAudit> => { throw new Error(message); };

describe("working through the queue", () => {
  it("puts proposals in the inbox, with where they came from, and leaves memory alone", async () => {
    const id = queued("c1");
    const before = readdirSync(join(dir, STORAGE_DIR)).sort();
    const report = await runQueue(dir, { audit: async () => answer() });
    assert.deepEqual([report.waiting, report.audited, report.proposals, report.dropped, report.left, report.costUsd], [1, 1, 1, 1, 0, 1]);
    const [p] = readInbox(dir);
    assert.deepEqual([p.title, p.session, p.model, p.evidence[0].line], ["Tabs", "c1", "m", 1]);
    assert.ok(p.id && p.proposedAt);
    assert.ok(loadSession(dir, id)?.auditedAt);
    assert.deepEqual(readdirSync(join(dir, STORAGE_DIR)).filter((f) => !before.includes(f)), ["inbox"]);
    if (process.platform !== "win32") assert.equal(statSync(inboxPath(dir)).mode & 0o777, 0o600);
  });

  it("reads each session once, also over later runs", async () => {
    queued("c1");
    await runQueue(dir, { audit: async () => answer() });
    const again = await runQueue(dir, { audit: fails("must not run") });
    assert.equal(again.waiting, 0);
    assert.equal(readInbox(dir).length, 1);
  });

  it("continues a resumed session after the last line read", async () => {
    queued("c1");
    await runQueue(dir, { audit: async () => answer({ lastLine: 7 }) });
    queued("c1");
    const seen: unknown[] = [];
    await runQueue(dir, { audit: async (_, o) => { seen.push(o.afterLine); return answer({ lastLine: 9 }); } });
    assert.deepEqual(seen, [7]);
  });

  it("reads what was added to an audited session that kept its id", async () => {
    const id = queued("c1");
    await runQueue(dir, { audit: async () => answer({ lastLine: 7 }) });
    queueEndedSession(dir, id);
    const seen: unknown[] = [];
    await runQueue(dir, { audit: async (_, o) => { seen.push(o.afterLine); return answer({ lastLine: 9 }); } });
    assert.deepEqual(seen, [7]);
  });

  it("gives up on a session after two failures, and never calls that complete", async () => {
    const id = queued("c1");
    const first = await runQueue(dir, { audit: fails("The audit skipped 1 of 2 parts.") });
    assert.deepEqual([first.failed, first.left], [1, 1]);
    const second = await runQueue(dir, { audit: fails("The audit skipped 1 of 2 parts.") });
    assert.deepEqual([second.failed, second.left], [1, 0]);
    assert.equal(loadSession(dir, id)?.auditedAt, undefined);
    assert.deepEqual(waitingSessions(dir), []);
  });

  it("counts a run that was killed as an attempt", () => {
    const id = queued("c1");
    for (const left of [1, 0]) {
      appendFileSync(stepsPath(dir), JSON.stringify({ sessionId: id, at: "", status: "started" }) + "\n");
      assert.equal(waitingSessions(dir).length, left);
    }
  });

  for (const reason of ["API Error: 429 rate limit", "You've hit your weekly limit", "Please log in again", "The audit needs a package that is not installed. Install it with: x"]) {
    it(`stops without using up an attempt: ${reason}`, async () => {
      queued("c1"); queued("c2");
      for (let i = 0; i < 3; i++) {
        const report = await runQueue(dir, { audit: fails(reason) });
        assert.deepEqual([report.stopped, report.failed, report.left], [reason, 0, 2]);
      }
    });
  }

  it("stops at the budget and at the limit, and says what is left", async () => {
    queued("c1"); queued("c2"); queued("c3");
    const limited = await runQueue(dir, { limit: 1, audit: async () => answer() });
    assert.deepEqual([limited.audited, limited.left], [1, 2]);
    const spent = await runQueue(dir, { budgetUsd: 1, audit: async () => answer() });
    assert.deepEqual([spent.audited, spent.left], [1, 1]);
    assert.match(spent.stopped!, /budget/);
  });

  it("skips what it cannot read, with the reason", async () => {
    queued("c1"); rmSync(join(dir, "c1.jsonl"));
    queued("c2", "x", "codex");
    queued("c3", "x", "cursor");
    const lines: string[] = [];
    const report = await runQueue(dir, { audit: fails("must not run"), log: (l) => lines.push(l) });
    assert.deepEqual([report.skipped, report.left], [3, 0]);
    assert.match(lines.join("\n"), /file is gone[\s\S]*this version of Codex[\s\S]*only sessions of Claude Code and Codex/);
  });

  it("does not run twice at once, and takes over from a process that is gone", async () => {
    queued("c1");
    await runQueue(dir, { audit: async () => {
      await assert.rejects(runQueue(dir, { audit: async () => answer() }), /Another audit is running/);
      return answer();
    } });
    queued("c2");
    writeFileSync(join(dir, STORAGE_DIR, "queue", "run.lock"), String(spawnSync(process.execPath, ["-e", ""]).pid));
    assert.equal((await runQueue(dir, { audit: async () => answer() })).audited, 1);
  });
});

describe("reading part of a session", () => {
  const never: AgentSdk = { query: () => { throw new Error("must not run"); } } as unknown as AgentSdk;

  it("starts no model when nothing new was said, or no person spoke", async () => {
    const path = join(dir, "s.jsonl");
    writeFileSync(path, line("always use tabs"));
    const nothingNew = await auditSession(path, { sdk: never, afterLine: 1 });
    assert.deepEqual([nothingNew.costUsd, nothingNew.lastLine], [0, 1]);
    writeFileSync(path, line("<task-notification>done</task-notification>"));
    assert.equal((await auditSession(path, { sdk: never })).parts, 0);
  });

  it("does not count a last line that is still being written", async () => {
    const path = join(dir, "s.jsonl");
    writeFileSync(path, line("<task-notification>a</task-notification>") + '{"type":"us');
    assert.equal((await auditSession(path, { sdk: never })).lastLine, 1);
  });
});

describe("when a session ends", () => {
  const cli = (args: string[], input = "") => spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", ...args], {
    encoding: "utf-8", input, env: { ...process.env, HOME: dir, USERPROFILE: dir },
  });

  it("is queued and closed, and no audit starts", () => {
    const path = join(dir, "c1.jsonl");
    writeFileSync(path, line("always use tabs"));
    const { id } = createSession(dir);
    attachClaudeSession(dir, id, { id: "c1", transcriptPath: path });
    writeClaudeSessionMapping(dir, "c1", id);
    const r = cli(["hook", "session-end", "--workspace", dir], JSON.stringify({ session_id: "c1", transcript_path: path, hook_event_name: "SessionEnd" }));
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(readQueue(dir).map((e) => [e.sessionId, e.reason]), [[id, "ended"]]);
    assert.ok(loadSession(dir, id)?.closedAt);
    assert.equal(loadSession(dir, id)?.auditStatus, undefined);
    assert.ok(!existsSync(join(dir, STORAGE_DIR, "audit-worker-logs")));
  });

  it("is queued when the server exits, and only if it belongs to that server", () => {
    const own = createSession(dir).id;
    const other = createSession(dir).id;
    for (const [claudeId, id, ownerPpid] of [["c1", own, process.pid], ["c2", other, 2 ** 30]] as const) {
      const path = join(dir, `${claudeId}.jsonl`);
      writeFileSync(path, line("always use tabs"));
      attachClaudeSession(dir, id, { id: claudeId, transcriptPath: path });
      writeClaudeSessionMapping(dir, claudeId, id);
      writeFileSync(join(dir, STORAGE_DIR, "active-sessions", `${claudeId}.txt`), JSON.stringify({ appSessionId: id, ownerPpid }));
    }
    const r = spawnSync(process.execPath, ["--import", "tsx", "src/server.ts"], {
      encoding: "utf-8", input: "", env: { ...process.env, HOME: dir, USERPROFILE: dir, [ENV.WORKSPACE]: dir },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(readQueue(dir).map((e) => e.sessionId), [own], r.stderr);
    assert.ok(!existsSync(join(dir, STORAGE_DIR, "audit-worker-logs")));
  });

  it("dream refuses options it does not know and folders that are not set up", () => {
    assert.equal(cli(["dream", dir, "--limit", "none"]).status, 2);
    assert.equal(cli(["dream", dir, "--bugdet", "3"]).status, 2);
    const bare = mkdtempSync(join(tmpdir(), "bare-"));
    try { assert.match(cli(["dream", bare]).stderr, /init/); } finally { rmSync(bare, { recursive: true, force: true }); }
  });
});
