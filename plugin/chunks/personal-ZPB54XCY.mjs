import {
  reviewInbox,
  waitingProposals
} from "./chunk-VMD5S6HF.mjs";
import {
  addToInbox,
  proposalKey,
  readInbox,
  readLines
} from "./chunk-UZKQGYBY.mjs";
import "./chunk-IG2HWB3L.mjs";
import {
  personalEntries
} from "./chunk-CLLWYKLH.mjs";
import {
  PERSONAL_LIMIT,
  alwaysLoaded,
  clean,
  personalIsOn,
  personalRulesDir,
  readStore,
  ruleFile,
  setPersonal,
  sizeOf,
  storeRoot,
  syncPersonalFiles,
  updateRuleFiles,
  wantedPersonalFiles,
  withLock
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
import {
  STORAGE_DIR
} from "./chunk-SPPRDQP3.mjs";
import "./chunk-LR3JQIFO.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/tools/personal.ts
import { existsSync as existsSync2 } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { join as join2 } from "node:path";

// src/audit/personal.ts
import { createHash } from "node:crypto";
import { existsSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
var oldListPath = () => join(homedir(), STORAGE_DIR, "inbox", "accepted-personal.jsonl");
function moveOldList() {
  if (!existsSync(oldListPath())) return 0;
  return withLock(storeRoot("personal", ""), () => {
    const list = [...new Map(readLines(oldListPath()).map((e) => [proposalKey(e), e])).values()];
    const known = new Set(readInbox(homedir()).map((p) => p.id));
    const moved = list.map(proposalOf).filter((p) => !known.has(p.id));
    addToInbox(homedir(), moved);
    renameSync(oldListPath(), oldListPath().replace(/\.jsonl$/, `-until-${Date.now()}.jsonl`));
    return moved.length;
  });
}
function proposalOf(e) {
  const [before] = e.reason.split(/(?:^|\n\n)Evidence \(/);
  const why = before.replace(/(?:^|\n\n)Applies to: .*$/s, "").trim();
  const said = [...e.reason.matchAll(/^- You said: "(.*)"$/gm)].map((m) => m[1]);
  return {
    id: `list-${createHash("sha256").update(JSON.stringify(e)).digest("hex").slice(0, 16)}`,
    session: "",
    proposedAt: e.acceptedAt,
    kind: e.kind,
    title: e.title,
    text: e.text + (why ? `
Why: ${why}` : ""),
    ...said.length ? { basis: "user", evidence: said.map((quote) => ({ line: 0, quote, from: "user" })) } : { basis: "unchecked", evidence: [{ line: 0, quote: `Accepted on ${e.acceptedAt.slice(0, 10)}, without a quote of yours`, from: "agent" }] }
  };
}

// src/tools/personal.ts
function personalStatus() {
  const on = personalIsOn();
  const list = personalEntries();
  const { problems } = readStore(storeRoot("personal", ""));
  const waiting = waitingProposals(homedir2()).length;
  const used = alwaysLoaded("", void 0, "personal").reduce((n, e) => n + sizeOf(e), 0);
  const { wanted, leftOut } = wantedPersonalFiles();
  const missing = [...wanted.keys()].filter((id) => !existsSync2(join2(personalRulesDir(), `${id}.md`)));
  const when = (e) => e.entry.load === "always" ? "every session" : ruleFile(e.entry) ? e.entry.paths.join(", ") : "when looked up";
  return clean([
    `Your own rules are ${on ? `on. Claude Code loads them in every project, from ${personalRulesDir()}` : "off. No project gets them"}.`,
    ...list.length ? ["", ...list.map((e) => `  ${e.id}  ${e.title} (${when(e)})`), "", `Every session: ${used} of ${PERSONAL_LIMIT} characters`] : ["", "There are none yet."],
    ...leftOut.length ? [`Not loaded, because they don't fit: ${leftOut.join(", ")}`] : [],
    ...missing.length ? [`Their rule files are missing: ${missing.join(", ")}. To write them again: ${howTo("personal on")}`] : [],
    ...problems.map((p) => `Not in use until you fix the file: ${p.file}: ${p.problem}`),
    ...waiting ? [`${waiting} waiting for you: ${howTo("personal review")}`] : [],
    `To turn them ${on ? "off" : "on"}: ${howTo(`personal ${on ? "off" : "on"}`)}. They are kept in ~/${STORAGE_DIR}/.`
  ].join("\n"));
}
function turnPersonal(on, print) {
  setPersonal(on);
  moveOldList();
  syncPersonalFiles();
  print(personalStatus());
  print(`
Sessions that are open now keep what they have. New ones follow this.`);
}
async function reviewPersonal(io) {
  moveOldList();
  updateRuleFiles(homedir2(), io.print);
  if (waitingProposals(homedir2()).length === 0) {
    io.print("Nothing to review.");
    return;
  }
  const r = await reviewInbox(homedir2(), io);
  io.print(`
${r.accepted} accepted, ${r.rejected} rejected, ${r.left} still waiting.`);
}
export {
  personalStatus,
  reviewPersonal,
  turnPersonal
};
