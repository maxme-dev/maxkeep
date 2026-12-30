/**
 * Adding a rule without asking, where the user turned that on. Only what an agent
 * suggests while the user works can be added, and only if plain code finds nothing
 * that a person should look at first. In doubt it waits in the inbox, like any other.
 *
 * What was added is shown at the start of the next session. The record of what the
 * user kept decides whether it goes on: below KEEP_SHARE, everything is asked again.
 */

import { join } from "node:path";
import { ANY_BIN, PRODUCT, STORAGE_DIR } from "../brand.js";
import { approvedEntries, isPersonalKind, saveApproved, type Approved } from "../entries/approved.js";
import { isAutomatic, isCurrent, localDate, summary, type Entry } from "../entries/entry.js";
import { automaticFits, syncRuleFiles, updateRuleFiles } from "../entries/rule-files.js";
import { AUTOMATIC, currentEntries, personalDetail, readStore, retireEntry, saveEntry, storeRoot, words, type StoredEntry } from "../entries/store.js";
import { typedIn } from "../history/past-sessions.js";
import { automaticIsOn } from "../storage/automatic-switch.js";
import { appendLine } from "../storage/engine.js";
import { readLoads } from "../storage/load-log.js";
import { clean, oneLine } from "../tools/save-input.js";
import { howTo } from "../utils/how-to-run.js";
import { readAnswers, readInbox, readLines, type InboxProposal } from "./inbox.js";
import { alreadyIn, sameWord, says } from "./repeats.js";
import { editEntry, entryOf, indent, splitWhy, waitingProposals, type ReviewIo } from "./review.js";

/** The user has to have kept this share of the last ones. */
export const KEEP_SHARE = 0.75;
/** How many count, and how many there must be before the share does. */
export const LAST = 20;
/** One that is still there this long after it was shown counts as kept. */
export const KEPT_AFTER_DAYS = 14;
/** One that loads with certain files, and hasn't for this long, is taken out. */
export const UNUSED_DAYS = 30;
/** The most from one session. More than that is a sign that something is off. */
export const PER_SESSION = 5;
/** A longer message is likely to hold text that was pasted. */
export const LONG_MESSAGE = 1_500;
/** A rule may use this many words that aren't in the message. With more, it covers more than the user said. */
export const NEW_WORDS = 6;
const LOG_DELAY_MS = 1_000;
const UNUSED = `Not loaded for ${UNUSED_DAYS} days.`;
const DAY_MS = 86_400_000;

// --- May it be added? ---

/** Words that give an agent more freedom. Guessed from the words, so some are missed. */
const FREEDOM = /\b(?:without (?:\S+ ){0,3}?(?:ask|approv|permission|confirm|review|check|test|warn)\w*|(?:no need|not? (?:have|need) to|n[o']t (?:\S+ )?(?:ask|wait|check|confirm|bother))|may|skip\w*|bypass\w*|ignor\w*|disabl\w*|allow\w*|permit\w*|permission\w*|approv\w*|automatically|auto-\w+|overrid\w*|forc(?:e|ed|es|ing)|turn(?:ed)? off|exempt\w*|free to|trust(?:s|ed)?)\b|--no-|--force/i;
/** What the safety gate is there for. */
const DANGER = /\b(?:push\w*|publish\w*|deploy\w*|delet\w*|destroy\w*|wip(?:e|es|ed|ing)|merg\w*|secrets?|passwords?|credentials?|tokens?|api.?keys?|sudo|curl|wget|chmod|production|safety|rm)\b|\.env\b|\.claude\b/i;

/** Why a person has to look at it first. Null if it can be added. */
export function whyAsk(projectPath: string, p: InboxProposal): string | null {
  if (p.change) return "it changes a rule you have";
  if (p.kind === "safety") return "it is a safety rule";
  if (isPersonalKind(p.kind)) return "it would count in every project";
  if (p.source !== "agent") return "it wasn't suggested while you worked";
  // A model run that was started by a script, or by an agent: nobody typed that.
  if ((process.env.CLAUDE_CODE_ENTRYPOINT ?? "").startsWith("sdk")) return "nobody was typing in that session";

  const all = [p.title, p.text, ...(p.paths ?? [])].join("\n");
  if (/\p{L}/u.test(all.replace(/\p{Script=Latin}/gu, ""))) return "its words can't be checked in this language";
  if (FREEDOM.test(all)) return "it may give Claude more freedom";
  if (DANGER.test(all) || new RegExp(`\\b${ANY_BIN}\\b`, "i").test(all)) return "it is about something risky";
  const personal = personalDetail([all, ...p.evidence.map((e) => e.quote)]);
  if (personal) return personal;

  const said = whereSaid(p);
  if (typeof said === "string") return said;
  const links = all.match(/https?:\/\/[^\s)>"'`]+/g) ?? [];
  if (links.some((l) => !said.message.includes(l))) return "it holds a link that you didn't write";

  const known = whoKnows(projectPath, p);
  if (known) return known;
  const from = p.session.slice(0, 8);
  if (automaticOnes(projectPath).filter((e) => e.source.session === from).length >= PER_SESSION) return `${PER_SESSION} were added from that session already`;
  if (!record(projectPath).good) return `you kept less than ${KEEP_SHARE * 100}% of the last ones`;
  return null;
}

/** The message that holds the quote, or what is wrong with it. */
function whereSaid(p: InboxProposal): { message: string } | string {
  const quote = oneLine(p.evidence[0]?.quote ?? "");
  const flat = (s: string) => oneLine(s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').toLowerCase();
  const look = () => {
    try { return (p.session ? typedIn(p.session) : null)?.filter((m) => quote && flat(m).includes(flat(quote))); } catch { return undefined; }
  };
  let holding = look();
  if (!holding?.length) {
    // Claude Code writes the message to its log a moment after it was sent, so a quick answer can be ahead of it.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOG_DELAY_MS);
    holding = look();
  }
  if (!holding) return "the session couldn't be read to check your words";
  if (!holding.length) return "your exact words weren't found in the session";
  if (quote.split(" ").length < 3) return "the quote is too short to tell what you meant";
  // The first that is short enough: a pasted text may hold the same words.
  const message = holding.find((m) => m.length <= LONG_MESSAGE);
  if (!message) return "the quote is from a long message, which can hold pasted text";
  const rule = words({ title: p.title, text: splitWhy(p.text).text });
  const shared = [...words({ title: "", text: quote })].filter((w) => [...rule].some((r) => sameWord(r, w)));
  if (shared.length < 2) return "it doesn't say the same as your words";
  const mine = [...words({ title: "", text: message })];
  if ([...rule].filter((r) => !mine.some((w) => sameWord(r, w))).length > NEW_WORDS) return "it says more than you did";
  return { message };
}

// --- Is it a repeat? ---

/** Where it is known from, in words for the user. */
function whoKnows(projectPath: string, p: InboxProposal): string | null {
  const rule = { title: p.title, text: splitWhy(p.text).text };
  const { entries } = readStore(storeRoot("project", projectPath));
  const has = approvedEntries(projectPath).find((e) => says(e, rule));
  if (has) return `it looks like ${has.id}, which you have`;
  const gone = entries.find((e) => e.status !== "active" && says(e, rule));
  if (gone) return `it looks like ${gone.id}, which was taken out`;
  const rejected = new Set(readAnswers(projectPath).filter((a) => a.answer === "rejected").map((a) => a.id));
  if (readInbox(projectPath).some((o) => rejected.has(o.id) && says({ title: o.title, text: splitWhy(o.text).text }, rule))) return "it looks like one you rejected";
  if (waitingProposals(projectPath).some((o) => says({ title: o.title, text: splitWhy(o.text).text }, rule))) return "it looks like one that waits for you";
  const file = alreadyIn(projectPath, rule);
  return file && `${file} seems to say it already`;
}

// --- Adding it ---

/** Adds it if nobody has to look first. Otherwise says why, and saves nothing. */
export function addAutomatically(projectPath: string, given: InboxProposal): { id: string } | { why: string } {
  const p: InboxProposal = { ...given, title: clean(given.title), text: clean(given.text), paths: given.paths?.map(clean) };
  const why = whyAsk(projectPath, p);
  if (why) return { why };
  // The quote was found in what the user typed, so it is theirs now.
  const checked: InboxProposal = { ...p, basis: "user", evidence: p.evidence.map((e) => ({ ...e, from: "user" })) };
  let fits = true;
  try {
    const r = saveEntry(projectPath, { ...entryOf(checked), ...(p.paths?.length ? {} : { load: "always" }),
      distinct_from: approvedEntries(projectPath).map((e) => e.id), // compared above, more closely
    }, {
      automatic: true, check: (e) => { if (!automaticFits(projectPath, e)) { fits = false; throw new Error("no room"); } },
    });
    if (r.outcome !== "saved") return { why: "it looks like one you have" };
    updateRuleFiles(projectPath, () => {});
    return { id: r.entry.id };
  } catch (err) {
    if (!fits) return { why: "the room for automatic rules is full" };
    return { why: `it couldn't be saved: ${(err as Error).message}` };
  }
}

/** The ones in use that nobody has approved. */
export const automaticOnes = (projectPath: string): StoredEntry[] =>
  currentEntries(storeRoot("project", projectPath)).filter(isAutomatic).sort((a, b) => (a.id < b.id ? -1 : 1));

// --- What the person says to them ---

interface Note { id: string; at: string; what: "shown" | "left" | "stopped" | "going" }
const notesPath = (projectPath: string) => join(storeRoot("project", projectPath), AUTOMATIC, "notes.jsonl");
const readNotes = (projectPath: string) => readLines<Note>(notesPath(projectPath));
const note = (projectPath: string, id: string, what: Note["what"], now = Date.now()): void =>
  appendLine(notesPath(projectPath), JSON.stringify({ id, at: new Date(now).toISOString(), what } satisfies Note));

/** Those the person hasn't answered in the review yet. */
export function toLookAt(projectPath: string): StoredEntry[] {
  const left = new Set(readNotes(projectPath).filter((n) => n.what === "left").map((n) => n.id));
  return automaticOnes(projectPath).filter((e) => !left.has(e.id));
}

/** It stays as it is, and the review doesn't bring it up again. */
export const leaveIt = (projectPath: string, e: Entry): void => note(projectPath, e.id, "left");

export const removeIt = (projectPath: string, e: Entry): void => {
  retireEntry(projectPath, "project", e.id, "Removed in the review.");
};

/** Makes it an approved entry with an id of its own, which is shared like the others. */
export function approveIt(projectPath: string, e: StoredEntry, changed?: { title: string; text: string }): StoredEntry {
  const now = changed ? splitWhy(changed.text) : undefined;
  return saveApproved(projectPath, {
    scope: "project", kind: e.kind, title: changed?.title ?? e.title, text: now?.text ?? e.text, details: now ? now.why && `Why: ${now.why}` : e.details,
    load: e.load, evidence: e.evidence, source: e.source,
  }, { id: e.id, entry: e } as Approved).entry;
}

/** Its text with the reason, in the form that a proposal has. */
export const textOf = (e: Entry): string => (e.details.startsWith("Why: ") ? `${e.text}\n${e.details}` : e.text);

// --- How it goes ---

export interface AutomaticRecord { kept: number; of: number; good: boolean }

/**
 * How many of the last ones the user kept: those that were added, and those that they were
 * asked about because something held them back. One that was changed doesn't count as kept.
 */
export function record(projectPath: string, now = Date.now()): AutomaticRecord {
  const { entries } = readStore(storeRoot("project", projectPath));
  const shown = new Map(readNotes(projectPath).filter((n) => n.what === "shown" || n.what === "left").reverse().map((n) => [n.id, Date.parse(n.at)]));
  const same = (a: Entry, b?: Entry) => !!b && oneLine(a.title) === oneLine(b.title) && oneLine(a.text) === oneLine(b.text);
  const added = entries.filter(isAutomatic).flatMap((e): Array<{ at: number; kept: boolean }> => {
    const ended = e.true_until ? Date.parse(`${e.true_until}T12:00:00`) : undefined;
    const since = shown.get(e.id);
    const long = since !== undefined && (ended ?? now) - since >= KEPT_AFTER_DAYS * DAY_MS;
    if (long) return [{ at: since + KEPT_AFTER_DAYS * DAY_MS, kept: true }];
    if (ended === undefined || e.retired_reason === UNUSED) return []; // too early to say
    return [{ at: ended, kept: same(e, entries.find((o) => o.id === e.superseded_by)) }];
  });
  const proposals = new Map(readInbox(projectPath).map((p) => [p.id, p]));
  const asked = readAnswers(projectPath).flatMap((a) => {
    const p = proposals.get(a.id);
    return p?.source === "agent" && !p.change && p.kind !== "safety" && !isPersonalKind(p.kind) ? [{ at: Date.parse(a.at), kept: a.answer === "accepted" && !a.edited }] : [];
  });
  const last = [...added, ...asked].sort((a, b) => a.at - b.at).slice(-LAST);
  const kept = last.filter((x) => x.kept).length;
  return { kept, of: last.length, good: last.length < LAST || kept / last.length >= KEEP_SHARE };
}

const SHOWN_AT_ONCE = 10;

/** For the start of a session: what is new since the last one, for the person. Null if nothing is. */
export function startNotice(projectPath: string, now = Date.now()): string | null {
  const today = localDate(new Date(now));
  if (retireUnused(projectPath, now) > 0) syncRuleFiles(projectPath, today);
  const notes = readNotes(projectPath);
  const seen = new Set(notes.filter((n) => n.what === "shown").map((n) => n.id));
  const fresh = automaticOnes(projectPath).filter((e) => !seen.has(e.id));
  const out: string[] = [];
  if (fresh.length) {
    const first = fresh.slice(0, SHOWN_AT_ONCE);
    out.push(`${PRODUCT} added ${fresh.length === 1 ? "a rule" : `${fresh.length} rules`} from what you said:`,
      ...first.map((e) => `  ${e.id}  ${oneLine(clean(summary(e)))}`),
      ...(fresh.length > first.length ? [`  and ${fresh.length - first.length} more, which come next time`] : []),
      `If ${fresh.length === 1 ? "it is" : "they are"} right, you don't have to do anything. To change or remove ${fresh.length === 1 ? "it" : "one"}: ${howTo("review")}`);
    for (const e of first) note(projectPath, e.id, "shown", now);
  }
  if (automaticIsOn(projectPath)) {
    const r = record(projectPath, now);
    const before = notes.filter((n) => n.what === "stopped" || n.what === "going").at(-1)?.what ?? "going";
    if (r.good !== (before === "going")) {
      note(projectPath, "", r.good ? "going" : "stopped", now);
      out.push(r.good ? `${PRODUCT} adds rules by itself again: you kept ${r.kept} of the last ${r.of}.`
        : `${PRODUCT} asks you about every rule again: you kept only ${r.kept} of the last ${r.of}.`);
    }
  }
  return out.length ? out.join("\n") : null;
}

/** Takes out those that load with certain files and haven't for a long time. Without a log, nothing is known. */
function retireUnused(projectPath: string, now: number): number {
  const old = now - UNUSED_DAYS * DAY_MS;
  const list = automaticOnes(projectPath).filter((e) => e.load === "trigger" && Date.parse(`${e.automatic}T12:00:00`) < old && isCurrent(e, localDate(new Date(now))));
  if (!list.length) return 0;
  const loads = readLoads(projectPath);
  if (!loads.length || Date.parse(loads[0].at) > old) return 0;
  const used = new Set(loads.filter((l) => Date.parse(l.at) >= old).map((l) => l.id));
  const unused = list.filter((e) => !used.has(e.id));
  for (const e of unused) retireEntry(projectPath, "project", e.id, UNUSED);
  return unused.length;
}

/** The same look at them in a terminal. */
export async function lookInTerminal(projectPath: string, io: ReviewIo): Promise<{ stopped: boolean }> {
  const list = toLookAt(projectPath);
  for (const [i, e] of list.entries()) {
    io.print(clean([`\n[${i + 1} of ${list.length}] ${e.id}, added automatically and in use`, e.title, "", indent(textOf(e)), ...(e.paths.length ? ["", `  Applies to: ${e.paths.join(", ")}`] : []), "", `  You said: "${e.evidence.quote}"`, ""].join("\n")));
    for (;;) {
      const key = (await io.ask("[l]eave it  [a]pprove  [e]dit  [r]emove  [q]uit: "))?.trim().toLowerCase();
      if (key === undefined || key === "q" || key === "quit") return { stopped: true };
      try {
        if (key === "l" || key === "leave") leaveIt(projectPath, e);
        else if (key === "r" || key === "remove") { removeIt(projectPath, e); io.print("Removed."); }
        else if (key === "a" || key === "approve") io.print(`Saved as ${approveIt(projectPath, e).id}.`);
        else if (key === "e" || key === "edit") {
          const changed = editEntry(io, { title: e.title, text: textOf(e) });
          if (!changed) continue;
          io.print(`Saved as ${approveIt(projectPath, e, changed).id}.`);
        } else continue;
      } catch (err) { io.print(clean((err as Error).message)); continue; }
      updateRuleFiles(projectPath, io.print);
      break;
    }
  }
  return { stopped: false };
}

export function automaticStatus(projectPath: string): string {
  const on = automaticIsOn(projectPath);
  const list = automaticOnes(projectPath);
  const r = record(projectPath);
  return clean([
    on ? `${PRODUCT} adds rules by itself in this project, from your own words. It still asks about safety rules, about changes to rules you have, and when it isn't sure.`
      : `${PRODUCT} asks you about every rule in this project.`,
    ...(on && !r.good ? [`Right now it asks about every one, because you kept only ${r.kept} of the last ${r.of}. It goes on at ${KEEP_SHARE * 100}%.`] : r.of ? [`You kept ${r.kept} of the last ${r.of}.`] : []),
    ...(list.length ? ["", "Added automatically and in use:", ...list.map((e) => `  ${e.id}  ${e.title}`), "", `To take one out: ${howTo("retire <ID>")}`] : []),
    `They stay on this computer, in ${STORAGE_DIR}/${AUTOMATIC}/, until you approve them.`,
    `To turn this ${on ? "off" : "on"}: ${howTo(`automatic ${on ? "off" : "on"}`)}${on && list.length ? ". The rules above stay until you take them out" : ""}.`,
  ].join("\n"));
}
