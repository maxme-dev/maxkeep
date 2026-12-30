import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { FILES, STORAGE_DIR } from "../src/brand.js";
import { saveApproved } from "../src/entries/approved.js";
import { syncRuleFiles } from "../src/entries/rule-files.js";
import { setConfig } from "../src/storage/config.js";
import { applyGitSetting, gitMismatch } from "../src/storage/git-share.js";
import { initProject } from "../src/tools/init.js";

let dir = "";
let home = "";
const real = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "git-share-"));
  home = mkdtempSync(join(tmpdir(), "git-share-home-"));
  process.env.HOME = process.env.USERPROFILE = home;
  git("init", "-q");
  initProject(dir);
});
afterEach(() => {
  for (const [k, v] of Object.entries(real)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  for (const d of [dir, home]) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, encoding: "utf-8" }).stdout;
const commit = () => git("-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "x");
const seen = () => git("status", "--porcelain", "-uall").split("\n").filter(Boolean).map((l) => l.slice(3)).sort();
const put = (path: string, text = "x\n") => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
/** A project in use: one of every kind of file. */
function use() {
  saveApproved(dir, { scope: "project", kind: "rule", title: "Tabs", text: "Use tabs.", evidence: { type: "user", quote: "tabs" } });
  for (const f of ["inbox/proposals.jsonl", "inbox/answers.jsonl", "queue/sessions.jsonl", "log/loads.jsonl", "sessions/a/meta.json", "plans/handoff.md",
    "worklog.jsonl", "something-new/x.json", "memory/patterns/old.md", "rules/.tmp-123"]) put(`${STORAGE_DIR}/${f}`);
  for (const f of ["safety/rules.yaml", "archive/R-000-old.md", "gotchas/G-001-x.md"]) put(`${STORAGE_DIR}/${f}`);
  syncRuleFiles(dir);
}
const SHARED = [`.claude/rules/${FILES}/R-001.md`, ...[".gitignore", "archive/R-000-old.md", "config.yaml", "gotchas/G-001-x.md", "rules/R-001-tabs.md", "safety/rules.yaml"].map((f) => `${STORAGE_DIR}/${f}`)];

describe("what git sees", () => {
  it("shares what was approved, and keeps working files local", () => {
    use();
    assert.deepEqual(seen(), SHARED);
    assert.equal(existsSync(join(dir, ".gitignore")), false);
    assert.equal(gitMismatch(dir), null);
  });

  it("shares nothing with git: off, the generated files included", () => {
    setConfig("project", dir, "git", "off");
    use();
    assert.deepEqual(seen(), []);
    assert.equal(gitMismatch(dir), null);
  });

  it("can be switched, both ways", () => {
    use();
    setConfig("project", dir, "git", "off");
    applyGitSetting(dir);
    assert.deepEqual(seen(), []);
    setConfig("project", dir, "git", "on");
    applyGitSetting(dir);
    assert.deepEqual(seen(), SHARED);
    assert.equal(existsSync(join(dir, ".claude", "rules", FILES, ".gitignore")), false);
  });

  it("follows your own setting, which a project can't loosen", () => {
    setConfig("user", dir, "git", "off");
    writeFileSync(join(dir, STORAGE_DIR, "config.yaml"), "git: on\n");
    use();
    assert.deepEqual(seen(), []);
    assert.throws(() => setConfig("project", dir, "git", "on"), /cannot loosen/);
    assert.throws(() => setConfig("project", dir, "git", "maybe"), /on or off/);
  });

  it("says when git already tracks what should be local", () => {
    use();
    git("add", "-A");
    commit();
    setConfig("project", dir, "git", "off");
    applyGitSetting(dir);
    const command = /git rm -r --cached .*/.exec(gitMismatch(dir) ?? "")![0];
    git(...command.split(" ").slice(1));
    commit();
    assert.deepEqual([seen(), gitMismatch(dir)], [[], null]);
    assert.ok(existsSync(join(dir, STORAGE_DIR, "rules", "R-001-tabs.md")));
  });

  it("says which line of your own keeps the rules out", () => {
    put(".gitignore", "dist/\n.claude/\n");
    assert.match(gitMismatch(dir)!, /because of "\.claude\/" in \.gitignore, line 2/);
    assert.equal(readFileSync(join(dir, ".gitignore"), "utf-8"), "dist/\n.claude/\n");
  });
});
