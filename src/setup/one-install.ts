/**
 * The npm package and the plugin can both be installed. Then each brings the
 * hooks, and only one of them may act. If in doubt both do: a check that runs
 * twice does no harm, and one that doesn't run at all does.
 */

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { NAMES } from "../brand.js";
import { readSafe } from "../storage/engine.js";
import { isOwnHookCommand } from "../utils/own-hooks.js";
import { launcherPath, userSettingsPath } from "./user-hooks.js";

type Json = Record<string, any>;
const readJson = (path: string): Json => {
  try { return JSON.parse(readSafe(path)) ?? {}; } catch { return {}; }
};
const configDir = (): string => process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
const pluginId = (doc: Json): string | undefined => Object.keys(doc.enabledPlugins ?? {}).find((k) => NAMES.some((n) => k.startsWith(`${n}@`)));

/** Whether this copy of the app is the plugin. */
export function isPluginCopy(app = process.argv[1] ?? ""): boolean {
  return !!process.env.CLAUDE_PLUGIN_ROOT || existsSync(join(dirname(resolve(app)), ".claude-plugin", "plugin.json"));
}

/** Whether the plugin is on for this user, and its files are there. */
export function pluginIsOn(): boolean {
  const settings = readJson(userSettingsPath());
  const id = pluginId(settings);
  if (!id || settings.enabledPlugins[id] !== true) return false;
  const installs = readJson(join(configDir(), "plugins", "installed_plugins.json")).plugins?.[id];
  return Array.isArray(installs) && installs.some((i) => i?.scope === "user" && typeof i.installPath === "string" && existsSync(join(i.installPath, "hooks", "hooks.json")));
}

/**
 * For a hook of the plugin: whether the hook in the user's settings does this
 * work already. The same file has to turn the plugin on, and no other: then
 * Claude Code has read it in this session, and that hook runs too.
 */
export function settingsHookRuns(event: string, name: string, projectPath: string): boolean {
  const settings = readJson(userSettingsPath());
  if (!pluginIsOn()) return false;
  const inProject = ["settings.json", "settings.local.json"].some((f) => pluginId(readJson(join(projectPath, ".claude", f))));
  if (inProject) return false;
  const groups: Json[] = Array.isArray(settings.hooks?.[event]) ? settings.hooks[event] : [];
  return groups.some((g) => Array.isArray(g?.hooks) && g.hooks.some((h: Json) => {
    if (h?.type !== "command" || !isOwnHookCommand(h.command)) return false;
    const m = /^"([^"]+)" "([^"]+)" hook ([\w-]+) --app "([^"]+)"$/.exec(h.command);
    return !!m && m[3] === name && resolve(m[2]) === resolve(launcherPath()) && [m[1], m[2], m[4]].every((f) => existsSync(f));
  }));
}

/** The event that each hook command belongs to. */
export const EVENT_OF: Record<string, string> = {
  "pre-tool-use": "PreToolUse", "post-tool-use": "PostToolUse", "session-end": "SessionEnd", "instructions-loaded": "InstructionsLoaded",
};
