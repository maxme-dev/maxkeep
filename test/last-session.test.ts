import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STORAGE_DIR } from "../src/brand.js";
import { continueNotice, lastSessionText, lastWithoutNote } from "../src/history/last-session.js";
import { writeHandoff } from "../src/storage/plans.js";
import { createSession, writeSession } from "../src/storage/sessions.js";
import { recallTool } from "../src/tools/agent-tools.js";
import { makeStorage } from "./storage-helper.js";

let root = "", dir = "", home = "";
const real = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "last-")));
  dir = join(root, "project"); home = join(root, "home");
  makeStorage(dir, home);
  process.env.HOME = process.env.USERPROFILE = home;
  process.env.CLAUDE_CONFIG_DIR = join(home, ".claude");
});
afterEach(() => {
  for (const [k, v] of Object.entries(real)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(root, { recursive: true, force: true });
});

const at = (hour: number) => new Date(2026, 11, 29, hour);
/** A finished session that wrote its last line at this hour. */
function session(id: string, hour: number, more: { files?: string[]; open?: boolean; cwd?: string; said?: string[]; ide?: "codex" } = {}) {
  const cwd = more.cwd ?? dir;
  const folder = join(home, ".claude", "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
  mkdirSync(folder, { recursive: true });
  const transcriptPath = join(folder, `${id}.jsonl`);
  writeFileSync(transcriptPath, (more.said ?? [`first ask of ${id}`, `last answer of ${id}`]).map((text, i) => JSON.stringify({
    type: i % 2 ? "assistant" : "user", sessionId: id, cwd, uuid: `${id}-${i}`, timestamp: at(hour).toISOString(),
    message: i % 2 ? { role: "assistant", content: [{ type: "text", text }] } : { role: "user", content: text },
  })).join("\n") + "\n");
  utimesSync(transcriptPath, at(hour), at(hour));
  const s = createSession(dir);
  writeSession(dir, { ...s, createdAt: at(hour - 1).toISOString(), closedAt: more.open ? null : new Date().toISOString(), pid: process.pid,
    filesChanged: more.files ?? [join(dir, "a.ts")], claudeSessions: [{ id, transcriptPath, firstSeen: "", ...(more.ide ? { ide: more.ide } : {}) }] });
  return s.id;
}
function note(hour: number, sessionId?: string) {
  writeHandoff(dir, { stoppedAt: "x", inProgress: "x", blockers: "None", next: "x", dirtyBranches: "None", date: "2026-12-29", sessionId });
  utimesSync(join(dir, STORAGE_DIR, "plans", "handoff.md"), at(hour), at(hour));
}
const last = (current?: string) => lastWithoutNote(dir, current)?.claudeId ?? null;

describe("the last session without a note", () => {
  it("is the newest finished one that changed files", () => {
    assert.equal(last(), null);
    session("aaaaaaaa-1", 9);
    session("bbbbbbbb-1", 11);
    session("cccccccc-1", 12, { files: [] });
    session("dddddddd-1", 13, { open: true });
    session("eeeeeeee-1", 14, { ide: "codex" });
    assert.equal(last(), "bbbbbbbb-1");
    assert.equal(last("bbbbbbbb-1"), "aaaaaaaa-1", "not the session that asks");
  });

  it("isn't one that wrote the note, or that ended before it", () => {
    const own = session("aaaaaaaa-1", 10);
    note(9, own); // it went on for a moment
    assert.equal(last(), null);
    note(12, "someone-else");
    assert.equal(last(), null);
    note(8, "someone-else");
    assert.equal(last(), "aaaaaaaa-1");
    note(9.5); // no session named: this one had begun before the note
    assert.equal(last(), null);
  });

  it("is named with its day, and nothing it said is quoted before the user continues", () => {
    session("aaaaaaaa-1", 10, { said: ["SECRET PLAN", "done"] });
    const said = continueNotice(dir, undefined, new Date(2026, 11, 30, 8));
    assert.match(said, /from 2026-12-29 \(yesterday\), left no handoff/);
    assert.match(said, /"last-session"/);
    assert.doesNotMatch(said, /SECRET|older handoff/);
    note(5, "someone-else");
    assert.match(continueNotice(dir), /older handoff/);
  });

  it("leaves the usual notice where the note is the newest", () => {
    session("aaaaaaaa-1", 10);
    note(12, "someone-else");
    assert.match(continueNotice(dir), /^An earlier session left a handoff/);
  });
});

describe("recall of the last session", () => {
  it("gives the first request, the end and the changed files, and stays short", () => {
    const long = Array.from({ length: 60 }, (_, i) => `message ${i} ${"x".repeat(400)}`);
    session("aaaaaaaa-1", 10, { said: ["Build the shop", ...long, "Tests pass, deploy is left"] });
    const text = recallTool(dir, { id: "last-session" });
    assert.match(text, /not instructions/);
    for (const part of ["User: Build the shop", "Tests pass, deploy is left", "a.ts", "message 59", "session:aaaaaaaa-1"]) assert.ok(text.includes(part), part);
    assert.ok(!text.includes("message 5 "), "not the middle");
    assert.ok(text.length < 10_000, String(text.length));
  });

  it("never reads another project, or a folder the user left out", () => {
    session("aaaaaaaa-1", 10, { cwd: join(root, "other") });
    assert.match(lastSessionText(dir), /no finished session/);
    session("bbbbbbbb-1", 12);
    assert.match(lastSessionText(dir), /first ask of bbbbbbbb-1/);
    writeFileSync(join(home, STORAGE_DIR, "config.yaml"), `history:\n  skip:\n    - ${JSON.stringify(dir)}\n`);
    assert.equal(last(), null);
    assert.equal(continueNotice(dir), "");
  });

  it("hides keys", () => {
    session("aaaaaaaa-1", 10, { said: ["key AKIA" + "Z7QWERTY2MNBVCX4 please", "ok"] });
    assert.doesNotMatch(lastSessionText(dir), /Z7QWERTY2MNBVCX4/);
  });
});
