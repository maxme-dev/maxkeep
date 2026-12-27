import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { convertOlder, olderEntries } from "../src/audit/convert.js";
import { STORAGE_DIR } from "../src/brand.js";
import { approvedEntries, personalEntries } from "../src/entries/approved.js";
import { ruleFile } from "../src/entries/rule-files.js";
import { readStore, saveEntry } from "../src/entries/store.js";
import { listDecisions } from "../src/storage/decisions.js";
import { oldDecision, oldMemory } from "./old-entries.js";

let dir = "";
let home = "";
const real = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "convert-"));
  mkdirSync(join(dir, STORAGE_DIR));
  home = mkdtempSync(join(tmpdir(), "convert-home-"));
  process.env.HOME = process.env.USERPROFILE = home;
});
afterEach(() => {
  for (const [k, v] of Object.entries(real)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  for (const d of [dir, home]) rmSync(d, { recursive: true, force: true });
});

async function convert(answers: string[], edit: (text: string) => string | null = () => null) {
  const shown: string[] = [];
  const asked: string[] = [];
  const report = await convertOlder(dir, { ask: async (q) => { asked.push(q); return answers.shift() ?? null; }, print: (t) => { shown.push(t); }, edit });
  return { report, shown: shown.join("\n"), asked };
}
const store = () => readStore(join(dir, STORAGE_DIR));
const archived = () => {
  const folder = join(dir, STORAGE_DIR, "archive");
  return existsSync(folder) ? readdirSync(folder).map((f) => readFileSync(join(folder, f), "utf-8")).join("\n") : "";
};

describe("converting decisions and memories from the older format", () => {
  it("does nothing until the person says yes", async () => {
    oldDecision(dir, "Deploy from main", "Only main.");
    oldMemory(dir, "Build first", "Run the build.");
    const { asked } = await convert([""]);
    assert.match(asked[0], /1 decision and 1 memory/);
    assert.deepEqual([asked.length, store().entries.length, olderEntries(dir).length], [1, 0, 2]);
    rmSync(join(dir, STORAGE_DIR, "decisions"), { recursive: true });
    rmSync(join(dir, STORAGE_DIR, "memory"), { recursive: true });
    assert.deepEqual((await convert(["y"])).asked, [], "and doesn't ask when there are none");
  });

  it("keeps a decision's id, level, reason and date, and a copy of the original", async () => {
    oldDecision(dir, "Deploy from main", "Only main.", "required", "One source of releases.");
    const { report, shown } = await convert(["y", "d", "deploy/**, ci.yml", ""]);
    assert.deepEqual(report, { converted: 1, retired: 0, left: 0 });
    assert.match(shown, /D-001[\s\S]*required[\s\S]*Only main\.[\s\S]*One source of releases/);
    const [e] = store().entries;
    assert.deepEqual([e.id, e.kind, e.text, e.details, e.enforce, e.paths, e.load, e.true_since], ["D-001", "decision", "Only main.", "One source of releases.", "required", ["deploy/**", "ci.yml"], "trigger", "2026-01-01"]);
    assert.ok(e.approved);
    assert.deepEqual([e.evidence.type, /no quote/.test(e.evidence.quote)], ["older-entry", true]);
    assert.deepEqual([listDecisions(dir, { includeAll: true }), store().problems], [[], []]);
    assert.match(archived(), /## Reasoning\n\nOne source of releases/);
    assert.deepEqual(readdirSync(join(dir, STORAGE_DIR, "decisions")), ["D-001-deploy-from-main.md"], "no index that says there are none");
    oldMemory(dir, "Next", "x");
    await convert(["y", "d", "", ""]);
    assert.ok(store().entries.some((x) => x.id === "D-002"), "the next id is still free");
  });

  it("loads one without paths in every session, and is advisory if it had no level", async () => {
    oldDecision(dir, "Use Postgres", "We use Postgres.");
    await convert(["y", "d", "", ""]);
    assert.deepEqual([store().entries[0].load, store().entries[0].enforce], ["always", "advisory"]);
  });

  it("can change the kind, and then links both ways", async () => {
    oldDecision(dir, "Indent with tabs", "Use tabs.");
    oldMemory(dir, "Build first", "Run the build.");
    oldMemory(dir, "Short answers", "Keep it short.", "feedback");
    const { report } = await convert(["y", "r", "", "", "p", "l", "", "g", "docs/**", ""]);
    assert.equal(report.converted, 3);
    assert.deepEqual(approvedEntries(dir).map((e) => [e.id, e.entry?.supersedes]).sort(), [["G-001", ["build-first"]], ["R-001", ["D-001"]]]);
    assert.equal(listDecisions(dir, { includeAll: true })[0].supersededBy, "R-001");
    assert.deepEqual(personalEntries().map((e) => [e.id, e.kind, e.title, e.text, e.entry?.load]), [["P-001", "preference", "Short answers", "Keep it short.", "search"]]);
    assert.match(archived(), /Run the build[\s\S]*Keep it short|Keep it short[\s\S]*Run the build/);
  });

  it("can edit, retire with a reason, skip and stop", async () => {
    for (const t of ["One", "Two", "Three", "Four"]) oldDecision(dir, t, `Text ${t}.`);
    const { report } = await convert(["y", "e", "d", "", "n", "d", "", "y", "t", "", "t", "Not true any more", "s", "q"], () => "First\n\nBetter text.\n");
    assert.deepEqual(report, { converted: 1, retired: 1, left: 2 });
    assert.deepEqual(store().entries.map((e) => [e.id, e.title, e.text]), [["D-001", "First", "Better text."]]);
    assert.equal(listDecisions(dir, { includeAll: true }).find((d) => d.id === "D-002")?.revokedReason, "Not true any more");
    assert.deepEqual(olderEntries(dir).map((e) => e.id), ["D-003", "D-004"]);
  });

  it("shows the exact rule file before saving", async () => {
    oldDecision(dir, "Deploy from main", "Only main, see @ci.yml.", "required");
    oldMemory(dir, "Build first", "Run the build.");
    const { shown } = await convert(["y", "d", "ci/**", "", "g", "", "yes"]);
    for (const e of store().entries) assert.ok(shown.includes(ruleFile(e)!.trimEnd().replace(/^/gm, "  | ")), e.id);
    assert.match(shown, /when it opens a file under these paths:[\s\S]*in every session:/);
  });

  it("points out personal details, and changes nothing if it can't be saved", async () => {
    oldDecision(dir, "Ask Jo", "Ask first.", "", "jo@client.com knows");
    oldDecision(dir, "Token", `Use ghp_${"a1".repeat(18)}`);
    const { shown, report } = await convert(["y", "d", "/etc/hosts", "s", "d", "", "q"]);
    assert.match(shown, /meant to be shared, and this holds an email address/);
    assert.match(shown, /Not saved: .*GitHub token/);
    assert.match(shown, /relative to the project/);
    assert.deepEqual([report.converted, olderEntries(dir).length, archived()], [0, 2, ""]);
  });

  it("needs a person, because there is no quote", () => {
    const r = saveEntry(dir, { scope: "project", kind: "rule", title: "T", text: "X.", evidence: { type: "older-entry", quote: "q" } });
    assert.equal(r.outcome, "needs-review");
  });
});
