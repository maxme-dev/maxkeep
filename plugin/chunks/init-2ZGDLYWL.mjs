import {
  offFile,
  trust,
  trusts
} from "./chunk-MTXSS2MU.mjs";
import {
  configExists,
  createProjectConfig
} from "./chunk-S77ASKRF.mjs";
import "./chunk-LEXWVZLY.mjs";
import "./chunk-LNTKUHOU.mjs";
import "./chunk-LMGET7CT.mjs";
import "./chunk-WRAB3NTU.mjs";
import {
  BIN,
  PRODUCT,
  STORAGE_DIR
} from "./chunk-SPPRDQP3.mjs";
import {
  removeFile
} from "./chunk-LR3JQIFO.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/tools/init.ts
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

// src/setup/instructions-section.ts
var SECTION_START = `<!-- ${BIN}:start -->`;
var SECTION_END = `<!-- ${BIN}:end -->`;
function findBlock(content) {
  const start = content.indexOf(SECTION_START);
  const end = start === -1 ? -1 : content.indexOf(SECTION_END, start);
  return end === -1 ? null : { start, end: end + SECTION_END.length };
}
function removeBlock(content, block) {
  const before = content.slice(0, block.start);
  const after = content.slice(block.end);
  if (after.trim()) return before + (before === "" || before.endsWith("\n") ? after.replace(/^(?:[ \t]*\r?\n)+/, "") : after);
  return before.trim() ? before.trimEnd() + (content.includes("\r\n") ? "\r\n" : "\n") : "";
}

// src/tools/init.ts
function initProject(projectPath) {
  if (resolve(projectPath) === resolve(homedir())) {
    throw new Error(`This is your home folder. ${PRODUCT} is turned on per project: run this in a project's folder.`);
  }
  if (existsSync(join(projectPath, STORAGE_DIR))) {
    if (!trusts(projectPath)) return "untrusted";
  } else trust(projectPath);
  const wasOff = removeFile(offFile(projectPath));
  if (configExists(projectPath)) return wasOff ? "again" : "already";
  createProjectConfig(projectPath);
  return "new";
}
async function offerCleanUp(projectPath, io) {
  for (const name of ["CLAUDE.md", "AGENTS.md"]) {
    const path = join(projectPath, name);
    const content = existsSync(path) ? readFileSync(path, "utf-8") : "";
    const block = findBlock(content);
    if (!block) continue;
    io.print(`
${name} has a block from an older version of ${PRODUCT}, which is out of date:
`);
    io.print(content.slice(block.start, block.end).replace(/^/gm, "  | "));
    const answer = await io.ask(`
Remove it? Your other text in ${name} stays. [y/N] `);
    if (!/^y(?:es)?$/i.test(answer?.trim() ?? "")) {
      io.print(`  ${name}: not changed`);
      continue;
    }
    writeFileSync(path, removeBlock(content, block));
    io.print(`  ${name}: block removed`);
  }
}
export {
  initProject,
  offerCleanUp
};
