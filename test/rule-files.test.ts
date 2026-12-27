import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import yaml from "js-yaml";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { convertOlder } from "../src/audit/convert.js";
import { reviewInbox, type ReviewIo } from "../src/audit/review.js";
import { STORAGE_DIR } from "../src/brand.js";
import { ruleFile, syncRuleFiles } from "../src/entries/rule-files.js";
import { retireEntry, saveEntry, type SaveInput, type StoredEntry } from "../src/entries/store.js";
import { proposeTool } from "../src/tools/agent-tools.js";
import { oldDecision } from "./old-entries.js";
import { makeStorage } from "./storage-helper.js";

let dir = "";
let rules = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rule-files-"));
  makeStorage(dir);
  rules = join(dir, ".claude", "rules", "maxme");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function save(input: Partial<SaveInput>, today?: string): StoredEntry {
  const r = saveEntry(dir, {
    scope: "project", kind: "rule", title: `Title ${Math.random()}`, text: "Use tabs.", evidence: { type: "user", quote: "tabs please" }, ...input,
  }, { approved: true, today });
  assert.equal(r.outcome, "saved");
  return (r as { entry: StoredEntry }).entry;
}
const files = () => (existsSync(rules) ? readdirSync(rules).sort() : []);
const read = (id: string) => readFileSync(join(rules, `${id}.md`), "utf-8");
const pathsOf = (file: string) => (yaml.load(/^---\n([\s\S]*?)\n---\n/.exec(file)![1]) as { paths: string[] }).paths;

describe("rule files for Claude Code", () => {
  it("writes the exact file for each kind", () => {
    save({ kind: "gotcha", text: "`docs:spec` reads the built files, so run `npm run build` first.\n\nMore about it.", details: "Long story.", paths: ["docs/**"] });
    save({ kind: "rule", text: "Use tabs.\nIn every file.", load: "always", enforce: "required" });
    save({ kind: "decision", text: "We use Postgres.", paths: ["db/**", "*.sql"] });
    assert.deepEqual(syncRuleFiles(dir), { written: ["D-001", "G-001", "R-001"], removed: [], leftOut: [] });
    assert.deepEqual(files(), ["D-001.md", "G-001.md", "R-001.md"]);
    assert.equal(read("G-001"), '---\npaths: ["docs/**"]\n---\n[MAXME G-001] `docs:spec` reads the built files, so run `npm run build` first.\n');
    assert.equal(read("R-001"), "[MAXME R-001] [required] Use tabs.\nIn every file.\n");
    assert.equal(read("D-001"), '---\npaths: ["db/**", "*.sql"]\n---\n[MAXME D-001] We use Postgres.\n');
  });

  it("loads in every session only what is marked so, and leaves the rest to recall", () => {
    save({ load: "always", paths: ["src/**"] });
    save({ load: "search" });
    save({ commands: ["npm publish"] });
    syncRuleFiles(dir);
    assert.deepEqual(files(), ["R-001.md"]);
    assert.doesNotMatch(read("R-001"), /paths/);
  });

  it("keeps unusual paths, and makes folder names in brackets match", () => {
    const given = ["src/**/*.{ts,tsx}", "it's \"quoted\"/**", "note: b # c/*.md", "lib/*.[jt]s", "[a-z]*/x", "photos \\[2024/**"];
    const e = save({ paths: given });
    assert.deepEqual(pathsOf(ruleFile(e)!), given);
    const names = save({ paths: ["app/[id]/page.tsx", "app/[...slug]/**", "app/[[...all]]/**", "pages/[id].tsx", "photos [2024/**"] });
    assert.deepEqual(pathsOf(ruleFile(names)!), ["app/\\[id\\]/page.tsx", "app/\\[...slug\\]/**", "app/\\[\\[...all\\]\\]/**", "pages/\\[id\\].tsx", "photos \\[2024/**"]);
  });

  it("doesn't pull in other files or lose text", () => {
    const text = (t: string) => ruleFile(save({ load: "always", text: t }))!.split("] ").slice(1).join("] ");
    assert.equal(text("Install @types/node, see @README.md."), "Install `@types/node`, see `@README.md`.\n");
    assert.equal(text("Run `npm i @types/node` and mail me@example.com."), "Run `npm i @types/node` and mail me@example.com.\n");
    assert.equal(text("Start files with\n<!-- generated -->\nso we know."), "Start files with\n\\<!-- generated -->\nso we know.\n");
  });

  it("says where a decision is recorded, and until when something holds", () => {
    assert.equal(ruleFile(save({ kind: "decision", title: "Use Postgres", text: "", points_to: "docs/adr/7.md", load: "always" })), "[MAXME D-001] Use Postgres. Recorded in docs/adr/7.md\n");
    assert.equal(ruleFile(save({ text: "Leave pricing alone.", load: "always", expires: "2999-01-15" })), "[MAXME R-001] Leave pricing alone. (Until 2999-01-15.)\n");
  });

  it("removes the file when an entry is replaced, retired or past its last day", () => {
    const [a, b] = [save({ load: "always" }), save({ load: "always" })];
    save({ load: "always", expires: "2026-01-02" }, "2026-01-01");
    syncRuleFiles(dir, "2026-01-02");
    assert.deepEqual(files(), ["R-001.md", "R-002.md", "R-003.md"]);
    save({ replaces: a.id });
    retireEntry(dir, "project", b.id, "Not needed");
    assert.deepEqual(syncRuleFiles(dir, "2026-01-03"), { written: ["R-004"], removed: ["R-001", "R-002", "R-003"], leftOut: [] });
    assert.deepEqual(files(), ["R-004.md"]);
  });

  it("restores a changed file, leaves an unchanged one alone, and never touches yours", () => {
    save({ load: "always" });
    syncRuleFiles(dir);
    const before = statSync(join(rules, "R-001.md")).mtimeMs;
    writeFileSync(join(rules, "notes.md"), "mine");
    writeFileSync(join(rules, "..", "R-009.md"), "mine too");
    assert.deepEqual(syncRuleFiles(dir), { written: [], removed: [], leftOut: [] });
    assert.equal(statSync(join(rules, "R-001.md")).mtimeMs, before);
    writeFileSync(join(rules, "R-001.md"), "changed");
    assert.deepEqual(syncRuleFiles(dir).written, ["R-001"]);
    assert.match(read("R-001"), /Use tabs/);
    assert.deepEqual(files(), ["R-001.md", "notes.md"]);
    assert.ok(existsSync(join(rules, "..", "R-009.md")));
  });

  it("has no hidden characters, whoever wrote the entry", () => {
    const file = ruleFile(save({ text: "Use\u200b tabs\u202e.\u001b[31m", paths: ["src/\u200bx/**"] }))!;
    assert.equal(file, '---\npaths: ["src/x/**"]\n---\n[MAXME R-001] Use tabs.[31m\n');
  });

  it("makes no folder when there is nothing to load", () => {
    syncRuleFiles(dir);
    assert.equal(existsSync(join(dir, ".claude")), false);
  });

  const io = (answers: string[], shown: string[] = []): ReviewIo => ({ ask: async () => answers.shift() ?? null, print: (t) => { shown.push(t); }, edit: () => null });

  it("follows the review: accept, retire and convert", async () => {
    proposeTool(dir, { kind: "gotcha", title: "Build first", text: "Run the build before the docs.", quote: "build first", paths: ["docs/**"] });
    await reviewInbox(dir, io(["a"]));
    assert.deepEqual(files(), ["G-001.md"]);
    proposeTool(dir, { kind: "gotcha", change: "retire", id: "G-001", title: "Build first", text: "Not true any more.", quote: "drop it" });
    await reviewInbox(dir, io(["a"]));
    assert.deepEqual(files(), []);
    oldDecision(dir, "Deploy from main", "Only main.", "required");
    await convertOlder(dir, io(["y", "d", "", ""]));
    assert.equal(read("D-001"), "[MAXME D-001] [required] Only main.\n");
  });

  it("says so when the entry was saved but its rule file couldn't be written", async () => {
    mkdirSync(join(dir, ".claude"));
    writeFileSync(join(dir, ".claude", "rules"), "a file, not a folder");
    proposeTool(dir, { kind: "rule", title: "Tabs", text: "Use tabs.", quote: "tabs" });
    const shown: string[] = [];
    const report = await reviewInbox(dir, io(["a"], shown));
    assert.equal(report.accepted, 1);
    assert.match(shown.join("\n"), /Saved as R-001[\s\S]*rule files .*not up to date/);
  });
});
