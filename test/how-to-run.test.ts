import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { howTo, howToIn, needsPerson } from "../src/utils/how-to-run.js";

const repo = join(import.meta.dirname, "..");
let dir = "", project = "", cli = "";
const run = (args: string[], input = "") => {
  const { CLAUDE_PLUGIN_ROOT: _, ...env } = process.env;
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: project, input, encoding: "utf-8", timeout: 60_000, env: { ...env, HOME: dir, USERPROFILE: dir, CLAUDE_CONFIG_DIR: join(dir, ".claude") } });
  return { status: r.status, text: r.stdout + r.stderr };
};
/** The app's own command name, where a person would have to type it. */
const PLAIN = /(?<![/\w.:@-])maxkeep (?:init|review|off|rules|retire|trust|log|config)\b/;

describe("messages of a copy that has only the plugin", () => {
  before(() => {
    dir = realpathSync.native(mkdtempSync(join(tmpdir(), "how-to-")));
    project = join(dir, "project");
    mkdirSync(project);
    const built = spawnSync(process.execPath, ["build.mjs", "--public", "--out", join(dir, "out")], { cwd: repo, encoding: "utf-8" });
    assert.equal(built.status, 0, built.stderr);
    cli = join(dir, "out", "plugin", "cli.mjs");
  });
  after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

  it("never tell the user to type a command they don't have", () => {
    const said: Record<string, string> = {};
    for (const args of [["status"], ["review"], ["init"], ["rules"], ["rules", "R-9"], ["log"], ["status"], ["trust"], ["off"], ["review"], ["retire", "R-9"]]) said[args.join(" ")] = run(args).text;
    for (const [args, text] of Object.entries(said)) assert.doesNotMatch(text, PLAIN, args);
    assert.match(said.init, /\/maxkeep:review/);
    assert.match(said.rules, /\/maxkeep:review/);
    assert.match(said.review, /needs a person at a terminal\. Or type \/maxkeep:review in Claude Code/);
    assert.match(run(["personal"]).text, /\/maxkeep:personal/);
    assert.match(said["rules R-9"], /node ".*cli\.mjs" rules/);
    assert.match(run(["help"]).text, /with node ".*cli\.mjs" in place of maxkeep/);
  });

  it("let the self-test start the server", () => {
    const r = run(["self-test"]);
    assert.match(r.text, /MCP server boot.*handshake ok/);
    assert.equal(r.status, 0, r.text);
  });
});

describe("messages of the npm package", () => {
  it("name the command", () => {
    assert.equal(howTo("review"), "maxkeep review");
    assert.equal(howToIn("init", "in a terminal"), "`maxkeep init` in a terminal");
    assert.equal(needsPerson("off"), "`maxkeep off` needs a person at a terminal.");
  });
});
