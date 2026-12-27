import {
  readConfig
} from "./chunk-B5HZIK3A.mjs";
import {
  howTo
} from "./chunk-LMGET7CT.mjs";
import {
  BIN,
  STORAGE_DIR
} from "./chunk-SPPRDQP3.mjs";
import {
  atomicWrite,
  readSafe,
  removeFile
} from "./chunk-LR3JQIFO.mjs";

// src/storage/git-share.ts
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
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
var rulesFolder = (projectPath) => join(projectPath, ".claude", "rules", BIN);
function applyGitSetting(projectPath) {
  const off = readConfig(projectPath).git === "off";
  put(join(projectPath, STORAGE_DIR, ".gitignore"), off ? NOTHING : ONLY_SHARED);
  const rules = join(rulesFolder(projectPath), ".gitignore");
  if (off && existsSync(rulesFolder(projectPath))) put(rules, NOTHING);
  else if (!off) dropRulesIgnore(projectPath);
}
function dropRulesIgnore(projectPath) {
  const file = join(rulesFolder(projectPath), ".gitignore");
  if (readSafe(file) === NOTHING) removeFile(file);
}
function put(file, text) {
  if (readSafe(file) !== text) atomicWrite(file, text);
}
function gitMismatch(projectPath) {
  const git = (...args) => spawnSync("git", ["-C", projectPath, ...args], { encoding: "utf-8", timeout: 5e3, windowsHide: true });
  const own = [STORAGE_DIR, `.claude/rules/${BIN}`];
  if (readConfig(projectPath).git === "off") {
    const tracked = git("ls-files", "--", ...own);
    if (tracked.status !== 0 || !tracked.stdout.trim()) return null;
    const folders = own.filter((p) => tracked.stdout.split("\n").some((f) => f.startsWith(`${p}/`)));
    return `git is off, but git already tracks files in ${folders.join(" and ")}. To stop that and keep the files: git rm -r --cached ${folders.join(" ")}`;
  }
  const hidden = [`${STORAGE_DIR}/config.yaml`, `.claude/rules/${BIN}/R-001.md`].map((p) => /^(.*?):(\d+):(.*)\t/.exec(git("check-ignore", "-v", "--no-index", "--", p).stdout ?? "")).find((m) => m && !m[3].startsWith("!"));
  if (!hidden) return null;
  const [, file, line, pattern] = hidden;
  return `Your rules are not shared in git, because of "${pattern}" in ${file}, line ${line}. To share them, remove that line. To keep them out: ${howTo("config set git off")}`;
}

export {
  applyGitSetting,
  dropRulesIgnore,
  gitMismatch
};
