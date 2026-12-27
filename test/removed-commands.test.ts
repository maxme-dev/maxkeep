import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const REMOVED = ["audit-session", "backlog", "reindex"];
const cli = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", ...args], { encoding: "utf-8" });

describe("removed parts", () => {
  it("are gone from the help text and can't be run", () => {
    const help = cli("help");
    assert.equal(help.status, 0, help.stderr);
    for (const name of [...REMOVED, "context.mode", "model.scan", "review_enabled"]) assert.ok(!help.stdout.includes(name), name);
    for (const name of REMOVED) assert.notEqual(cli(name).status, 0, name);
  });

  it("are gone from the repository", () => {
    for (const path of ["extension", "docs", "benchmarks", "src/session-cleanup.ts", "src/agents/scanners", "src/storage/workspace-merge.ts"]) {
      assert.ok(!existsSync(path), path);
    }
  });
});
