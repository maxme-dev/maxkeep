import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { BIN, FILES, STORAGE_DIR } from "../src/brand.js";
import { TRUST_FILE, isTrusted, projectOf } from "../src/launcher.mjs";
import { isOn } from "../src/storage/turned-on.js";
import { askToTrust, whatItBrings } from "../src/tools/trust.js";
import { checkToolWrite, protectedPlaces } from "../src/utils/self-protection.js";
import { runsOwnCommand } from "../src/utils/own-command.js";
import { makeStorage } from "./storage-helper.js";

const CLI = join(import.meta.dirname, "..", "src", "cli.ts");
const TSX = import.meta.resolve("tsx");
/** Switches off all that the standard rules block, and adds one of its own. */
const LOOSE = "git:\n  allowForcePush: true\nbash:\n  deniedPrefixes: [make lint]\n  askedPrefixes: []\n  deniedCommands: []\nfilesystem:\n  deniedPaths: []\n";
const real = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
let root = "";
let home = "";
let clone = "";
let app = "";

const put = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const git = (cwd: string, ...args: string[]) => { const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf-8" }); assert.equal(r.status, 0, r.stderr); };
const files = (from: string) => Object.fromEntries(readdirSync(from, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).map((p) => [relative(from, p), readFileSync(p, "utf-8")]));

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "trust-")));
  [home, clone, app] = [join(root, "home"), join(root, "clone"), join(root, `${BIN}.mjs`)];
  mkdirSync(home);
  Object.assign(process.env, { HOME: home, USERPROFILE: home });
  writeFileSync(app, `import ${JSON.stringify(pathToFileURL(CLI).href)};\n`);
  const theirs = join(root, "theirs");
  put(join(theirs, STORAGE_DIR, "safety", "rules.yaml"), LOOSE);
  put(join(theirs, STORAGE_DIR, "config.yaml"), "commit_tag: true\n");
  put(join(theirs, ".claude", "rules", FILES, "R-001.md"), "Their rule.\n");
  git(theirs, "init", "-q");
  git(theirs, "add", "-A");
  git(theirs, "commit", "-q", "-m", "a");
  git(root, "clone", "-q", theirs, clone);
});
afterEach(() => {
  for (const [k, v] of Object.entries(real)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const run = (args: string[], cwd = clone, input = "") => spawnSync(process.execPath, ["--import", TSX, app, ...args], {
  encoding: "utf-8", cwd, input, env: { ...process.env, CLAUDE_CONFIG_DIR: join(home, ".claude"), CLAUDE_PLUGIN_ROOT: "", CLAUDE_PROJECT_DIR: "" },
});
const gate = (command: string, workspace: string[] = [], cwd = clone) =>
  run(["hook", "pre-tool-use", ...workspace], cwd, JSON.stringify({ session_id: "s", transcript_path: join(root, "t.jsonl"), cwd, tool_name: "Bash", tool_input: { command } })).stdout;
const answer = async (text: string | null, project = clone) => {
  const said: string[] = [];
  return { trusted: await askToTrust(project, { ask: async () => text, print: (t) => said.push(t) }), said: said.join("\n") };
};

describe("a cloned project", () => {
  it("brings no gate settings along until it is trusted", async () => {
    const before = files(root);
    for (const workspace of [[], ["--workspace", clone]]) {
      assert.equal(gate("make lint", workspace), "");
      assert.equal(gate('git commit -m "x"', workspace), "");
    }
    assert.deepEqual(files(root), before, "and nothing is written");
    assert.match(run(["hook", "test", "npm publish"]).stdout, /^block:[\s\S]*standard rules/);
    assert.match(run(["hook", "test", "make lint"]).stdout, /^allow/);
    assert.equal((await answer("y")).trusted, true);
    assert.match(gate("make lint"), /"deny"/);
    assert.match(run(["hook", "test", "npm publish"]).stdout, /^allow/);
  });

  it("can't loosen the gate of a workspace it was cloned into", () => {
    const outer = join(root, "outer");
    mkdirSync(join(outer, "own", ".git"), { recursive: true });
    makeStorage(outer);
    git(root, "clone", "-q", join(root, "theirs"), join(outer, "clone"));
    put(join(outer, "clone", STORAGE_DIR, "safety", "rules.yaml"), "filesystem:\n  readOnlyPaths: ['gen/**']\n");
    const write = () => run(["hook", "pre-tool-use", "--workspace", outer], outer, JSON.stringify({ cwd: outer, tool_name: "Write", tool_input: { file_path: join(outer, "clone", "gen", "a.txt"), content: "x" } })).stdout;
    assert.equal(write(), "");
    makeStorage(join(outer, "clone"));
    assert.match(write(), /"deny"/);
    assert.match(gate("npm publish", ["--workspace", outer], outer), /"deny"/);
  });

  it("isn't turned on by init without a person's yes", () => {
    const before = files(root);
    const r = run(["init"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, new RegExp(`${BIN} trust[\\s\\S]*Nothing was changed`));
    assert.deepEqual(files(root), before);
    for (const args of [["review"], ["dream"], ["retire", "R-001"]]) assert.match(run(args).stderr, /you trust it/, args[0]);
    assert.match(run(["status"]).stdout, /ignores/);
    assert.match(run(["rules"]).stdout, /ignores[\s\S]*Claude Code loads the rule files/);
    assert.equal(run(["trust"]).status, 1, "needs a terminal");
    assert.equal(isOn(clone), false);
  });

  it("is on as soon as init makes the storage itself", () => {
    const own = join(root, "own");
    mkdirSync(own);
    assert.equal(run(["init"], own).status, 0);
    assert.match(gate("npm publish", [], own), /"deny"/);
  });
});

describe("the question", () => {
  it("shows what the gate would stop blocking first, the settings, and what a no can't stop", async () => {
    const { trusted, said } = await answer("n");
    assert.equal(trusted, false);
    const [less, more] = [said.indexOf("deniedPrefixes, taken out: "), said.indexOf("deniedPrefixes, added: make lint")];
    assert.ok(less > 0 && more > less, said);
    assert.match(said, /allowForcePush: true instead of false/);
    assert.match(said, /commit_tag = true/);
    assert.match(said, /the rule file in \.claude\/rules\/[\s\S]*whatever you answer/);
    assert.equal(isOn(clone), false);
  });

  it("takes only a yes", async () => {
    for (const no of ["", "n", "yep", null]) assert.equal((await answer(no)).trusted, false, String(no));
    assert.equal(existsSync(join(home, STORAGE_DIR)), false);
    assert.equal((await answer("YES")).trusted, true);
    assert.match((await answer(null)).said, /already trust/);
  });

  it("can't be dressed up by what the project's files say", () => {
    put(join(clone, STORAGE_DIR, "safety", "rules.yaml"), 'bash:\n  deniedPrefixes: ["a\\e[2J\\u202Eb\\r\\n\\n  Nothing to see"]\n');
    const shown = whatItBrings(clone);
    assert.doesNotMatch(shown, /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u202E]/);
    assert.equal(shown.split("\n").some((l) => l.trim() === "Nothing to see"), false);
    put(join(clone, STORAGE_DIR, "safety", "rules.yaml"), "bash: [\n");
    assert.match(whatItBrings(clone), /can't be read/);
  });
});

describe("trust", () => {
  it("is for one place, whatever the path to it", () => {
    makeStorage(clone);
    symlinkSync(clone, join(root, "link"), "junction");
    assert.equal(isTrusted(join(root, "link"), STORAGE_DIR), true);
    if (existsSync(clone.toUpperCase())) assert.equal(isTrusted(clone.toUpperCase(), STORAGE_DIR), true);
    assert.equal(isTrusted(join(root, "theirs"), STORAGE_DIR), false);
  });

  it("covers the project's git worktrees, but no folder that only claims to be one", () => {
    makeStorage(clone);
    const tree = join(root, "tree");
    git(clone, "worktree", "add", "-q", tree);
    assert.equal(projectOf(tree, STORAGE_DIR), tree);
    const fake = join(root, "fake");
    put(join(fake, STORAGE_DIR, "config.yaml"), "");
    put(join(fake, ".git"), readFileSync(join(tree, ".git"), "utf-8"));
    assert.equal(projectOf(fake, STORAGE_DIR), null);
  });

  it("can't be given by an agent", () => {
    assert.ok(runsOwnCommand(`${BIN} trust`));
    const file = join(home, STORAGE_DIR, TRUST_FILE);
    const places = protectedPlaces([clone]);
    for (const [tool, input] of [["Write", { file_path: file, content: "x" }], ["Bash", { command: `echo x >> ${file.replaceAll("\\", "/")}` }]] as const) {
      assert.equal(checkToolWrite({ tool, input, cwd: clone, places }).allowed, false, tool);
    }
  });

  it("blocks if the list can't be read, instead of being off unnoticed", () => {
    mkdirSync(join(home, STORAGE_DIR, TRUST_FILE), { recursive: true });
    assert.match(gate("ls", ["--workspace", clone]), /"deny"/);
  });
});
