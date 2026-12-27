import {
  showRule
} from "./chunk-6NOOLYXY.mjs";
import "./chunk-JYFTEMPL.mjs";
import {
  findApproved,
  retireApproved
} from "./chunk-CLLWYKLH.mjs";
import {
  checkText,
  clean,
  oneLine,
  updateRuleFiles
} from "./chunk-BOPDFTDB.mjs";
import "./chunk-MTXSS2MU.mjs";
import "./chunk-IGWGNZVK.mjs";
import "./chunk-S77ASKRF.mjs";
import "./chunk-LEXWVZLY.mjs";
import "./chunk-LNTKUHOU.mjs";
import {
  howTo
} from "./chunk-LMGET7CT.mjs";
import "./chunk-WRAB3NTU.mjs";
import "./chunk-SPPRDQP3.mjs";
import "./chunk-LR3JQIFO.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/tools/retire.ts
async function retireRule(projectPath, id, io) {
  const found = findApproved(projectPath, id);
  const shown = showRule(projectPath, id);
  if (!found || shown === null) {
    throw new Error(shown === null ? `There is no rule ${id} here. To see them all: ${howTo("rules")}` : `${id} is not in use any more. To see why: ${howTo(`rules ${id}`)}`);
  }
  io.print(shown);
  const why = oneLine(clean(await io.ask(`
Why is ${found.id} no longer right? Leave it empty to keep the rule: `) ?? ""));
  if (!why) {
    io.print("Kept. Nothing changed.");
    return false;
  }
  checkText({ reason: why });
  const now = findApproved(projectPath, found.id);
  if (!now || showRule(projectPath, found.id) !== shown) throw new Error(`Not retired: ${found.id} changed since it was shown. Run this again.`);
  retireApproved(projectPath, now, why);
  updateRuleFiles(projectPath, io.print);
  io.print(`Retired ${found.id}. New sessions no longer load it, and the original is kept in the archive.`);
  return true;
}
export {
  retireRule
};
