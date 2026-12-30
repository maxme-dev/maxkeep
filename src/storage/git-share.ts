/**
 * What of the app's files git sees. With `git: on`, the approved entries, the
 * gate's rules and the settings are shared, and working files stay local. With
 * `git: off`, everything stays local, the generated rule files included.
 *
 * It is done with ignore files inside the app's own folders, so the project's
 * .gitignore is never touched.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { BIN, FILES, OLD_BIN, STORAGE_DIR } from "../brand.js";
import { readConfig } from "./config.js";
import { atomicWrite, readSafe, removeFile } from "./engine.js";
import { howTo } from "../utils/how-to-run.js";

/** Everything else is local, so a new kind of working file is never shared by accident. */
const SHARED = [".gitignore", "config.yaml", "rules/", "decisions/", "gotchas/", "safety/", "archive/"];

const HEADER = `# Written by \`${BIN}\`. To change it: \`${BIN} config set git on\` or \`off\`.`;
const NOTHING = `${HEADER}\n*\n`;
const ONLY_SHARED = `${HEADER}\n/*\n${SHARED.map((p) => `!/${p}`).join("\n")}\n.tmp-*\n`;

/** For the folder with the rule files: the automatic ones stay local until a person approves them, and so does this file. */
const NOT_AUTOMATIC = `${HEADER}\n/A-*.md\n/.gitignore\n`;

/** A file from before the name changed counts as the same, so that it stays as it is in the user's repo. */
const read = (file: string): string => readSafe(file).replaceAll(`\`${OLD_BIN}`, `\`${BIN}`);

const rulesFolder = (projectPath: string) => join(projectPath, ".claude", "rules", FILES);

/** Writes the ignore files for the project's `git` setting. Throws if the settings can't be read. */
export function applyGitSetting(projectPath: string): void {
  const off = readConfig(projectPath).git === "off";
  put(join(projectPath, STORAGE_DIR, ".gitignore"), off ? NOTHING : ONLY_SHARED);
  const rules = join(rulesFolder(projectPath), ".gitignore");
  if (off && existsSync(rulesFolder(projectPath))) put(rules, NOTHING);
  else if (!off && hasAutomatic(rulesFolder(projectPath))) put(rules, NOT_AUTOMATIC);
  else if (!off) dropRulesIgnore(projectPath);
}

/** Takes the ignore file out of the folder with the rule files, if it is ours. */
export function dropRulesIgnore(projectPath: string): void {
  const file = join(rulesFolder(projectPath), ".gitignore");
  if ([NOTHING, NOT_AUTOMATIC].includes(read(file))) removeFile(file);
}

const hasAutomatic = (dir: string): boolean => {
  try { return readdirSync(dir).some((f) => /^A-\d+\.md$/.test(f)); } catch { return false; }
};

function put(file: string, text: string): void {
  if (read(file) !== text) atomicWrite(file, text);
}

/** Where git and the setting disagree, in words for the user. Null if they agree, or without git. */
export function gitMismatch(projectPath: string): string | null {
  const git = (...args: string[]) => spawnSync("git", ["-C", projectPath, ...args], { encoding: "utf-8", timeout: 5_000, windowsHide: true });
  const own = [STORAGE_DIR, `.claude/rules/${FILES}`];
  if (readConfig(projectPath).git === "off") {
    const tracked = git("ls-files", "--", ...own);
    if (tracked.status !== 0 || !tracked.stdout.trim()) return null;
    const folders = own.filter((p) => tracked.stdout.split("\n").some((f) => f.startsWith(`${p}/`)));
    return `git is off, but git already tracks files in ${folders.join(" and ")}. To stop that and keep the files: git rm -r --cached ${folders.join(" ")}`;
  }
  const hidden = [`${STORAGE_DIR}/config.yaml`, `.claude/rules/${FILES}/R-001.md`]
    .map((p) => /^(.*?):(\d+):(.*)\t/.exec(git("check-ignore", "-v", "--no-index", "--", p).stdout ?? ""))
    .find((m) => m && !m[3].startsWith("!")); // it also reports the line that lets a file in
  if (!hidden) return null;
  const [, file, line, pattern] = hidden;
  return `Your rules are not shared in git, because of "${pattern}" in ${file}, line ${line}. To share them, remove that line. To keep them out: ${howTo("config set git off")}`;
}
