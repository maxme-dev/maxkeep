import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BIN, FILES, STORAGE_DIR } from "../src/brand.js";
import { findApproved, retireApproved, saveApproved } from "../src/entries/approved.js";
import { localDate } from "../src/entries/entry.js";
import { rulesDir, syncRuleFiles } from "../src/entries/rule-files.js";
import type { SaveInput } from "../src/entries/store.js";
import { loadLogPath, logLoad, readLoads } from "../src/storage/load-log.js";
import { listRules, showRule } from "../src/tools/rules.js";
import { makeStorage } from "./storage-helper.js";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "rules-cmd-")); makeStorage(dir); });
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const today = localDate();
const save = (over: Partial<SaveInput> = {}, on?: string) => saveApproved(dir, {
  scope: "project", kind: "rule", title: "Use tabs", text: "Indent with tabs.", evidence: { type: "user", quote: "we use tabs here" }, ...over,
}, on ? findApproved(dir, on)! : undefined).entry;
const docs = { kind: "gotcha", title: "Docs need a build", text: "Run the build before the docs.", paths: ["docs/**"], evidence: { type: "tool-output", quote: "Error: no dist" } } as const;
const put = (path: string, text: string) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
/** A local time, so that the test holds in every time zone. */
const at = (time: string) => new Date(`2026-12-20T${time}:00`).toISOString();

describe("the list of rules", () => {
  it("shows for each one where it applies, its source, its approval and its last load", () => {
    save({ enforce: "required" });
    save({ ...docs });
    save({ kind: "decision", title: "Tests by hand", text: "Run e2e by hand.", commands: ["npm run e2e"], evidence: { type: "agent", quote: "by hand" } });
    syncRuleFiles(dir);
    logLoad(dir, { at: at("09:30"), id: "R-001", why: "session_start" });
    logLoad(dir, { at: at("10:45"), id: "R-001", why: "session_start" });
    assert.equal(listRules(dir), `In every session:
  R-001  Use tabs [required]
         Your words, approved ${today}.
         Last loaded 2026-12-20 10:45.

When Claude opens certain files:
  G-001  Docs need a build
         Files: docs/**
         Tool output, approved ${today}.
         No load logged.

Only when Claude looks it up with \`recall\`, which isn't logged:
  D-001  Tests by hand
         Commands: npm run e2e
         A quote from an agent, not checked against the session, approved ${today}.

The log of loads on this machine starts 2026-12-20 09:30.

More about one: ${BIN} rules <ID>. To take one out: ${BIN} retire <ID>`);
  });

  it("says when there are none, when nothing is logged, and when a rule can't load", () => {
    assert.match(listRules(dir), /^No approved rules/);
    save();
    assert.match(listRules(dir), /Not loaded: it has no rule file/);
    syncRuleFiles(dir);
    assert.match(listRules(dir), /No load logged\.[\s\S]*No loads are logged on this machine yet/);
  });

  it("leaves out what is retired, replaced or expired, and shows files that need fixing", () => {
    save();
    save({ title: "Use spaces", text: "Indent with spaces." }, "R-001");
    save({ title: "Freeze", text: "No deploys.", expires: today });
    put(`${STORAGE_DIR}/gotchas/G-009-x.md`, "no header\n");
    const list = listRules(dir, "2999-01-01");
    assert.doesNotMatch(list, /R-001|R-003/);
    assert.match(list, /R-002 {2}Use spaces/);
    assert.ok(list.includes(`Not in use until you fix the file:\n  ${join(STORAGE_DIR, "gotchas", "G-009-x.md")}: the header`), list);
  });

  it("shows older entries, and nothing that could fake what is on screen", () => {
    put(`${STORAGE_DIR}/memory/patterns/old-one.md`, "---\nslug: old-one\ntype: pattern\ntitle: Old one\ndate: 2026-01-02\nkeywords: []\nsource: session\n---\nSomething old.\n");
    save();
    put(`${STORAGE_DIR}/gotchas/G-001-x.md`, `---\nid: G-001\nkind: gotcha\ntitle: "a\\e[2Kb"\nstatus: active\nload: search\nevidence: {type: user, quote: q}\ncreated: 2026-01-01\n---\nText.\n`);
    const list = listRules(dir);
    assert.match(list, /In the older format[\s\S]*old-one {2}Old one/);
    assert.match(list, /a\[2Kb\n.*\n? *Your words, no approval recorded/);
    assert.match(showRule(dir, "OLD-ONE")!, /Old one[\s\S]*It kept no quote or approval/);
  });
});

describe("one rule", () => {
  it("shows its quote, history, what Claude gets, its loads and its files", () => {
    save({ ...docs, details: "It reads dist/.", source: { session: "s-1", pr: "12" } });
    syncRuleFiles(dir);
    for (let i = 0; i < 7; i++) logLoad(dir, { at: at(`10:0${i}`), id: "G-001", why: "path_glob_match", file: "docs/a.md" });
    logLoad(dir, { at: at("11:00"), id: "G-001", why: "something_new" });
    assert.equal(showRule(dir, "g-001"), `G-001  Docs need a build
Gotcha, in use.

Text:
  Run the build before the docs.
  
  It reads dist/.

Applies to:
  Files: docs/**

Why it is here, from tool output:
  "Error: no dist"
  From session s-1, pr 12

History:
  ${today}  Created
  ${today}  Approved

What Claude gets, when it opens a file under these paths:
  | ---
  | paths: ["docs/**"]
  | ---
  | [MAXME G-001] Run the build before the docs.

Loads in the log: 8
  2026-12-20 11:00  something_new
  2026-12-20 10:06  Claude opened docs/a.md
  2026-12-20 10:05  Claude opened docs/a.md
  2026-12-20 10:04  Claude opened docs/a.md
  2026-12-20 10:03  Claude opened docs/a.md
  and 3 earlier

Files:
  ${join(STORAGE_DIR, "gotchas", "G-001-docs-need-a-build.md")}
  ${join(".claude", "rules", FILES, "G-001.md")}`);
  });

  it("still explains one that was replaced, retired or has expired", () => {
    save();
    save({ title: "Use spaces", text: "Indent with spaces." }, "R-001");
    assert.match(showRule(dir, "R-001")!, /replaced by R-002 \(Use spaces\)\.[\s\S]*\d  Replaced by R-002/);
    assert.match(showRule(dir, "R-002")!, /Took the place of R-001 \(Use tabs\)/);
    retireApproved(dir, findApproved(dir, "R-002")!, "We format on save.");
    assert.match(showRule(dir, "R-002")!, /Rule, advisory, retired\.[\s\S]*Retired: We format on save\./);
    save({ title: "Freeze", text: "No deploys.", expires: today });
    assert.match(showRule(dir, "R-003", "2999-01-01")!, /expired, the last day was/);
    assert.equal(showRule(dir, "R-099"), null);
  });
});

describe("reading the log", () => {
  it("joins both files in order and skips damaged lines", () => {
    const line = (time: string) => JSON.stringify({ at: at(time), id: "R-001", why: "compact" });
    put(`${STORAGE_DIR}/log/loads.1.jsonl`, `${line("08:00")}\n{"at":"20\n`);
    writeFileSync(loadLogPath(dir), `${line("10:00")}\nnull\n{"id":"R-001"}\n${line("09:00")}\n`);
    assert.deepEqual(readLoads(dir).map((l) => l.at), [at("08:00"), at("09:00"), at("10:00")]);
  });
});

describe("the command", () => {
  const run = (...args: string[]) => {
    const r = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), join(import.meta.dirname, "..", "src", "cli.ts"), "rules", ...args], { cwd: dir, encoding: "utf-8" });
    return [r.status, r.stdout, r.stderr] as const;
  };
  it("takes a folder, an id, or both, and writes nothing", () => {
    save();
    mkdirSync(join(dir, "sub"));
    assert.equal(run()[1], `${listRules(dir)}\n`);
    assert.equal(run(dir)[1], `${listRules(dir)}\n`);
    assert.equal(run("r-001")[1], `${showRule(dir, "R-001")}\n`);
    assert.equal(run("R-001", dir)[1], `${showRule(dir, "R-001")}\n`);
    assert.deepEqual([run("R-009")[0], run("sub")[0], run("--all")[0]], [1, 1, 2]);
    assert.match(run("R-009")[2], /There is no rule R-009/);
    assert.throws(() => rmSync(rulesDir(dir)), /ENOENT/);
  });
});
