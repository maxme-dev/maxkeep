import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BIN, FILES } from "../src/brand.js";

const repo = join(import.meta.dirname, "..");
const json = (...p: string[]) => JSON.parse(readFileSync(join(...p), "utf-8"));
let dir: string;
let market: string;
let plugin: string;
const run = (command: string, args: string[], env: Record<string, string> = {}) =>
  spawnSync(command, args, { cwd: dir, encoding: "utf-8", timeout: 60_000, env: { ...process.env, HOME: dir, USERPROFILE: dir, CLAUDE_CONFIG_DIR: join(dir, ".claude"), ...env } });

before(() => {
  dir = mkdtempSync(join(tmpdir(), "market-"));
  market = join(dir, "market");
  mkdirSync(market);
  cpSync(join(repo, ".claude-plugin", "marketplace.json"), join(market, ".claude-plugin", "marketplace.json"));
  plugin = join(market, json(repo, ".claude-plugin", "marketplace.json").plugins[0].source);
  const r = run(process.execPath, [join(repo, "scripts", "make-plugin.mjs"), "--to", plugin]);
  assert.equal(r.status, 0, r.stderr);
});
after(() => rmSync(dir, { recursive: true, force: true }));

describe("the marketplace", () => {
  it("shows the product names, and offers Watch from its own repo", () => {
    const [keep, watch, ...more] = json(market, ".claude-plugin", "marketplace.json").plugins;
    assert.deepEqual([keep.displayName, watch.displayName, more.length], ["MaxKeep", "MaxWatch", 0]);
    assert.equal(watch.name, "maxwatch");
    // A full https address: the short owner/repo form fails for people without an SSH key.
    assert.deepEqual(watch.source, { source: "git-subdir", url: "https://github.com/maxme-dev/maxwatch.git", path: "plugin" });
  });

  it("moves people from the old names to the new ones", () => {
    assert.deepEqual(json(market, ".claude-plugin", "marketplace.json").renames, { maxme: "maxkeep", "maxme-watch": "maxwatch" });
    assert.equal(json(market, ".claude-plugin", "marketplace.json").name, "maxme", "a new name for the marketplace would lose everyone");
  });

  it("offers the plugin under the name its own manifest has, and one version", () => {
    const [entry] = json(market, ".claude-plugin", "marketplace.json").plugins;
    const manifest = json(plugin, ".claude-plugin", "plugin.json");
    assert.equal(entry.name, manifest.name);
    assert.equal(manifest.name, BIN);
    assert.equal(manifest.version, json(repo, "package.json").version);
    assert.equal(entry.version, undefined, "the plugin's own manifest says it");
  });

  it("has all the plugin needs, and no build leftovers", () => {
    for (const f of ["LICENSE", "NOTICE.md", "README.md", ".mcp.json", "hooks/hooks.json", "server.mjs"]) assert.ok(existsSync(join(plugin, f)), f);
    const files = readdirSync(plugin, { recursive: true }) as string[];
    assert.deepEqual(files.filter((f) => f.endsWith(".map") || f.includes("node_modules")), []);
    assert.equal(existsSync(join(plugin, "package.json")), false, "Claude Code would install packages for everyone");
    assert.equal(existsSync(join(plugin, "bin")), false, "claude.ai and Cowork refuse a plugin with a top-level bin/");
  });

  it("gives Codex a server that it can start, and only the tools that work there", () => {
    const manifest = json(plugin, ".codex-plugin", "plugin.json");
    assert.equal(manifest.version, json(plugin, ".claude-plugin", "plugin.json").version);
    assert.ok(existsSync(join(plugin, manifest.skills, "commands", "SKILL.md")));
    const server = json(plugin, manifest.mcpServers).mcpServers[BIN];
    assert.equal(server.cwd, "."); // Codex doesn't fill in the plugin's folder
    const hooks = json(plugin, manifest.hooks).hooks;
    assert.deepEqual(Object.keys(hooks), ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "SessionEnd"]);
    assert.equal(hooks.PreToolUse[0].hooks[0].onFailure, "block");
    const installed = join(dir, ".codex", "plugins", "cache", BIN);
    cpSync(plugin, installed, { recursive: true });
    const input = [
      { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "codex-mcp-client", version: "0" } } },
      { method: "notifications/initialized" },
      { id: 2, method: "tools/list" },
      { id: 3, method: "tools/call", params: { name: "recall", arguments: {} } },
    ].map((m) => JSON.stringify({ jsonrpc: "2.0", ...m })).join("\n") + "\n";
    const r = spawnSync(server.command, server.args, { cwd: installed, input, encoding: "utf-8", timeout: 20_000, env: { ...process.env, HOME: dir, USERPROFILE: dir } });
    const answers = r.stdout.trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(answers.find((a) => a.id === 2).result.tools.map((t: { name: string }) => t.name).sort(), ["handoff", "propose", "recall", "user_form"]);
    assert.match(answers.find((a) => a.id === 3).result.content[0].text, /project_path is REQUIRED/);
  });

  it("is the published build: it runs by itself, and starts no model", () => {
    const cli = join(plugin, "cli.mjs");
    assert.equal(run(process.execPath, [cli, "--version"]).stdout.trim(), json(repo, "package.json").version);
    assert.match(run(process.execPath, [cli, "dream"], { ANTHROPIC_API_KEY: "sk-ant-x", TEST_NO_MODEL_RUNS: "0" }).stderr, /no API key and no login/);
  });

  it("lets only the user start its commands, and gives the reader two tools", () => {
    const read = (...p: string[]) => readFileSync(join(plugin, ...p), "utf-8");
    assert.deepEqual(readdirSync(join(plugin, "skills")).sort(), ["automatic", "dream", "handoff", "off", "personal", "reminders", "retire", "review", "start", "tidy"]);
    for (const s of readdirSync(join(plugin, "skills"))) assert.match(read("skills", s, "SKILL.md"), /^disable-model-invocation: true$/m, s);
    const agent = read("agents", "session-reader.md");
    assert.match(agent, /^tools: mcp__plugin_maxkeep_maxkeep__read_session, mcp__plugin_maxkeep_maxkeep__submit_proposals$/m);
    assert.match(agent, /Call read_session without a part/);
    assert.doesNotMatch(agent, /undefined|Read call/);
    const checker = read("agents", "rule-checker.md");
    assert.match(checker, /^tools: Read, Grep, Glob, mcp__plugin_maxkeep_maxkeep__recall, mcp__plugin_maxkeep_maxkeep__propose$/m);
    assert.match(checker, /Never propose a new entry/);
  });

  // Anthropic's plugin directory holds larger files for a person, because its scan can't read them.
  it("ships only text that a scan can read: small files, not minified", () => {
    const files = (readdirSync(plugin, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
    assert.ok(files.length <= 512, `${files.length} files`);
    for (const f of files) {
      const text = readFileSync(f, "utf-8");
      assert.ok(Buffer.byteLength(text) < 256 * 1024, `${f} has ${Buffer.byteLength(text)} bytes`);
      if (f.endsWith(".mjs")) assert.ok(text.split("\n").every((l) => l.length < 2_000), `${f} looks minified`);
    }
  });

  it("leaves out the code that signs in or starts a model", () => {
    const code = (readdirSync(plugin, { recursive: true }) as string[]).filter((f) => f.endsWith(".mjs")).map((f) => readFileSync(join(plugin, f), "utf-8")).join("\n");
    for (const word of ["find-generic-password", "claude-agent-sdk", "@cursor/sdk", "process.env.ANTHROPIC_API_KEY", "process.env.CURSOR_API_KEY"]) assert.ok(!code.includes(word), word);
  });

  it("says in its README what it runs, reads, keeps and sends", () => {
    const readme = readFileSync(join(plugin, "README.md"), "utf-8");
    for (const event of Object.keys(json(plugin, "hooks", "hooks.json").hooks)) assert.ok(readme.includes(event), event);
    for (const part of ["session-reader", "rule-checker", "recall", "~/.maxme/", ".claude/rules/maxme/", "history.skip", "Anthropic", "gh pr view", "PRIVACY.md"]) assert.ok(readme.includes(part), part);
    assert.ok(existsSync(join(plugin, "PRIVACY.md")));
  });

  it("passes on the licence of each library in it", () => {
    const text = readFileSync(join(plugin, "THIRD-PARTY.md"), "utf-8");
    for (const name of ["@modelcontextprotocol/sdk", "ajv", "js-yaml", "zod"]) assert.match(text, new RegExp(`^## ${name} \\d`, "m"));
    assert.match(text, /Permission is hereby granted/);
  });

  it("labels every tool for the people who are asked to allow it", () => {
    const ask = [{ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }, { jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 2, method: "tools/list" }];
    const r = spawnSync(process.execPath, [join(plugin, "server.mjs")], { cwd: dir, encoding: "utf-8", timeout: 20_000, input: ask.map((m) => JSON.stringify(m) + "\n").join(""), env: { ...process.env, HOME: dir, USERPROFILE: dir, CLAUDE_PLUGIN_ROOT: plugin } });
    const tools = r.stdout.trim().split("\n").map((l) => JSON.parse(l)).find((m) => m.id === 2).result.tools as Array<{ name: string; annotations?: Record<string, unknown> }>;
    assert.deepEqual(tools.map((t) => t.name).sort(), ["handoff", "propose", "read_session", "recall", "submit_proposals", "user_form"]);
    for (const t of tools) for (const [key, type] of [["title", "string"], ["readOnlyHint", "boolean"], ["destructiveHint", "boolean"], ["openWorldHint", "boolean"]]) assert.equal(typeof t.annotations?.[key], type, `${t.name} ${key}`);
  });

  it("answers a typed command without a stop, which Claude Code shows as an error", () => {
    const ask = [{ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }, { jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "user_form", arguments: { action: "review", args: "" } } }];
    const r = spawnSync(process.execPath, [join(plugin, "server.mjs")], { cwd: dir, encoding: "utf-8", timeout: 20_000, input: ask.map((m) => JSON.stringify(m) + "\n").join(""), env: { ...process.env, HOME: dir, USERPROFILE: dir, CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PROJECT_DIR: dir } });
    const answer = JSON.parse(r.stdout.trim().split("\n").map((l) => JSON.parse(l)).find((m) => m.id === 2).result.content[0].text);
    assert.deepEqual(Object.keys(answer), ["hookSpecificOutput"]);
    assert.equal(answer.hookSpecificOutput.hookEventName, "UserPromptExpansion");
    const tag = /<([\w-]+)>\n[\s\S]*not turned on[\s\S]*\n<\/\1>$/.exec(answer.hookSpecificOutput.additionalContext)?.[1];
    // Each command's own text tells Claude what to do with it, and what to say when no form opened.
    const forms = json(plugin, "hooks", "hooks.json").hooks.UserPromptExpansion.map((h: { matcher: string }) => h.matcher.split(":")[1]);
    assert.ok(tag && forms.length === 7);
    for (const name of forms) {
      const text = readFileSync(join(plugin, "skills", name, "SKILL.md"), "utf-8");
      assert.ok(text.includes(`\`<${tag}>\``) && text.includes("cli.mjs"), name);
    }
  });

  it("doesn't empty a folder that isn't the plugin", () => {
    const other = join(dir, "other");
    mkdirSync(join(other, "work"), { recursive: true });
    assert.equal(run(process.execPath, [join(repo, "scripts", "make-plugin.mjs"), "--to", other]).status, 1);
    assert.ok(existsSync(join(other, "work")));
  });

  const claude = spawnSync("claude", ["--version"], { encoding: "utf-8" }).status === 0;
  it("passes Claude Code's own check and installs", { skip: claude ? false : "Claude Code isn't installed here" }, () => {
    for (const path of [market, plugin]) {
      const r = run("claude", ["plugin", "validate", "--strict", path]);
      assert.equal(r.status, 0, r.stdout + r.stderr);
    }
    for (const args of [["marketplace", "add", market], ["install", `${BIN}@${FILES}`]]) {
      const r = run("claude", ["plugin", ...args]);
      assert.equal(r.status, 0, r.stdout + r.stderr);
    }
    assert.match(run("claude", ["plugin", "list"]).stdout, new RegExp(`${BIN}@${FILES}[\\s\\S]*enabled`));
  });
});
