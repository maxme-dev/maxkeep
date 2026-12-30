import {
  isOwnHookCommand,
  withoutOwnHooks
} from "./chunk-GWIXZRR5.mjs";
import {
  atomicWrite,
  readSafe
} from "./chunk-LR3JQIFO.mjs";
import {
  hostApp
} from "./chunk-W2VXCJCX.mjs";
import {
  BIN,
  FILES,
  NAMES,
  PRODUCT,
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/setup/user-hooks.ts
import { existsSync as existsSync2, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { dirname as dirname3, join as join3, resolve as resolve3 } from "node:path";
import { fileURLToPath } from "node:url";

// src/utils/node-path.ts
import { realpathSync } from "node:fs";
function stableNodePath(execPath = process.execPath, resolveLink = realpathSync) {
  const cellar = execPath.indexOf("/Cellar/");
  if (cellar === -1) return execPath;
  const link = `${execPath.slice(0, cellar)}/bin/node`;
  try {
    return resolveLink(link) === resolveLink(execPath) ? link : execPath;
  } catch {
    return execPath;
  }
}

// src/utils/how-to-run.ts
import { dirname as dirname2, join as join2, resolve as resolve2 } from "node:path";

// src/setup/one-install.ts
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
var readJson = (path) => {
  try {
    return JSON.parse(readSafe(path)) ?? {};
  } catch {
    return {};
  }
};
var configDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
var pluginId = (doc) => Object.keys(doc.enabledPlugins ?? {}).find((k) => NAMES.some((n) => k.startsWith(`${n}@`)));
function isPluginCopy(app = process.argv[1] ?? "") {
  return !!process.env.CLAUDE_PLUGIN_ROOT || existsSync(join(dirname(resolve(app)), ".claude-plugin", "plugin.json"));
}
function pluginIsOn() {
  const settings = readJson(userSettingsPath());
  const id = pluginId(settings);
  if (!id || settings.enabledPlugins[id] !== true) return false;
  const installs = readJson(join(configDir(), "plugins", "installed_plugins.json")).plugins?.[id];
  return Array.isArray(installs) && installs.some((i) => i?.scope === "user" && typeof i.installPath === "string" && existsSync(join(i.installPath, "hooks", "hooks.json")));
}
function settingsHookRuns(event, name, projectPath) {
  const settings = readJson(userSettingsPath());
  if (!pluginIsOn()) return false;
  const inProject = ["settings.json", "settings.local.json"].some((f) => pluginId(readJson(join(projectPath, ".claude", f))));
  if (inProject) return false;
  const groups = Array.isArray(settings.hooks?.[event]) ? settings.hooks[event] : [];
  return groups.some((g) => Array.isArray(g?.hooks) && g.hooks.some((h) => {
    if (h?.type !== "command" || !isOwnHookCommand(h.command)) return false;
    const m = /^"([^"]+)" "([^"]+)" hook ([\w-]+) --app "([^"]+)"$/.exec(h.command);
    return !!m && m[3] === name && resolve(m[2]) === resolve(launcherPath()) && [m[1], m[2], m[4]].every((f) => existsSync(f));
  }));
}
var EVENT_OF = {
  "pre-tool-use": "PreToolUse",
  "post-tool-use": "PostToolUse",
  "session-end": "SessionEnd",
  "instructions-loaded": "InstructionsLoaded"
};

// src/utils/how-to-run.ts
var IN_CLAUDE = { init: "start", trust: "start", review: "review", off: "off", retire: "retire", personal: "personal", "personal on": "personal", "personal off": "personal", "personal review": "review", automatic: "automatic", "automatic on": "automatic", "automatic off": "automatic" };
function inClaude(args) {
  if (Object.hasOwn(IN_CLAUDE, args)) return `/${BIN}:${IN_CLAUDE[args]}`;
  const id = /^retire (\S+)$/.exec(args)?.[1];
  return id && `/${BIN}:retire ${id}`;
}
function terminalLine(args) {
  if (!isPluginCopy()) return `${BIN} ${args}`;
  const root = process.env.CLAUDE_PLUGIN_ROOT || dirname2(resolve2(process.argv[1] ?? ""));
  return `node "${join2(root, "cli.mjs")}" ${args}`;
}
var inCodex = (args) => inClaude(args)?.replace(/^\/(.*?):/, "$1 ");
function inApp(args) {
  if (!isPluginCopy()) return null;
  const app = hostApp();
  const how = app === "claude-code" ? inClaude(args) : app === "codex" ? inCodex(args) : void 0;
  return how ? { how, app: app === "codex" ? "as a message in Codex" : "in Claude Code" } : null;
}
var howTo = (args) => inApp(args)?.how ?? terminalLine(args);
function howToIn(args, where) {
  return `\`${howTo(args)}\` ${inApp(args)?.app ?? where}`;
}
function needsPerson(args) {
  const typed = inApp(args);
  if (typed) return `This needs a person at a terminal. Or type ${typed.how} ${typed.app}, which asks you in a form.`;
  return `\`${howTo(args)}\` needs a person at a terminal.`;
}

// src/setup/user-hooks.ts
var userSettingsPath = () => join3(process.env.CLAUDE_CONFIG_DIR || join3(homedir2(), ".claude"), "settings.json");
var launcherPath = () => join3(homedir2(), STORAGE_DIR, `${FILES}.mjs`);
var HOOKS = {
  // Without onFailure, a gate that crashes, times out or cannot start lets the call through.
  PreToolUse: { name: "pre-tool-use", timeout: 15, onFailure: "block" },
  PostToolUse: { name: "post-tool-use", matcher: "Edit|Write|NotebookEdit", timeout: 10 },
  SessionEnd: { name: "session-end", timeout: 120 },
  InstructionsLoaded: { name: "instructions-loaded", timeout: 5 }
};
function installUserHooks(app) {
  const path = userSettingsPath();
  const settings = readSettings(path);
  const before = JSON.stringify(settings);
  const hooks = settings.hooks ?? {};
  for (const [event, { name, matcher, ...rest }] of Object.entries(HOOKS)) {
    const command = `"${stableNodePath()}" "${launcherPath()}" hook ${name} --app "${resolve3(app)}"`;
    const group = { ...matcher ? { matcher } : {}, hooks: [{ type: "command", command, ...rest }] };
    const others = hooks[event] ?? [];
    if (others.some((g) => JSON.stringify(g) === JSON.stringify(group)) && withoutOwnHooks(others).length === others.length - 1) continue;
    hooks[event] = [...withoutOwnHooks(others), group];
  }
  settings.hooks = hooks;
  const launcher = readFileSync(launcherSource(), "utf-8");
  if (readSafe(launcherPath()) !== launcher) atomicWrite(launcherPath(), launcher);
  if (JSON.stringify(settings) === before) return false;
  mkdirSync(dirname3(path), { recursive: true });
  writeFileSync(path, JSON.stringify(settings, null, 2) + "\n");
  return true;
}
function launcherSource() {
  const here = dirname3(fileURLToPath(import.meta.url));
  return [here, dirname3(here)].map((d) => join3(d, "launcher.mjs")).find((f) => existsSync2(f)) ?? join3(here, "launcher.mjs");
}
function readSettings(path) {
  const text = existsSync2(path) ? readFileSync(path, "utf-8") : "";
  if (!text.trim()) return {};
  const fix = `Nothing was changed in it. Fix it, then run \`${howTo("init")}\` again. Until then ${PRODUCT} can't block or log anything.`;
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (err) {
    throw new Error(`${path} is not valid JSON (${err.message}). ${fix}`);
  }
  const isMap = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isMap(doc) || doc.hooks !== void 0 && (!isMap(doc.hooks) || Object.values(doc.hooks).some((g) => !Array.isArray(g)))) {
    throw new Error(`${path} has hooks in a form that Claude Code doesn't use. ${fix}`);
  }
  return doc;
}
function otherSettings() {
  const usual = join3(homedir2(), ".claude", "settings.json");
  return resolve3(usual) !== resolve3(userSettingsPath()) && existsSync2(usual) ? usual : null;
}

export {
  stableNodePath,
  userSettingsPath,
  launcherPath,
  installUserHooks,
  otherSettings,
  isPluginCopy,
  pluginIsOn,
  settingsHookRuns,
  EVENT_OF,
  terminalLine,
  inApp,
  howTo,
  howToIn,
  needsPerson
};
