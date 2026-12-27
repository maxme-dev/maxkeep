import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STORAGE_DIR } from "../src/brand.js";
import { addWorkingRule, loadSafetyRules } from "../src/storage/safety.js";
import { writeCursorHooksJson } from "../src/setup/cursor-writers.js";
import { stableNodePath } from "../src/utils/node-path.js";
import { makeStorage } from "./storage-helper.js";

let root = "";
let n = 0;
before(() => { root = mkdtempSync(join(tmpdir(), "gate-")); });
after(() => { rmSync(root, { recursive: true, force: true }); });

/** A fresh project with storage, optionally with this rules.yaml. */
function project(rules?: string): string {
  const dir = join(root, `p${n++}`);
  mkdirSync(join(dir, STORAGE_DIR, "safety"), { recursive: true });
  if (rules !== undefined) writeFileSync(rulesFile(dir), rules);
  makeStorage(dir);
  return dir;
}
const rulesFile = (dir: string) => join(dir, STORAGE_DIR, "safety", "rules.yaml");

function gate(dir: string, input: unknown, ide = "claude-code") {
  return spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "hook", "pre-tool-use", "--workspace", dir, "--ide", ide], {
    input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf-8", timeout: 20_000,
  });
}
const bash = (command: string) => ({ tool_name: "Bash", tool_input: { command } });
const denial = (r: { stdout: string }) => JSON.parse(r.stdout).hookSpecificOutput;

describe("the gate blocks when it cannot check", () => {
  it("blocks on rules it cannot read, and says which file", () => {
    const dir = project("bash:\n  deniedPrefixes: [unclosed\n");
    for (const input of [bash("ls"), { tool_name: "Read", tool_input: { file_path: join(dir, "a.txt") } }]) {
      const out = denial(gate(dir, input));
      assert.equal(out.permissionDecision, "deny");
      assert.ok(out.permissionDecisionReason.includes(rulesFile(dir)));
    }
  });

  it("blocks on input that is not JSON", () => {
    assert.equal(denial(gate(project(), "{oops")).permissionDecision, "deny");
  });

  it("blocks a command nested too deeply to follow", () => {
    assert.equal(denial(gate(project(), bash("$(".repeat(40) + "ls" + ")".repeat(40)))).permissionDecision, "deny");
  });

  it("uses Cursor's own way to block", () => {
    const r = gate(project("git: 5\n"), { tool_name: "Shell", tool_input: { command: "ls" } }, "cursor");
    assert.equal(r.status, 2);
  });

  it("still allows normal work, also when the session cannot be recorded", () => {
    const dir = project("");
    writeFileSync(join(dir, STORAGE_DIR, "sessions"), "a file where a folder should be");
    writeFileSync(join(dir, STORAGE_DIR, "active-sessions"), "same");
    const r = gate(dir, { ...bash("ls"), session_id: "s1", transcript_path: "/x.jsonl" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "");
  });
});

describe("a broken rules file", () => {
  it("is never replaced by a save", () => {
    const text = "bash:\n  deniedPrefixes: 'terraform destroy'\n";
    const dir = project(text);
    assert.throws(() => addWorkingRule(dir, "bash_deny", "x"), /bash\.deniedPrefixes must be a list/);
    assert.equal(readFileSync(rulesFile(dir), "utf-8"), text);
  });

  it("is not confused with an empty or partial one", () => {
    assert.ok(loadSafetyRules(project("")).bash.deniedCommands.includes("halt"));
    const partial = loadSafetyRules(project("git:\n  allowForcePush: null\nbash:\n"));
    assert.equal(partial.git.allowForcePush, false);
    assert.ok(partial.bash.deniedCommands.includes("halt"));
  });
});

describe("installed hooks", () => {
  it("tell the client to block if the hook itself dies", () => {
    const plugin = readFileSync("build.mjs", "utf-8");
    assert.match(plugin, /hook pre-tool-use',[\s\S]{0,80}onFailure: "block"/);
    const dir = project();
    writeCursorHooksJson(dir, (name) => name);
    assert.equal(JSON.parse(readFileSync(join(dir, ".cursor", "hooks.json"), "utf-8")).hooks.preToolUse[0].failClosed, true);
  });

  it("use a node path that survives a Homebrew upgrade", () => {
    const links: Record<string, string> = { "/opt/homebrew/bin/node": "/opt/homebrew/Cellar/node/25.1/bin/node" };
    const real = (p: string) => links[p] ?? p;
    assert.equal(stableNodePath("/opt/homebrew/Cellar/node/25.1/bin/node", real), "/opt/homebrew/bin/node");
    assert.equal(stableNodePath("/opt/homebrew/Cellar/node@20/20.2/bin/node", real), "/opt/homebrew/Cellar/node@20/20.2/bin/node");
    assert.equal(stableNodePath("/usr/bin/node", real), "/usr/bin/node");
  });
});
