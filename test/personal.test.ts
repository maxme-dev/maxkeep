import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { addToInbox, type InboxProposal } from "../src/audit/inbox.js";
import { oldListPath } from "../src/audit/personal.js";
import { reviewInbox, waitingProposals } from "../src/audit/review.js";
import { STORAGE_DIR } from "../src/brand.js";
import { personalEntries } from "../src/entries/approved.js";
import { PERSONAL_LIMIT, personalRulesDir, rulesDir, updateRuleFiles } from "../src/entries/rule-files.js";
import { saveEntry, type SaveInput } from "../src/entries/store.js";
import { handleInstructionsLoaded } from "../src/hooks/instructions-loaded.js";
import { personalIsOn } from "../src/storage/personal-switch.js";
import { proposeTool, recallTool } from "../src/tools/agent-tools.js";
import { checkRules } from "../src/tools/check.js";
import { turnOff } from "../src/tools/off.js";
import { personalStatus, reviewPersonal, turnPersonal } from "../src/tools/personal.js";
import { retireRule } from "../src/tools/retire.js";
import { listRules, showRule } from "../src/tools/rules.js";
import { runsOwnCommand } from "../src/utils/own-command.js";
import { makeStorage } from "./storage-helper.js";

const VARS = ["HOME", "USERPROFILE", "CLAUDE_CONFIG_DIR"] as const;
const real = Object.fromEntries(VARS.map((k) => [k, process.env[k]]));
let dir = "", home = "", rules = "";
let n = 0;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "personal-"));
  home = mkdtempSync(join(tmpdir(), "personal-home-"));
  process.env.HOME = process.env.USERPROFILE = home;
  process.env.CLAUDE_CONFIG_DIR = join(home, "cc"); // as on a machine where the folder was moved
  rules = join(home, "cc", "rules", "maxme");
  makeStorage(dir, home);
});
afterEach(() => {
  for (const k of VARS) if (real[k] === undefined) delete process.env[k]; else process.env[k] = real[k];
  for (const d of [dir, home]) rmSync(d, { recursive: true, force: true });
});

const quiet = () => {};
const files = () => (existsSync(rules) ? readdirSync(rules).sort() : []);
const save = (over: Partial<SaveInput> = {}) => {
  const r = saveEntry(dir, { scope: "personal", kind: "preference", title: `T ${n++}`, text: "Keep it short.", load: "always", evidence: { type: "user", quote: "keep it short" }, ...over }, { approved: true });
  assert.equal(r.outcome, "saved");
  return (r as { entry: { id: string } }).entry.id;
};
const propose = (over: Partial<InboxProposal> = {}, where = dir) => addToInbox(where, [{
  id: `p${n++}`, session: "abcdef123456", proposedAt: new Date().toISOString(), kind: "preference", title: "Short answers", text: "Keep answers short.",
  basis: "user", evidence: [{ line: 3, quote: "keep it short", from: "user" }], ...over,
}]);
const io = (answers: string[], shown: string[] = []) => ({ ask: async (q: string) => { shown.push(q); return answers.shift() ?? null; }, print: (t: string) => { shown.push(t); }, edit: () => null });

describe("personal rules", () => {
  it("load nowhere until the user turns them on, and stop when they turn them off", () => {
    save();
    updateRuleFiles(dir, quiet);
    assert.deepEqual([personalIsOn(), files()], [false, []]);
    assert.match(personalStatus(), /are off[\s\S]*P-001/);
    turnPersonal(true, quiet);
    assert.deepEqual(files(), ["P-001.md"]);
    assert.equal(readFileSync(join(rules, "P-001.md"), "utf-8"), "[MAXME P-001] Keep it short.\n");
    if (process.platform !== "win32") assert.equal(statSync(join(rules, "P-001.md")).mode & 0o777, 0o600);
    writeFileSync(join(rules, "mine.md"), "my own file");
    turnPersonal(false, quiet);
    assert.deepEqual(files(), ["mine.md"], "files of other names are left alone");
    assert.equal(personalEntries().length, 1, "what was approved is kept");
  });

  it("go to ~/.claude when Claude's folder was not moved", () => {
    delete process.env.CLAUDE_CONFIG_DIR;
    assert.equal(personalRulesDir(), join(home, ".claude", "rules", "maxme"));
  });

  it("never end up in a project, and stay when a project is turned off", () => {
    save();
    turnPersonal(true, quiet);
    updateRuleFiles(dir, quiet);
    assert.ok(!existsSync(rulesDir(dir)) || readdirSync(rulesDir(dir)).every((f) => !f.startsWith("P-")));
    assert.ok(checkRules(dir).ok);
    turnOff(dir, quiet);
    assert.deepEqual(files(), ["P-001.md"]);
  });

  it("can't be brought along by a cloned project", () => {
    save();
    const from = personalEntries()[0].entry!.file;
    mkdirSync(join(dir, STORAGE_DIR, "preferences"), { recursive: true });
    writeFileSync(join(dir, STORAGE_DIR, "preferences", "P-009-x.md"), readFileSync(from, "utf-8").replace("P-001", "P-009"));
    turnPersonal(true, quiet);
    updateRuleFiles(dir, quiet);
    assert.deepEqual(files(), ["P-001.md"]);
    assert.ok(!existsSync(join(rulesDir(dir), "P-009.md")));
  });

  it("have a limit of their own", async () => {
    turnPersonal(true, quiet);
    save({ text: "a ".repeat(PERSONAL_LIMIT / 2 - 100) });
    propose({ text: `Be brief. ${"b ".repeat(200)}` });
    const shown: string[] = [];
    const r = await reviewInbox(dir, io(["a", "e", "c", "a", "e", "t", "docs/**", "", "q"], shown));
    assert.equal(r.accepted, 1);
    assert.match(shown.join("\n"), /Personal rules that load in every session get 2,000 characters/);
    assert.match(readFileSync(join(rules, "P-002.md"), "utf-8"), /^---\npaths: \["docs\/\*\*"\]/);
  });
});

describe("reviewing personal proposals", () => {
  it("asks when each one loads, and assumes nothing", async () => {
    turnPersonal(true, quiet);
    propose();
    assert.equal((await reviewInbox(dir, io(["a", "", "c", "q"]))).accepted, 0);
    assert.deepEqual(personalEntries(), []);
    assert.equal((await reviewInbox(dir, io(["a", "l", ""]))).accepted, 1);
    assert.deepEqual([personalEntries()[0].entry!.load, files()], ["search", []]);
  });

  it("offers to update or replace one that is alike", async () => {
    turnPersonal(true, quiet);
    save({ title: "Short answers" });
    propose({ text: "Keep answers under ten lines." });
    await reviewInbox(dir, io(["a", "u", "e", ""]));
    assert.deepEqual(personalEntries().map((e) => [e.id, e.text]), [["P-001", "Keep answers under ten lines."]]);
    propose({ text: "Answer in one line." });
    await reviewInbox(dir, io(["a", "p", "e", ""]));
    assert.deepEqual(personalEntries().map((e) => [e.id, e.text]), [["P-002", "Answer in one line."]]);
    assert.deepEqual(files(), ["P-002.md"]);
  });

  it("goes through those from no project by themselves", async () => {
    propose({ kind: "lesson", title: "Check the port" }, home);
    assert.equal(waitingProposals(dir).length, 0);
    const shown: string[] = [];
    await reviewPersonal(io(["a", "e", ""], shown));
    assert.deepEqual(personalEntries().map((e) => e.id), ["L-001"]);
    assert.match(shown.join("\n"), /1 accepted, 0 rejected, 0 still waiting/);
    assert.ok(!existsSync(join(home, STORAGE_DIR, ".gitignore")), "the home folder isn't treated as a project");
  });

  it("brings back what an earlier version put on a list, once", async () => {
    mkdirSync(join(home, STORAGE_DIR, "inbox"), { recursive: true });
    const line = (text: string, reason: string) => JSON.stringify({ kind: "preference", title: "Short answers", text, reason, project: dir, acceptedAt: "2026-12-26T10:00:00Z" });
    writeFileSync(oldListPath(), `${line("Old.", "")}\n${line("Keep it short.", 'I read on a phone\n\nEvidence (session abc, 2026-12-26):\n- You said: "keep it short"')}\n`);
    turnPersonal(true, quiet);
    const [p, ...rest] = waitingProposals(home);
    assert.deepEqual([rest.length, p.text, p.basis, p.evidence[0].quote], [0, "Keep it short.\nWhy: I read on a phone", "user", "keep it short"]);
    assert.ok(!existsSync(oldListPath()));
    turnPersonal(true, quiet);
    assert.equal(waitingProposals(home).length, 1);
    assert.deepEqual(files(), [], "nothing loads before it is accepted here");
  });
});

describe("personal rules and agents", () => {
  it("can be found and changed by an agent only while they are on", () => {
    save({ title: "Short answers", load: "search" });
    const change = () => proposeTool(dir, { kind: "preference", title: "Short answers", text: "Not any more", quote: "write more", change: "retire", id: "P-001" });
    assert.doesNotMatch(recallTool(dir, { query: "short" }), /P-001/);
    assert.doesNotMatch(recallTool(dir, { id: "P-001" }), /Keep it short/);
    assert.throws(change, /no active preference or lesson/);
    turnPersonal(true, quiet);
    assert.match(recallTool(dir, { query: "short" }), /P-001 \(preference, for every project\)/);
    assert.match(recallTool(dir, { id: "p-001" }), /Keep it short/);
    assert.match(change(), /Added to the inbox/);
    assert.equal(personalEntries().length, 1, "still only a proposal");
  });

  it("can only be switched or reviewed by a person", () => {
    for (const c of ["on", "off", "review"]) assert.ok(runsOwnCommand(`maxkeep personal ${c}`), c);
    assert.ok(runsOwnCommand(`osascript -e 'do script "maxkeep personal on"'`));
    assert.equal(runsOwnCommand("maxkeep personal"), null);
    const r = spawnSync("npx", ["tsx", resolve("src/cli.ts"), "personal", "on"], { encoding: "utf-8", env: process.env, input: "", shell: process.platform === "win32" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /needs a person/);
    assert.equal(personalIsOn(), false);
  });
});

describe("personal rules in the lists", () => {
  it("show in `rules`, with their loads", () => {
    save({ title: "Short answers" });
    assert.match(listRules(dir), /Yours, in every session of every project:\n {2}P-001 {2}Short answers[\s\S]*personal rules are turned off/);
    turnPersonal(true, quiet);
    const loaded = (file: string) => handleInstructionsLoaded({ file_path: file, load_reason: "session_start", session_id: "s1" });
    loaded(join(home, "elsewhere", "P-001.md"));
    assert.match(listRules(dir), /No load logged/);
    loaded(join(rules, "P-001.md"));
    assert.match(listRules(dir), /P-001[\s\S]*Last loaded/);
    assert.match(showRule(dir, "p-001")!, /Preference, in use[\s\S]*a session started/);
  });

  it("can be retired", async () => {
    save();
    turnPersonal(true, quiet);
    await retireRule(dir, "P-001", io(["Not true any more"]));
    assert.deepEqual([personalEntries(), files()], [[], []]);
  });
});
