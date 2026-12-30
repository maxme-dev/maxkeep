import {
  personalIsOn
} from "./chunk-WNF3V5W2.mjs";
import {
  isOn
} from "./chunk-2WDNZVLR.mjs";
import {
  appendLine,
  readSafe
} from "./chunk-LR3JQIFO.mjs";
import {
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/storage/load-log.ts
import { renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
var LOG_LIMIT = 1e6;
var loadLogPath = (projectPath) => join(projectPath, STORAGE_DIR, "log", "loads.jsonl");
function logLoad(projectPath, load) {
  if (isOn(projectPath)) append(loadLogPath(projectPath), load);
}
function logPersonalLoad(load) {
  if (personalIsOn()) append(loadLogPath(homedir()), load);
}
function append(path, load) {
  if ((statSync(path, { throwIfNoEntry: false })?.size ?? 0) >= LOG_LIMIT) renameSync(path, path.replace(/\.jsonl$/, ".1.jsonl"));
  appendLine(path, JSON.stringify(load));
}
function readLoads(projectPath) {
  const path = loadLogPath(projectPath);
  return [path.replace(/\.jsonl$/, ".1.jsonl"), path].flatMap((p) => readSafe(p).split("\n")).flatMap((line) => {
    try {
      const l = JSON.parse(line);
      return typeof l?.id === "string" && !Number.isNaN(Date.parse(l.at)) ? [l] : [];
    } catch {
      return [];
    }
  }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export {
  logLoad,
  logPersonalLoad,
  readLoads
};
