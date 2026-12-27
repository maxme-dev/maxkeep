/** One line for each time Claude Code loaded one of the app's rule files. Local only: git leaves it out. */

import { renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { STORAGE_DIR } from "../brand.js";
import { appendLine, readSafe } from "./engine.js";
import { personalIsOn } from "./personal-switch.js";
import { isOn } from "./turned-on.js";

export interface RuleLoad {
  at: string;
  /** The entry's id. */
  id: string;
  /** As Claude Code gives it: session_start, path_glob_match, compact, ... */
  why: string;
  /** The file that was opened, relative to the project, when that is what loaded the rule. */
  file?: string;
  session?: string;
}

/** A line is about 150 bytes. At this size the log becomes loads.1.jsonl, in the place of the last one. */
export const LOG_LIMIT = 1_000_000;

export const loadLogPath = (projectPath: string): string => join(projectPath, STORAGE_DIR, "log", "loads.jsonl");

/** Does nothing where the app isn't turned on. */
export function logLoad(projectPath: string, load: RuleLoad): void {
  if (isOn(projectPath)) append(loadLogPath(projectPath), load);
}

/** The same for the user's own rules, in the user's own log. */
export function logPersonalLoad(load: RuleLoad): void {
  if (personalIsOn()) append(loadLogPath(homedir()), load);
}

function append(path: string, load: RuleLoad): void {
  if ((statSync(path, { throwIfNoEntry: false })?.size ?? 0) >= LOG_LIMIT) renameSync(path, path.replace(/\.jsonl$/, ".1.jsonl"));
  appendLine(path, JSON.stringify(load));
}

/** What the log holds, oldest first. A damaged line is skipped. */
export function readLoads(projectPath: string): RuleLoad[] {
  const path = loadLogPath(projectPath);
  return [path.replace(/\.jsonl$/, ".1.jsonl"), path].flatMap((p) => readSafe(p).split("\n")).flatMap((line) => {
    try {
      const l = JSON.parse(line) as RuleLoad;
      return typeof l?.id === "string" && !Number.isNaN(Date.parse(l.at)) ? [l] : [];
    } catch { return []; }
  }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
