import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { BIN, FILES, STORAGE_DIR } from "../src/brand.js";
import { saveApproved } from "../src/entries/approved.js";
import { syncRuleFiles } from "../src/entries/rule-files.js";
import { loadLogPath } from "../src/storage/load-log.js";
import { checkRules } from "../src/tools/check.js";
import { turnOff } from "../src/tools/off.js";
import { listRules } from "../src/tools/rules.js";
import { makeStorage } from "./storage-helper.js";

const CLI = join(import.meta.dirname, "..", "src", "cli.ts");
let root = "";
let home = "";
let dir = "";
let said: string[] = [];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "off-"));
  [home, dir] = [join(root, "home"), join(root, "project")];
  mkdirSync(home);
  mkdirSync(dir);
  // Setup finds its own hooks by the name of the file that wrote them.
  writeFileSync(join(root, `${BIN}.mjs`), `import ${JSON.stringify(pathToFileURL(CLI).href)};\n`);
  said = [];
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const run = (args: string[], input = "") => spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), join(root, `${BIN}.mjs`), ...args], {
  encoding: "utf-8", cwd: dir, input, env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, ".claude"), CLAUDE_PLUGIN_ROOT: "" },
});
const off = () => turnOff(dir, (t) => said.push(t));
const put = (path: string, text: string) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
const read = (path: string) => readFileSync(join(dir, path), "utf-8");
/** Every file and folder, with its text. `only` picks the storage or everything else. */
function tree(only: "project" | "storage"): Record<string, string> {
  return Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((e) => [relative(dir, join(e.parentPath, e.name)).replaceAll("\\", "/"), e.isFile() ? readFileSync(join(e.parentPath, e.name), "utf-8") : "/"] as const)
    .filter(([path]) => path.startsWith(STORAGE_DIR) === (only === "storage")).sort());
}
const json = (doc: object) => JSON.stringify(doc, null, 2) + "\n";
const approve = () => {
  saveApproved(dir, { scope: "project", kind: "rule", title: "Use tabs", text: "Use tabs.", evidence: { type: "user", quote: "tabs" } });
  syncRuleFiles(dir);
};

describe("off", () => {
  it("leaves an empty project as it was, apart from the storage", () => {
    run(["init"]);
    approve();
    assert.ok(Object.keys(tree("project")).length > 4);
    assert.equal(off(), true);
    assert.deepEqual(tree("project"), {});
  });

  it("leaves everything that isn't ours exactly as it was", () => {
    put("CLAUDE.md", "# Mine\n");
    put(".gitignore", "dist/\n");
    put(".mcp.json", json({ mcpServers: { other: { command: "other" } } }));
    put(".claude/settings.json", json({ permissions: { allow: ["Bash(ls)"] }, hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "./mine.sh" }] }] } }));
    put(".claude/rules/mine.md", "Be kind.\n");
    put(`.claude/rules/${FILES}/notes.md`, "Mine, in your folder.\n");
    const before = tree("project");
    run(["init"]);
    approve();
    assert.notDeepEqual(tree("project"), before);
    assert.equal(off(), true);
    assert.deepEqual(tree("project"), before);
  });

  it("keeps the approved rules, and init turns it on as it was", () => {
    run(["init"]);
    approve();
    const [project, storage] = [tree("project"), tree("storage")];
    off();
    const { [`${STORAGE_DIR}/turned-off`]: mark, ...rest } = tree("storage");
    assert.ok(mark);
    assert.deepEqual(rest, storage);
    assert.match(run(["init"]).stdout, /is turned on again in/);
    assert.deepEqual([tree("project"), tree("storage")], [project, storage]);
  });

  it("stops every hook, also one that is still registered", () => {
    run(["init"]);
    approve();
    const call = (hook: string, over: object = {}) => run(["hook", hook, "--workspace", dir], JSON.stringify({
      session_id: "s", transcript_path: join(dir, "t.jsonl"), cwd: dir, tool_name: "Bash", tool_input: { command: "npm publish" },
      file_path: join(dir, ".claude", "rules", FILES, "R-001.md"), load_reason: "session_start", ...over,
    }));
    assert.match(call("pre-tool-use").stdout, /"deny"/);
    off();
    const before = tree("storage");
    for (const hook of ["pre-tool-use", "post-tool-use", "session-end", "instructions-loaded"]) {
      const r = call(hook);
      assert.deepEqual([hook, r.status, r.stdout], [hook, 0, ""]);
    }
    assert.equal(run(["check-init"]).stdout, "");
    assert.deepEqual(tree("storage"), before);
    assert.equal(existsSync(loadLogPath(dir)), false);
    assert.match(run(["hook", "test", "npm publish"]).stdout, /not turned on/);
  });

  it("stays off: nothing writes the rule files again", () => {
    run(["init"]);
    approve();
    off();
    syncRuleFiles(dir);
    assert.deepEqual(tree("project"), {});
    makeStorage(dir); // `init` ran with another home folder than this process has
    assert.match(listRules(dir), /is turned off here[\s\S]*Not loaded: turned off here/);
    assert.equal(checkRules(dir).ok, true);
    put(`.claude/rules/${FILES}/R-001.md`, "back through git\n");
    assert.match(checkRules(dir).text, /still loads these files:\n\n {2}\.claude\/rules\/\w+\/R-001\.md/);
    said = [];
    off();
    assert.match(said[0], /already turned off/);
    assert.deepEqual(tree("project"), {});
    for (const args of [["dream"], ["status"]]) { const r = run(args); assert.match(r.stdout + r.stderr, /turned off in|not turned on/); }
  });

  it("goes on when one file can't be changed, and names it", () => {
    run(["init"]);
    approve();
    put(".claude/settings.json", "{ // mine\n");
    put(`${STORAGE_DIR}/config.yaml`, "git: maybe\n");
    assert.equal(off(), false);
    assert.match(said.join("\n"), /settings\.json: NOT CHANGED, it is not valid JSON/);
    assert.deepEqual(Object.keys(tree("project")), [".claude", ".claude/settings.json"]);
    assert.equal(read(".claude/settings.json"), "{ // mine\n");
  });

  it("needs a person at a terminal", () => {
    run(["init"]);
    const r = run(["off"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /needs a person at a terminal/);
    assert.equal(existsSync(join(dir, STORAGE_DIR, "turned-off")), false);
  });

  it("doesn't show up in git", () => {
    spawnSync("git", ["init", "-q"], { cwd: dir });
    run(["init"]);
    off();
    assert.doesNotMatch(spawnSync("git", ["status", "--porcelain", "-uall"], { cwd: dir, encoding: "utf-8" }).stdout, /turned-off/);
  });
});
