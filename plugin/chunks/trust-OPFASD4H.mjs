import {
  defaultRules,
  loadSafetyRules
} from "./chunk-IG2HWB3L.mjs";
import {
  approvedEntries
} from "./chunk-3XOZBADA.mjs";
import "./chunk-ZJJAU63M.mjs";
import {
  trust,
  trusts
} from "./chunk-MTXSS2MU.mjs";
import "./chunk-UJZ5ELMS.mjs";
import {
  configValue,
  resolveConfig
} from "./chunk-B5HZIK3A.mjs";
import "./chunk-LEXWVZLY.mjs";
import "./chunk-LNTKUHOU.mjs";
import "./chunk-LMGET7CT.mjs";
import "./chunk-WRAB3NTU.mjs";
import {
  BIN,
  PRODUCT,
  STORAGE_DIR
} from "./chunk-SPPRDQP3.mjs";
import "./chunk-LR3JQIFO.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/tools/trust.ts
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
async function askToTrust(projectPath, io) {
  if (resolve(projectPath) === resolve(homedir())) {
    io.print("This is your home folder. Its settings are your own and always count.");
    return false;
  }
  if (trusts(projectPath)) {
    io.print(`You already trust ${projectPath}.`);
    return true;
  }
  io.print(whatItBrings(projectPath));
  const answer = await io.ask(`
Trust this project on this computer? [y/N] `);
  if (!/^y(?:es)?$/i.test(answer?.trim() ?? "")) {
    io.print(`Not trusted. ${PRODUCT} keeps ignoring its ${STORAGE_DIR}/ folder.`);
    return false;
  }
  trust(projectPath);
  io.print(`Trusted: ${projectPath}`);
  return true;
}
function whatItBrings(projectPath) {
  const entries = attempt(() => approvedEntries(projectPath).map((e) => `${e.kind}: ${e.title}`));
  const gate = attempt(() => gateChanges(projectPath));
  const settings = attempt(() => {
    const { config, sources } = resolveConfig(projectPath);
    return Object.keys(sources).filter((k) => sources[k] === "project").map((k) => `${k} = ${configValue(config, k)}`);
  });
  const rulesDir = join(projectPath, ".claude", "rules", BIN);
  const files = existsSync(rulesDir) ? readdirSync(rulesDir).filter((f) => f.endsWith(".md")).length : 0;
  return plain([
    `${projectPath} has a ${STORAGE_DIR}/ folder that you haven't trusted on this computer. It may come from someone else. If you trust it, this counts here:`,
    "",
    "Safety gate, compared with the standard rules:",
    ...list(gate, "no difference"),
    "",
    "Settings:",
    ...list(settings, "none"),
    "",
    "Entries that agents can look up:",
    ...list(entries, "none"),
    "",
    "Later changes to these files count too, such as those from a git pull.",
    ...files ? ["", `This doesn't decide about the ${files === 1 ? "rule file" : `${files} rule files`} in .claude/rules/${BIN}/. Claude Code loads ${files === 1 ? "it" : "them"} by itself, whatever you answer. To stop that, delete that folder.`] : []
  ].join("\n"));
}
function gateChanges(projectPath) {
  const [standard, own] = [defaultRules(), loadSafetyRules(projectPath)];
  const [less, more] = [[], []];
  for (const [section, fields] of Object.entries(standard)) {
    for (const [field, before] of Object.entries(fields)) {
      const after = own[section][field];
      if (Array.isArray(before) && Array.isArray(after)) {
        const gone = before.filter((v) => !after.includes(v));
        const added = after.filter((v) => !before.includes(v));
        if (gone.length) less.push(`${field}, taken out: ${gone.join(", ")}`);
        if (added.length) more.push(`${field}, added: ${added.join(", ")}`);
      } else if (before !== after) less.push(`${field}: ${after} instead of ${before}`);
    }
  }
  return [...less, ...more];
}
function attempt(run) {
  try {
    return run();
  } catch (err) {
    return [`can't be read: ${err.message}`];
  }
}
var list = (lines, none) => (lines.length ? lines : [none]).map((l) => `  ${l.replace(/\s+/g, " ")}`);
var plain = (text) => text.replace(/(?!\n)[\p{Cc}\p{Cf}]/gu, "?");
export {
  askToTrust,
  whatItBrings
};
