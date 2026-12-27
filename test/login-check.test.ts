import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ENV, STORAGE_DIR } from "../src/brand.js";
import { saveAuthConfig } from "../src/utils/auth-config.js";
import { checkLogin, type StatusRunner } from "../src/utils/login-check.js";
import { makeStorage } from "./storage-helper.js";

const VARS = ["HOME", "USERPROFILE", "ANTHROPIC_API_KEY", "CURSOR_API_KEY", "CLAUDE_CONFIG_DIR"];
const saved = Object.fromEntries(VARS.map((v) => [v, process.env[v]]));
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "login-"));
  for (const v of VARS) delete process.env[v];
  process.env.HOME = process.env.USERPROFILE = dir;
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(dir, { recursive: true, force: true });
});

const says = (answer: unknown): StatusRunner => async () => (typeof answer === "string" ? answer : JSON.stringify(answer));
const claudePath = "/bin/claude";

describe("login check", () => {
  it("passes when Claude Code says it is logged in", async () => {
    const r = await checkLogin({ claudePath, run: says({ loggedIn: true, authMethod: "claude.ai", configDirectory: "/c" }) });
    assert.deepEqual(r, { state: "ok", detail: "Claude Code login via claude.ai (config directory /c)" });
  });

  it("fails when it is installed but logged out, naming the config directory to fix", async () => {
    process.env.CLAUDE_CONFIG_DIR = "/work/.claude";
    const r = await checkLogin({ claudePath, run: says({ loggedIn: false, configDirectory: "/work/.claude" }) });
    assert.equal(r.state, "failed");
    assert.match(r.detail, /not logged in \(config directory \/work\/\.claude\)/);
    assert.match(r.state === "failed" ? r.fix : "", /CLAUDE_CONFIG_DIR="\/work\/\.claude" claude auth login/);
  });

  it("asks with the environment the model run will get", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-unused";
    process.env.CLAUDE_CONFIG_DIR = "/work/.claude";
    saveAuthConfig("subscription");
    let seen: NodeJS.ProcessEnv = {};
    await checkLogin({ claudePath, run: async (_c, env) => { seen = env; return '{"loggedIn":true}'; } });
    assert.equal(seen.ANTHROPIC_API_KEY, undefined, "subscription mode drops the key, so the check must too");
    assert.equal(seen.CLAUDE_CONFIG_DIR, "/work/.claude");
  });

  it("accepts an API key without a login", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-x";
    saveAuthConfig("api_key");
    const r = await checkLogin({ claudePath, run: async () => assert.fail("no need to ask") });
    assert.equal(r.state, "ok");
  });

  it("fails without the claude command", async () => {
    assert.equal((await checkLogin({ claudePath: null })).state, "failed");
  });

  it("does not claim either way when the answer is unusable", async () => {
    for (const answer of ["not json", {}, "null"]) {
      assert.equal((await checkLogin({ claudePath, run: says(answer) })).state, "unknown", JSON.stringify(answer));
    }
  });
});

describe("an audit without a login", { skip: process.platform === "win32" }, () => {
  it("stops before writing anything", () => {
    const fake = join(dir, "claude");
    writeFileSync(fake, '#!/bin/sh\necho \'{"loggedIn": false, "configDirectory": "/c"}\'\nexit 1\n');
    chmodSync(fake, 0o755);
    const project = mkdtempSync(join(dir, "project-"));
    makeStorage(project);
    const root = join(import.meta.dirname, "..");
    const r = spawnSync(join(root, "node_modules/.bin/tsx"), [join(root, "src/cli.ts"), "dream", project], {
      encoding: "utf-8", env: { ...process.env, [ENV.CLAUDE_EXECUTABLE]: fake },
    });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /not logged in \(config directory \/c\)/);
    assert.match(r.stderr, /claude auth login/);
    assert.deepEqual(readdirSync(join(project, STORAGE_DIR)), []);
  });
});
