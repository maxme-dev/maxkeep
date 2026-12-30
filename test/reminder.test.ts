import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { STORAGE_DIR } from "../src/brand.js";
import { addToInbox, readInbox, type InboxProposal } from "../src/audit/inbox.js";
import { queueSession } from "../src/audit/queue.js";
import { reminder, RULES, SESSIONS } from "../src/audit/reminder.js";
import { saveEntry } from "../src/entries/store.js";
import type { Fields, ChoiceField } from "../src/forms/form.js";
import { runForPerson } from "../src/forms/person.js";
import { remindersAreOn } from "../src/storage/reminders-switch.js";
import { createSession, writeSession } from "../src/storage/sessions.js";
import { runsOwnCommand } from "../src/utils/own-command.js";
import { makeStorage } from "./storage-helper.js";

let dir = "", home = "";
const real = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "remind-")); home = mkdtempSync(join(tmpdir(), "remind-home-"));
  makeStorage(dir, home);
  writeFileSync(join(dir, STORAGE_DIR, "config.yaml"), "");
  process.env.HOME = process.env.USERPROFILE = home;
});
afterEach(() => {
  for (const [k, v] of Object.entries(real)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  for (const d of [dir, home]) rmSync(d, { recursive: true, force: true });
});

const day = (n: number) => new Date(2027, 0, n, 9);
const suggest = (n: number) => addToInbox(dir, Array.from({ length: n }, (_, i): InboxProposal => ({
  id: `p${i}`, source: "agent", session: "s", proposedAt: day(1).toISOString(), kind: "rule", title: `Rule ${i}`, text: `Text ${i}`, basis: "user", evidence: [{ quote: `quote ${i}` }],
} as unknown as InboxProposal)));
function finish(n: number, there = true) {
  for (let i = 0; i < n; i++) {
    const s = createSession(dir), transcriptPath = join(dir, `${s.id}.jsonl`);
    if (there) writeFileSync(transcriptPath, "{}\n");
    writeSession(dir, { ...s, claudeSessions: [{ id: s.id, transcriptPath, firstSeen: "" }] });
    queueSession(dir, s.id, "ended");
  }
}

describe("the daily reminder", () => {
  it("says nothing and writes nothing when nothing waits", () => {
    finish(SESSIONS - 1);
    finish(SESSIONS, false); // their files are gone, so nobody can read them
    assert.equal(reminder(dir, day(1)), null);
    assert.ok(!existsSync(join(dir, STORAGE_DIR, "log", "reminded.json")));
  });

  it("counts what waits, once a day", () => {
    suggest(3);
    finish(SESSIONS);
    const said = reminder(dir, day(1))!;
    assert.match(said, /3 suggestions wait/);
    assert.match(said, new RegExp(`${SESSIONS} finished sessions`));
    assert.equal(said.split("\n").length, 1);
    assert.equal(reminder(dir, day(1)), null);
    assert.match(reminder(dir, day(2))!, /3 suggestions/);
    assert.equal(readInbox(dir).length, 3, "it answers none");
  });

  it("names the check of the rules once a month", () => {
    for (let i = 0; i < RULES; i++) saveEntry(dir, { scope: "project", kind: "rule", title: `T${i}`, text: `Text ${i}`, paths: [`d${i}/**`], evidence: { type: "user", quote: "q" } }, { approved: true });
    assert.match(reminder(dir, day(1))!, new RegExp(`${RULES} rules`));
    assert.equal(reminder(dir, day(2)), null);
    assert.match(reminder(dir, day(31))!, /rules/);
  });

  it("stops when the person turns it off, in every project", async () => {
    suggest(1);
    const pick = (i: number) => async (_: string, f: Fields) => ({ answer: (f.answer as ChoiceField).enum[i] });
    await runForPerson("reminders", "", dir, pick(1));
    assert.ok(!remindersAreOn());
    assert.equal(reminder(dir, day(1)), null);
    await runForPerson("reminders", "", dir, pick(0));
    assert.match(reminder(dir, day(1))!, /1 suggestion waits/);
  });

  it("can't be switched by an agent", () => {
    assert.ok(runsOwnCommand("maxkeep reminders off"));
    assert.equal(runsOwnCommand("maxkeep reminders"), null);
  });

  it("reaches the person at the start of a session, but no script and not after compacting", () => {
    suggest(2);
    const start = (entry: string, source = "startup") => spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), resolve("src/cli.ts"), "check-init"],
      { cwd: dir, encoding: "utf-8", input: JSON.stringify({ session_id: "s", cwd: dir, hook_event_name: "SessionStart", source, transcript_path: join(home, ".claude", "x.jsonl") }), env: { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_CODE_ENTRYPOINT: entry } }).stdout;
    assert.doesNotMatch(start("sdk-cli"), /suggestions/);
    assert.doesNotMatch(start("cli", "compact"), /suggestions/);
    const inTerminal = JSON.parse(start("cli"));
    assert.match(inTerminal.systemMessage, /2 suggestions wait/);
    assert.doesNotMatch(inTerminal.hookSpecificOutput.additionalContext, /suggestions/);
    assert.doesNotMatch(start("cli"), /suggestions/, "said today");
    rmSync(join(dir, STORAGE_DIR, "log", "reminded.json"));
    assert.match(JSON.parse(start("claude-desktop")).hookSpecificOutput.additionalContext, /2 suggestions wait/);
  });
});
