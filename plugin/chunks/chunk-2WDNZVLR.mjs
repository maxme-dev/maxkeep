import {
  OFF_FILE,
  TRUST_FILE,
  isTrusted,
  projectOf,
  trustKey
} from "./chunk-LEFYAKYC.mjs";
import {
  howTo
} from "./chunk-QQWBCUXM.mjs";
import {
  PRODUCT,
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/storage/turned-on.ts
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
var offFile = (projectPath) => join(projectPath, STORAGE_DIR, OFF_FILE);
var isOff = (projectPath) => existsSync(offFile(projectPath));
var isOn = (projectPath) => existsSync(join(projectPath, STORAGE_DIR)) && trusts(projectPath) && !isOff(projectPath);
var trusts = (projectPath) => isTrusted(projectPath, STORAGE_DIR);
var projectAt = (folder) => projectOf(folder, STORAGE_DIR);
function trust(projectPath) {
  if (trusts(projectPath)) return;
  mkdirSync(join(homedir(), STORAGE_DIR), { recursive: true });
  appendFileSync(join(homedir(), STORAGE_DIR, TRUST_FILE), `${trustKey(projectPath)}
`, { mode: 384 });
}
function whyNotOn(projectPath) {
  if (!trusts(projectPath)) return `${PRODUCT} ignores the ${STORAGE_DIR}/ folder in ${projectPath}, because you haven't said on this computer that you trust it. To look at it and decide: ${howTo("trust")}`;
  return isOff(projectPath) ? `${PRODUCT} is turned off in ${projectPath}. To turn it on again: ${howTo("init")}` : null;
}

export {
  offFile,
  isOff,
  isOn,
  trusts,
  projectAt,
  trust,
  whyNotOn
};
