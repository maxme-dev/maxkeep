/**
 * What a person starts by typing one of the plugin's commands: the review, and turning
 * things on or off. A hook on the typed command calls this, so no model is involved, and
 * nothing changes without a form that was submitted.
 */

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { PRODUCT, STORAGE_DIR } from "../brand.js";
import { automaticStatus, toLookAt } from "../audit/automatic.js";
import { olderEntries } from "../audit/convert.js";
import { moveOldList } from "../audit/personal.js";
import { waitingProposals } from "../audit/review.js";
import { approvedEntries, personalEntries } from "../entries/approved.js";
import { updateRuleFiles } from "../entries/rule-files.js";
import { automaticIsOn, setAutomatic } from "../storage/automatic-switch.js";
import { gitMismatch } from "../storage/git-share.js";
import { personalIsOn } from "../storage/personal-switch.js";
import { remindersAreOn, remindersStatus, setReminders } from "../storage/reminders-switch.js";
import { trusts, whyNotOn } from "../storage/turned-on.js";
import { initProject, offerCleanUp } from "../tools/init.js";
import { turnOff } from "../tools/off.js";
import { personalStatus, turnPersonal } from "../tools/personal.js";
import { retireRule } from "../tools/retire.js";
import { clean, oneLine } from "../tools/save-input.js";
import { askToTrust } from "../tools/trust.js";
import { howTo, terminalLine } from "../utils/how-to-run.js";
import { hostApp } from "../utils/ide-detect.js";
import { asForms, choice, CutOffError, KEEP_ON, NOT_NOW, required, type AskForm } from "./form.js";
import { lookAtAutomatic, reviewInForms, type FormReport } from "./review-form.js";

export const ACTIONS = ["review", "start", "off", "personal", "retire", "automatic", "reminders"] as const;
export type Action = (typeof ACTIONS)[number];

const TERMINAL: Record<Action, string> = { review: "review", start: "init", off: "off", personal: "personal", retire: "retire", automatic: "automatic on", reminders: "reminders off" };

/** Runs one of the commands and returns what to tell the person. */
export async function runForPerson(action: Action, args: string, projectPath: string, ask: AskForm): Promise<string> {
  let asked = false, answered = false;
  const missing: string[] = [];
  const counted: AskForm = async (message, fields) => {
    asked = true;
    const a = await ask(message, fields);
    if (a) answered = true;
    if (a) for (const k of required(fields)) if (!a[k]) missing.push(fields[k].title);
    return a;
  };
  let out: string;
  try { out = await run(action, args.trim(), projectPath, counted); } catch (err) {
    if (!(err instanceof CutOffError)) throw err;
    return `The terminal version of Claude Code cuts off a form this long, so you weren't asked. The Claude app shows it whole. Here, paste this line in a terminal:\n${lineFor(action, args, projectPath)}`;
  }
  if (missing.length) out += `\nNo choice came back for: ${missing.map((m) => `"${m}"`).join(", ")}. Nothing changed there. Pick one in each list before you submit. If you did, it was lost: please report this.`;
  if (!asked || answered) return out;
  // Also where the app can't show a form, and then this is the way on.
  return `Nothing was changed. If you didn't see a form, paste this line in a terminal instead:\n${lineFor(action, args, projectPath)}`;
}

function lineFor(action: Action, args: string, projectPath: string): string {
  const rest = `${action === "retire" ? ` ${args.trim() || "<ID>"}` : action === "personal" ? " on" : ""}${action === "personal" || action === "reminders" ? "" : ` "${projectPath}"`}`;
  return terminalLine(TERMINAL[action] + rest);
}

async function run(action: Action, args: string, projectPath: string, ask: AskForm): Promise<string> {
  switch (action) {
    case "review": return review(projectPath, ask);
    case "start": return start(projectPath, ask);
    case "off": return off(projectPath, ask);
    case "personal": return personal(ask);
    case "retire": return retire(projectPath, args, ask);
    case "automatic": return automatic(projectPath, ask);
    case "reminders": return reminders(ask);
  }
}

const isSetUp = (projectPath: string) => existsSync(join(projectPath, STORAGE_DIR));
const notOn = (projectPath: string): string | null =>
  isSetUp(projectPath) ? whyNotOn(projectPath) : `${PRODUCT} is not turned on in ${projectPath}. To turn it on: ${howTo("init")}`;

async function review(projectPath: string, ask: AskForm): Promise<string> {
  const why = notOn(projectPath);
  if (why) return why;
  const said: string[] = [];
  updateRuleFiles(projectPath, (line) => said.push(line)); // entries may have been changed by hand, or have run out
  moveOldList();
  const waiting = [projectPath, homedir()].filter((p) => waitingProposals(p).length > 0);
  const added = toLookAt(projectPath).length;
  if (!waiting.length && !added) said.push("Nothing to review.");
  if (added) {
    const r = await lookAtAutomatic(projectPath, ask);
    said.push(...r.notes, ...r.approved.map((a) => `${a}.`), ...(r.removed.length ? [`Removed ${r.removed.join(", ")}.`] : []), ...(r.left ? [`${r.left} left as ${r.left === 1 ? "it is" : "they are"}.`] : []));
    if (r.stopped) return said.join("\n");
  }
  for (const at of waiting) {
    const r = await reviewInForms(at, ask);
    said.push(...summary(r, at !== projectPath));
    if (r.stopped) break;
  }
  const older = olderEntries(projectPath).length;
  if (older) said.push(`${older} from an older version can be converted. That is only in the terminal: ${terminalLine(`review "${projectPath}"`)}`);
  return said.join("\n");
}

function summary(r: FormReport, own: boolean): string[] {
  const ids = r.accepted.length ? ` (${r.accepted.join(", ")})` : "";
  return [
    ...r.notes,
    `${own ? "For every project: " : ""}${r.accepted.length} accepted${ids}, ${r.rejected} rejected, ${r.left} still waiting.`,
    ...(r.left ? [`To go on: ${howTo("review")}`] : []),
    ...(r.accepted.length ? ["New sessions follow what you accepted. Sessions that are open now keep what they have."] : []),
    ...(own && r.accepted.length && !personalIsOn() ? [`Your own rules are turned off, so Claude doesn't get these yet. To turn them on: ${howTo("personal on")}`] : []),
  ];
}

async function start(projectPath: string, ask: AskForm): Promise<string> {
  const io = asForms(ask);
  const yes = "Turn it on";
  if (isSetUp(projectPath) && !whyNotOn(projectPath)) io.print(`${PRODUCT} is already turned on in ${projectPath}.`);
  else {
    // A project that came from elsewhere is shown and trusted first. That is a question of its own.
    if (isSetUp(projectPath) && !trusts(projectPath)) {
      if (!await askToTrust(projectPath, io)) return io.rest();
      io.rest();
    }
    const a = await ask(`Turn ${PRODUCT} on in this project?\n${projectPath}\nIt keeps the rules you approve and blocks risky commands.`, { answer: choice("Your answer", [yes, NOT_NOW]) });
    if (a?.answer !== yes) return "Nothing was changed.";
    const state = initProject(projectPath);
    io.print(`${PRODUCT} is turned on${state === "again" ? " again" : ""} in ${projectPath}.`);
  }
  updateRuleFiles(projectPath, io.print);
  const mismatch = gitMismatch(projectPath);
  if (mismatch) io.print(mismatch);
  await offerCleanUp(projectPath, io);
  io.print(`The safety gate works right away. Start a new session for the rest. ${hostApp() === "codex" ? "Codex" : "Claude"} proposes rules, and you accept them with ${howTo("review")}.`);
  return io.rest();
}

async function off(projectPath: string, ask: AskForm): Promise<string> {
  if (!isSetUp(projectPath)) return notOn(projectPath)!;
  const yes = "Turn it off";
  const a = await ask(`Turn ${PRODUCT} off in this project?\n${projectPath}\nThe gate then checks nothing here. Your rules are kept.`, { answer: choice("Your answer", [KEEP_ON, yes]) });
  if (a?.answer !== yes) return "Nothing was changed.";
  const said: string[] = [];
  turnOff(projectPath, (line) => said.push(line));
  return said.join("\n");
}

async function personal(ask: AskForm): Promise<string> {
  const now = personalIsOn();
  const [on, no] = ["On: they load in every project", "Off: no project gets them"];
  const a = await ask(`Your own rules are ${now ? "on" : "off"}. You have ${personalEntries().length}.`, { answer: choice("Your own rules", now || hostApp() === "claude-code" ? [on, no] : [no, on]) });
  if (!a || (a.answer !== on && a.answer !== no)) return "Nothing was changed.";
  if ((a.answer === on) === now) return `Nothing was changed.\n${personalStatus()}`;
  const said: string[] = [];
  turnPersonal(a.answer === on, (line) => said.push(line));
  return said.join("\n");
}

async function automatic(projectPath: string, ask: AskForm): Promise<string> {
  if (hostApp() !== "claude-code") return "Adding rules without asking works only in Claude Code for now. Here, every rule waits for your review.";
  const why = notOn(projectPath);
  if (why) return why;
  const now = automaticIsOn(projectPath);
  const [on, no] = ["On: add rules from what I say, and show me", "Off: ask me about every rule"];
  const a = await ask(`Should ${PRODUCT} add rules in this project without asking? It is ${now ? "on" : "off"} now.\nIt still asks about safety rules, changes to rules you have, and when it isn't sure.`, { answer: choice("New rules", [on, no]) });
  if (!a || (a.answer !== on && a.answer !== no)) return "Nothing was changed.";
  if ((a.answer === on) !== now) setAutomatic(projectPath, !now);
  return `${(a.answer === on) === now ? "Nothing was changed.\n" : ""}${automaticStatus(projectPath)}`;
}

async function reminders(ask: AskForm): Promise<string> {
  if (hostApp() !== "claude-code") return "The daily reminder is only in Claude Code for now.";
  const now = remindersAreOn();
  const [on, no] = ["On: at most one line a day", "Off: no reminders"];
  const a = await ask(`At the start of a session, ${PRODUCT} can say in one line what waits for you, in every project. It is ${now ? "on" : "off"} now.`, { answer: choice("Reminders", [on, no]) });
  if (!a || (a.answer !== on && a.answer !== no)) return "Nothing was changed.";
  setReminders(a.answer === on);
  return `${(a.answer === on) === now ? "Nothing was changed.\n" : ""}${remindersStatus()}`;
}

async function retire(projectPath: string, args: string, ask: AskForm): Promise<string> {
  const why = notOn(projectPath);
  if (why) return why;
  let id = args;
  if (!id) {
    const all = new Map([...approvedEntries(projectPath), ...personalEntries()].map((e) => [`${e.id}: ${oneLine(clean(e.title)).slice(0, 80)}`, e.id]));
    if (!all.size) return "There are no approved rules to take out.";
    const a = await ask("Which rule do you want to take out? You see it before anything changes.", { rule: choice("Rule", [...all.keys()]) });
    id = all.get(a?.rule ?? "") ?? "";
    if (!id) return "Nothing was changed.";
  }
  const io = asForms(ask);
  try { await retireRule(projectPath, id, io); } catch (err) { io.print((err as Error).message); }
  return io.rest();
}
