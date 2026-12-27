import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { BIN, STORAGE_DIR } from "../src/brand.js";
import { OFF_FILE, projectOf } from "../src/launcher.mjs";
import { makeStorage } from "./storage-helper.js";

const CLI = join(import.meta.dirname, "..", "src", "cli.ts");
const TSX = import.meta.resolve("tsx");
let root = "";
let home = "";
let dir = "";
let app = "";
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "user hooks-"))); // with a space, as in many real paths
  [home, dir, app] = [join(root, "home"), join(root, "project"), join(root, `${BIN}.mjs`)];
  mkdirSync(home);
  mkdirSync(dir);
  writeFileSync(app, `import ${JSON.stringify(pathToFileURL(CLI).href)};\n`);
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const env = (over: Record<string, string> = {}) => ({
  ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, ".claude"), CLAUDE_PLUGIN_ROOT: "", CLAUDE_PROJECT_DIR: "", ...over,
});
const run = (args: string[], cwd = dir, over = {}) => spawnSync(process.execPath, ["--import", TSX, app, ...args], { encoding: "utf-8", cwd, input: "", env: env(over) });
const settingsPath = () => join(home, ".claude", "settings.json");
const settings = () => JSON.parse(readFileSync(settingsPath(), "utf-8"));
const put = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const files = (from: string): Record<string, string> => Object.fromEntries(readdirSync(from, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).map((p) => [relative(from, p).replaceAll("\\", "/"), readFileSync(p, "utf-8")]));
const commands = (doc: any, event: string): string[] => (doc.hooks?.[event] ?? []).flatMap((g: any) => g.hooks.map((h: any) => h.command));

/** Runs an installed hook as the client does: its command line, through a shell. */
function fire(event: string, cwd: string, over: Record<string, string> = {}) {
  const input = JSON.stringify({ session_id: "s1", transcript_path: join(root, "t.jsonl"), cwd, tool_name: "Bash", tool_input: { command: "npm publish" }, file_path: join(cwd, "a.md"), load_reason: "session_start" });
  const [command] = commands(settings(), event);
  // The app is TypeScript here, which node needs help with.
  return spawnSync(command, { shell: true, encoding: "utf-8", cwd, input, env: env({ NODE_OPTIONS: `--import ${TSX}`, ...over }) });
}
const EVENTS = ["PreToolUse", "PostToolUse", "SessionEnd", "InstructionsLoaded"];

describe("the hooks in the user's settings", () => {
  it("are added once, for all projects, and not to the project", () => {
    assert.equal(run(["init"]).status, 0);
    assert.equal(existsSync(join(dir, ".claude")), false);
    const once = files(home);
    const other = join(root, "other");
    mkdirSync(other);
    assert.match(run(["init"], other).stdout, /hooks are there already/);
    assert.deepEqual({ ...files(home), [`${STORAGE_DIR}/trusted`]: "" }, { ...once, [`${STORAGE_DIR}/trusted`]: "" });
    for (const e of EVENTS) assert.equal(commands(settings(), e).length, 1, e);
    assert.equal(settings().hooks.PreToolUse[0].hooks[0].onFailure, "block");
  });

  it("keep everything else in that file, and take the place of older ones", () => {
    const mine = { matcher: "Bash", hooks: [{ type: "command", command: "./mine.sh" }] };
    put(settingsPath(), JSON.stringify({ model: "m", hooks: { PreToolUse: [{ hooks: [{ type: "command", command: `"node" "/old/${BIN}.js" hook pre-tool-use --workspace "/p"` }] }, mine], Stop: [mine] } }));
    run(["init"]);
    const { hooks, ...rest } = settings();
    assert.deepEqual(rest, { model: "m" });
    assert.deepEqual([hooks.PreToolUse.length, hooks.PreToolUse[0], hooks.Stop], [2, mine, [mine]]);
    assert.doesNotMatch(JSON.stringify(hooks), /\/old\//);
  });

  it("are taken out of the project, where older versions put them", () => {
    const own = { hooks: [{ type: "command", command: `"node" "/old/${BIN}.js" hook pre-tool-use --workspace "${"/p"}"` }] };
    const mine = { hooks: [{ type: "command", command: "./mine.sh" }] };
    put(join(dir, ".claude", "settings.json"), JSON.stringify({ hooks: { PreToolUse: [own, mine] } }));
    assert.match(run(["init"]).stdout, /older hooks removed from this project/);
    const project = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf-8"));
    assert.deepEqual(project, { hooks: { PreToolUse: [mine] } });
    assert.equal([...commands(project, "PreToolUse"), ...commands(settings(), "PreToolUse")].filter((c) => c.includes(BIN)).length, 1);
  });

  it("stay out of a file that can't be read, and the project keeps its old ones", () => {
    const old = JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: "command", command: `"node" "/old/${BIN}.js" hook pre-tool-use` }] }] } });
    put(join(dir, ".claude", "settings.json"), old);
    for (const bad of ["{ // mine\n}", "[]", '{"hooks":[]}', '{"hooks":{"PreToolUse":{}}}']) {
      put(settingsPath(), bad);
      const r = run(["init"]);
      assert.equal(r.status, 1, bad);
      assert.match(r.stderr, /NOT ADDED/);
      assert.equal(readFileSync(settingsPath(), "utf-8"), bad);
      assert.equal(readFileSync(join(dir, ".claude", "settings.json"), "utf-8"), old);
    }
  });

  it("say when another settings file is left without them", () => {
    put(join(home, ".claude", "settings.json"), "{}");
    const r = run(["init"], dir, { CLAUDE_CONFIG_DIR: join(home, "cc") });
    assert.ok(r.stdout.includes(join(home, "cc", "settings.json")));
    assert.match(r.stdout, /no hooks here/);
  });
});

describe("a hook run", () => {
  it("blocks where the app is on, also from a folder inside the project", () => {
    run(["init"]);
    const sub = join(dir, "src", "deep");
    mkdirSync(sub, { recursive: true });
    for (const cwd of [dir, sub]) assert.match(fire("PreToolUse", cwd).stdout, /"deny"/, cwd);
    assert.match(fire("PreToolUse", root, { CLAUDE_PROJECT_DIR: dir }).stdout, /"deny"/);
    assert.equal(existsSync(join(sub, STORAGE_DIR)), false);
  });

  it("gives no output and no files where it isn't, even with the app gone", () => {
    run(["init"]);
    const other = join(root, "other");
    mkdirSync(other);
    for (const gone of [false, true]) {
      if (gone) rmSync(app);
      const before = files(root);
      for (const cwd of [other, home]) for (const e of EVENTS) {
        const r = fire(e, cwd);
        assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""], `${e} in ${cwd}`);
      }
      assert.deepEqual(files(root), before);
    }
  });

  it("blocks and says why where the app is on but gone", () => {
    run(["init"]);
    rmSync(app);
    const answer = JSON.parse(fire("PreToolUse", dir).stdout).hookSpecificOutput;
    assert.equal(answer.permissionDecision, "deny");
    assert.ok(answer.permissionDecisionReason.includes(app));
    for (const e of EVENTS.slice(1)) assert.deepEqual([fire(e, dir).status, fire(e, dir).stdout], [0, ""], e);
  });
});

describe("the project of a folder", () => {
  const on = (path: string) => { makeStorage(path, home); return path; };
  const of = (path: string) => projectOf(path, STORAGE_DIR, home);

  it("is the nearest one further up, but not past the top of a repo", () => {
    on(dir);
    const repo = join(dir, "vendor", "lib");
    mkdirSync(join(repo, ".git"), { recursive: true });
    mkdirSync(join(repo, "src"));
    assert.equal(of(join(dir, "vendor")), dir);
    assert.equal(of(join(repo, "src")), null);
    on(repo);
    assert.equal(of(join(repo, "src")), repo);
  });

  it("is none where it was turned off, or in the home folder", () => {
    on(home);
    mkdirSync(join(home, "work"));
    assert.deepEqual([of(home), of(join(home, "work"))], [null, null]);
    on(dir);
    writeFileSync(join(dir, STORAGE_DIR, OFF_FILE), "");
    assert.equal(of(dir), null);
  });

  it("is the main checkout for a git worktree without its own storage", () => {
    const git = (...args: string[]) => assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir }).status, 0, args.join(" "));
    git("init", "-q");
    git("commit", "-q", "--allow-empty", "-m", "a");
    const tree = join(root, "tree");
    git("worktree", "add", "-q", tree);
    assert.equal(of(tree), null);
    on(dir);
    assert.equal(realpathSync.native(of(tree)!), dir);
    on(tree);
    assert.equal(of(tree), tree);
    writeFileSync(join(dir, STORAGE_DIR, OFF_FILE), "");
    assert.equal(of(tree), null);
  });
});
