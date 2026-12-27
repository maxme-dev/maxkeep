import { BIN, MCP_SERVER, PRODUCT } from "../src/brand.js";
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  writeCodexHooksJson,
  writeCodexConfigToml,
} from "../src/setup/codex-writers.js";

let ROOT = "";

function fakeBuildHookCommand(hookName: string, projectPath: string): string {
  return `"/bin/node" "/usr/local/bin/${BIN}" hook ${hookName} --workspace "${projectPath}"`;
}

const SERVE = { command: "/bin/node", args: [`/usr/local/bin/${BIN}`, "serve"] };

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), `${BIN}x-writers-`));
});

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

describe("writeCodexHooksJson", () => {
  it("creates .codex/hooks.json with four PascalCase events, --ide codex, Codex-safe timeouts", () => {
    writeCodexHooksJson(ROOT, fakeBuildHookCommand);
    const path = join(ROOT, ".codex", "hooks.json");
    assert.ok(existsSync(path));
    const cfg = JSON.parse(readFileSync(path, "utf-8"));
    for (const event of ["SessionStart", "PreToolUse", "PostToolUse", "SessionEnd"]) {
      const groups = cfg.hooks[event];
      assert.ok(Array.isArray(groups) && groups.length === 1, `${event} should have one group`);
      const cmd = groups[0].hooks[0];
      assert.equal(cmd.type, "command");
      assert.match(cmd.command, /--ide codex$/);
      assert.match(cmd.command, new RegExp(String.raw`${BIN}`));
      assert.ok(typeof cmd.timeout === "number");
    }
    // Codex hard-caps SessionEnd at 3s.
    assert.ok(cfg.hooks.SessionEnd[0].hooks[0].timeout <= 3);
    // PreToolUse must fire for every tool (no matcher) — D-101.
    assert.equal(cfg.hooks.PreToolUse[0].matcher, undefined);
    // PostToolUse is edit-only and names Codex's real tool.
    assert.match(cfg.hooks.PostToolUse[0].matcher, /apply_patch/);
    assert.match(cfg.hooks.SessionStart[0].hooks[0].command, /hook session-start/);
  });

  it(`dedups ${BIN} groups on re-run, preserves user groups`, () => {
    mkdirSync(join(ROOT, ".codex"), { recursive: true });
    writeFileSync(
      join(ROOT, ".codex", "hooks.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            { matcher: "Bash", hooks: [{ type: "command", command: "echo user-hook" }] },
            { hooks: [{ type: "command", command: `${BIN} hook pre-tool-use --workspace OLD --ide codex` }] },
          ],
        },
      }),
    );
    writeCodexHooksJson(ROOT, fakeBuildHookCommand);
    writeCodexHooksJson(ROOT, fakeBuildHookCommand);
    const cfg = JSON.parse(readFileSync(join(ROOT, ".codex", "hooks.json"), "utf-8"));
    const pre = cfg.hooks.PreToolUse;
    assert.equal(pre.length, 2);
    assert.equal(pre[0].hooks[0].command, "echo user-hook");
    // Plain includes: ROOT has backslashes on Windows, which a RegExp would eat.
    assert.ok(pre[1].hooks[0].command.includes(`--workspace "${ROOT}" --ide codex`), pre[1].hooks[0].command);
    assert.equal(cfg.hooks.SessionEnd.length, 1);
  });

  it("refuses to overwrite an unparseable hooks.json", () => {
    mkdirSync(join(ROOT, ".codex"), { recursive: true });
    const path = join(ROOT, ".codex", "hooks.json");
    writeFileSync(path, "{ not json");
    const origError = console.error;
    const msgs: string[] = [];
    console.error = (m: string) => { msgs.push(String(m)); };
    try { writeCodexHooksJson(ROOT, fakeBuildHookCommand); } finally { console.error = origError; }
    assert.equal(readFileSync(path, "utf-8"), "{ not json");
    assert.ok(msgs.some((m) => m.includes("SKIPPED")));
  });
});

describe("writeCodexConfigToml", () => {
  it(`creates .codex/config.toml with the ${BIN} table (absolute command + args)`, () => {
    writeCodexConfigToml(ROOT, SERVE);
    const text = readFileSync(join(ROOT, ".codex", "config.toml"), "utf-8");
    assert.ok(text.startsWith(`[mcp_servers.${MCP_SERVER}]\ncommand = "/bin/node"\nargs = ["/usr/local/bin/${BIN}", "serve"]\n`), text);
    // Without this every call prompts in the TUI and fails under codex exec.
    assert.match(text, /^default_tools_approval_mode = "approve"$/m);
  });

  it("appends to an existing config without touching other tables or comments", () => {
    mkdirSync(join(ROOT, ".codex"), { recursive: true });
    const before = '# my project config\nmodel = "gpt-5-codex"\n\n[mcp_servers.other]\ncommand = "other-mcp"\n';
    writeFileSync(join(ROOT, ".codex", "config.toml"), before);
    writeCodexConfigToml(ROOT, SERVE);
    const text = readFileSync(join(ROOT, ".codex", "config.toml"), "utf-8");
    assert.ok(text.startsWith(before), "existing content must be preserved verbatim at the top");
    assert.match(text, new RegExp(String.raw`\n\[mcp_servers\.${MCP_SERVER}\]\ncommand = "\/bin\/node"\n`));
  });

  it(`replaces a stale ${BIN} table in place and keeps what follows`, () => {
    mkdirSync(join(ROOT, ".codex"), { recursive: true });
    writeFileSync(
      join(ROOT, ".codex", "config.toml"),
      `[mcp_servers.${MCP_SERVER}]\ncommand = "${BIN}"\nargs = ["serve"]\n\n[mcp_servers.other]\ncommand = "other-mcp"\n# trailing comment\n`,
    );
    writeCodexConfigToml(ROOT, SERVE);
    const text = readFileSync(join(ROOT, ".codex", "config.toml"), "utf-8");
    assert.equal(text.match(new RegExp(String.raw`\[mcp_servers\.${MCP_SERVER}\]`, "g"))?.length, 1);
    assert.doesNotMatch(text, new RegExp(String.raw`command = "${BIN}"`));
    assert.match(text, /command = "\/bin\/node"/);
    assert.match(text, /\[mcp_servers\.other\]\ncommand = "other-mcp"\n# trailing comment\n$/);
  });

  it("is idempotent", () => {
    writeCodexConfigToml(ROOT, SERVE);
    const once = readFileSync(join(ROOT, ".codex", "config.toml"), "utf-8");
    writeCodexConfigToml(ROOT, SERVE);
    assert.equal(readFileSync(join(ROOT, ".codex", "config.toml"), "utf-8"), once);
  });

  it("escapes Windows-style paths as valid TOML basic strings", () => {
    writeCodexConfigToml(ROOT, { command: "C:\\Program Files\\nodejs\\node.exe", args: [`C:\\${BIN}\\cli.mjs`, "serve"] });
    const text = readFileSync(join(ROOT, ".codex", "config.toml"), "utf-8");
    assert.match(text, /command = "C:\\\\Program Files\\\\nodejs\\\\node\.exe"/);
  });
});
