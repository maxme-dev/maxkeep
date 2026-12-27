/**
 * Settings, in two layers over the built-in defaults:
 *
 *   ~/<storage>/config.yaml          yours, for every project
 *   <project>/<storage>/config.yaml  overrides single settings for one project
 *
 * Each file lists only what it changes, so a new default or a new user-level
 * value reaches every project that has not chosen its own.
 */

import { homedir } from "node:os";
import { isAbsolute, join, normalize } from "node:path";
import { readFileSync } from "node:fs";
import yaml from "js-yaml";
import { PRODUCT, STORAGE_DIR } from "../brand.js";
import { atomicWrite, pathExists } from "./engine.js";
import type { ProjectConfig } from "../types.js";
import { DEFAULT_PROJECT_CONFIG } from "../types.js";

const CONFIG_FILE = "config.yaml";

export type ConfigScope = "user" | "project";
export type ConfigSource = ConfigScope | "default";

/** A settings file that cannot be used. The message names the file and the fix. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

interface Setting<K extends keyof ProjectConfig = keyof ProjectConfig> {
  field: K;
  /** What a valid value looks like, for error messages. */
  expects: string;
  /** Returns the value, or undefined when it is not valid. */
  parse: (raw: unknown) => ProjectConfig[K] | undefined;
  /** For safety settings: once the user chose this value, no project can change it. */
  strict?: ProjectConfig[K];
  /** Only the user's own file can set it. In a project's file it is ignored. */
  userOnly?: true;
}

const text = (raw: unknown) => (typeof raw === "string" && raw.trim() ? raw.trim() : undefined);

const bool = (raw: unknown) => {
  if (raw === true || raw === "true" || raw === "on") return true;
  if (raw === false || raw === "false" || raw === "off") return false;
  return undefined;
};

/** A list, or one text with commas. `~` is the home folder. */
const folders = (raw: unknown) => {
  const list = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [undefined])
    .map((d) => (typeof d === "string" && d.trim() ? normalize(d.trim().replace(/^~(?=$|[\\/])/, () => homedir())) : ""));
  const given = Array.isArray(raw) ? list : list.filter(Boolean);
  return given.every((d) => isAbsolute(d)) && (Array.isArray(raw) || typeof raw === "string") ? given : undefined;
};

function setting<K extends keyof ProjectConfig>(s: Setting<K>): Setting {
  return s as unknown as Setting;
}

/** Every setting, by its key in the file. A dot means a nested key. */
const SETTINGS: Record<string, Setting> = {
  "model.analyze": setting({ field: "analyzeModel", expects: "a model name", parse: text }),
  "auditor_model": setting({ field: "auditorModel", expects: "a model name", parse: text }),
  "commit_tag": setting({ field: "commitTag", expects: "true or false", parse: bool, strict: true }),
  "git": setting({ field: "git", expects: "on or off", parse: (raw) => { const on = bool(raw); return on === undefined ? undefined : on ? "on" : "off"; }, strict: "off" }),
  "history.skip": setting({ field: "historySkip", expects: "full folder paths, separated by commas", parse: folders, userOnly: true }),
};

export const CONFIG_KEYS = Object.keys(SETTINGS);

export function configPath(projectPath: string): string {
  return join(projectPath, STORAGE_DIR, CONFIG_FILE);
}

export function userConfigPath(): string {
  return configPath(homedir());
}

/** True once a project has its own settings file, which init always writes. */
export function configExists(projectPath: string): boolean {
  return pathExists(configPath(projectPath));
}

/** The settings in force for a project. Throws ConfigError on an unusable file. */
export function readConfig(projectPath: string): ProjectConfig {
  return resolveConfig(projectPath).config;
}

/** As readConfig, plus which layer each setting came from. */
export function resolveConfig(projectPath: string): { config: ProjectConfig; sources: Record<string, ConfigSource> } {
  const config = { ...DEFAULT_PROJECT_CONFIG };
  const sources: Record<string, ConfigSource> = Object.fromEntries(CONFIG_KEYS.map((k) => [k, "default"]));
  for (const [scope, path] of [["user", userConfigPath()], ["project", configPath(projectPath)]] as const) {
    for (const [key, value] of Object.entries(readLayer(path))) {
      const { field, strict, userOnly } = SETTINGS[key];
      if (scope === "project" && userOnly) continue;
      if (scope === "project" && strict !== undefined && sources[key] === "user" && config[field] === strict) continue;
      Object.assign(config, { [field]: value });
      sources[key] = scope;
    }
  }
  return { config, sources };
}

/** One setting's value as text, for printing. */
export function configValue(config: ProjectConfig, key: string): string {
  const value = config[SETTINGS[key].field];
  return Array.isArray(value) ? value.join(", ") : String(value);
}

/** Change one setting in one file, leaving the file's other settings alone. */
export function setConfig(scope: ConfigScope, projectPath: string, key: string, raw: unknown): void {
  const path = scope === "user" ? userConfigPath() : configPath(projectPath);
  const s = SETTINGS[key];
  if (!s) throw new ConfigError(`Unknown setting "${key}". Known settings: ${CONFIG_KEYS.join(", ")}.`);
  if (scope === "project" && s.userOnly) throw new ConfigError(`${key} is a setting for all your projects. Add --user.`);
  const value = s.parse(raw);
  if (value === undefined) throw new ConfigError(`${key} must be ${s.expects}. Got: ${JSON.stringify(raw)}`);

  if (scope === "project" && s.strict !== undefined && value !== s.strict && readLayer(userConfigPath())[key] === s.strict) {
    throw new ConfigError(`${key} is ${s.strict} in ${userConfigPath()}, and a project cannot loosen it. Change it there with --user.`);
  }
  readLayer(path); // refuse to rewrite a file we cannot read in full
  const doc = loadDoc(path);
  const [head, tail] = key.split(".");
  if (tail) doc[head] = { ...(typeof doc[head] === "object" ? doc[head] : {}), [tail]: value };
  else doc[head] = value;
  writeDoc(path, scope, doc);
}

/** Write a new project's settings file. It lists nothing, so everything is inherited. */
export function createProjectConfig(projectPath: string): void {
  writeDoc(configPath(projectPath), "project", {});
}

function writeDoc(path: string, scope: ConfigScope, doc: Record<string, unknown>): void {
  const header = scope === "user"
    ? [`# ${PRODUCT} settings for all your projects.`, "# A project's own config.yaml can override single settings."]
    : [`# ${PRODUCT} settings for this project.`, `# List only what differs from ~/${STORAGE_DIR}/${CONFIG_FILE}; the rest is inherited.`];
  const body = Object.keys(doc).length > 0 ? yaml.dump(doc) : "";
  atomicWrite(path, [...header, `# Settings: ${CONFIG_KEYS.join(", ")}`, "", body].join("\n"));
}

function loadDoc(path: string): Record<string, unknown> {
  if (!pathExists(path)) return {};
  let doc: unknown;
  try {
    doc = yaml.load(readFileSync(path, "utf-8"));
  } catch (err) {
    throw new ConfigError(`Cannot read ${path}: ${(err as Error).message.split("\n")[0]}. Fix the file or delete it.`);
  }
  if (doc === null || doc === undefined) return {};
  if (typeof doc !== "object" || Array.isArray(doc)) {
    throw new ConfigError(`Cannot read ${path}: expected "setting: value" lines. Fix the file or delete it.`);
  }
  return doc as Record<string, unknown>;
}

/** Parse one file into { key: value } for the settings it lists. */
function readLayer(path: string): Record<string, unknown> {
  const doc = loadDoc(path);
  const out: Record<string, unknown> = {};
  for (const [key, s] of Object.entries(SETTINGS)) {
    const [head, tail] = key.split(".");
    const parent = doc[head];
    const raw = tail ? (parent as Record<string, unknown> | null | undefined)?.[tail] : parent;
    if (raw === undefined || raw === null) continue;
    const value = s.parse(raw);
    if (value === undefined) {
      throw new ConfigError(`${path}: ${key} must be ${s.expects}. Got: ${JSON.stringify(raw)}`);
    }
    out[key] = value;
  }
  return out;
}
