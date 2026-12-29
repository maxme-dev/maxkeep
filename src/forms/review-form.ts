/**
 * The review in forms: several proposals at once, each with a choice in words. A choice
 * is filled in where the user's own words back a proposal and nothing else is touched.
 * A form that isn't submitted changes nothing, and what has no answer keeps waiting.
 */

import { acceptProposal, isPersonal, lookAlikes, previewOf, rejectProposal, splitWhy, targetOf, waitingProposals, writtenIn, type AcceptOptions, type GateRule } from "../audit/review.js";
import type { InboxProposal } from "../audit/inbox.js";
import { splitPaths } from "../audit/make-room.js";
import { retireApproved, type Approved } from "../entries/approved.js";
import { approveIt, leaveIt, removeIt, textOf, toLookAt } from "../audit/automatic.js";
import { alwaysLoaded, overLimit, sizeOf, updateRuleFiles } from "../entries/rule-files.js";
import { personalDetail, type StoredEntry } from "../entries/store.js";
import { checkText, clean, oneLine } from "../tools/save-input.js";
import { askLong, choice, MESSAGE_LIMIT, quoted, text, type AskForm, type Fields } from "./form.js";

/** The most proposals in one form. Long ones make it fewer. */
export const PER_FORM = 10;

export const LATER = "Decide later", REJECT = "Reject", EDIT = "Edit it first", ACCEPT = "Accept", BOTH = "Accept, and keep what you have too";
const EVERY = "Accept, for every session of every project", LOOKUP = "Accept, only for when Claude looks it up";
const RULE = "Accept, and choose the gate rule next";
export const replaceLabel = (id: string) => `Replace ${id} with it`;

type Act = { do: "later" | "reject" | "edit" | "rule" } | { do: "accept"; opts: AcceptOptions };
interface Item {
  p: InboxProposal;
  edited: boolean;
  /** What the form says about it, without its number. */
  shown: string;
  /** The entries that were shown next to it, by id. If they change, it has to be shown again. */
  beside: string;
  acts: Map<string, Act>;
  preset: string;
}

const FROM: Record<string, string> = { user: "You said", agent: "Quoted by the agent, not checked", import: "From EchoMem", assistant: "The agent said", command: "Command", result: "Output", error: "Error", notice: "Notice" };
const entryText = (e: Approved) => `${e.id}: ${clean(e.title)}\n${quoted(clean(e.text))}`;
const besideOf = (list: Approved[]) => JSON.stringify(list.map((e) => [e.id, e.title, e.text]));

/** What one proposal looks like in a form, and what each choice does. */
export function itemFor(projectPath: string, p: InboxProposal, edited = false): Item {
  const acts = new Map<string, Act>();
  const lines: string[] = [];
  let beside: Approved[] = [];
  let preset = LATER;
  const accept = (label: string, opts: AcceptOptions = {}) => acts.set(label, { do: "accept", opts });

  lines.push(quoted(p.title), quoted(p.text));
  if (p.paths?.length) lines.push(`Applies to: ${p.paths.join(", ")}`);
  lines.push(...p.evidence.map((e) => `${FROM[e.from] ?? e.from}: "${oneLine(e.quote)}"`));

  if (p.asks) lines.push(`Not added automatically: ${p.asks}.`);

  if (p.change) {
    try {
      const target = targetOf(projectPath, p);
      beside = [target];
      lines.push(p.change === "retire" ? "It would take this out:" : "It would replace this:", entryText(target));
      accept(p.change === "retire" ? `Take out ${target.id}` : replaceLabel(target.id));
    } catch (err) { lines.push(clean((err as Error).message)); }
  } else if (p.kind === "safety") {
    acts.set(RULE, { do: "rule" });
  } else {
    const { matches, nothingNew, says } = lookAlikes(projectPath, p);
    beside = matches;
    const loads = isPersonal(p) && !p.paths?.length;
    if (nothingNew) {
      lines.push("You already have this one, word for word.");
      preset = REJECT;
    } else if (matches.length) {
      lines.push(says ? "It says it replaces something. The closest you have:" : "It looks like what you have:", ...matches.map(entryText));
    }
    const fresh = matches.length ? BOTH : ACCEPT;
    if (!nothingNew && loads) { accept(EVERY, { load: "always" }); accept(LOOKUP, { load: "search" }); }
    else if (!nothingNew) accept(fresh);
    // Always a new entry: the old one goes to the archive and can be read there. With a personal
    // one, when it loads is a second question, so that isn't offered here.
    if (!loads) for (const m of matches) accept(replaceLabel(m.id), { id: m.id, how: "replace" });
    if (!matches.length && !nothingNew && !loads && !edited && p.basis === "user") preset = ACCEPT;
    const personal = !isPersonal(p) && personalDetail([p.title, p.text, ...p.evidence.map((e) => e.quote), ...(p.paths ?? [])]);
    if (personal) { lines.push(`Careful: project rules are meant to be shared, and ${personal}.`); if (preset === ACCEPT) preset = LATER; }
    const written = !isPersonal(p) && !nothingNew && writtenIn(projectPath, p);
    if (written) { lines.push(written); if (preset === ACCEPT) preset = LATER; }
  }
  acts.set(REJECT, { do: "reject" });
  if (p.change !== "retire") acts.set(EDIT, { do: "edit" });
  acts.set(LATER, { do: "later" });
  if (edited) preset = [...acts.keys()][0];
  return { p, edited, shown: clean(lines.join("\n")), beside: besideOf(beside), acts, preset };
}

const nameOf = (p: InboxProposal) => (p.change === "retire" ? "Take out a rule" : p.change === "replace" ? `Changed ${p.kind}` : p.kind === "safety" ? "Safety rule" : `New ${p.kind}`);

export interface FormReport { accepted: string[]; rejected: number; left: number; notes: string[]; stopped: boolean }

export async function reviewInForms(projectPath: string, ask: AskForm): Promise<FormReport> {
  const report: FormReport = { accepted: [], rejected: 0, left: 0, notes: [], stopped: false };
  const note = (line: string) => { report.notes.push(line); };
  const later = new Set<string>();
  /** What the person changed, by the proposal's id. */
  const edits = new Map<string, InboxProposal>();
  /** Why one is shown again. */
  const again = new Map<string, string>();
  const original = new Map<string, InboxProposal>();

  while (!report.stopped) {
    const waiting = waitingProposals(projectPath).filter((p) => !later.has(p.id));
    if (!waiting.length) break;
    for (const p of waiting) original.set(p.id, p);
    // Those to look at again come first, while the person still has them in mind.
    waiting.sort((a, b) => Number(again.has(b.id)) - Number(again.has(a.id)));
    const batch: Item[] = [];
    let message = `${waiting.length} to decide. Nothing is saved until you submit, and "${LATER}" keeps one for next time.`;
    const fields: Fields = {};
    for (const w of waiting.slice(0, PER_FORM)) {
      const item = itemFor(projectPath, edits.get(w.id) ?? w, edits.has(w.id));
      const n = batch.length + 1;
      const why = again.get(w.id);
      const block = `\n\n${n}. ${nameOf(item.p)}${why ? ` (again: ${why})` : ""}\n${item.shown}`;
      if (batch.length && message.length + block.length > MESSAGE_LIMIT) break;
      message += block;
      batch.push(item);
      fields[`answer_${n}`] = choice(`${n}. ${oneLine(item.p.title).slice(0, 80)}`, [...item.acts.keys()], item.preset);
    }
    const answers = await askLong(ask, message, fields);
    if (!answers) { report.stopped = true; break; }

    for (const [i, item] of batch.entries()) {
      const { id } = item.p;
      again.delete(id);
      // No answer, or one that wasn't offered, decides nothing.
      const act = item.acts.get(answers[`answer_${i + 1}`]) ?? { do: "later" as const };
      if (act.do === "later") { later.add(id); continue; }
      try {
        if (act.do === "reject") {
          rejectProposal(projectPath, original.get(id)!); // as proposed, so that wording stays away
          report.rejected++;
          continue;
        }
        if (act.do === "edit") {
          const changed = await editForm(item.p, ask);
          if (changed) { edits.set(id, { ...item.p, ...changed }); again.set(id, "with your changes"); } else later.add(id);
          continue;
        }
        const opts = act.do === "accept" ? { ...act.opts } : {};
        if (act.do === "rule") {
          const rule = await ruleForm(item.p, ask);
          if (!rule) { later.add(id); continue; }
          opts.rule = rule;
        }
        // Saving the ones before it can change what this one is close to.
        if (itemFor(projectPath, item.p, item.edited).beside !== item.beside) { again.set(id, "what you have changed since it was shown"); continue; }
        const e = previewOf(projectPath, item.p, opts);
        const room = e ? await roomForm(projectPath, e, ask, note) : {};
        if (!room) { later.add(id); continue; }
        Object.assign(opts, room);
        report.accepted.push(acceptProposal(projectPath, item.p, { ...opts, edited: item.edited }));
        updateRuleFiles(projectPath, note);
      } catch (err) {
        note(`${oneLine(item.p.title)}: ${clean((err as Error).message)}`);
        later.add(id);
      }
    }
  }
  report.left = waitingProposals(projectPath).length;
  return report;
}

/** The text is asked for in one line, so its reason has a field of its own. Null if nothing was changed. */
async function editForm(p: Pick<InboxProposal, "title" | "text">, ask: AskForm, then = "You see it once more before it is saved."): Promise<{ title: string; text: string } | null> {
  const now = splitWhy(p.text);
  const flat = { title: oneLine(p.title), text: oneLine(now.text), why: oneLine(now.why) };
  const a = await askLong(ask, `Change what you want. ${then}\n\n${quoted(p.title)}\n${quoted(p.text)}`,
    { title: text("Title", flat.title), text: text("Text", flat.text), why: text("Why (can be empty)", flat.why) });
  if (!a) return null;
  // Only a field that was changed loses its line breaks.
  const pick = (key: keyof typeof flat, was: string) => { const v = oneLine(clean(a[key] ?? "")); return v === flat[key] ? was : v; };
  const [title, body, why] = [pick("title", p.title), pick("text", now.text), pick("why", now.why)];
  if (!title || !body) return null;
  return { title, text: why ? `${body}\nWhy: ${why}` : body };
}

const RULES: Record<string, GateRule["type"]> = {
  "Block every command that starts with it": "bash_deny",
  "Ask you before every command that starts with it": "bash_ask",
  "No reading or changing of this file or folder": "fs_deny",
  "No edits in this file or folder (shell commands aren't checked)": "fs_readonly",
  "Protect this branch": "git_protected_branch",
};

/** Which rule the gate gets: words alone can't block a command. */
async function ruleForm(p: InboxProposal, ask: AskForm): Promise<GateRule | null> {
  const offer = p.paths?.[0] ?? /`([^`\n]+)`/.exec(p.text)?.[1];
  const a = await askLong(ask, `Which rule should the safety gate get?\n\n${quoted(p.title)}\n${quoted(p.text)}`,
    { type: choice("What it does", [...Object.keys(RULES), LATER], LATER), value: text("The command, path or branch", offer) });
  const type = a && RULES[a.type];
  const value = oneLine(clean(a?.value ?? ""));
  return type && value ? { type, value } : null;
}

/** Asks what to do when a rule for every session doesn't fit. Null to leave it for later. */
async function roomForm(projectPath: string, entry: StoredEntry, ask: AskForm, note: (line: string) => void): Promise<{ paths?: string[] } | null> {
  const PATH = "Load this one only for the paths below";
  for (;;) {
    const over = overLimit(projectPath, entry);
    if (!over) return {};
    const others = new Map(alwaysLoaded(projectPath, entry).map((e) => [`Take out ${e.id}: ${oneLine(clean(e.title)).slice(0, 60)} (${sizeOf(e)})`, e]));
    const a = await ask(`This rule doesn't fit with those that load in every session. It needs ${over.needs} characters, and ${over.left} are left.\n\n${quoted(entry.title)}`, {
      what: choice("What to do", [PATH, ...others.keys(), LATER], LATER),
      paths: text("Paths, such as docs/**, separated by commas"),
      why: text("If you take one out: why?"),
    });
    if (!a) return null;
    const other = others.get(a.what);
    const paths = splitPaths(a.paths ?? "");
    const why = oneLine(clean(a.why ?? ""));
    if (a.what === PATH && paths.length) return { paths };
    if (!other || !why) return null;
    checkText({ reason: why });
    retireApproved(projectPath, { id: other.id, entry: other } as Approved, why);
    updateRuleFiles(projectPath, note);
    note(`Took out ${other.id}.`);
  }
}

export const LEAVE = "Leave it as it is", APPROVE = "Approve it, so that it is shared like your other rules", CHANGE = "Change it", REMOVE = "Remove it";

export interface AutomaticReport { approved: string[]; removed: string[]; left: number; notes: string[]; stopped: boolean }

/** The rules that were added without asking. Leaving one is an answer too, and it isn't shown here again. */
export async function lookAtAutomatic(projectPath: string, ask: AskForm): Promise<AutomaticReport> {
  const report: AutomaticReport = { approved: [], removed: [], left: 0, notes: [], stopped: false };
  const note = (line: string) => { report.notes.push(line); };
  const seen = new Set<string>();
  for (;;) {
    const list = toLookAt(projectPath).filter((e) => !seen.has(e.id));
    if (!list.length) return report;
    const batch: StoredEntry[] = [];
    let message = `${list.length} added automatically, and in use. If one is right, leave it.`;
    const fields: Fields = {};
    for (const e of list.slice(0, PER_FORM)) {
      const block = `\n\n${e.id}\n${clean([quoted(e.title), quoted(textOf(e)), ...(e.paths.length ? [`Applies to: ${e.paths.join(", ")}`] : []), `You said: "${e.evidence.quote}"`].join("\n"))}`;
      if (batch.length && message.length + block.length > MESSAGE_LIMIT) break;
      message += block;
      batch.push(e);
      fields[`answer_${batch.length}`] = choice(`${e.id}. ${oneLine(clean(e.title)).slice(0, 80)}`, [LEAVE, APPROVE, CHANGE, REMOVE], LEAVE);
    }
    const answers = await askLong(ask, message, fields);
    if (!answers) return { ...report, stopped: true };
    for (const [i, e] of batch.entries()) {
      seen.add(e.id);
      try {
        const a = answers[`answer_${i + 1}`];
        if (a === LEAVE) { leaveIt(projectPath, e); report.left++; }
        else if (a === REMOVE) { removeIt(projectPath, e); report.removed.push(e.id); }
        else if (a === APPROVE) report.approved.push(`${e.id} is now ${approveIt(projectPath, e).id}`);
        else if (a === CHANGE) {
          const changed = await editForm({ title: e.title, text: textOf(e) }, ask, "It is saved when you submit this, and counts as approved.");
          if (changed) report.approved.push(`${e.id} is now ${approveIt(projectPath, e, changed).id}`);
        }
      } catch (err) { note(`${e.id}: ${clean((err as Error).message)}`); }
    }
    updateRuleFiles(projectPath, note);
  }
}
