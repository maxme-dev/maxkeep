/** `retire <id>`: a person takes one approved entry out of use. It stays readable in the archive. */

import { BIN } from "../brand.js";
import { findApproved, retireApproved } from "../entries/approved.js";
import { updateRuleFiles } from "../entries/rule-files.js";
import { showRule } from "./rules.js";
import { checkText, clean, oneLine } from "./save-input.js";
import { howTo } from "../utils/how-to-run.js";

export interface RetireIo {
  /** Null when the person closed the question. */
  ask: (question: string) => Promise<string | null>;
  print: (text: string) => void;
}

/** True if it was retired. Throws, with nothing changed, if there is no such entry in use. */
export async function retireRule(projectPath: string, id: string, io: RetireIo): Promise<boolean> {
  const found = findApproved(projectPath, id);
  const shown = showRule(projectPath, id);
  if (!found || shown === null) {
    throw new Error(shown === null ? `There is no rule ${id} here. To see them all: ${howTo("rules")}` : `${id} is not in use any more. To see why: ${howTo(`rules ${id}`)}`);
  }
  io.print(shown);
  const why = oneLine(clean(await io.ask(`\nWhy is ${found.id} no longer right? Leave it empty to keep the rule: `) ?? ""));
  if (!why) { io.print("Kept. Nothing changed."); return false; }
  checkText({ reason: why });
  // Looked up again: it may have changed while the question was open.
  const now = findApproved(projectPath, found.id);
  if (!now || showRule(projectPath, found.id) !== shown) throw new Error(`Not retired: ${found.id} changed since it was shown. Run this again.`);
  retireApproved(projectPath, now, why);
  updateRuleFiles(projectPath, io.print);
  io.print(`Retired ${found.id}. New sessions no longer load it, and the original is kept in the archive.`);
  return true;
}
