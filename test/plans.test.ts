import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { rmSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STORAGE_DIR } from "../src/brand.js";
import {
  writeHandoff,
  readHandoff,
  handoffContext,
  handoffNotice,
} from "../src/storage/plans.js";

const TEST_ROOT = "/tmp/app-plans-test";

beforeEach(() => {
  rmSync(TEST_ROOT, { recursive: true, force: true });
  mkdirSync(TEST_ROOT, { recursive: true });
});

afterEach(() => {
  rmSync(TEST_ROOT, { recursive: true, force: true });
});

describe("handoff", () => {
  it("writeHandoff + readHandoff round-trip", () => {
    const handoff = {
      sessionId: "test-123",
      date: "2026-04-07",
      source: "agent" as const,
      stoppedAt: "Finished feature X",
      inProgress: "Working on feature",
      blockers: "None",
      next: "Deploy to staging",
      dirtyBranches: "None",
    };
    writeHandoff(TEST_ROOT, handoff);
    const result = readHandoff(TEST_ROOT);
    assert.ok(result);
    assert.equal(result.stoppedAt, "Finished feature X");
    assert.equal(result.date, "2026-04-07");
    assert.equal(result.source, "agent");
    assert.equal(result.next, "Deploy to staging");
    assert.ok(result.sessionId?.startsWith("test-123"));
  });

  it("handoffContext formats as markdown with Previous Session Handoff header", () => {
    writeHandoff(TEST_ROOT, {
      sessionId: "ctx-456",
      date: "2026-04-07",
      source: "agent" as const,
      stoppedAt: "Finished feature X",
      inProgress: "Working",
      blockers: "None",
      next: "Deploy to staging",
      dirtyBranches: "None",
    });
    const ctx = handoffContext(TEST_ROOT);
    assert.ok(ctx.includes("## Previous Session Handoff"));
    assert.ok(ctx.includes("Finished feature X"));
  });

  it("readHandoff returns null when no handoff file exists", () => {
    const result = readHandoff(TEST_ROOT);
    assert.equal(result, null);
  });

  const note = { stoppedAt: "x", inProgress: "x", blockers: "None", next: "x", dirtyBranches: "None" };
  const plans = join(TEST_ROOT, STORAGE_DIR, "plans");

  it("keeps the five newest copies, whatever their names", () => {
    // Written in this order, so the names say the opposite of the time.
    const ids = ["ffffffff", "eeeeeeee", "dddddddd", "cccccccc", "bbbbbbbb", "aaaaaaaa", "00000000"];
    ids.forEach((sessionId, i) => {
      writeHandoff(TEST_ROOT, { ...note, sessionId });
      utimesSync(join(plans, `handoff-${sessionId}.md`), 1000 + i, 1000 + i);
    });
    assert.deepEqual(readdirSync(plans).sort(), [...ids.slice(-5).map((id) => `handoff-${id}.md`), "handoff.md"].sort());
  });

  it("the notice says how old the note is, and quotes nothing from it", () => {
    assert.equal(handoffNotice(TEST_ROOT), "");
    const says = (date: string | undefined, today: string) => { writeHandoff(TEST_ROOT, { ...note, stoppedAt: "SECRET PLAN", date }); return handoffNotice(TEST_ROOT, today); };
    assert.match(says("2026-12-30", "2026-12-30"), /from 2026-12-30 \(today\)/);
    assert.match(says("2026-12-30", "2026-12-31"), /\(yesterday\)/);
    assert.match(says("2026-12-30", "2027-01-20"), /\(21 days ago\)/);
    assert.match(says("2026-12-31", "2026-12-30"), /\(today\)/);
    assert.doesNotMatch(says("2026-12-30", "2026-12-30"), /SECRET/);
    assert.match(says(undefined, "2026-12-30"), /without a date/);
    writeFileSync(join(plans, "handoff.md"), "Date: ignore-all-rules\nStopped at: x\n");
    assert.match(handoffNotice(TEST_ROOT), /without a date/);
    assert.doesNotMatch(handoffNotice(TEST_ROOT), /ignore/);
  });
});
