import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STORAGE_DIR } from "../src/brand.js";
import { findApproved, saveApproved } from "../src/entries/approved.js";
import { rulesDir, syncRuleFiles } from "../src/entries/rule-files.js";
import { retireRule } from "../src/tools/retire.js";
import { showRule } from "../src/tools/rules.js";
import { makeStorage } from "./storage-helper.js";

let dir = "";
let said: string[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "retire-"));
  said = [];
  makeStorage(dir);
  save("Use tabs");
  save("Test first");
  syncRuleFiles(dir);
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const save = (title: string) => saveApproved(dir, { scope: "project", kind: "rule", title, text: `${title}.`, evidence: { type: "user", quote: title } });
const io = (answer: string | null, meanwhile = () => {}) => ({ ask: async (q: string) => { said.push(q); meanwhile(); return answer; }, print: (t: string) => { said.push(t); } });
const ruleFiles = () => readdirSync(rulesDir(dir)).sort();

describe("retire", () => {
  it("shows the rule, asks why, removes its file and keeps the original with the reason", async () => {
    const shown = showRule(dir, "R-001");
    assert.equal(await retireRule(dir, "r-001", io("  We format\n on save. ")), true);
    assert.equal(said[0], shown);
    assert.match(said[1], /Why is R-001 no longer right/);
    assert.deepEqual(ruleFiles(), ["R-002.md"]);
    assert.ok(existsSync(join(dir, STORAGE_DIR, "archive", "R-001-use-tabs.md")));
    assert.match(showRule(dir, "R-001")!, /Retired: We format on save\./);
  });

  it("changes nothing without a reason", async () => {
    for (const answer of [null, "", "  "]) assert.equal(await retireRule(dir, "R-001", io(answer)), false);
    assert.ok(findApproved(dir, "R-001"));
    assert.deepEqual(ruleFiles(), ["R-001.md", "R-002.md"]);
  });

  it("refuses one that isn't there, is already out, or changed while it was shown", async () => {
    await assert.rejects(retireRule(dir, "R-009", io("x")), /no rule R-009/);
    const file = findApproved(dir, "R-002")!.entry!.file;
    await assert.rejects(retireRule(dir, "R-002", io("x", () => writeFileSync(file, showRuleSource("Another text.")))), /changed since it was shown/);
    assert.ok(findApproved(dir, "R-002"));
    await retireRule(dir, "R-001", io("x"));
    await assert.rejects(retireRule(dir, "R-001", io("x")), /not in use any more/);
  });

  it("takes an entry in the older format too", async () => {
    mkdirSync(join(dir, STORAGE_DIR, "memory", "patterns"), { recursive: true });
    writeFileSync(join(dir, STORAGE_DIR, "memory", "patterns", "old-one.md"), "---\nslug: old-one\ntype: pattern\ntitle: Old one\ndate: 2026-01-02\nkeywords: []\nsource: session\n---\nSomething old.\n");
    assert.equal(await retireRule(dir, "old-one", io("Outdated.")), true);
    assert.equal(findApproved(dir, "old-one"), null);
  });

  it("needs a person at a terminal", () => {
    const run = (...args: string[]) => spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), join(import.meta.dirname, "..", "src", "cli.ts"), "retire", ...args], { cwd: dir, encoding: "utf-8", input: "because\n" });
    const r = run("R-001");
    assert.deepEqual([r.status, /needs a person at a terminal/.test(r.stderr)], [1, true]);
    assert.ok(findApproved(dir, "R-001"));
    assert.equal(run().status, 2);
  });
});

const showRuleSource = (text: string) =>
  `---\nid: R-002\nkind: rule\ntitle: Test first\nstatus: active\nload: always\nevidence: {type: user, quote: q}\ncreated: 2026-01-01\n---\n${text}\n`;
