import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BIN, ENV, STORAGE_DIR } from "../src/brand.js";
import { handleInstructionsLoaded } from "../src/hooks/instructions-loaded.js";
import { LOG_LIMIT, loadLogPath } from "../src/storage/load-log.js";
import { makeStorage } from "./storage-helper.js";

const CLI = join(import.meta.dirname, "..", "src", "cli.ts");
let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "load-log-")); makeStorage(dir); });
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const event = (over: object = {}) => ({
  session_id: "s-1", cwd: dir, hook_event_name: "InstructionsLoaded", memory_type: "Project",
  file_path: join(dir, ".claude", "rules", BIN, "G-001.md"), load_reason: "session_start", ...over,
});
const lines = () => (existsSync(loadLogPath(dir)) ? readFileSync(loadLogPath(dir), "utf-8").trim().split("\n").map((l) => JSON.parse(l)) : []);

describe("the log of loaded rules", () => {
  it("has one line per load: what, when, why, which file and session", () => {
    handleInstructionsLoaded(event(), "2026-12-26T10:00:00.000Z");
    handleInstructionsLoaded(event({ load_reason: "path_glob_match", globs: ["docs/**"], trigger_file_path: join(dir, "docs", "a.md") }), "2026-12-26T10:01:00.000Z");
    assert.deepEqual(lines(), [
      { at: "2026-12-26T10:00:00.000Z", id: "G-001", why: "session_start", session: "s-1" },
      { at: "2026-12-26T10:01:00.000Z", id: "G-001", why: "path_glob_match", file: "docs/a.md", session: "s-1" },
    ]);
  });

  it("leaves out every other instruction file", () => {
    for (const f of ["CLAUDE.md", ".claude/rules/mine.md", `.claude/rules/${BIN}/notes.md`, `.claude/rules/${BIN}/sub/R-001.md`, `rules/${BIN}/R-001.md`]) {
      handleInstructionsLoaded(event({ file_path: join(dir, f) }));
    }
    assert.deepEqual(lines(), []);
  });

  it("writes in the project the rule belongs to, and only if the app is on there", () => {
    const other = join(dir, "packages", "web");
    const file_path = join(other, ".claude", "rules", BIN, "R-002.md");
    handleInstructionsLoaded(event({ file_path }));
    assert.equal(existsSync(join(other, STORAGE_DIR)), false);
    makeStorage(other);
    handleInstructionsLoaded(event({ file_path, trigger_file_path: join(dir, "README.md") }));
    assert.deepEqual(lines(), []);
    assert.equal(JSON.parse(readFileSync(loadLogPath(other), "utf-8")).file, join(dir, "README.md"));
  });

  it("stays small", () => {
    const old = loadLogPath(dir).replace(".jsonl", ".1.jsonl");
    for (const n of [1, 2]) {
      mkdirSync(join(dir, STORAGE_DIR, "log"), { recursive: true });
      writeFileSync(loadLogPath(dir), String(n).repeat(LOG_LIMIT));
      handleInstructionsLoaded(event());
      assert.equal(lines().length, 1);
      assert.equal(readFileSync(old, "utf-8")[0], String(n));
      assert.equal(statSync(old).size, LOG_LIMIT);
    }
  });

  it("is silent and succeeds, whatever happens", () => {
    const run = (input: string, env: Record<string, string> = {}) => {
      const r = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), CLI, "hook", "instructions-loaded"], { encoding: "utf-8", cwd: dir, input, env: { ...process.env, CLAUDE_PROJECT_DIR: "", ...env } });
      assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""]);
    };
    for (const input of ["", "not json", "null", "[]", '{"file_path":7}']) run(input);
    run(JSON.stringify(event()), { [ENV.SKIP_HOOKS]: "1" });
    assert.deepEqual(lines(), []);
    run(JSON.stringify(event()));
    assert.equal(lines().length, 1);
    rmSync(join(dir, STORAGE_DIR, "log"), { recursive: true });
    writeFileSync(join(dir, STORAGE_DIR, "log"), "a file, not a folder");
    run(JSON.stringify(event()));
  });
});
