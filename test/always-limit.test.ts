import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { convertOlder } from "../src/audit/convert.js";
import { reviewInbox, type ReviewIo } from "../src/audit/review.js";
import { STORAGE_DIR } from "../src/brand.js";
import { approvedEntries, findApproved, saveApproved } from "../src/entries/approved.js";
import { ALWAYS_LIMIT, alwaysLoaded, sizeOf, syncRuleFiles } from "../src/entries/rule-files.js";
import { saveEntry, type SaveInput } from "../src/entries/store.js";
import { proposeTool } from "../src/tools/agent-tools.js";
import { statusTool } from "../src/tools/status.js";
import { oldDecision } from "./old-entries.js";
import { makeStorage } from "./storage-helper.js";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "limit-")); makeStorage(dir); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const PREFIX = "[MAXME R-001] \n".length;
/** A rule whose file has exactly this many characters. */
const rule = (title: string, size: number, over: Partial<SaveInput> = {}): SaveInput =>
  ({ scope: "project", kind: "rule", title, text: "x".repeat(size - PREFIX), evidence: { type: "user", quote: "q" }, ...over });
/** As if written by hand: not held to the limit. */
const byHand = (input: SaveInput, today?: string) => saveEntry(dir, { load: "always", ...input }, { approved: true, today });
const loaded = () => {
  const folder = join(dir, ".claude", "rules", "maxme");
  return readdirSync(folder).sort().map((f) => readFileSync(join(folder, f), "utf-8")).filter((t) => !t.startsWith("---")).reduce((n, t) => n + [...t].length, 0);
};
async function run(answers: string[], work: (dir: string, io: ReviewIo) => Promise<unknown> = reviewInbox) {
  const shown: string[] = [];
  const asked: string[] = [];
  await work(dir, { ask: async (q) => { asked.push(q); return answers.shift() ?? null; }, print: (t) => { shown.push(t); }, edit: () => null });
  return { shown: shown.join("\n"), asked };
}
const propose = (title: string, size: number, paths?: string[]) =>
  proposeTool(dir, { kind: "rule", title, text: "y".repeat(size - PREFIX), quote: "q", ...(paths ? { paths } : {}) });
const ids = () => approvedEntries(dir).map((e) => e.id);

describe("the limit on what loads in every session", () => {
  it("can be reached but not passed", () => {
    saveApproved(dir, rule("One", 6000));
    saveApproved(dir, rule("Two", 4000));
    syncRuleFiles(dir);
    assert.equal(loaded(), ALWAYS_LIMIT);
    assert.throws(() => saveApproved(dir, rule("Three", PREFIX + 1)), /Not saved: rules that load in every session would pass 10000/);
    assert.deepEqual(ids(), ["R-001", "R-002"]);
    saveApproved(dir, rule("Three", 5000, { paths: ["src/**"] }));
    saveApproved(dir, rule("Four", 4000), findApproved(dir, "R-002")!);
    assert.throws(() => saveApproved(dir, rule("Five", 4001), findApproved(dir, "R-004")!), /would pass/);
    assert.throws(() => saveApproved(dir, rule("One", 6001), findApproved(dir, "R-001")!, "update"), /would pass/);
    syncRuleFiles(dir);
    assert.equal(loaded(), ALWAYS_LIMIT);
  });

  it("leaves out what was written past it by hand, and says so", async () => {
    byHand(rule("Old", 6000), "2026-01-01");
    byHand(rule("New", 6000), "2026-01-03");
    byHand(rule("Small", 1000), "2026-01-04");
    assert.deepEqual(syncRuleFiles(dir).leftOut, ["R-002"]);
    assert.equal(loaded(), 7000);
    byHand(rule("Must", 5000, { enforce: "required" }), "2026-01-05");
    assert.deepEqual(syncRuleFiles(dir).leftOut, ["R-001", "R-002"]);
    assert.ok(loaded() <= ALWAYS_LIMIT);
    saveApproved(dir, rule("New", 5000), findApproved(dir, "R-002")!, "update"); // smaller is always fine
    propose("With a path", 100, ["src/**"]);
    assert.match((await run(["a"])).shown, /Not loaded, because[\s\S]*R-002/);
  });

  it("asks nothing while there is room", async () => {
    saveApproved(dir, rule("One", 9000));
    propose("Two", 1000);
    assert.equal((await run(["a"])).asked.length, 1);
    assert.match(statusTool(dir), /Loads in every session: 10000 of 10000 characters/);
  });

  it("gives the new one a path", async () => {
    saveApproved(dir, rule("One", 9000));
    propose("Two", 2000);
    const { shown } = await run(["a", "x", "t", "", "t", "src/**, lib/**", ""]);
    assert.match(shown, /This one needs 2,000, and 1,000 are left\.\n {2}R-001 +9,000 {2}One/);
    assert.match(shown, /under these paths:\n {2}\| ---\n {2}\| paths: \["src\/\*\*", "lib\/\*\*"\]/);
    assert.deepEqual(findApproved(dir, "R-002")!.entry!.paths, ["src/**", "lib/**"]);
    assert.equal(loaded(), 9000);
  });

  it("gives another one a path, and keeps the rest of it", async () => {
    saveApproved(dir, rule("One", 5000, { enforce: "required", details: "Why: so", text: "z".repeat(4000) }));
    saveApproved(dir, rule("Two", 5000));
    const before = findApproved(dir, "R-001")!.entry!;
    propose("Three", 2000);
    const { shown } = await run(["a", "a", "R-009", "a", "r-001", "/etc", "a", "R-001", "docs/**", ""]);
    assert.match(shown, /relative to the project/);
    const after = findApproved(dir, "R-001")!.entry!;
    assert.deepEqual(after, { ...before, paths: ["docs/**"], load: "trigger" });
    assert.deepEqual([ids(), loaded()], [["R-001", "R-002", "R-003"], 7000]);
  });

  it("drops as many as it takes, and cancels without a change", async () => {
    for (const t of ["One", "Two", "Three"]) saveApproved(dir, rule(t, 3300));
    propose("Four", 6000);
    await run(["a", "c", "s"]);
    assert.deepEqual(ids(), ["R-001", "R-002", "R-003"]);
    const { asked } = await run(["a", "d", "R-001", "", "d", "R-001", "Out of date", "d", "R-003", "Not needed"]);
    assert.equal(asked.filter((q) => /^Give \[t\]his/.test(q)).length, 3);
    assert.deepEqual(ids(), ["R-002", "R-004"]);
    assert.equal(loaded(), 9300);
  });

  it("holds when replacing and when converting", async () => {
    saveApproved(dir, rule("One", 5000));
    saveApproved(dir, rule("Two", 4000));
    proposeTool(dir, { kind: "rule", title: "One", text: "y".repeat(7000), quote: "q", change: "replace", id: "R-001" });
    const { shown } = await run(["a", "t", "src/**", ""]);
    assert.match(shown, /6,000 are left\.\n {2}R-002 .*Two\n/);
    assert.equal(findApproved(dir, "R-003")!.entry!.load, "trigger");
    oldDecision(dir, "Older", "y".repeat(7000));
    await run(["y", "d", "", "d", "R-002", "Old", ""], convertOlder);
    assert.deepEqual(alwaysLoaded(dir).map((e) => [e.id, sizeOf(e)]), [["D-001", 7000 + PREFIX]]);
  });

  it("offers only a path when one is too long by itself", async () => {
    propose("Huge", 10_001);
    const { asked } = await run(["a", "d", "c"]);
    assert.doesNotMatch(asked[1], /drop|another/);
    assert.deepEqual(ids(), []);
  });
});
