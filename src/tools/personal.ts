/** `personal`: the user's own preferences and lessons, and the switch that lets them load in every project. */

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { STORAGE_DIR } from "../brand.js";
import { moveOldList } from "../audit/personal.js";
import { reviewInbox, waitingProposals, type ReviewIo } from "../audit/review.js";
import { personalEntries } from "../entries/approved.js";
import { alwaysLoaded, PERSONAL_LIMIT, personalRulesDir, ruleFile, sizeOf, syncPersonalFiles, updateRuleFiles, wantedPersonalFiles } from "../entries/rule-files.js";
import { readStore, storeRoot } from "../entries/store.js";
import { personalIsOn, setPersonal } from "../storage/personal-switch.js";
import { howTo } from "../utils/how-to-run.js";
import { clean } from "./save-input.js";

export function personalStatus(): string {
  const on = personalIsOn();
  const list = personalEntries();
  const { problems } = readStore(storeRoot("personal", ""));
  const waiting = waitingProposals(homedir()).length;
  const used = alwaysLoaded("", undefined, "personal").reduce((n, e) => n + sizeOf(e), 0);
  const { wanted, leftOut } = wantedPersonalFiles();
  const missing = [...wanted.keys()].filter((id) => !existsSync(join(personalRulesDir(), `${id}.md`)));
  const when = (e: (typeof list)[number]) => (e.entry!.load === "always" ? "every session" : ruleFile(e.entry!) ? e.entry!.paths.join(", ") : "when looked up");
  return clean([
    `Your own rules are ${on ? `on. Claude Code loads them in every project, from ${personalRulesDir()}` : "off. No project gets them"}.`,
    ...(list.length ? ["", ...list.map((e) => `  ${e.id}  ${e.title} (${when(e)})`), "", `Every session: ${used} of ${PERSONAL_LIMIT} characters`] : ["", "There are none yet."]),
    ...(leftOut.length ? [`Not loaded, because they don't fit: ${leftOut.join(", ")}`] : []),
    ...(missing.length ? [`Their rule files are missing: ${missing.join(", ")}. To write them again: ${howTo("personal on")}`] : []),
    ...problems.map((p) => `Not in use until you fix the file: ${p.file}: ${p.problem}`),
    ...(waiting ? [`${waiting} waiting for you: ${howTo("personal review")}`] : []),
    `To turn them ${on ? "off" : "on"}: ${howTo(`personal ${on ? "off" : "on"}`)}. They are kept in ~/${STORAGE_DIR}/.`,
  ].join("\n"));
}

export function turnPersonal(on: boolean, print: (text: string) => void): void {
  setPersonal(on);
  moveOldList();
  syncPersonalFiles();
  print(personalStatus());
  print(`\nSessions that are open now keep what they have. New ones follow this.`);
}

/** Goes through the proposals that came from no project. */
export async function reviewPersonal(io: ReviewIo): Promise<void> {
  moveOldList();
  updateRuleFiles(homedir(), io.print);
  if (waitingProposals(homedir()).length === 0) { io.print("Nothing to review."); return; }
  const r = await reviewInbox(homedir(), io);
  io.print(`\n${r.accepted} accepted, ${r.rejected} rejected, ${r.left} still waiting.`);
}
