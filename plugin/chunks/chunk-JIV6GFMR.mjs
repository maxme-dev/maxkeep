import {
  DEFAULT_PROJECT_CONFIG
} from "./chunk-JZ26DZMD.mjs";
import {
  yaml
} from "./chunk-LNTKUHOU.mjs";
import {
  atomicWrite,
  pathExists
} from "./chunk-LR3JQIFO.mjs";
import {
  PRODUCT,
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/storage/config.ts
import { homedir } from "node:os";
import { isAbsolute, join, normalize } from "node:path";
import { readFileSync } from "node:fs";
var CONFIG_FILE = "config.yaml";
var ConfigError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
};
var text = (raw) => typeof raw === "string" && raw.trim() ? raw.trim() : void 0;
var bool = (raw) => {
  if (raw === true || raw === "true" || raw === "on") return true;
  if (raw === false || raw === "false" || raw === "off") return false;
  return void 0;
};
var folders = (raw) => {
  const list = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [void 0]).map((d) => typeof d === "string" && d.trim() ? normalize(d.trim().replace(/^~(?=$|[\\/])/, () => homedir())) : "");
  const given = Array.isArray(raw) ? list : list.filter(Boolean);
  return given.every((d) => isAbsolute(d)) && (Array.isArray(raw) || typeof raw === "string") ? given : void 0;
};
function setting(s) {
  return s;
}
var SETTINGS = {
  "model.analyze": setting({ field: "analyzeModel", expects: "a model name", parse: text }),
  "auditor_model": setting({ field: "auditorModel", expects: "a model name", parse: text }),
  "commit_tag": setting({ field: "commitTag", expects: "true or false", parse: bool, strict: true }),
  "git": setting({ field: "git", expects: "on or off", parse: (raw) => {
    const on = bool(raw);
    return on === void 0 ? void 0 : on ? "on" : "off";
  }, strict: "off" }),
  "history.skip": setting({ field: "historySkip", expects: "full folder paths, separated by commas", parse: folders, userOnly: true })
};
var CONFIG_KEYS = Object.keys(SETTINGS);
function configPath(projectPath) {
  return join(projectPath, STORAGE_DIR, CONFIG_FILE);
}
function userConfigPath() {
  return configPath(homedir());
}
function configExists(projectPath) {
  return pathExists(configPath(projectPath));
}
function readConfig(projectPath) {
  return resolveConfig(projectPath).config;
}
function resolveConfig(projectPath) {
  const config = { ...DEFAULT_PROJECT_CONFIG };
  const sources = Object.fromEntries(CONFIG_KEYS.map((k) => [k, "default"]));
  for (const [scope, path] of [["user", userConfigPath()], ["project", configPath(projectPath)]]) {
    for (const [key, value] of Object.entries(readLayer(path))) {
      const { field, strict, userOnly } = SETTINGS[key];
      if (scope === "project" && userOnly) continue;
      if (scope === "project" && strict !== void 0 && sources[key] === "user" && config[field] === strict) continue;
      Object.assign(config, { [field]: value });
      sources[key] = scope;
    }
  }
  return { config, sources };
}
function configValue(config, key) {
  const value = config[SETTINGS[key].field];
  return Array.isArray(value) ? value.join(", ") : String(value);
}
function setConfig(scope, projectPath, key, raw) {
  const path = scope === "user" ? userConfigPath() : configPath(projectPath);
  const s = SETTINGS[key];
  if (!s) throw new ConfigError(`Unknown setting "${key}". Known settings: ${CONFIG_KEYS.join(", ")}.`);
  if (scope === "project" && s.userOnly) throw new ConfigError(`${key} is a setting for all your projects. Add --user.`);
  const value = s.parse(raw);
  if (value === void 0) throw new ConfigError(`${key} must be ${s.expects}. Got: ${JSON.stringify(raw)}`);
  if (scope === "project" && s.strict !== void 0 && value !== s.strict && readLayer(userConfigPath())[key] === s.strict) {
    throw new ConfigError(`${key} is ${s.strict} in ${userConfigPath()}, and a project cannot loosen it. Change it there with --user.`);
  }
  readLayer(path);
  const doc = loadDoc(path);
  const [head, tail] = key.split(".");
  if (tail) doc[head] = { ...typeof doc[head] === "object" ? doc[head] : {}, [tail]: value };
  else doc[head] = value;
  writeDoc(path, scope, doc);
}
function createProjectConfig(projectPath) {
  writeDoc(configPath(projectPath), "project", {});
}
function writeDoc(path, scope, doc) {
  const header = scope === "user" ? [`# ${PRODUCT} settings for all your projects.`, "# A project's own config.yaml can override single settings."] : [`# ${PRODUCT} settings for this project.`, `# List only what differs from ~/${STORAGE_DIR}/${CONFIG_FILE}; the rest is inherited.`];
  const body = Object.keys(doc).length > 0 ? yaml.dump(doc) : "";
  atomicWrite(path, [...header, `# Settings: ${CONFIG_KEYS.join(", ")}`, "", body].join("\n"));
}
function loadDoc(path) {
  if (!pathExists(path)) return {};
  let doc;
  try {
    doc = yaml.load(readFileSync(path, "utf-8"));
  } catch (err) {
    throw new ConfigError(`Cannot read ${path}: ${err.message.split("\n")[0]}. Fix the file or delete it.`);
  }
  if (doc === null || doc === void 0) return {};
  if (typeof doc !== "object" || Array.isArray(doc)) {
    throw new ConfigError(`Cannot read ${path}: expected "setting: value" lines. Fix the file or delete it.`);
  }
  return doc;
}
function readLayer(path) {
  const doc = loadDoc(path);
  const out = {};
  for (const [key, s] of Object.entries(SETTINGS)) {
    const [head, tail] = key.split(".");
    const parent = doc[head];
    const raw = tail ? parent?.[tail] : parent;
    if (raw === void 0 || raw === null) continue;
    const value = s.parse(raw);
    if (value === void 0) {
      throw new ConfigError(`${path}: ${key} must be ${s.expects}. Got: ${JSON.stringify(raw)}`);
    }
    out[key] = value;
  }
  return out;
}

export {
  ConfigError,
  CONFIG_KEYS,
  configPath,
  userConfigPath,
  configExists,
  readConfig,
  resolveConfig,
  configValue,
  setConfig,
  createProjectConfig
};
