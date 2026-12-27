import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  ConfigError, configPath, readConfig, resolveConfig, setConfig, userConfigPath,
} from "../src/storage/config.js";
import { DEFAULT_PROJECT_CONFIG } from "../src/types.js";
import { initProject } from "../src/tools/init.js";

let dir: string;
let project: string;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

const put = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "config-"));
  project = join(dir, "project");
  process.env.HOME = process.env.USERPROFILE = join(dir, "home");
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(dir, { recursive: true, force: true });
});

describe("layered settings", () => {
  it("uses the defaults when there are no files", () => {
    assert.deepEqual(readConfig(project), DEFAULT_PROJECT_CONFIG);
  });

  it("applies the user file to every project, and a project's own value over it", () => {
    put(userConfigPath(), "auditor_model: mine\nmodel:\n  analyze: ours\n");
    put(configPath(project), "auditor_model: special\n");
    const { config, sources } = resolveConfig(project);
    assert.equal(config.auditorModel, "special");
    assert.equal(config.analyzeModel, "ours");
    assert.equal(sources["auditor_model"], "project");
    assert.equal(sources["model.analyze"], "user");
    assert.equal(sources["commit_tag"], "default");
    assert.equal(readConfig(join(dir, "other")).auditorModel, "mine");
  });

  it("does not pin settings in a new project, so a later user change still reaches it", () => {
    initProject(project);
    put(userConfigPath(), "auditor_model: later\n");
    assert.equal(readConfig(project).auditorModel, "later");
  });

  it("ignores settings that only older versions have", () => {
    put(configPath(project), "presets:\n  - essential-safety\ncontext:\n  mode: search\nreview_enabled: false\n");
    assert.deepEqual(readConfig(project), DEFAULT_PROJECT_CONFIG);
  });
});

describe("changing a setting", () => {
  it("keeps the file's other settings, known or not", () => {
    put(configPath(project), "auditor_model: keep\nfuture_setting: 7\n");
    setConfig("project", project, "model.analyze", "a");
    const text = readFileSync(configPath(project), "utf-8");
    assert.match(text, /auditor_model: keep/);
    assert.match(text, /future_setting: 7/);
    assert.equal(readConfig(project).analyzeModel, "a");
  });

  it("rejects an unknown setting or value and writes nothing", () => {
    assert.throws(() => setConfig("user", project, "model.analyse", "a"), ConfigError);
    assert.throws(() => setConfig("user", project, "model.analyze", " "), /a model name/);
    assert.throws(() => readFileSync(userConfigPath()));
  });
});

describe("unusable files", () => {
  it("names the file instead of falling back to defaults", () => {
    put(configPath(project), "model: [unclosed\n");
    assert.throws(() => readConfig(project), (e: Error) => e instanceof ConfigError && e.message.includes(configPath(project)));
  });

  it("names the setting when a value is wrong", () => {
    put(userConfigPath(), "model:\n  analyze: 7\n");
    assert.throws(() => readConfig(project), /model\.analyze must be a model name/);
  });

  it("does not overwrite a file it cannot read", () => {
    put(configPath(project), "model: [unclosed\n");
    assert.throws(() => setConfig("project", project, "model.analyze", "x"), ConfigError);
    assert.equal(readFileSync(configPath(project), "utf-8"), "model: [unclosed\n");
  });
});

describe("config command", () => {
  it("sets for all projects with --user and shows where a value comes from", { skip: process.platform === "win32" }, () => {
    mkdirSync(project, { recursive: true });
    const tsx = join(import.meta.dirname, "../node_modules/.bin/tsx");
    const cli = (...a: string[]) => spawnSync(tsx, [join(import.meta.dirname, "../src/cli.ts"), "config", ...a], { cwd: project, encoding: "utf-8" });
    const refused = cli("set", "auditor_model", "x");
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /--user/);
    assert.equal(cli("set", "--user", "auditor_model", "x").status, 0);
    assert.match(cli().stdout, /auditor_model = x  \(user\)/);
    assert.equal(cli("get", "auditor_model").stdout.trim(), "x");
  });
});
