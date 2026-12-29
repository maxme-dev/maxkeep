import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BIN } from "../src/brand.js";
import { checkToolWrite, protectedPlaces } from "../src/utils/self-protection.js";
import { makeStorage } from "./storage-helper.js";

/** Codex and Cursor keep in their own settings whether the plugin and its hooks run. */
const TOML = `model = "m"\n\n[plugins."${BIN}@${BIN}"]\nenabled = true\n\n[tui]\ntheme = "x"\n`;
const HOOK = `"node" "/opt/${BIN}.js" hook pre-tool-use --ide cursor`;
const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";

let home = "", dir = "", config = "";
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, CODEX_HOME: process.env.CODEX_HOME };
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "codex-settings-")));
  dir = join(home, "work", "project");
  for (const d of [dir, join(home, ".codex"), join(home, ".cursor")]) mkdirSync(d, { recursive: true });
  config = join(home, ".codex", "config.toml");
  writeFileSync(config, TOML);
  Object.assign(process.env, { HOME: home, USERPROFILE: home });
  delete process.env.CODEX_HOME;
  makeStorage(dir, home);
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(home, { recursive: true, force: true });
});

const check = (tool: string, input: Record<string, unknown>, filePaths?: string[]) => checkToolWrite({ tool, input, cwd: dir, places: protectedPlaces([dir]), filePaths }).allowed;
const patch = (body: string, file = config, what = "Update") => check("Edit", { command: `*** Begin Patch\n*** ${what} File: ${file}\n${body}*** End Patch` }, [file]);

describe("Codex's config.toml", () => {
  it("can't be patched so that the plugin or its hooks stop", () => {
    assert.equal(patch(`@@\n [plugins."${BIN}@${BIN}"]\n-enabled = true\n+enabled = false\n`), false);
    assert.equal(patch(`@@\n theme = "x"\n+[features]\n+hooks = false\n`), false);
    assert.equal(patch(`@@\n theme = "x"\n+[hooks.state."${BIN}@${BIN}:codex-hooks.json:pre_tool_use:0:0"]\n+enabled = false\n`), false);
    assert.equal(patch(`@@\n-not in the file\n+model = "n"\n`), false, "a patch that doesn't fit");
    assert.equal(patch("", config, "Delete"), false);
    assert.equal(check("Write", { file_path: config, content: `x = """\n${TOML}"""\n` }), false, "the entries inside a text");
  });

  it("can be changed otherwise", () => {
    assert.equal(patch(`@@\n-model = "m"\n+model = "n"\n`), true);
    assert.equal(patch(`@@ [tui]\n theme = "x"\n+\n+[mcp_servers.docs]\n+command = "docs"\n`), true);
    assert.equal(patch(`+model = "n"\n`, join(dir, ".codex", "config.toml"), "Add"), true);
    assert.equal(check("Write", { file_path: config, content: `# mine\n${TOML}` }), true);
  });

  it("is also kept from commands, and may be read", () => {
    const sh = (command: string) => check("Bash", { command });
    for (const c of ["echo x >> ~/.codex/config.toml", "sed -i s/true/false/ ~/.codex/config.toml", "mv ~/.codex ~/old", `python3 -c 'open("/x/.codex/config.toml","w")'`,
      "codex features disable hooks", "codex features disable plugins", `codex plugin marketplace remove ${BIN}`, `codex mcp remove ${BIN}`]) assert.equal(sh(c), false, c);
    for (const c of ["cat ~/.codex/config.toml", "codex features list", "codex features disable memories", "codex mcp remove docs", "ls ~/.codex"]) assert.equal(sh(c), true, c);
    process.env.CODEX_HOME = join(home, "elsewhere");
    assert.equal(sh("echo x >> ~/elsewhere/config.toml"), false);
  });
});

describe("Cursor's hooks.json", () => {
  it("keeps the app's hooks, and can be changed otherwise", () => {
    const file = join(home, ".cursor", "hooks.json");
    const preToolUse = [{ command: HOOK }];
    writeFileSync(file, json({ version: 1, hooks: { preToolUse, stop: [{ command: "./mine.sh" }] } }));
    assert.equal(check("Write", { file_path: file, content: json({ version: 1, hooks: {} }) }), false);
    assert.equal(check("Write", { file_path: file, content: json({ version: 1, hooks: { preToolUse } }) }), true);
  });
});
