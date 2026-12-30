import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ENV } from "../src/brand.js";
import { buildAgentEnv } from "../src/utils/agent-options.js";

// The published build. `TEST_NO_MODEL_RUNS` counts only when running from source.
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "no-runs-")); process.env.TEST_NO_MODEL_RUNS = "1"; });
afterEach(() => { delete process.env.TEST_NO_MODEL_RUNS; rmSync(dir, { recursive: true, force: true }); });

describe("the published build starts no model", () => {
  it("not even with a key or a login", () => {
    assert.throws(() => buildAgentEnv(), /no API key and no login/);
  });

  it("stops the commands that would, and says what to do instead", { skip: process.platform === "win32" }, () => {
    const started = join(dir, "started");
    const claude = join(dir, "claude");
    writeFileSync(claude, `#!/bin/sh\ntouch "${started}"\necho '{"loggedIn":true}'\n`);
    chmodSync(claude, 0o755);
    const project = join(dir, "project");
    mkdirSync(project);
    writeFileSync(join(dir, "s.jsonl"), "{}\n");
    const cli = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", resolve("src/cli.ts"), ...args], {
      encoding: "utf-8", env: { ...process.env, HOME: dir, USERPROFILE: dir, [ENV.CLAUDE_EXECUTABLE]: claude, CLAUDE_CODE_OAUTH_TOKEN: "login", ANTHROPIC_API_KEY: "sk-ant-mine" },
    });
    assert.equal(cli("init", project).status, 0);
    for (const args of [["dream", project], ["propose", join(dir, "s.jsonl"), "--out", join(dir, "out.json")], ["audit-kb", project], ["auth"]]) {
      const r = cli(...args);
      assert.equal(r.status, 1, `${args[0]}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /type \/maxkeep:dream/, args[0]);
    }
    assert.equal(existsSync(started), false, "Claude Code was started");
    assert.doesNotMatch(cli("help").stdout, /subscription|audit-kb|maxkeep (?:dream|propose|auth)/);
  });

  it("is what gets packed", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf-8"));
    assert.equal(scripts.prepack, "npm run build:public");
    assert.match(scripts["build:public"], /build\.mjs --public$/);
  });
});
