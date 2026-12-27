import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STORAGE_DIR } from "../src/brand.js";
import { getDecision, listDecisions, listScopedDecisions, markSuperseded, revokeDecision } from "../src/storage/decisions.js";
import { archiveMemory, deleteMemory, getMemory, listMemories } from "../src/storage/memory.js";
import { oldDecision, oldMemory } from "./old-entries.js";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "old-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe("decisions in the older format", () => {
  it("are read, by id or slug", () => {
    oldDecision(dir, "Deploy from main", "Only main.", "required", "One source.");
    const d = getDecision(dir, "d-001")!;
    assert.deepEqual([d.title, d.decision, d.reasoning, d.enforce, d.date], ["Deploy from main", "Only main.", "One source.", "required", "2026-01-01"]);
    assert.equal(getDecision(dir, "deploy-from-main")?.id, "D-001");
    assert.equal(getDecision(dir, "D-009"), null);
  });

  it("are out of use once revoked or replaced, and keep their text", () => {
    oldDecision(dir, "One", "First."); oldDecision(dir, "Two", "Second."); oldDecision(dir, "Three", "Third.");
    revokeDecision(dir, "D-001", "Not needed");
    markSuperseded(dir, "D-002", "D-004");
    assert.deepEqual(listDecisions(dir).map((d) => d.id), ["D-003"]);
    const all = listDecisions(dir, { includeAll: true });
    assert.deepEqual(all.map((d) => [d.status, d.revokedReason, d.supersededBy, d.decision]),
      [["revoked", "Not needed", undefined, "First."], ["superseded", undefined, "D-004", "Second."], [undefined, undefined, undefined, "Third."]]);
    assert.throws(() => markSuperseded(dir, "D-001", "D-005"), /not found/);
    const index = readFileSync(join(dir, STORAGE_DIR, "decisions", "index.md"), "utf-8");
    assert.ok(index.includes("D-003") && !index.includes("D-001"));
  });

  it("of a workspace count where their scope says so", () => {
    const project = join(dir, "app");
    oldDecision(project, "Own", "x");
    for (const title of ["All", "Not here"]) oldDecision(dir, title, "x");
    const folder = join(dir, STORAGE_DIR, "decisions");
    const [first] = readdirSync(folder);
    writeFileSync(join(folder, first.replace("D-001", "D-005")), readFileSync(join(folder, first), "utf-8").replace("id: D-001", "id: D-005\nscope: all"));
    assert.deepEqual(listScopedDecisions(project, dir).map((d) => d.id), ["D-001", "D-005"]);
  });
});

describe("memories in the older format", () => {
  it("are read from both folders", () => {
    oldMemory(dir, "Build first", "Run the build.", "pattern", "It reads built files.");
    oldMemory(dir, "Short answers", "Keep it short.", "feedback");
    const m = getMemory(dir, "build-first")!;
    assert.deepEqual([m.title, m.description, m.body, m.type, m.keywords], ["Build first", "Run the build.", "It reads built files.", "pattern", ["test"]]);
    assert.equal(listMemories(dir).length, 2);
    assert.deepEqual(listMemories(dir, "feedback").map((x) => x.slug), ["short-answers"]);
  });

  it("can be copied to the archive and removed", () => {
    oldMemory(dir, "Build first", "Run the build.");
    archiveMemory(dir, getMemory(dir, "build-first")!, "Fixed upstream");
    assert.equal(deleteMemory(dir, "build-first"), true);
    assert.equal(deleteMemory(dir, "build-first"), false);
    const archive = join(dir, STORAGE_DIR, "archive");
    assert.match(readFileSync(join(archive, readdirSync(archive)[0]), "utf-8"), /Run the build\.[\s\S]*Fixed upstream/);
    assert.ok(!existsSync(join(dir, STORAGE_DIR, "memory", "patterns", "build-first.md")));
  });
});
