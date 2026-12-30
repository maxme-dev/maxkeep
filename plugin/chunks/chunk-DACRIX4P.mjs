import {
  readConfig
} from "./chunk-JIV6GFMR.mjs";
import {
  howTo
} from "./chunk-QQWBCUXM.mjs";
import {
  atomicWrite,
  readSafe,
  removeFile
} from "./chunk-LR3JQIFO.mjs";
import {
  BIN,
  FILES,
  OLD_BIN,
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/storage/git-share.ts
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
var SHARED = [".gitignore", "config.yaml", "rules/", "decisions/", "gotchas/", "safety/", "archive/"];
var HEADER = `# Written by \`${BIN}\`. To change it: \`${BIN} config set git on\` or \`off\`.`;
var NOTHING = `${HEADER}
*
`;
var ONLY_SHARED = `${HEADER}
/*
${SHARED.map((p) => `!/${p}`).join("\n")}
.tmp-*
`;
var NOT_AUTOMATIC = `${HEADER}
/A-*.md
/.gitignore
`;
var read = (file) => readSafe(file).replaceAll(`\`${OLD_BIN}`, `\`${BIN}`);
var rulesFolder = (projectPath) => join(projectPath, ".claude", "rules", FILES);
function applyGitSetting(projectPath) {
  const off = readConfig(projectPath).git === "off";
  put(join(projectPath, STORAGE_DIR, ".gitignore"), off ? NOTHING : ONLY_SHARED);
  const rules = join(rulesFolder(projectPath), ".gitignore");
  if (off && existsSync(rulesFolder(projectPath))) put(rules, NOTHING);
  else if (!off && hasAutomatic(rulesFolder(projectPath))) put(rules, NOT_AUTOMATIC);
  else if (!off) dropRulesIgnore(projectPath);
}
function dropRulesIgnore(projectPath) {
  const file = join(rulesFolder(projectPath), ".gitignore");
  if ([NOTHING, NOT_AUTOMATIC].includes(read(file))) removeFile(file);
}
var hasAutomatic = (dir) => {
  try {
    return readdirSync(dir).some((f) => /^A-\d+\.md$/.test(f));
  } catch {
    return false;
  }
};
function put(file, text) {
  if (read(file) !== text) atomicWrite(file, text);
}
function gitMismatch(projectPath) {
  const git = (...args) => spawnSync("git", ["-C", projectPath, ...args], { encoding: "utf-8", timeout: 5e3, windowsHide: true });
  const own = [STORAGE_DIR, `.claude/rules/${FILES}`];
  if (readConfig(projectPath).git === "off") {
    const tracked = git("ls-files", "--", ...own);
    if (tracked.status !== 0 || !tracked.stdout.trim()) return null;
    const folders = own.filter((p) => tracked.stdout.split("\n").some((f) => f.startsWith(`${p}/`)));
    return `git is off, but git already tracks files in ${folders.join(" and ")}. To stop that and keep the files: git rm -r --cached ${folders.join(" ")}`;
  }
  const hidden = [`${STORAGE_DIR}/config.yaml`, `.claude/rules/${FILES}/R-001.md`].map((p) => /^(.*?):(\d+):(.*)\t/.exec(git("check-ignore", "-v", "--no-index", "--", p).stdout ?? "")).find((m) => m && !m[3].startsWith("!"));
  if (!hidden) return null;
  const [, file, line, pattern] = hidden;
  return `Your rules are not shared in git, because of "${pattern}" in ${file}, line ${line}. To share them, remove that line. To keep them out: ${howTo("config set git off")}`;
}

export {
  applyGitSetting,
  dropRulesIgnore,
  gitMismatch
};
