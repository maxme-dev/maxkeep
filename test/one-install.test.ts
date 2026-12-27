import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { BIN } from "../src/brand.js";

const CLI = join(import.meta.dirname, "..", "src", "cli.ts");
const TSX = import.meta.resolve("tsx");
let root = "", home = "", dir = "", app = "", plugin = "";
const put = (path: string, value: unknown) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value)); };
const settingsPath = () => join(home, ".claude", "settings.json");
const settings = () => (existsSync(settingsPath()) ? JSON.parse(readFileSync(settingsPath(), "utf-8")) : {});

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "two installs-")));
  [home, dir, app] = [join(root, "home"), join(root, "project"), join(root, `${BIN}.mjs`)];
  plugin = join(home, ".claude", "plugins", "cache", BIN, BIN, "1.0.0");
  mkdirSync(home);
  mkdirSync(dir);
  for (const f of [app, join(plugin, "cli.mjs")]) put(f, `import ${JSON.stringify(pathToFileURL(CLI).href)};\n`);
  put(join(plugin, ".claude-plugin", "plugin.json"), { name: BIN });
  put(join(plugin, "hooks", "hooks.json"), {});
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

/** What `claude plugin install` writes. */
function installPlugin() {
  put(settingsPath(), { ...settings(), enabledPlugins: { [`${BIN}@${BIN}`]: true } });
  put(join(home, ".claude", "plugins", "installed_plugins.json"), { version: 2, plugins: { [`${BIN}@${BIN}`]: [{ scope: "user", installPath: plugin, version: "1.0.0" }] } });
}
const env = (over = {}) => ({ ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, ".claude"), CLAUDE_PLUGIN_ROOT: "", CLAUDE_PROJECT_DIR: dir, ...over });
const init = (file = app) => spawnSync(process.execPath, ["--import", TSX, file, "init"], { encoding: "utf-8", cwd: dir, input: "", env: env() });
const input = () => JSON.stringify({ session_id: "s1", transcript_path: join(root, "t.jsonl"), cwd: dir, tool_name: "Bash", tool_input: { command: "npm publish" } });

/** Which of the two gates answers a dangerous command. */
function answers(): string[] {
  const own = settings().hooks?.PreToolUse?.[0]?.hooks[0].command as string | undefined;
  const fromSettings = own ? spawnSync(own, { shell: true, encoding: "utf-8", cwd: dir, input: input(), env: env({ NODE_OPTIONS: `--import ${TSX}` }) }).stdout : "";
  const fromPlugin = spawnSync(process.execPath, ["--import", TSX, join(plugin, "cli.mjs"), "hook", "pre-tool-use"], { encoding: "utf-8", cwd: dir, input: input(), env: env({ CLAUDE_PLUGIN_ROOT: plugin }) }).stdout;
  return [/"deny"/.test(fromSettings) && "settings", /"deny"/.test(fromPlugin) && "plugin"].filter((x): x is string => !!x);
}

describe("the npm package and the plugin together", () => {
  it("run the gate once when the plugin came second", () => {
    assert.equal(init().status, 0);
    assert.deepEqual(answers(), ["settings", "plugin"], "the plugin is not turned on yet, so it can't rely on the other");
    installPlugin();
    assert.deepEqual(answers(), ["settings"]);
  });

  it("run the gate once when the plugin was there first", () => {
    installPlugin();
    for (const file of [app, join(plugin, "cli.mjs")]) {
      const r = init(file);
      assert.match(r.stdout, /from the plugin/, r.stderr);
      assert.equal(settings().hooks, undefined);
      assert.equal(existsSync(join(dir, ".mcp.json")), false);
    }
    assert.deepEqual(answers(), ["plugin"]);
  });

  it("leave the plugin's gate on if the other one can't be relied on", () => {
    init();
    installPlugin();
    const good = settings();
    const withHook = (change: (h: any) => void) => { const s = structuredClone(good); change(s.hooks.PreToolUse[0].hooks[0]); return s; };
    const cases: Record<string, () => void> = {
      "the package was removed": () => put(settingsPath(), withHook((h) => { h.command = h.command.replace(app, join(root, "gone", `${BIN}.mjs`)); })),
      "it is some other hook": () => put(settingsPath(), withHook((h) => { h.command = `echo "${BIN}" hook pre-tool-use`; })),
      "it was taken out": () => put(settingsPath(), { ...good, hooks: { ...good.hooks, PreToolUse: [] } }),
      // Then the plugin may be on in a session that never read the user's settings.
      "the project turns the plugin on": () => put(join(dir, ".claude", "settings.json"), { enabledPlugins: { [`${BIN}@${BIN}`]: true } }),
    };
    for (const [name, change] of Object.entries(cases)) {
      put(settingsPath(), good);
      change();
      assert.ok(answers().includes("plugin"), name);
    }
  });

  it("add the hooks if the plugin is turned off or its files are gone", () => {
    installPlugin();
    put(settingsPath(), { enabledPlugins: { [`${BIN}@${BIN}`]: false } });
    init();
    assert.deepEqual(Object.keys(settings().hooks ?? {}).length, 4);
    put(settingsPath(), { enabledPlugins: { [`${BIN}@${BIN}`]: true } });
    rmSync(plugin, { recursive: true });
    init();
    assert.deepEqual(Object.keys(settings().hooks ?? {}).length, 4);
  });
});
