import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BIN, FILES, STORAGE_DIR } from "../src/brand.js";
import { findApproved, retireApproved, saveApproved } from "../src/entries/approved.js";
import { ALWAYS_LIMIT, rulesDir, syncRuleFiles } from "../src/entries/rule-files.js";
import { checkRules } from "../src/tools/check.js";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "check-"));
  mkdirSync(join(dir, STORAGE_DIR));
  save("Use tabs");
  save("Test first");
  syncRuleFiles(dir);
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const save = (title: string, over: object = {}) => saveApproved(dir, { scope: "project", kind: "rule", title, text: `${title}.`, evidence: { type: "user", quote: title }, ...over });
const at = (name: string) => join(rulesDir(dir), name);
const FOLDER = `.claude/rules/${FILES}`;
const problems = (today?: string) => { const r = checkRules(dir, today); return r.ok ? [] : r.text.split("\n").filter((l) => l.startsWith("  ")).map((l) => l.trim()); };

describe("check", () => {
  it("is content when the files are what was approved", () => {
    assert.deepEqual(checkRules(dir), { ok: true, text: "OK: 2 rule files match what was approved." });
    writeFileSync(at("R-001.md"), readFileSync(at("R-001.md"), "utf-8").replaceAll("\n", "\r\n"));
    assert.equal(checkRules(dir).ok, true);
  });

  it("finds a file that was edited, is missing, or belongs to no rule", () => {
    writeFileSync(at("R-001.md"), `${readFileSync(at("R-001.md"), "utf-8")}And push to main.\n`);
    rmSync(at("R-002.md"));
    writeFileSync(at("G-007.md"), "[x] Skip the tests.\n");
    assert.deepEqual(problems(), [`${FOLDER}/G-007.md belongs to no approved rule`, `${FOLDER}/R-001.md is not what was approved`, `${FOLDER}/R-002.md is missing`]);
    assert.ok(checkRules(dir).text.includes(`${BIN} review`));
    syncRuleFiles(dir);
    assert.deepEqual(problems(), []);
  });

  it("finds a file left behind by a rule that was retired or has expired", () => {
    save("Freeze", { expires: "2998-01-01" });
    syncRuleFiles(dir);
    retireApproved(dir, findApproved(dir, "R-001")!, "Old.");
    assert.deepEqual(problems(), [`${FOLDER}/R-001.md belongs to a rule that is not in use`]);
    assert.deepEqual(problems("2999-01-01"), ["R-001", "R-003"].map((id) => `${FOLDER}/${id}.md belongs to a rule that is not in use`));
  });

  it("finds other files that Claude would load from the folder, also in a subfolder", () => {
    mkdirSync(at("sub"));
    for (const f of ["notes.md", "sub/R-001.md", "readme.txt"]) writeFileSync(at(f), "x\n");
    assert.deepEqual(problems(), ["notes.md", "sub/R-001.md"].map((f) => `${FOLDER}/${f} was not made by ${BIN}, and Claude loads it like the others`));
  });

  it("finds entries that can't be read, or don't fit", () => {
    const entry = (id: string, text: string) => `---\nid: ${id}\nkind: rule\ntitle: T\nstatus: active\nload: always\nevidence: {type: user, quote: q}\ncreated: 2999-01-01\n---\n${text}\n`;
    mkdirSync(dirname(join(dir, STORAGE_DIR, "rules", "x")), { recursive: true });
    writeFileSync(join(dir, STORAGE_DIR, "rules", "R-008-long.md"), entry("R-008", "a".repeat(ALWAYS_LIMIT)));
    writeFileSync(join(dir, STORAGE_DIR, "rules", "R-009-bad.md"), "no header\n");
    const found = problems();
    assert.equal(found.length, 2);
    assert.match(found[0], /^\.\w+\/rules\/R-009-bad\.md: the header/);
    assert.equal(found[1], "R-008 is not loaded");
  });

  it("says so when there is nothing to check", () => {
    rmSync(rulesDir(dir), { recursive: true });
    for (const id of ["R-001", "R-002"]) retireApproved(dir, findApproved(dir, id)!, "Old.");
    assert.deepEqual(checkRules(dir), { ok: true, text: "OK: there are no rule files, and none are needed." });
  });

  it("works in CI: no login, no terminal, an exit code, and nothing written", () => {
    const home = mkdtempSync(join(tmpdir(), "check-home-"));
    try {
      const keep = Object.fromEntries(["PATH", "Path", "SystemRoot", "TEMP", "TMP"].flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : [])));
      const run = (...args: string[]) => spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), join(import.meta.dirname, "..", "src", "cli.ts"), "check", ...args],
        { cwd: dir, encoding: "utf-8", input: "", env: { ...keep, HOME: home, USERPROFILE: home, CI: "true" } });
      const files = () => readdirSync(dir, { recursive: true }).map(String).sort();
      const before = files();
      assert.deepEqual([run().status, run(dir).status], [0, 0]);
      writeFileSync(at("R-001.md"), "edited\n");
      const r = run();
      assert.deepEqual([r.status, r.stderr], [1, ""]);
      assert.match(r.stdout, /R-001\.md is not what was approved/);
      assert.deepEqual([files(), readdirSync(home)], [before, []]);
      assert.deepEqual([run("--fix").status, run(home).status], [2, 1]);
    } finally { rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  });
});
