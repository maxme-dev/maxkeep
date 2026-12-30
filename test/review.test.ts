import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addToInbox, answersPath, inboxPath, readAnswers, type InboxProposal } from "../src/audit/inbox.js";
import { EXPIRE_DAYS, reviewInbox, waitingProposals } from "../src/audit/review.js";
import { BIN, FILES, STORAGE_DIR } from "../src/brand.js";
import { approvedEntries, personalEntries } from "../src/entries/approved.js";
import { readStore, saveEntry } from "../src/entries/store.js";
import { listDecisions } from "../src/storage/decisions.js";
import { addWorkingRule, checkCommand, checkFilePath, defaultRules, loadMergedSafetyRules, writeSafetyRules } from "../src/storage/safety.js";
import { statusTool } from "../src/tools/status.js";
import { runsOwnCommand } from "../src/utils/own-command.js";
import { oldDecision, oldMemory } from "./old-entries.js";
import { makeStorage } from "./storage-helper.js";

let dir = "";
let home = "";
let n = 0;
const real = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "review-"));
  home = mkdtempSync(join(tmpdir(), "review-home-"));
  makeStorage(dir, home);
  process.env.HOME = process.env.USERPROFILE = home; // the personal list is in the home folder
});
afterEach(() => {
  for (const [k, v] of Object.entries(real)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  for (const d of [dir, home]) rmSync(d, { recursive: true, force: true });
});

function propose(over: Partial<InboxProposal> = {}): InboxProposal {
  const p: InboxProposal = {
    id: `p${n++}`, session: "abcdef123456", proposedAt: new Date().toISOString(), model: "m", kind: "rule", title: "Indent with tabs",
    text: "Use tabs in every source file.\nWhy: the linter expects them", basis: "user",
    evidence: [{ line: 3, quote: "always use tabs", from: "user" }], ...over,
  };
  addToInbox(dir, [p]);
  return p;
}

/** Runs a review with these answers; the input ends after the last one. */
async function review(answers: string[], edit: (text: string) => string | null = () => null) {
  const shown: string[] = [];
  const asked: string[] = [];
  const report = await reviewInbox(dir, {
    ask: async (q) => { asked.push(q); return answers.shift() ?? null; }, print: (t) => { shown.push(t); }, edit,
  });
  return { report, shown: shown.join("\n"), asked };
}

/** Every entry in the store, archived ones included. */
const stored = () => readStore(join(dir, STORAGE_DIR)).entries;
const entry = (id: string) => stored().find((e) => e.id === id)!;
/** Nothing is saved in the format from before entries. */
const noOldFiles = () => assert.deepEqual([listDecisions(dir, { includeAll: true }), existsSync(join(dir, STORAGE_DIR, "memory"))], [[], false]);

describe("reviewing proposals", () => {
  it("saves an accepted rule as an advisory entry, with the reason, the quote and the day of approval", async () => {
    propose();
    const { report, shown } = await review(["a"]);
    assert.deepEqual(report, { accepted: 1, rejected: 0, left: 0 });
    const [e] = stored();
    assert.deepEqual([e.id, e.title, e.text, e.enforce, e.load], ["R-001", "Indent with tabs", "Use tabs in every source file.", "advisory", "always"]);
    assert.deepEqual([e.details, e.evidence, e.source], ["Why: the linter expects them", { type: "user", quote: "always use tabs" }, { session: "abcdef12" }]);
    assert.ok(e.approved && e.approved === e.created);
    assert.ok(e.file.endsWith(join("rules", "R-001-indent-with-tabs.md")));
    noOldFiles();
    assert.match(shown, /\[1 of 1\] New rule[\s\S]*You said: "always use tabs"/);
    assert.equal(readAnswers(dir)[0].savedAs, e.id);
    if (process.platform !== "win32") assert.equal(statSync(answersPath(dir)).mode & 0o777, 0o600);
  });

  it("saves each kind where agents will find it", async () => {
    for (const kind of ["gotcha", "decision", "preference", "lesson", "safety"] as const) propose({ kind, title: `A ${kind}` });
    const { shown } = await review(["a", "b", "npm run deploy", "a", "a", "a", "e", "", "a", "b", "l", ""]);
    assert.deepEqual(stored().map((e) => [e.id, e.title]), [["D-001", "A decision"], ["G-001", "A gotcha"]]);
    noOldFiles();
    assert.deepEqual(personalEntries().map((e) => [e.id, e.title, e.entry?.load]), [["P-001", "A preference", "always"], ["L-001", "A lesson", "search"]]);
    if (process.platform !== "win32") assert.equal(statSync(personalEntries()[0].entry!.file).mode & 0o777, 0o600);
    assert.ok(shown.indexOf("New safety") < shown.indexOf("New gotcha"), "safety comes first");
    assert.match(shown, /counts in every project[\s\S]*turned off/);
    assert.ok(!existsSync(join(home, ".claude")), "nothing loads while the switch is off");
  });

  it("saves nothing on reject, skip, quit or a closed terminal", async () => {
    propose({ title: "One" }); propose({ title: "Two" }); propose({ title: "Three" });
    const { report } = await review(["r", "s"]);
    assert.deepEqual(report, { accepted: 0, rejected: 1, left: 2, stopped: true });
    assert.equal((await review(["q"])).report.left, 2);
    assert.equal((await review(["yes", "", "x"])).report.left, 2);
    assert.deepEqual(stored(), []);
  });

  it("keeps a rejected proposal away when a later session repeats it", async () => {
    propose();
    await review(["r"]);
    propose({ title: "Indent with Tabs." });
    assert.equal(waitingProposals(dir).length, 0);
    propose({ kind: "gotcha" });
    assert.equal(waitingProposals(dir).length, 1);
  });

  it("shows a proposal once if two sessions gave exactly the same one", () => {
    propose(); propose(); propose({ text: "Other text." });
    assert.equal(waitingProposals(dir).length, 2);
  });

  it("lets go of old gotchas from tool output, but not of what the user said", () => {
    const proposedAt = new Date(Date.now() - (EXPIRE_DAYS + 1) * 86_400_000).toISOString();
    propose({ kind: "gotcha", basis: "tool-output", proposedAt });
    propose({ kind: "gotcha", title: "Confirmed", proposedAt });
    assert.deepEqual(waitingProposals(dir).map((p) => p.title), ["Confirmed"]);
  });

  it("saves the edited text, and remembers that it was edited", async () => {
    propose();
    await review(["e", "a"], () => "Indent with spaces\n\nUse two spaces.\n");
    assert.deepEqual(stored().map((e) => [e.title, e.text]), [["Indent with spaces", "Use two spaces."]]);
    assert.equal(readAnswers(dir)[0].edited, true);
  });

  it("refuses a secret added while editing, and keeps the proposal", async () => {
    propose();
    const { report, shown } = await review(["e", "a"], () => `Token\n\nUse ghp_${"a1".repeat(18)}`);
    assert.deepEqual([report.accepted, report.left], [0, 1]);
    assert.match(shown, /Not saved: .*GitHub token/);
    assert.deepEqual(stored(), []);
  });

  it("asks before replacing an entry with the same title", async () => {
    oldDecision(dir, "Indent with tabs", "Use tabs in Go files.", "required");
    propose();
    const { asked } = await review(["a", "c"]);
    assert.doesNotMatch(asked[1], /pdate/, "an older one can only be replaced");
    assert.deepEqual(stored(), []);
    const { shown } = await review(["a", "p", ""]);
    assert.match(shown, /D-001 {2}Indent with tabs \(same title\)\n {4}Use tabs in Go files\./);
    assert.deepEqual(approvedEntries(dir).map((e) => [e.id, e.entry?.supersedes, e.enforce]), [["R-001", ["D-001"], "required"]]);
    assert.equal(listDecisions(dir, { includeAll: true })[0].supersededBy, "R-001");
  });

  it("shows near matches, and updates, replaces or keeps both as the person says", async () => {
    const first = { text: "Indent source files with tabs, because the linter expects them.", evidence: [{ line: 1, quote: "tabs", from: "user" as const }] };
    const near = { title: "Source files use tabs", text: "The linter expects source files to indent with tabs.", evidence: [{ line: 1, quote: "yes, tabs everywhere", from: "user" as const }] };
    propose({ ...first, paths: ["src/**"] });
    propose({ title: "Deploy from main", text: "Releases come from the main branch only." });
    const quiet = await review(["a", "a"]);
    assert.equal(quiet.asked.length, 2, "nothing is alike, so it doesn't ask");

    propose(near);
    const { shown } = await review(["a", "x", "c", "s"]);
    assert.match(shown, /R-001 {2}Indent with tabs\n {4}Indent source files with tabs/);
    assert.ok(!shown.includes("R-002  Deploy"));
    await review(["a", "u", ""]);
    assert.deepEqual([entry("R-001").title, entry("R-001").text, entry("R-001").paths, entry("R-001").evidence.quote], [near.title, near.text, ["src/**"], "yes, tabs everywhere"]);
    assert.equal(stored().length, 2);

    propose({ ...near, title: "Tabs in source files", text: "Source files indent with tabs; the linter expects it." });
    await review(["a", "b"]);
    assert.deepEqual(approvedEntries(dir).map((e) => e.id), ["R-001", "R-002", "R-003"]);

    propose({ ...near, title: "Source files indent with tabs", text: "The linter expects tabs in source files." });
    const many = await review(["a", "p", "", "p", "R-002", "r-003", ""]);
    assert.match(many.shown, /R-002 is not one of these/);
    assert.deepEqual(approvedEntries(dir).map((e) => e.id), ["R-001", "R-002", "R-004"]);
    assert.deepEqual([entry("R-003").superseded_by, entry("R-004").supersedes], ["R-004", ["R-003"]]);
  });

  /** What the review showed of rule files, byte for byte, in order. */
  const filesShown = (shown: string) => shown.split(/^  What Claude gets.*\n/m).slice(1).map((t) => `${/^(?: {2}\| .*\n?)+/.exec(t)![0].trimEnd().replace(/^ {2}\| /gm, "")}\n`);
  const fileOf = (id: string) => readFileSync(join(dir, ".claude", "rules", FILES, `${id}.md`), "utf-8");

  it("shows exactly what Claude will get, before it is accepted", async () => {
    propose({ text: "Use tabs, see @README.md.\nIn all files.\nWhy: the linter", paths: ["src/**/*.{ts,tsx}", "app/[id]/x.ts"] });
    const first = await review(["a"]);
    assert.deepEqual(filesShown(first.shown), [fileOf("R-001")]);
    assert.match(first.shown, /when it opens a file under these paths/);
    assert.equal(first.asked.length, 1, "a new one needs no second question");

    propose({ text: "Use tabs everywhere." });
    const { shown, asked } = await review(["a", "p", "n", "a", "u", ""]);
    assert.match(asked[2], /Save it/);
    const [asNew, replacing, updating] = filesShown(shown);
    assert.match(asNew, /^\[MAXME R-002\] Use tabs everywhere/);
    assert.match(replacing, /paths:[\s\S]*R-002/, "a replacement keeps the paths");
    assert.equal(updating, fileOf("R-001"));
    assert.equal(stored().length, 1);

    propose({ change: "replace", target: "R-001", text: "Use spaces." });
    const replaced = await review(["a"]);
    assert.deepEqual(filesShown(replaced.shown), [fileOf("R-002")]);

    propose({ kind: "safety", title: "No pushes", text: "Never push." });
    propose({ kind: "preference", title: "Short", text: "Keep it short." });
    propose({ change: "retire", target: "R-002" });
    assert.deepEqual(filesShown((await review(["s", "s", "s"])).shown), []);
  });

  it("shows the changed text after an edit", async () => {
    propose();
    const { shown } = await review(["e", "a"], () => "Tabs\n\nTabs, please.\n");
    assert.equal(filesShown(shown).at(-1), fileOf("R-001"));
    assert.match(fileOf("R-001"), /Tabs, please/);
  });

  it("doesn't save something other than what was shown", async () => {
    propose();
    let n = 0;
    const shown: string[] = [];
    await reviewInbox(dir, {
      print: (t) => { shown.push(t); }, edit: () => null,
      ask: async () => {
        if (n++ > 1) return null;
        if (n === 1) saveEntry(dir, { scope: "project", kind: "rule", title: "Other", text: "From another session.", evidence: { type: "user", quote: "q" } }, { approved: true });
        return "a";
      },
    });
    assert.match(shown.join("\n"), /something changed since this was shown/);
    assert.deepEqual(filesShown(shown.join("\n")).map((f) => f.slice(0, 13)), ["[MAXME R-001]", "[MAXME R-002]"]);
    assert.equal(filesShown(shown.join("\n"))[1], fileOf("R-002"));
  });

  it("can only update an entry of the same kind", async () => {
    propose();
    await review(["a"]);
    propose({ kind: "decision", text: "Tabs, decided." });
    const { asked } = await review(["a", "u", "b"]);
    assert.doesNotMatch(asked[1], /pdate/);
    assert.deepEqual(stored().map((e) => [e.id, e.status]), [["R-001", "active"], ["D-001", "active"]]);
  });

  it("records only the answer when nothing is new", async () => {
    oldDecision(dir, "Indent with tabs", "Use tabs in every source file.");
    propose();
    assert.equal((await review(["a"])).report.accepted, 1);
    assert.deepEqual([stored(), readAnswers(dir)[0].savedAs], [[], "D-001"]);
  });

  it("asks before replacing a gotcha with the same title", async () => {
    propose({ kind: "gotcha", text: "First." });
    await review(["a"]);
    propose({ kind: "gotcha", text: "Second." });
    await review(["a", "c"]);
    assert.deepEqual(stored().map((e) => [e.id, e.status]), [["G-001", "active"]]);
    await review(["a", "p", ""]);
    assert.deepEqual(approvedEntries(dir).map((e) => [e.id, e.text]), [["G-002", "Second."]]);
    assert.deepEqual([entry("G-001").status, entry("G-001").superseded_by], ["superseded", "G-002"]);
  });

  it("doesn't take the key for reject as a yes to replacing", async () => {
    oldDecision(dir, "Indent with tabs", "Use tabs in Go files.");
    propose();
    await review(["a", "r", ""]);
    assert.deepEqual([approvedEntries(dir).map((e) => e.id), stored()], [["D-001"], []]);
  });

  it("offers the decision that a proposal says it replaces", async () => {
    oldDecision(dir, "Deploy from the staging branch", "Production deploys come from staging.");
    oldDecision(dir, "Name files in lower case", "Lower case only.");
    propose({ kind: "decision", title: "Deploy production from main", text: "Production deploys come from main.\nReplaces: deploys from the staging branch" });
    const { shown } = await review(["a", "p", ""]);
    assert.match(shown, /D-001 {2}Deploy from the staging branch/);
    assert.ok(!shown.includes("D-002"));
    assert.deepEqual(approvedEntries(dir).map((e) => e.id).sort(), ["D-002", "D-003"]);
    assert.match(entry("D-003").text, /Replaces: deploys from the staging branch/);
  });

  it("shows and saves the same text, without terminal codes or invisible characters", async () => {
    propose({ title: "Tabs\u001b[2K\u202e", text: "Use tabs.\u001b[8m Hidden.\u{e0041}\u200b" });
    const { shown } = await review(["a"]);
    const [e] = stored();
    for (const text of [shown, e.title, e.text]) assert.doesNotMatch(text, /[\u001b\u202e\u200b]|\u{e0041}/u);
    assert.ok(shown.includes(e.text));
  });

  it("never changes the inbox file, and status counts what waits", async () => {
    propose(); propose({ title: "Two" });
    const before = readFileSync(inboxPath(dir), "utf-8");
    assert.match(statusTool(dir), /Inbox: 2 waiting/);
    await review(["a", "r", ""]);
    assert.equal(readFileSync(inboxPath(dir), "utf-8"), before);
    assert.doesNotMatch(statusTool(dir), /Inbox/);
  });
});

describe("safety proposals", () => {
  const safety = (over: Partial<InboxProposal> = {}) => propose({ kind: "safety", title: "No deploys", text: "Never run `npm run deploy` by hand.", ...over });
  const answer = (command: string) => { const v = checkCommand(loadMergedSafetyRules(dir), command, { cwd: dir }); return v.allowed ? "allow" : v.ask ? "ask" : "block"; };

  it("become a rule that the gate applies", async () => {
    writeSafetyRules(dir, defaultRules());
    safety();
    assert.equal(answer("npm run deploy"), "allow");
    const { asked, shown } = await review(["a", "b", ""]);
    assert.ok(asked.some((q) => q.includes("[npm run deploy]")), "offers the command named in the text");
    assert.equal(answer("cd x && npm run deploy -- --prod"), "block");
    assert.equal(answer("npm publish"), "block");
    assert.match(shown, /Saved as .*npm run deploy/);
    assert.match(readAnswers(dir)[0].savedAs!, /npm run deploy/);
    assert.deepEqual(stored(), []);
  });

  it("can ask first, close a path, make it read-only or protect a branch", async () => {
    for (const title of ["One", "Two", "Three", "Four"]) safety({ title, text: title, paths: ["gen/**"] });
    await review(["a", "k", "terraform apply", "a", "n", "secrets/*", "a", "r", "", "a", "p", "release"]);
    assert.equal(answer("terraform apply"), "ask");
    assert.equal(answer("git push origin release"), "block");
    const rules = loadMergedSafetyRules(dir);
    const may = (path: string, op: "read" | "write") => checkFilePath(rules, join(dir, path), op).allowed;
    assert.deepEqual([may("secrets/a.txt", "read"), may("gen/a.ts", "read"), may("gen/a.ts", "write"), may("src/a.ts", "write")], [false, true, false, true]);
    assert.ok(!readFileSync(join(dir, STORAGE_DIR, "safety", "rules.yaml"), "utf-8").includes(dir), "paths stay relative to the project");
  });

  it("work in a folder with ~ in its name, as in Windows' short names", () => {
    const project = join(dir, "RUNNER~1");
    mkdirSync(join(project, STORAGE_DIR), { recursive: true });
    addWorkingRule(project, "fs_deny", "secrets/*");
    addWorkingRule(project, "fs_readonly", "gen/**");
    const rules = loadMergedSafetyRules(project);
    assert.equal(checkFilePath(rules, join(project, "secrets", "a"), "read").allowed, false);
    assert.equal(checkFilePath(rules, join(project, "gen", "a"), "write").allowed, false);
    assert.equal(checkFilePath(rules, join(home, ".ssh", "id_rsa"), "read").allowed, false);
  });

  it("close a path written with / for a file given with \\, as on Windows", () => {
    const rules = loadMergedSafetyRules(dir);
    rules.filesystem.deniedPaths = ["C:/Users/me/.ssh/", ".env"];
    const may = (path: string) => checkFilePath(rules, path, "read").allowed;
    assert.deepEqual([may("C:\\Users\\me\\.ssh\\id_rsa"), may("C:\\work\\.env"), may("C:\\work\\a.ts")], [false, false, true]);
  });

  it("aren't accepted without a rule that works", async () => {
    safety({ text: "Be careful." });
    for (const answers of [["a", "c"], ["a"], ["a", "b", ""], ["a", "b", "npm publish --dry-run"], ["a", "k", "npm publish"], ["a", "r", "*.lock"]]) {
      const { report } = await review(answers);
      assert.deepEqual([report.accepted, report.left], [0, 1], answers.join());
    }
    assert.ok(!existsSync(join(dir, STORAGE_DIR, "safety")));
  });
});

describe("proposals from an agent", () => {
  const agent = (over: Partial<InboxProposal> = {}) => propose({ source: "agent", basis: "unchecked", evidence: [{ line: 0, quote: "always use tabs", from: "agent" }], ...over });

  it("are shown as unchecked, also in what is saved", async () => {
    agent({ paths: ["src/**"] });
    const { shown } = await review(["a"]);
    assert.match(shown, /hasn't been checked/);
    assert.match(shown, /Applies to: src\/\*\*/);
    assert.doesNotMatch(shown, /You said/);
    assert.deepEqual([entry("R-001").evidence.type, entry("R-001").paths, entry("R-001").load], ["agent", ["src/**"], "trigger"]);
    propose({ title: "From the audit" });
    assert.doesNotMatch((await review([])).shown, /hasn't been checked/);
  });

  it("can replace or retire an entry, which is shown first", async () => {
    oldDecision(dir, "Indent", "Use spaces.");
    oldDecision(dir, "Old", "Drop me.");
    agent({ change: "replace", target: "D-001" });
    agent({ title: "Old", text: "We no longer do this.", change: "retire", target: "D-002" });
    const { shown, report } = await review(["a", "a"]);
    assert.equal(report.accepted, 2);
    assert.match(shown, /Replace D-001[\s\S]*Use spaces\.[\s\S]*Retire D-002[\s\S]*Drop me\./);
    assert.deepEqual(approvedEntries(dir).map((e) => [e.id, e.entry?.supersedes]), [["R-001", ["D-001"]]]);
    assert.match(listDecisions(dir, { includeAll: true }).find((d) => d.id === "D-002")!.revokedReason!, /no longer do this/);
  });

  it("keeps a copy of a memory it replaces or retires", async () => {
    oldMemory(dir, "Build first", "First.");
    agent({ kind: "gotcha", title: "Build first", text: "Second.", change: "replace", target: "build-first" });
    await review(["a"]);
    assert.deepEqual(approvedEntries(dir).map((e) => [e.id, e.text]), [["G-001", "Second."]]);
    agent({ kind: "gotcha", title: "Gone", text: "Fixed upstream.", change: "retire", target: "G-001" });
    await review(["a"]);
    assert.deepEqual(approvedEntries(dir), []);
    const archive = join(dir, STORAGE_DIR, "archive");
    const kept = readdirSync(archive).map((f) => readFileSync(join(archive, f), "utf-8")).join("\n");
    assert.ok(kept.includes("First.") && kept.includes("Second.") && kept.includes("Fixed upstream."), kept);
  });

  it("point out an email address, because project memory is shared", async () => {
    agent({ text: "Ask jo@client.com before a release." });
    agent({ kind: "lesson", title: "Mail", text: "Ask jo@client.com." });
    const { shown } = await review(["a", "a"]);
    assert.equal(shown.match(/meant to be shared, and this holds an email address/g)?.length, 1);
    assert.equal(stored().length, 1);
  });

  it("wait if the entry is gone by then", async () => {
    agent({ change: "retire", target: "D-007" });
    const { report, shown } = await review(["a"]);
    assert.deepEqual([report.accepted, report.left], [0, 1]);
    assert.match(shown, /D-007/);
  });
});

describe("only a person can review", () => {
  it("recognizes the command in its usual forms", () => {
    for (const c of [`${BIN} review`, `cd x && ${BIN} review .`, `/usr/bin/${BIN} review`, `npx ${BIN} review`, `node dist/${BIN}.js review`, `yes a | ${BIN} review`,
      `bash -c "${BIN} review"`, `script -q /dev/null ${BIN} review`, `script -c "${BIN} review" /dev/null`, `tmux new -d '${BIN} review'`, "npx tsx src/cli.ts review"]) {
      assert.ok(runsOwnCommand(c), c);
    }
    for (const c of [`${BIN} status`, `${BIN} dream review`, `git commit -m "Add ${BIN} review"`, "gh pr review 3", `grep -r "${BIN} review" docs`]) assert.equal(runsOwnCommand(c), null, c);
  });

  it("blocks the ways to open a form and answer it for the user", () => {
    for (const c of [`claude -p "/${BIN}:review"`, `echo "/${BIN}:start" | claude -p`, `claude --settings x.json -p '/${BIN}:retire R-001'`,
      `node /x/${BIN}/plugin/server.mjs`, `cd plugin && node ./plugin/server.mjs < in.json`, `${BIN} serve`]) assert.ok(runsOwnCommand(c), c);
    for (const c of ["claude --version", `claude -p "/${BIN}:tidy"`, `cat plugin/server.mjs`, "node other/server.mjs", `grep "/${BIN}:review" README.md`]) assert.equal(runsOwnCommand(c), null, c);
  });

  it("is blocked for agents, with the command for the user", () => {
    const r = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "hook", "pre-tool-use", "--workspace", dir], {
      input: JSON.stringify({ tool_name: "Bash", tool_input: { command: `yes a | ${BIN} review` } }), encoding: "utf-8",
    });
    const out = JSON.parse(r.stdout).hookSpecificOutput;
    assert.equal(out.permissionDecision, "deny");
    assert.match(out.permissionDecisionReason, new RegExp(`Only the user[\\s\\S]*${BIN} review`));
  });

  it("refuses to run without a terminal", () => {
    propose();
    const r = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "review", dir], { input: "a\n", encoding: "utf-8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /needs a person/);
    assert.ok(!existsSync(answersPath(dir)));
  });
});
