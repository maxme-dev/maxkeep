import { BIN, STORAGE_DIR } from "../src/brand.js";
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { rulesAsText } from "../src/entries/rules-text.js";
import { localDate } from "../src/entries/entry.js";
import { writeHandoff } from "../src/storage/plans.js";
import { saveEntry, type SaveInput } from "../src/entries/store.js";
import { detectIdeFromHookStdin, hostApp } from "../src/utils/ide-detect.js";
import { howTo } from "../src/utils/how-to-run.js";
import { makeStorage } from "./storage-helper.js";

/**
 * Codex and Cursor can run the plugin that was made for Claude Code. Its hooks
 * carry no flag, so they have to see by themselves who called.
 */
let root = "";
let dir = "";
const CLI = resolve("src/cli.ts");

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "other-apps-"));
  dir = join(root, "project");
  mkdirSync(join(dir, ".git"), { recursive: true });
  makeStorage(dir);
  writeFileSync(join(dir, STORAGE_DIR, "config.yaml"), "");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const codex = (more: object) => ({ session_id: "s1", turn_id: "t1", transcript_path: null, cwd: dir, hook_event_name: "PreToolUse", model: "m", permission_mode: "default", ...more });
const cursor = (more: object) => ({ conversation_id: "c1", generation_id: "g1", hook_event_name: "preToolUse", cursor_version: "3.2.0", workspace_roots: [dir], transcript_path: null, cwd: "", ...more });

function hook(args: string[], sent: object, cwd = root) {
  // From the plugin's folder, as Cursor starts them, and with nothing that names the project.
  const env = { ...process.env, CLAUDE_PLUGIN_ROOT: root, CLAUDE_PROJECT_DIR: "" };
  return spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), CLI, ...args], { cwd, env, input: JSON.stringify(sent), encoding: "utf-8", timeout: 20000 });
}
const gate = (sent: object) => hook(["hook", "pre-tool-use"], sent);

describe("the plugin's gate in Codex", () => {
  const answer = (sent: object) => { const r = gate(codex(sent)); assert.equal(r.status, 0, r.stderr); return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null; };

  it("blocks a risky command and lets a harmless one through", () => {
    assert.equal(answer({ tool_name: "Bash", tool_input: { command: "git push --force" } }).permissionDecision, "deny");
    assert.equal(answer({ tool_name: "Bash", tool_input: { command: "npm test" } }), null);
  });

  it("blocks where it would ask in Claude Code, and says what to do", () => {
    const a = answer({ tool_name: "Bash", tool_input: { command: "git tag v1.0.0" } });
    assert.equal(a.permissionDecision, "deny");
    assert.match(a.permissionDecisionReason, /can't ask.*own terminal/s);
  });

  it("checks every file of a patch", () => {
    const patch = (file: string) => ({ tool_name: "apply_patch", tool_input: { command: `*** Begin Patch\n*** Add File: ok.txt\n+x\n*** Update File: ${file}\n*** End Patch` } });
    assert.equal(answer(patch(".env")).permissionDecision, "deny");
    assert.equal(answer(patch(`${STORAGE_DIR}/config.yaml`)).permissionDecision, "deny");
    assert.equal(answer(patch("src/a.ts")), null);
  });
});

describe("the plugin's gate in Cursor", () => {
  const blocked = (sent: object) => { const r = gate(cursor(sent)); if (r.status === 0) { assert.equal(r.stdout, "{}\n"); return null; } assert.equal(r.status, 2, r.stderr); return JSON.parse(r.stdout); };

  it("knows Cursor's name for the shell, also with an empty folder in the message", () => {
    assert.equal(blocked({ tool_name: "Shell", tool_input: { command: "git push --force", cwd: "" } }).permission, "deny");
    assert.match(blocked({ tool_name: "Shell", tool_input: { command: "git tag v1" } }).agent_message, /can't ask/);
    assert.equal(blocked({ tool_name: "Shell", tool_input: { command: "npm test" } }), null);
  });

  // Cursor takes silence for a failed hook, and blocks if the hook is set to fail closed.
  it("always gives an answer, also where it is turned off", () => {
    writeFileSync(join(dir, STORAGE_DIR, "turned-off"), "");
    assert.equal(blocked({ tool_name: "Shell", tool_input: { command: "git push --force" } }), null);
  });

  it("protects files from being deleted, and the app's own forms", () => {
    assert.ok(blocked({ tool_name: "Delete", tool_input: { file_path: join(dir, ".env") } }));
    assert.ok(blocked({ tool_name: "Delete", tool_input: { path: join(dir, STORAGE_DIR, "config.yaml") } }));
    assert.equal(blocked({ tool_name: "Delete", tool_input: { file_path: join(dir, "a.txt") } }), null);
    assert.match(blocked({ tool_name: "MCP:user_form", tool_input: { action: "review" } }).agent_message, /own terminal/);
  });

  it("finds the project that is turned on among several folders, and is silent elsewhere", () => {
    const other = join(root, "other");
    mkdirSync(join(other, ".git"), { recursive: true });
    const push = { tool_name: "Shell", tool_input: { command: "git push --force" } };
    assert.ok(blocked({ ...push, workspace_roots: [other, dir] }));
    assert.equal(blocked({ ...push, workspace_roots: [other] }), null);
  });
});

describe("approved rules in Codex and Cursor", () => {
  beforeEach(() => {
    const save = (input: object) => assert.equal(saveEntry(dir, { scope: "project", kind: "rule", evidence: { type: "user", quote: "always" }, ...input } as SaveInput, { approved: true }).outcome, "saved");
    save({ title: "Prices in cents", text: "Store prices as whole cents.", load: "always" });
    save({ title: "British spelling", text: "Use British spelling.", paths: ["app/[id]/**"] });
  });

  it("are one text, with the files that each is for", () => {
    const text = rulesAsText(dir);
    assert.match(text, /whole session:\n- \[\w+ R-001\]/);
    assert.match(text, /- For app\/\[id\]\/\*\*: \[\w+ R-002\]/);
  });

  it("stay below what Codex cuts off, and name what is left out", () => {
    for (let i = 0; i < 30; i++) {
      const text = Array.from({ length: 40 }, () => Math.random().toString(36).slice(2, 10)).join(" ");
      saveEntry(dir, { scope: "project", kind: "rule", title: text.slice(0, 20), text, evidence: { type: "user", quote: "q" }, ...(i % 2 ? { load: "always" } : { paths: [`d${i}/**`] }) } as SaveInput, { approved: true });
    }
    const text = rulesAsText(dir);
    assert.ok(Buffer.byteLength(text) < 9_900, `${text.length}`);
    const [shown, rest] = text.split(/\d+ more approved rules/);
    const ids = (t: string) => new Set(t.match(/R-\d+/g));
    assert.equal(ids(shown).size + ids(rest).size, 32);
    assert.ok(shown.includes("R-001"));
  });

  it("reach the session in the form that each app reads", () => {
    const start = { hook_event_name: "SessionStart", transcript_path: join(root, "rollout-2026-12-29T10-00-00-abc.jsonl"), turn_id: undefined, source: "startup" };
    const inCodex = JSON.parse(hook(["check-init"], codex(start)).stdout);
    assert.match(inCodex.hookSpecificOutput.additionalContext, /R-001[\s\S]*R-002/);
    const inCursor = JSON.parse(hook(["check-init"], cursor({ hook_event_name: "sessionStart" })).stdout);
    assert.match(inCursor.additional_context, /R-001[\s\S]*R-002/);
  });

  it("are not repeated in Claude Code, which loads the files itself", () => {
    const r = hook(["check-init"], { session_id: "s", transcript_path: join(root, "t.jsonl"), cwd: dir, hook_event_name: "SessionStart" }, dir);
    assert.match(r.stdout, /Turned on/);
    assert.doesNotMatch(r.stdout, /R-001/);
  });
});

describe("the note from an earlier session", () => {
  const start = () => ({ hook_event_name: "SessionStart", transcript_path: join(root, "rollout-2026-12-29T10-00-00-abc.jsonl"), turn_id: undefined, source: "startup" });
  const claude = () => hook(["check-init"], { session_id: "s", transcript_path: join(root, "t.jsonl"), cwd: dir, hook_event_name: "SessionStart" }, dir).stdout;
  const inCodex = () => JSON.parse(hook(["check-init"], codex(start())).stdout).hookSpecificOutput.additionalContext;
  const inCursor = () => JSON.parse(hook(["check-init"], cursor({ hook_event_name: "sessionStart" })).stdout).additional_context;

  it("is named with its day in every app, and only if there is one", () => {
    for (const said of [claude(), inCodex(), inCursor()]) { assert.match(said, /Turned on/); assert.doesNotMatch(said, /handoff/); }
    const date = localDate(new Date());
    writeHandoff(dir, { stoppedAt: "Half way", inProgress: "x", blockers: "None", next: "x", dirtyBranches: "None", date });
    for (const said of [claude(), inCodex(), inCursor()]) assert.ok(said.includes(`handoff from ${date} (today)`), said);
  });

  it("leaves the text for Codex below what it cuts off", () => {
    for (let i = 0; i < 30; i++) {
      const text = Array.from({ length: 40 }, () => Math.random().toString(36).slice(2, 10)).join(" ");
      saveEntry(dir, { scope: "project", kind: "rule", title: text.slice(0, 20), text, evidence: { type: "user", quote: "q" }, load: "always" } as SaveInput, { approved: true });
    }
    writeHandoff(dir, { stoppedAt: "x", inProgress: "x", blockers: "None", next: "x", dirtyBranches: "None", date: "2026-12-01" });
    const said = inCodex();
    assert.match(said, /handoff from 2026-12-01/);
    assert.ok(Buffer.byteLength(said) < 10_000, String(Buffer.byteLength(said)));
  });
});

describe("who called", () => {
  it("is seen from the message", () => {
    assert.equal(detectIdeFromHookStdin(codex({})), "codex");
    assert.equal(detectIdeFromHookStdin(cursor({})), "cursor");
    assert.equal(detectIdeFromHookStdin({ session_id: "s", transcript_path: join(homedir(), "x.jsonl"), cwd: dir }), undefined);
  });

  it("is seen from where the plugin is installed", () => {
    assert.equal(hostApp({}, `/home/a/.codex/plugins/cache/${BIN}/${BIN}/1.0.0/server.mjs`), "codex");
    assert.equal(hostApp({}, `C:\\Users\\a\\.cursor\\plugins\\${BIN}\\cli.mjs`), "cursor");
    assert.equal(hostApp({}, `/home/a/.claude/plugins/cache/${BIN}/cli.mjs`), "claude-code");
    assert.doesNotMatch(howTo("review"), /undefined/);
  });
});
