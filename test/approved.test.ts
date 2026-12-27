import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STORAGE_DIR } from "../src/brand.js";
import { approvedEntries, findApproved, retireApproved, saveApproved } from "../src/entries/approved.js";
import { parseEntry } from "../src/entries/entry.js";
import { readStore, saveEntry, type SaveInput } from "../src/entries/store.js";
import { listDecisions } from "../src/storage/decisions.js";
import { statusTool } from "../src/tools/status.js";
import { oldDecision, oldMemory } from "./old-entries.js";
import { makeStorage } from "./storage-helper.js";

let dir = "";
let root = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "approved-")); root = join(dir, STORAGE_DIR); makeStorage(dir); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const input = (over: Partial<SaveInput> = {}): SaveInput => ({
  scope: "project", kind: "decision", title: "Host on Fly", text: "Production runs on Fly.", evidence: { type: "user", quote: "go with Fly" }, ...over,
});
const ids = () => approvedEntries(dir).map((e) => e.id);

describe("old and new entries side by side", () => {
  it("are both read, each by its own reader, and never share an id", () => {
    oldDecision(dir, "Deploy from main", "Production deploys come from main.", "required");
    oldMemory(dir, "Build first", "Run the build before the docs.");
    const e = saveApproved(dir, input()).entry;
    assert.equal(e.id, "D-002");
    assert.deepEqual(ids().sort(), ["D-001", "D-002", "build-first"]);
    assert.deepEqual(readStore(root).problems, [], "an old file is not a damaged one");
    assert.deepEqual(listDecisions(dir).map((d) => d.id), ["D-001"], "the old reader leaves new files alone");
    assert.equal(findApproved(dir, "d-001")?.enforce, "required");
  });

  it("can be replaced: the new entry names the old one, which stays readable", () => {
    oldDecision(dir, "Deploy from main", "Production deploys come from main.", "required");
    oldMemory(dir, "Build first", "Run the build before the docs.");
    const d = saveApproved(dir, input({ load: "always" }), findApproved(dir, "D-001")!).entry;
    const g = saveApproved(dir, input({ kind: "gotcha", title: "Build before docs", text: "Run it." }), findApproved(dir, "build-first")!).entry;
    assert.deepEqual([d.supersedes, d.enforce, g.supersedes], [["D-001"], "required", ["build-first"]]);
    assert.deepEqual(ids().sort(), ["D-002", "G-001"]);
    const was = listDecisions(dir, { includeAll: true })[0];
    assert.deepEqual([was.status, was.supersededBy], ["superseded", "D-002"]);
    const kept = readdirSync(join(root, "archive"));
    assert.match(readFileSync(join(root, "archive", kept[0]), "utf-8"), /Run the build before the docs\.[\s\S]*G-001/);
    assert.deepEqual(readStore(root).problems, [], "the archived memory is not a damaged entry");
  });

  it("don't bring the old one back after a crash halfway", () => {
    oldDecision(dir, "Deploy from main", "Production deploys come from main.");
    saveEntry(dir, input({ supersedes: ["D-001"] }), { approved: true }); // stopped before marking the old one
    assert.deepEqual(ids(), ["D-002"]);
  });

  it("can be retired with a reason", () => {
    oldDecision(dir, "Deploy from main", "x");
    oldMemory(dir, "Build first", "x");
    const e = saveApproved(dir, input()).entry;
    for (const id of ["D-001", "build-first", e.id]) retireApproved(dir, findApproved(dir, id)!, "Not needed now");
    assert.deepEqual(ids(), []);
    assert.equal(readStore(root).entries[0].retired_reason, "Not needed now");
  });

  it("are counted by status, which names files that need fixing", () => {
    oldDecision(dir, "Deploy from main", "x");
    saveApproved(dir, input());
    assert.match(statusTool(dir), /0 rules, 1 decision, 0 gotchas[\s\S]*older format: 1 decision, 0 memories/i);
    assert.doesNotMatch(statusTool(dir), /fix/i);
    mkdirSync(join(root, "rules"));
    writeFileSync(join(root, "rules", "R-001-x.md"), "no header");
    assert.match(statusTool(dir), /R-001-x\.md: the header/);
  });
});

describe("a new entry", () => {
  it("keeps when a person approved it", () => {
    const e = saveApproved(dir, input()).entry;
    assert.match(e.approved ?? "", /^\d{4}-\d\d-\d\d$/);
    assert.equal(parseEntry(readFileSync(e.file, "utf-8")).approved, e.approved);
    const r = saveEntry(dir, input({ title: "Other", text: "Something else entirely." }));
    assert.equal(r.outcome === "saved" && r.entry.approved, undefined);
  });

  it("says so when the quote came from an agent, and then needs a person", () => {
    const evidence = { type: "agent" as const, quote: "use Fly" };
    assert.equal(saveEntry(dir, input({ evidence })).outcome, "needs-review");
    assert.equal(saveApproved(dir, input({ evidence })).entry.evidence.type, "agent");
  });
});

describe("safety rules", () => {
  it("stay in the gate's own file, and are no entries", () => {
    assert.throws(() => saveEntry(dir, input({ kind: "safety" as never })), /safety[\\/]rules\.yaml/);
    const e = saveApproved(dir, input()).entry;
    assert.throws(() => parseEntry(readFileSync(e.file, "utf-8").replace("kind: decision", "kind: safety")), /safety[\\/]rules\.yaml/);
    assert.ok(!existsSync(join(root, "safety")));
  });
});
