import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { rmSync, mkdirSync } from "node:fs";
import {
  writeHandoff,
  readHandoff,
  handoffContext,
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
});

