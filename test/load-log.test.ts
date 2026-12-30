import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENV, FILES, STORAGE_DIR } from "../src/brand.js";
import { handleInstructionsLoaded } from "../src/hooks/instructions-loaded.js";
import { LOG_LIMIT, loadLogPath } from "../src/storage/load-log.js";
import { makeStorage } from "./storage-helper.js";

const CLI = join(import.meta.dirname, "..", "src", "cli.ts");
let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "load-log-")); makeStorage(dir); });
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const event = (over: object = {}) => ({
  session_id: "s-1", cwd: dir, hook_event_name: "InstructionsLoaded", memory_type: "Project",
  file_path: join(dir, ".claude", "rules", FILES, "G-001.md"), load_reason: "session_start", ...over,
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
    for (const f of ["CLAUDE.md", ".claude/rules/mine.md", `.claude/rules/${FILES}/notes.md`, `.claude/rules/${FILES}/sub/R-001.md`, `rules/${FILES}/R-001.md`]) {
      handleInstructionsLoaded(event({ file_path: join(dir, f) }));
    }
    assert.deepEqual(lines(), []);
  });

  it("writes in the project the rule belongs to, and only if the app is on there", () => {
    const other = join(dir, "packages", "web");
    const file_path = join(other, ".claude", "rules", FILES, "R-002.md");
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

describe("rules that loaded before Claude Code listened to the plugin", () => {
  const rule = (id: string) => join(dir, ".claude", "rules", FILES, `${id}.md`);
  const record = (at: string, files: string[], over: object = {}) =>
    JSON.stringify({ type: "attachment", timestamp: at, sessionId: "s-1", isSidechain: false, attachment: { type: "instructions", files: files.map((path) => ({ path, type: "Project", content: "x" })) }, ...over });
  /** Ends a session whose file has these lines. */
  const end = (records: string[], over: object = {}) => {
    const transcript = join(dir, "s-1.jsonl");
    writeFileSync(transcript, records.join("\n") + "\n");
    const input = JSON.stringify({ session_id: "s-1", cwd: dir, transcript_path: transcript, hook_event_name: "SessionEnd", reason: "other", ...over });
    const r = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), CLI, "hook", "session-end"], { encoding: "utf-8", cwd: dir, input, env: { ...process.env, CLAUDE_PROJECT_DIR: "" } });
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""]);
  };
  const T = "2026-12-26T10:00:00.000Z";

  it("are added at the end of the session, from Claude Code's own session file", () => {
    end(["{broken", record(T, [join(dir, "CLAUDE.md"), rule("R-001"), rule("G-001")])]);
    assert.deepEqual(lines(), ["R-001", "G-001"].map((id) => ({ at: T, id, why: "session_start", session: "s-1" })));
  });

  it("aren't added twice, whether the hook logged them or an earlier end of the session did", () => {
    handleInstructionsLoaded(event(), "2026-12-26T09:00:00.000Z"); // the first message came an hour later
    end([record(T, [rule("G-001"), rule("R-001")])]);
    end([record(T, [rule("G-001"), rule("R-001")])]);
    assert.deepEqual(lines().map((l) => l.id), ["G-001", "R-001"]);
  });

  it("are added for each start of a session that is continued", () => {
    const later = "2026-12-26T12:00:00.000Z";
    end([record(T, [rule("R-001")]), record(later, [rule("R-001")])]);
    assert.deepEqual(lines().map((l) => l.at), [T, later]);
  });

  it("leave out what a subagent or another session loaded, and text that only looks like it", () => {
    end([
      record(T, [rule("R-001")], { isSidechain: true }),
      record(T, [rule("R-001")], { sessionId: "s-0" }),
      record(T, [rule("R-001")], { forkedFrom: { sessionId: "s-0" } }),
      JSON.stringify({ type: "user", timestamp: T, sessionId: "s-1", message: { content: record(T, [rule("R-001")]) } }),
    ]);
    assert.deepEqual(lines(), []);
  });

  it("aren't looked for where the app is off, and a missing session file is no error", () => {
    const off = join(dir, STORAGE_DIR, "turned-off");
    writeFileSync(off, "");
    end([record(T, [rule("R-001")])]);
    assert.deepEqual(lines(), []);
    rmSync(off);
    end([record(T, [rule("R-001")])], { transcript_path: join(dir, "gone.jsonl") });
    assert.deepEqual(lines(), []);
  });
});
