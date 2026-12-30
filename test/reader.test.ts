import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionReader } from "../src/audit/reader.js";
import { readInbox } from "../src/audit/inbox.js";
import { queueSession } from "../src/audit/queue.js";
import { waitingSessions } from "../src/audit/run-queue.js";
import { decide } from "../src/hooks/pre-tool-use.js";
import { STORAGE_DIR } from "../src/brand.js";
import { attachClaudeSession, createSession, loadSession } from "../src/storage/sessions.js";
import { makeStorage } from "./storage-helper.js";

let dir = "";
let reader: SessionReader;
beforeEach(() => { dir = realpathSync.native(mkdtempSync(join(tmpdir(), "reader-"))); makeStorage(dir); reader = new SessionReader(); });
afterEach(() => { reader.close(); rmSync(dir, { recursive: true, force: true }); });

const line = (type: "user" | "assistant", text: string) => JSON.stringify({ type, message: { role: type, content: [{ type: "text", text }] } }) + "\n";
function queued(...files: Array<[id: string, content: string]>): string {
  const { id } = createSession(dir);
  for (const [claudeId, content] of files) {
    const path = join(dir, `${claudeId}.jsonl`);
    writeFileSync(path, content);
    attachClaudeSession(dir, id, { id: claudeId, transcriptPath: path });
  }
  queueSession(dir, id, "ended");
  return id;
}
const rule = (quote: string, title = "Tabs") => ({ kind: "rule", title, text: "Use tabs.", evidence: [{ block: "B1", quote }] });
const lockFile = () => join(dir, STORAGE_DIR, "queue", "run.lock");

describe("reading sessions inside Claude Code", () => {
  it("puts checked proposals in the inbox and drops one whose quote isn't there", () => {
    const id = queued(["c1", line("user", "always use tabs here")]);
    assert.match(reader.read(dir), /Part 1 of 1[\s\S]*\[B1\] USER: always use tabs here/);
    const said = reader.submit(dir, [rule("always use tabs"), rule("never use semicolons", "Made up")]);
    assert.match(said, /1 proposal\(s\) wait for the user's review, 1 dropped.*Made up.*0 session\(s\) still to read/s);
    assert.deepEqual(readInbox(dir).map((p) => [p.title, p.source, p.session, p.basis]), [["Tabs", "audit", "c1", "user"]]);
    assert.ok(loadSession(dir, id)?.auditedAt);
    assert.match(reader.read(dir), /no finished sessions left/);
    assert.equal(existsSync(lockFile()), false);
  });

  it("takes nothing until every part was read", () => {
    queued(["c1", line("user", "always use tabs here") + Array.from({ length: 60 }, () => line("assistant", "x ".repeat(700))).join("")]);
    const [, total] = /Part 1 of (\d+)/.exec(reader.read(dir))!;
    assert.ok(Number(total) > 1);
    assert.throws(() => reader.submit(dir, [rule("always use tabs")]), /part 2.* hasn't been read/);
    assert.deepEqual(readInbox(dir), []);
    for (let n = 2; n <= Number(total); n++) reader.read(dir, n);
    assert.throws(() => reader.read(dir, Number(total) + 1), /There is no part/);
    assert.match(reader.submit(dir, [rule("always use tabs")]), /Session finished. 1 proposal/);
  });

  it("goes through all files of a session, and skips one without a word from the user", () => {
    queued(["c0", line("assistant", "hello")]);
    queued(["c1", line("user", "always use tabs here")], ["c2", line("user", "never push on Fridays")]);
    assert.match(reader.read(dir), /always use tabs/);
    assert.match(reader.submit(dir, []), /another file/);
    assert.match(reader.read(dir), /never push on Fridays/);
    assert.match(reader.submit(dir, [rule("never push on Fridays")]), /1 proposal/);
    assert.deepEqual(readInbox(dir).map((p) => p.session), ["c2"]);
    assert.deepEqual(waitingSessions(dir), []);
  });

  it("gives a session that was left half way once more, then no longer", () => {
    queued(["c1", line("user", "always use tabs here")]);
    for (let i = 0; i < 2; i++) { assert.match(reader.read(dir), /always use tabs/); reader.close(); }
    assert.match(reader.read(dir), /no finished sessions left/);
  });

  it("needs an open session, and a project that is on", () => {
    assert.throws(() => reader.submit(dir, []), /No session is open/);
    assert.throws(() => reader.read(dir, 2), /No session is open/);
    assert.throws(() => reader.read(tmpdir()), /not turned on/);
  });
});

describe("a session from Codex", () => {
  const meta = (over: object = {}) => ({ type: "session_meta", payload: { id: "x1", cwd: "/p", cli_version: "0.180.0", source: "cli", thread_source: "user", ...over } });
  const done = (item: object) => ({ type: "event_msg", payload: { type: "item_completed", item } });
  const typed = (text: string) => done({ type: "UserMessage", content: [{ type: "text", text }] });
  const file = (...events: object[]) => events.map((e) => JSON.stringify({ timestamp: "t", ...e }) + "\n").join("");
  const add = (content: string) => {
    const { id } = createSession(dir);
    const path = join(dir, "rollout-x1.jsonl");
    writeFileSync(path, content);
    attachClaudeSession(dir, id, { id: "x1", transcriptPath: path, ide: "codex" });
    queueSession(dir, id, "ended");
  };

  it("gives what was said and done, once, and without what Codex added", () => {
    add(file(meta(),
      { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "<environment_context>secret plan</environment_context>" }] } },
      { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "always use tabs here" }] } },
      typed("always use tabs here"),
      done({ type: "CommandExecution", command: ["/bin/bash", "-lc", "npm test"], aggregated_output: "1 failed", exit_code: 1 }),
      done({ type: "FileChange", changes: { "/p/a.ts": { type: "update", unified_diff: "@@\n-a\n+b" } }, stderr: "" }),
      done({ type: "McpToolCall", server: "docs", tool: "find", arguments: { q: "tabs" }, status: "completed", result: { content: [{ type: "text", text: "found" }] } }),
      done({ type: "Reasoning", content: [{ text: "hidden" }] }),
      done({ type: "AgentMessage", content: [{ type: "Text", text: "Done." }] })));
    const text = reader.read(dir);
    for (const part of ["[B4] USER: always use tabs here", "COMMAND: Bash command: npm test", "ERROR: 1 failed", "/p/a.ts: @@", "COMMAND: mcp__docs__find q: tabs", "RESULT: found", "ASSISTANT: Done."]) assert.ok(text.includes(part), part);
    assert.equal(text.split("always use tabs here").length, 2);
    assert.doesNotMatch(text, /secret plan|hidden/);
    const said = reader.submit(dir, [{ ...rule("always use tabs"), evidence: [{ block: "B4", quote: "always use tabs" }] }]);
    assert.match(said, /1 proposal\(s\) wait/);
    assert.deepEqual(readInbox(dir).map((p) => [p.title, p.basis]), [["Tabs", "user"]]);
  });

  it("isn't read when a script or another agent did the asking", () => {
    for (const over of [{ source: "exec" }, { source: { subagent: "review" } }, { thread_source: "subagent" }, { thread_source: undefined }]) add(file(meta(over), typed("always use tabs here")));
    assert.match(reader.read(dir), /no finished sessions left/);
  });

  it("is skipped with the reason if its form isn't known", () => {
    add(file(meta({ cli_version: "0.1.0" }), { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "always use tabs here" }] } }));
    assert.match(reader.read(dir), /no finished sessions left/);
    assert.match(readFileSync(join(dir, STORAGE_DIR, "queue", "steps.jsonl"), "utf-8"), /this version of Codex/);
  });
});

describe("who may read finished sessions", () => {
  const allowed = (toolName: string, toolInput: object, agent_type?: string) =>
    decide(dir, { kind: "preToolUse", ide: "claude-code", toolName, toolInput: toolInput as Record<string, unknown>, raw: { cwd: dir, agent_type } } as Parameters<typeof decide>[1]).allowed;

  it("is only the plugin's subagent, and Claude can't start that one", () => {
    for (const t of ["read_session", "submit_proposals"]) {
      const name = `mcp__plugin_maxkeep_maxkeep__${t}`;
      assert.equal(allowed(name, {}, "maxkeep:session-reader"), true);
      for (const other of [undefined, "Explore", "session-reader"]) assert.equal(allowed(name, {}, other), false, `${name} ${other}`);
    }
    assert.equal(allowed("Agent", { subagent_type: "maxkeep:session-reader" }), false);
    assert.equal(allowed("Agent", { subagent_type: "session-reader" }), false);
    assert.equal(allowed("Agent", { subagent_type: "Explore" }), true);
    assert.equal(allowed("mcp__plugin_maxkeep_maxkeep__propose", {}), true);
  });
});

describe("a session that ends", () => {
  it("is queued once, also when the server and the hook both do it", () => {
    queued(["c1", line("user", "always use tabs here")]);
    const input = JSON.stringify({ session_id: "c1", transcript_path: join(dir, "c1.jsonl"), cwd: dir, hook_event_name: "SessionEnd" });
    const r = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), join(import.meta.dirname, "..", "src", "cli.ts"), "hook", "session-end", "--workspace", dir], { input, encoding: "utf-8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(waitingSessions(dir).length, 1);
  });
});
