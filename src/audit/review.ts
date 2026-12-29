/**
 * Works through the inbox: a person accepts, edits, rejects or skips each
 * proposal. This is the only way from a proposal into the approved entries.
 *
 * The inbox file itself is never rewritten, because an audit may be adding to
 * it. Answers go into their own file, and what has an answer is not shown again.
 */

import { chmodSync } from "node:fs";
import { ChangedError, mustMatch, ruleFile, showRuleFile, updateRuleFiles } from "../entries/rule-files.js";
import { entriesLike, findApproved, isPersonalKind, retireApproved, sameFamily, saveApproved, type Approved } from "../entries/approved.js";
import { KINDS, type EntryEvidence, type EntryKind } from "../entries/entry.js";
import { findSimilar, personalDetail, titleKey, words, type SaveInput, type StoredEntry } from "../entries/store.js";
import { appendLine } from "../storage/engine.js";
import { personalIsOn } from "../storage/personal-switch.js";
import { addWorkingRule, type SafetyRuleType } from "../storage/safety.js";
import { checkText, clean, oneLine, requireText } from "../tools/save-input.js";
import { makeRoom } from "./make-room.js";
import { alreadyIn } from "./repeats.js";
import { howTo } from "../utils/how-to-run.js";
import { isRejected, proposalKey, readAnswers, readInbox, answersPath, type Answer, type InboxProposal } from "./inbox.js";

/** A gotcha nobody confirmed goes stale; what the user said does not. */
export const EXPIRE_DAYS = 30;

const ORDER: InboxProposal["kind"][] = ["safety", "rule", "decision", "gotcha", "preference", "lesson"];

/** Proposals without an answer, safety first, then in the order they were found. */
export function waitingProposals(projectPath: string, now = Date.now()): InboxProposal[] {
  const answers = readAnswers(projectPath);
  const answered = new Set(answers.map((a) => a.id));
  const seen = new Set<string>();
  return readInbox(projectPath)
    // Cleaned here, not only on screen: what is saved must be what the person saw.
    .map((p) => ({ ...p, title: clean(p.title), text: clean(p.text), paths: p.paths?.map(clean), evidence: p.evidence.map((e) => ({ ...e, quote: clean(e.quote) })) }))
    .filter((p) => {
      if (answered.has(p.id) || isRejected(answers, p)) return false;
      if (p.kind === "gotcha" && p.basis !== "user" && now - Date.parse(p.proposedAt) > EXPIRE_DAYS * 86_400_000) return false;
      const same = JSON.stringify([proposalKey(p), oneLine(p.text), p.target]); // word for word the same, from two sessions
      return seen.has(same) ? false : !!seen.add(same);
    })
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

function answer(projectPath: string, p: InboxProposal, a: Pick<Answer, "answer" | "savedAs" | "edited">): void {
  const path = answersPath(projectPath);
  appendLine(path, JSON.stringify({ id: p.id, key: proposalKey(p), at: new Date().toISOString(), ...a } satisfies Answer));
  chmodSync(path, 0o600);
}

export const isPersonal = (p: InboxProposal) => isPersonalKind(p.kind);

/** The text without its "Why:" part, and that part. "Replaces:" stays with the text. */
export function splitWhy(text: string): { text: string; why: string } {
  const m = /\nWhy: ([\s\S]*?)(?=\nReplaces: |$)/.exec(text);
  return m ? { text: text.slice(0, m.index) + text.slice(m.index + m[0].length), why: m[1] } : { text, why: "" };
}

/** The entry that already has this title, if any. */
export function sameTitle(projectPath: string, p: InboxProposal): { name: string; text: string; entry?: Approved } | null {
  if (p.kind === "safety") return null; // it becomes a gate rule, which has no title
  const e = entriesLike(projectPath, p.kind).find((x) => titleKey(x) === titleKey(p));
  return e ? { name: e.id, text: e.text, entry: e } : null;
}

/** The entry that a proposal wants to replace or retire. Throws if it is gone. */
export function targetOf(projectPath: string, p: InboxProposal): Approved {
  const e = findApproved(projectPath, p.target ?? "");
  if (!e || !sameFamily(p.kind, e)) throw new Error(`${p.target} is no longer an active entry. Reject this, or skip it.`);
  return e;
}

/** The words an entry rests on. The user's own come first; an agent's quote is marked as one. */
function evidenceOf(p: InboxProposal): EntryEvidence {
  const quotes = (from: string[]) => p.evidence.filter((e) => from.includes(e.from)).map((e) => oneLine(e.quote)).join(" ... ");
  if (p.basis === "unchecked") return { type: p.source === "import" ? "older-entry" : "agent", quote: p.evidence.map((e) => oneLine(e.quote)).join(" ... ") };
  const user = quotes(["user"]);
  return user ? { type: "user", quote: user } : { type: "tool-output", quote: quotes(["error", "result", "command", "notice", "assistant"]) };
}

/** What gets saved for anything but a safety rule. */
export function entryOf(p: InboxProposal, given: Pick<AcceptOptions, "paths" | "load"> = {}): SaveInput {
  const { text, why } = splitWhy(p.text);
  const kind = p.kind as EntryKind;
  return {
    scope: KINDS[kind].scope, kind, title: p.title, text, details: why && `Why: ${why}`,
    ...(given.paths ? { paths: given.paths, load: "trigger" } : { ...(p.paths?.length ? { paths: p.paths } : {}), ...(given.load ? { load: given.load } : {}) }), evidence: evidenceOf(p), ...(p.session ? { source: { session: p.session.slice(0, 8) } } : {}),
  };
}

export interface GateRule { type: Exclude<SafetyRuleType, "bash_allow">; value: string }

export interface AcceptOptions {
  /** The id of an entry it replaces, or updates if `how` says so. */
  id?: string;
  how?: "replace" | "update";
  edited?: boolean;
  /** Paths the person gave it, so that it doesn't load in every session. */
  paths?: string[];
  /** When it loads, if the person was asked. */
  load?: "always" | "search";
  /** The rule file the person was shown. Nothing is saved if it would be another. */
  shown?: string | null;
  /** For a safety proposal: the rule that the person chose for the gate. */
  rule?: GateRule;
}

/**
 * The entry that accepting it would save.
 * Undefined if there is nothing to save. Throws like acceptProposal.
 */
export function previewOf(projectPath: string, p: InboxProposal, match: Pick<AcceptOptions, "id" | "how" | "paths" | "load"> = {}): StoredEntry | undefined {
  if (p.kind === "safety" || p.change === "retire") return undefined;
  if (!p.change && !match.id && oneLine(sameTitle(projectPath, p)?.text ?? "") === oneLine(splitWhy(p.text).text)) return undefined;
  const on = p.change ? targetOf(projectPath, p) : match.id ? findApproved(projectPath, match.id) ?? undefined : undefined;
  return saveApproved(projectPath, entryOf(p, match), on, p.change ? "replace" : match.how, { dryRun: true }).entry;
}

/** Saves a proposal and records the answer. Throws, with nothing saved, if it can't be. */
export function acceptProposal(projectPath: string, p: InboxProposal, opts: AcceptOptions = {}): string {
  const { text, why } = splitWhy(p.text);
  const quotes = p.evidence.map((e) => `- ${e.from === "user" ? "You said" : e.from === "agent" ? "Quoted by the agent, not checked" : e.from === "import" ? "EchoMem" : "Session"}: "${oneLine(e.quote)}"`).join("\n");
  const from = [p.session && `session ${p.session.slice(0, 8)}`, p.proposedAt.slice(0, 10)].filter(Boolean).join(", ");
  const reason = [why, p.paths?.length && `Applies to: ${p.paths.join(", ")}`, `Evidence (${from}):\n${quotes}`].filter(Boolean).join("\n\n");
  let savedAs: string;
  const target = p.change ? targetOf(projectPath, p) : null;
  if (p.change === "retire") {
    checkText({ text: p.text, reason });
    const because = oneLine(`${p.title}: ${p.text}`);
    retireApproved(projectPath, target!, because);
    savedAs = `retired ${p.target}`;
  } else if (p.kind === "safety") {
    if (!opts.rule) throw new Error("Not saved: choose the rule for the gate first.");
    checkText({ rule: opts.rule.value });
    addWorkingRule(projectPath, opts.rule.type, opts.rule.value);
    savedAs = `gate rule: ${RULE_LABEL[opts.rule.type]} ${opts.rule.value}`;
  } else {
    const same = target || opts.id ? null : sameTitle(projectPath, p)?.entry;
    if (same && oneLine(same.text) === oneLine(text)) savedAs = same.id; // nothing new, only the answer is recorded
    else {
      const on = target ?? (opts.id ? findApproved(projectPath, opts.id) : null);
      if (opts.id && !on) throw new Error(`${opts.id} is no longer an active entry.`);
      savedAs = saveApproved(projectPath, entryOf(p, opts), on ?? undefined, target ? "replace" : opts.how,
        opts.shown === undefined ? {} : { check: mustMatch(opts.shown) }).entry.id;
    }
  }
  answer(projectPath, p, { answer: "accepted", savedAs, ...(opts.edited ? { edited: true } : {}) });
  return savedAs;
}

export function rejectProposal(projectPath: string, p: InboxProposal): void {
  answer(projectPath, p, { answer: "rejected" });
}

/** Up to three active rules and decisions that share at least half of the words after "Replaces:", and two. */
export function similarDecisions(projectPath: string, p: InboxProposal): Approved[] {
  const named = [...words({ title: "", text: /^Replaces: (.*)/m.exec(p.text)?.[1] ?? "" })];
  if (!named.length) return [];
  const enough = Math.max(Math.min(2, named.length), named.length / 2);
  return entriesLike(projectPath, "decision")
    .map((e) => { const theirs = words(e); return { e, shared: named.filter((w) => theirs.has(w)).length }; })
    .filter((x) => x.shared >= enough)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, 3)
    .map((x) => x.e);
}

/** The entries that a proposal looks like, or says it replaces. `same`: the one with its title. */
export function lookAlikes(projectPath: string, p: InboxProposal): { same: Approved | undefined; says: boolean; matches: Approved[]; nothingNew: boolean } {
  const same = sameTitle(projectPath, p);
  const text = splitWhy(p.text).text;
  if (p.change || p.kind === "safety") return { same: undefined, says: false, matches: [], nothingNew: false };
  if (same && oneLine(same.text) === oneLine(text)) return { same: same.entry, says: false, matches: [], nothingNew: true };
  const alike = findSimilar(entriesLike(projectPath, p.kind), { title: p.title, text });
  const says = p.kind === "decision" || p.kind === "rule" ? similarDecisions(projectPath, p) : [];
  return { same: same?.entry, says: says.length > 0, matches: [...new Map([...(same?.entry ? [same.entry] : []), ...alike, ...says].map((e) => [e.id, e])).values()], nothingNew: false };
}

// --- The conversation ---

export interface ReviewIo {
  /** Null when the input ends, which stops the review. */
  ask: (question: string) => Promise<string | null>;
  print: (text: string) => void;
  /** The changed text, or null if nothing was changed. */
  edit: (text: string) => string | null;
}

/** The new title and text, or null if nothing was changed. */
export function editEntry(io: ReviewIo, e: { title: string; text: string }): { title: string; text: string } | null {
  const edited = io.edit(`${e.title}\n\n${e.text}\n`);
  if (edited === null) { io.print("Not changed."); return null; }
  const [title, ...rest] = clean(edited).trim().split("\n");
  const text = rest.join("\n").trim();
  if (title.trim() && text) return { title: title.trim(), text };
  io.print("Not changed: the first line is the title, and the text follows it.");
  return null;
}

export interface ReviewReport {
  accepted: number;
  rejected: number;
  left: number;
  /** The person quit, or the input ended. */
  stopped?: true;
}

export async function reviewInbox(projectPath: string, io: ReviewIo): Promise<ReviewReport> {
  const report: ReviewReport = { accepted: 0, rejected: 0, left: 0 };
  const waiting = waitingProposals(projectPath);
  review: for (let i = 0; i < waiting.length; i++) {
    let p = waiting[i];
    let edited = false;
    let preview: string | null | undefined;
    const show = () => {
      let file = "";
      preview = undefined;
      try {
        const e = previewOf(projectPath, p);
        // When a personal one loads is asked later, so nothing is claimed about it here.
        preview = e && !(isPersonal(p) && !e.paths.length) ? ruleFile(e) : undefined;
        if (preview !== undefined) file = `${showRuleFile(preview)}\n`;
      } catch (err) { file = `  ${clean((err as Error).message)}\n`; } // it can still be edited
      io.print(describe(projectPath, p, i + 1, waiting.length) + (file && `\n${file}`));
    };
    show();
    for (;;) {
      const key = (await io.ask("[a]ccept  [e]dit  [r]eject  [s]kip  [q]uit: "))?.trim().toLowerCase();
      if (key === undefined || key === "q" || key === "quit") { report.stopped = true; break review; }
      if (key === "s" || key === "skip") break;
      if (key === "r" || key === "reject") {
        rejectProposal(projectPath, waiting[i]); // as proposed, so that wording stays away
        report.rejected++;
        io.print("Rejected.");
        break;
      }
      if (key === "e" || key === "edit") {
        const changed = editEntry(io, p);
        if (!changed) continue;
        p = { ...p, ...changed };
        edited = true;
        show();
        continue;
      }
      if (key !== "a" && key !== "accept") continue;
      try {
        const rule = p.kind === "safety" ? await chooseRule(p, io) : undefined;
        const match = p.change || p.kind === "safety" ? {} : await chooseMatch(projectPath, p, io);
        if (match === null || rule === null) { io.print("Not saved."); continue; }
        let e = previewOf(projectPath, p, match);
        if (e && isPersonal(p) && !e.paths.length) {
          const load = await chooseLoad(io);
          if (load === null) { io.print("Not saved."); continue; }
          match.load = load;
          e = previewOf(projectPath, p, match);
        }
        const room = e ? await makeRoom(projectPath, e, io) : {};
        if (!room) { io.print("Not saved."); continue; }
        if (room.paths) e = previewOf(projectPath, p, { ...match, ...room });
        // The proposal was shown as a new entry with its own paths. What it is now is shown before saving.
        const other = match.id || match.load || room.paths;
        const shown = other && e ? ruleFile(e) : preview;
        if (other && shown !== undefined) {
          io.print(`\n${showRuleFile(shown)}\n`);
          if (!saysYes(await io.ask("Save it? [Y/n] "), true)) { io.print("Not saved."); continue; }
        }
        const savedAs = acceptProposal(projectPath, p, { ...match, ...room, edited, rule, shown });
        io.print(p.change === "retire" ? `Done: ${savedAs}.` : match.how === "update" ? `Updated ${savedAs}.` : `Saved as ${savedAs}.`);
        updateRuleFiles(projectPath, io.print);
        report.accepted++;
        break;
      } catch (err) {
        io.print(clean((err as Error).message));
        if (err instanceof ChangedError) show();
      }
    }
  }
  report.left = waitingProposals(projectPath).length;
  return report;
}

const RULE_LABEL: Record<GateRule["type"], string> = {
  bash_deny: "block", bash_ask: "ask before", fs_deny: "no access to", fs_readonly: "read-only", git_protected_branch: "protected branch",
};
const RULE_KEYS: Record<string, { type: GateRule["type"]; question: string }> = {
  b: { type: "bash_deny", question: "Block every command that starts with" },
  k: { type: "bash_ask", question: "Ask you before every command that starts with" },
  n: { type: "fs_deny", question: "No reading or changing of the file or folder" },
  r: { type: "fs_readonly", question: "No Edit or Write in the file or folder (shell commands aren't checked)" },
  p: { type: "git_protected_branch", question: "Protect the branch" },
};

/** Asks which rule the gate gets: words alone can't block a command. Null not to save. */
async function chooseRule(p: InboxProposal, io: ReviewIo): Promise<GateRule | null> {
  for (;;) {
    const key = (await io.ask("Rule for the gate: [b]lock a command  as[k] before a command  [n]o access to a path  [r]ead-only path  [p]rotect a branch  [c]ancel: "))?.trim().toLowerCase();
    if (key === undefined || key === "c" || key === "cancel") return null;
    const kind = Object.hasOwn(RULE_KEYS, key) ? RULE_KEYS[key] : undefined;
    if (!kind) continue;
    // Offer what the proposal names itself: a path, or the first thing in backticks.
    const offer = kind.type.startsWith("fs_") ? p.paths?.[0] : kind.type.startsWith("bash_") ? /`([^`\n]+)`/.exec(p.text)?.[1] : undefined;
    const given = await io.ask(`${kind.question}${offer ? ` [${offer}]` : ""}: `);
    if (given === null) return null;
    const value = oneLine(clean(given)) || offer;
    if (value) return { type: kind.type, value };
  }
}

/** A personal entry reaches every project, so when it loads is asked and never assumed. Null not to save. */
export async function chooseLoad(io: ReviewIo): Promise<"always" | "search" | null> {
  for (;;) {
    const key = (await io.ask("Load it in [e]very session of every project, or only when Claude [l]ooks it up?  [c]ancel: "))?.trim().toLowerCase();
    if (key === undefined || key === "c" || key === "cancel") return null;
    if (key === "e" || key === "every") return "always";
    if (key === "l" || key === "look") return "search";
  }
}

/** What the person wants done with an entry that is alike. Without an id it becomes a new one. */
interface Match { id?: string; how?: "replace" | "update"; load?: "always" | "search" }

/** Shows the entries that look like this one and asks what to do. Null not to save. */
async function chooseMatch(projectPath: string, p: InboxProposal, io: ReviewIo): Promise<Match | null> {
  const { same, says, matches } = lookAlikes(projectPath, p); // with nothing new there are none, and only the answer is recorded
  if (matches.length === 0) return {};

  io.print([
    says ? "It says it replaces something. These are the closest:" : "This looks like what you already have:",
    ...matches.map((e) => `\n  ${e.id}  ${clean(e.title)}${e.id === same?.id ? " (same title)" : ""}\n${indent(indent(clean(e.text)))}`), "",
  ].join("\n"));
  // "r" rejects at the main question, so it means nothing here.
  // An update keeps the id, so it has to stay the same kind of entry.
  const canUpdate = matches.filter((e) => e.entry?.kind === p.kind);
  for (;;) {
    const key = (await io.ask(`${canUpdate.length ? "[u]pdate it, same id  " : ""}re[p]lace it  keep [b]oth  [c]ancel: `))?.trim().toLowerCase();
    if (key === undefined || key === "c" || key === "cancel") return null;
    if (key === "b" || key === "both") return {};
    const how = key === "p" || key === "replace" ? "replace" : (key === "u" || key === "update") && canUpdate.length ? "update" : null;
    if (!how) continue;
    const from = how === "update" ? canUpdate : matches;
    if (from.length === 1 && matches.length === 1) return { id: from[0].id, how };
    for (;;) {
      const id = await io.ask(`Which one? (${from.map((e) => e.id).join(", ")}, or Enter to go back) `);
      if (id === null) return null;
      if (!id.trim()) break;
      const found = from.find((e) => e.id.toLowerCase() === id.trim().toLowerCase());
      if (found) return { id: found.id, how };
      io.print(`${clean(id.trim())} is not one of these.`);
    }
  }
}

/** A remark for the person if a file that Claude reads anyway seems to say it. */
export function writtenIn(projectPath: string, p: InboxProposal): string | null {
  const file = alreadyIn(projectPath, { title: p.title, text: splitWhy(p.text).text });
  return file && `It may be a repeat: ${file} seems to say this already.`;
}

const FROM: Record<string, string> = { agent: "Quoted by the agent", import: "EchoMem", user: "You said", assistant: "Agent said", command: "Command", result: "Output", error: "Error", notice: "Notice" };

function describe(projectPath: string, p: InboxProposal, n: number, of: number): string {
  const shared = !isPersonal(p) && p.kind !== "safety" && p.change !== "retire";
  const personal = shared && personalDetail([p.title, p.text, evidenceOf(p).quote, ...(p.paths ?? [])]);
  const notes = [
    p.source === "agent" && `The agent proposed this, and its quote hasn't been checked. Accept it only if you agree with it.`,
    p.source === "import" && "This comes from EchoMem, which wrote it itself. Accept it only if you agree with it.",
    p.kind === "safety" && "If you accept, you choose the rule that the gate gets.",
    isPersonal(p) && p.change !== "retire" && `This is about you, so it counts in every project.${personalIsOn() ? "" : ` Personal rules are turned off: it is saved, and Claude gets it once you run \`${howTo("personal on")}\`.`}`,
    p.asks && `Not added automatically: ${p.asks}.`,
    shared && !p.change && writtenIn(projectPath, p),
    personal && `Project memory is meant to be shared, and ${personal}.`,
  ].filter(Boolean);
  let now: string[] = [];
  if (p.change) {
    try { const t = targetOf(projectPath, p); now = ["", `  Now: ${clean(t.title)}`, indent(clean(t.text))]; } catch (err) { now = ["", `  ${(err as Error).message}`]; }
  }
  const what = p.change === "retire" ? `Retire ${p.target}` : p.change === "replace" ? `Replace ${p.target} with this ${p.kind}` : `New ${p.kind}`;
  return [
    `\n[${n} of ${of}] ${clean(what)}${p.basis === "tool-output" ? ", from tool output only" : ""}`,
    p.title,
    "",
    indent(p.text),
    ...now,
    ...(p.paths?.length ? ["", `  Applies to: ${p.paths.join(", ")}`] : []),
    "",
    ...p.evidence.map((e) => `  ${FROM[e.from] ?? e.from}: "${oneLine(e.quote)}"`),
    ...(notes.length ? [""] : []),
    ...notes.map((note) => `  (${note})`),
    "",
  ].join("\n");
}

/** Enter counts as `byDefault`; the end of the input never counts as a yes. */
export const saysYes = (s: string | null, byDefault = false): boolean => s !== null && (s.trim() ? /^y(es)?$/i.test(s.trim()) : byDefault);

export const indent = (text: string) => text.split("\n").map((l) => `  ${l}`).join("\n");
