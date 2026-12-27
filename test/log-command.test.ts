import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STORAGE_DIR } from "../src/brand.js";
import { logLoad } from "../src/storage/load-log.js";
import { showLog } from "../src/tools/log.js";
import { makeStorage } from "./storage-helper.js";

const CLI = join(import.meta.dirname, "..", "src", "cli.ts");
let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "log-cmd-")); makeStorage(dir); });
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

/** A local time, so that the test holds in every time zone. */
const at = (time: string) => new Date(`2026-12-20T${time}`).toISOString();
const run = (args: string[], input = "") => spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), CLI, ...args], { cwd: dir, encoding: "utf-8", input });
const worklog = () => join(dir, STORAGE_DIR, "worklog.jsonl");
const gate = (time: string, data: object, type = "safety_block") => `${JSON.stringify({ timestamp: at(time), type, sessionId: "a", data })}\n`;

describe("log", () => {
  it("shows loads and gate answers together, newest first", () => {
    for (const id of ["R-002", "R-001"]) logLoad(dir, { at: at("10:00:01"), id, why: "session_start", session: "s" });
    logLoad(dir, { at: at("10:00:02"), id: "R-001", why: "session_start", session: "other" });
    logLoad(dir, { at: at("10:05:00"), id: "G-001", why: "path_glob_match", file: "docs/a.md", session: "s" });
    writeFileSync(worklog(), gate("10:03:00", { tool: "Bash", target: "npm publish", rule: "safety_rule", reason: "Publishing is\nfor a person." })
      + gate("10:04:00", {}, "session_start") + "{broken\n" + gate("10:06:00", { tool: "Bash", target: "git tag v1", rule: "ask", reason: "Tags are public." }));
    assert.equal(showLog(dir), `2026-12-20 10:06  asked    Bash: git tag v1
                           Tags are public.
2026-12-20 10:05  loaded   G-001: Claude opened docs/a.md
2026-12-20 10:03  blocked  Bash: npm publish
                           Publishing is for a person.
2026-12-20 10:00  loaded   R-001: a session started
2026-12-20 10:00  loaded   R-001, R-002: a session started`);
  });

  it("keeps loads apart that didn't happen together", () => {
    logLoad(dir, { at: at("10:00:00"), id: "R-001", why: "session_start", session: "s" });
    logLoad(dir, { at: at("10:00:30"), id: "R-002", why: "session_start", session: "s" });
    assert.equal(showLog(dir).split("\n").length, 2);
  });

  it("stops at the limit and says how to see more", () => {
    for (let i = 10; i < 50; i++) logLoad(dir, { at: at(`10:${i}:00`), id: "R-001", why: "compact" });
    const lines = showLog(dir).split("\n");
    assert.equal(lines.length, 32);
    assert.match(lines[31], /^10 earlier\. .*--limit 40$/);
    assert.equal(run(["log", "--limit", "2", dir]).stdout.split("\n").length, 5);
  });

  it("shows no terminal codes from a blocked command", () => {
    writeFileSync(worklog(), gate("10:00:00", { tool: "Bash", target: "rm \u001b[2K-rf /", rule: "safety_rule", reason: "No." }));
    assert.doesNotMatch(showLog(dir), /\u001b/);
  });

  it("has what the gate really answered, and changes nothing", () => {
    assert.match(run(["log"]).stdout, /^Nothing is logged/);
    for (const command of ["npm publish", "git tag v1.2", "ls"]) {
      run(["hook", "pre-tool-use", "--workspace", dir], JSON.stringify({ session_id: "s", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: dir }));
    }
    const before = readFileSync(worklog(), "utf-8");
    const { stdout } = run(["log"]);
    assert.match(stdout, /asked {4}Bash: git tag v1\.2\n.*\n.*blocked {2}Bash: npm publish/);
    assert.doesNotMatch(stdout, /Bash: ls/);
    assert.equal(readFileSync(worklog(), "utf-8"), before);
  });

  it("explains wrong use", () => {
    for (const args of [["--limit"], ["--limit", "0"], ["--all"], ["a", "b"]]) assert.equal(run(["log", ...args]).status, 2, args.join(" "));
    assert.equal(run(["log", join(dir, "nowhere")]).status, 1);
  });
});
