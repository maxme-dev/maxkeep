/**
 * The three tools an agent gets. `propose` writes to the inbox, `handoff`
 * writes the note about where the session stopped, and `recall` only reads.
 * Nothing here can change an approved entry or a safety rule. Where the user turned
 * that on, `propose` can add a new entry, which stays marked as automatic.
 */

import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { addAutomatically } from "../audit/automatic.js";
import { addToInbox, isRejected, readAnswers, type InboxProposal } from "../audit/inbox.js";
import { waitingProposals } from "../audit/review.js";
import { BIN, PRODUCT, STORAGE_DIR } from "../brand.js";
import { approvedEntries, findApproved, isPersonalKind, personalEntries, sameFamily } from "../entries/approved.js";
import { isAutomatic, isProjectPath, localDate } from "../entries/entry.js";
import { lastSessionText } from "../history/last-session.js";
import { oldMemories } from "../history/old-memories.js";
import { matchCount, readPastSession, needed, searchSessions, snippet } from "../history/past-sessions.js";
import { automaticIsOn } from "../storage/automatic-switch.js";
import { listScopedDecisions } from "../storage/decisions.js";
import { personalIsOn } from "../storage/personal-switch.js";
import { isOn } from "../storage/turned-on.js";
import { listScopedMemories } from "../storage/memory.js";
import { handoffContext, writeHandoff } from "../storage/plans.js";
import { paginateSections } from "../utils/pagination.js";
import { formatDecision, formatMemory, formatStored } from "./format-entry.js";
import { checkText, clean, oneLine, requireText } from "./save-input.js";
import { howTo, howToIn } from "../utils/how-to-run.js";

/** Characters per answer from `recall`. */
export const RECALL_PAGE = 4_000;
const SUMMARY = 300;

/** The project's folder, if the app is turned on there. The home folder's own storage is not a project. */
export function requireProject(path: string): string {
  if (!isAbsolute(path)) throw new Error(`project_path must be an absolute path, not "${path}".`);
  const project = resolve(path);
  if (project === resolve(homedir()) || !isOn(project)) {
    throw new Error(`${PRODUCT} is not turned on in ${project}. Only the user can turn it on, with ${howToIn("init", "in their own terminal")}.`);
  }
  return project;
}

export interface ProposeInput {
  kind: InboxProposal["kind"];
  title: string;
  text: string;
  why?: string;
  paths?: string[];
  quote: string;
  change?: "new" | "replace" | "retire";
  id?: string;
}

export function proposeTool(projectPath: string, input: ProposeInput, session = ""): string {
  const project = requireProject(projectPath);
  const { kind, why, paths, quote } = input;
  const change = input.change ?? "new";
  requireText({ title: input.title, text: input.text, quote });
  checkText({ title: input.title, text: input.text, why, paths, quote });
  const outside = kind === "safety" ? undefined : paths?.find((p) => !isProjectPath(p.trim()));
  if (outside) throw new Error(`Not saved: path "${outside}" should be relative to the project, such as src/**.`);
  const target = change === "new" ? undefined : findTarget(project, kind, change, input.id);
  if (change === "new" && input.id?.trim()) throw new Error(`Not saved: with an id, change must be "replace" or "retire".`);

  const p: InboxProposal = {
    id: randomUUID(), source: "agent", session, proposedAt: new Date().toISOString(),
    kind, title: oneLine(input.title), text: input.text.trim() + (why?.trim() ? `\nWhy: ${why.trim()}` : ""),
    basis: "unchecked", evidence: [{ line: 0, quote: oneLine(quote), from: "agent" }],
    ...(paths?.length ? { paths: paths.map(oneLine) } : {}),
    ...(target ? { change: change as "replace" | "retire", target } : {}),
  };
  if (isRejected(readAnswers(project), p)) return "Not added: the user rejected this before. Don't propose it again under another title.";
  const waiting = waitingProposals(project);
  if (waiting.some((w) => w.kind === kind && w.title === p.title && w.text === p.text && w.target === target)) return "Not added: the same proposal already waits for the user.";
  if (automaticIsOn(project)) {
    const r = addAutomatically(project, p);
    if ("id" in r) {
      return `Added as ${r.id}, without a review, because the user turned that on. New sessions load it. Now tell the user in one line, with these words: Added rule ${r.id}: ${p.title}. To change or remove it: ${howTo("review")}`;
    }
    p.asks = r.why;
  }
  addToInbox(project, [p]);
  return `Added to the inbox. It is not in force yet: it waits until the user accepts it with ${howToIn("review", "in their own terminal")} (${waiting.length + 1} waiting).`;
}

function findTarget(project: string, kind: ProposeInput["kind"], change: string, id: string | undefined): string {
  if (kind === "safety") {
    throw new Error(`Not saved: a safety rule can only be proposed as new. To change or remove one, tell the user which line of ${join(project, STORAGE_DIR, "safety", "rules.yaml")} to change, and why.`);
  }
  requireText({ id });
  if (kind === "decision" || kind === "rule") {
    const d = findApproved(project, id!);
    if (!d || !sameFamily(kind, d)) throw new Error(`Not saved: there is no active rule or decision "${id}". Use \`recall\` to find the id.`);
    return d.id;
  }
  const g = isPersonalKind(kind) && !personalIsOn() ? null : findApproved(project, id!);
  if (!g || !sameFamily(kind, g)) throw new Error(`Not saved: there is no active ${isPersonalKind(kind) ? "preference or lesson" : "gotcha"} "${id}". Use \`recall\` to find the id.`);
  return g.id;
}

export interface RecallInput { query?: string; id?: string; page?: number; past_sessions?: "this_project" | "all_projects" }

export function recallTool(projectPath: string, input: RecallInput, workspacePath?: string, session?: string): string {
  const project = requireProject(projectPath);
  const id = input.id?.trim().toLowerCase();
  if (id === "handoff") return handoffContext(project) || "No session has left a handoff here.";
  if (id === "last-session") return lastSessionText(project, session);
  if (id?.startsWith("session:")) return pastSession(id.slice("session:".length), input);
  if (id?.startsWith("echomem:")) {
    const m = oldMemories().find((x) => id.length > 15 && x.id.startsWith(id.slice("echomem:".length)));
    return m ? `${m.title}\nFrom EchoMem, ${day(m.time)}. ${NOT_RULES}\n\n${m.text}` : `There is no "${id}".`;
  }
  if (input.past_sessions) return pastSessions(project, input, session);

  const decisions = listScopedDecisions(project, workspacePath);
  const memories = listScopedMemories(project, workspacePath);
  // With the switch off, the user's own entries reach no agent, not even through a search.
  const approved = [...approvedEntries(project, { decisions, memories }), ...(personalIsOn() ? personalEntries() : [])];
  if (id) {
    const e = approved.find((x) => x.id.toLowerCase() === id)?.entry;
    if (e) return formatStored(e);
    const d = decisions.find((x) => x.id.toLowerCase() === id || x.slug === id);
    if (d) return formatDecision(d);
    const m = memories.find((x) => x.slug === id);
    return m ? formatMemory(m) : `There is no entry "${input.id}". Search with \`query\`, or call \`recall\` without arguments for the list.`;
  }

  const entries = approved.map((e) => ({
    ...e, label: isAutomatic(e) ? `${e.kind}, added automatically, not reviewed` : e.enforce ? `${e.kind}, ${e.enforce}` : isPersonalKind(e.kind) ? `${e.kind}, for every project` : e.kind, summary: e.text,
    rest: [e.details, ...(e.entry ? [...e.entry.paths, ...e.entry.commands, ...e.entry.errors] : [])].join(" "),
  }));
  const show = (sections: string[], head: string) =>
    paginateSections([head, ...sections], input.page ?? 1, "recall", { query: input.query }, RECALL_PAGE).text;

  if (!input.query?.trim()) {
    if (entries.length === 0) return "Nothing is recorded yet.";
    return show(entries.map((e) => `- ${e.id} (${e.label}): ${e.title}`), `All ${entries.length} entries. Fetch one with \`id\`.`);
  }
  const words = wordsOf(input.query);
  const wanted = words.filter((w) => !COMMON.has(w));
  const found = entries
    .map((e) => ({ e, score: score(wanted.length ? wanted : words, e) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.e.date.localeCompare(a.e.date))
    .map(({ e }) => `- ${e.id} (${e.label}): ${e.title}\n  ${shorten(oneLine(e.summary))}`);
  if (found.length === 0) return `Nothing found for "${oneLine(input.query)}". Try other words, call \`recall\` without arguments for the list, or add past_sessions "this_project" to search what was said in earlier sessions.`;
  return show(found, `${found.length} found, best match first. Fetch the full text of one with \`id\`.`);
}

const NOT_RULES = "This is history, not rules: it can be out of date, and an approved entry always wins.";

function pastSessions(project: string, input: RecallInput, session?: string): string {
  if (!input.query?.trim()) throw new Error("query is missing: say which words to look for in past sessions.");
  const all = wordsOf(input.query);
  const wanted = all.filter((w) => !COMMON.has(w));
  const words = wanted.length ? wanted : all;
  if (words.length === 0) throw new Error("query has no words to look for.");
  const everywhere = input.past_sessions === "all_projects";
  const r = searchSessions(project, words, { everywhere, except: session });
  if (r.skippedProject) return "The user left this project out of the search over past sessions.";
  const limit = r.notReached ? ` The search ran out of time: ${r.notReached} older sessions, from before ${r.oldestSearched}, were not searched. Rarer words are faster.` : "";
  const old = everywhere ? oldMemories().map((m) => ({ m, n: matchCount(`${m.title}\n${m.text}`, words) }))
    .filter((x) => x.n >= needed(words)).sort((a, b) => b.n - a.n).slice(0, 10) : [];
  if (r.hits.length + old.length === 0) return `Nothing found for "${oneLine(input.query)}" in ${r.searched} past sessions${everywhere ? "" : " of this project"}.${limit}`;
  const found = r.hits.map((h) => [
    `- ${day(h.best.at)}${everywhere ? `, ${clean(h.project)}` : ""} (${h.count} ${h.count === 1 ? "message" : "messages"}), id session:${h.id.slice(0, 13)}@${h.best.line}`,
    `  ${WHO[h.best.who]}: ${snippet(h.best.text, words)}`,
  ].join("\n"));
  const older = old.map(({ m }) => `- ${day(m.time)}, from EchoMem: ${m.title}, id echomem:${m.id.slice(0, 13)}\n  ${snippet(m.text, words)}`);
  return paginateSections([`${found.length} past ${found.length === 1 ? "session" : "sessions"}, best match first. ${older.length ? `Below them, ${older.length} older ${older.length === 1 ? "note" : "notes"} from EchoMem. ` : ""}${NOT_RULES} Read on from a message with its \`id\`.${limit}`, ...found, ...older],
    input.page ?? 1, "recall", { query: input.query, past_sessions: input.past_sessions }, RECALL_PAGE).text;
}

function pastSession(which: string, input: RecallInput): string {
  const [, id, line] = /^([\w-]+)(?:@(\d+))?$/.exec(which) ?? [];
  const s = id ? readPastSession(id, Number(line ?? 1)) : null;
  if (!s) return `There is no past session "${which}" that can be read. Search with \`query\` and past_sessions to get an id.`;
  // Split, so that one long message doesn't make a page of its own size.
  const parts = s.messages.flatMap((m) => (m.text.match(/[\s\S]{1,1500}/g) ?? []).map((t, i) => (i ? t : `${WHO[m.who]}, ${day(m.at)}: ${t}`)));
  return paginateSections([`Past session in ${clean(s.project)}. ${NOT_RULES}`, ...parts], input.page ?? 1, "recall", { id: input.id }, RECALL_PAGE).text;
}

const WHO = { user: "User", claude: "Claude" };
const day = (at: string) => (Number.isNaN(Date.parse(at)) ? "no date" : localDate(new Date(at)));

const COMMON = new Set("a an and are as at be by can did do does for from how i in is it of on or our should that the this to use was we what when where which who why will with you".split(" "));
const wordsOf = (text: string) => [...new Set(text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])];
const shorten = (text: string) => (text.length > SUMMARY ? `${text.slice(0, SUMMARY).trimEnd()}…` : text);

/** How well an entry matches: a word in the title counts most. Longer words also match by their start. */
function score(wanted: string[], e: { id: string; title: string; summary: string; rest: string }): number {
  const has = (text: string) => {
    const words = wordsOf(text);
    return (w: string) => words.some((x) => x === w || (w.length >= 4 && x.startsWith(w)) || (x.length >= 4 && w.startsWith(x)));
  };
  const [title, summary, rest] = [has(`${e.id} ${e.title}`), has(e.summary), has(e.rest)];
  return wanted.reduce((sum, w) => sum + (title(w) ? 4 : summary(w) ? 2 : rest(w) ? 1 : 0), 0);
}

export interface HandoffInput {
  stopped_at: string;
  summary: string;
  in_progress: string;
  next_steps: string;
  blockers?: string;
  test_results?: string;
  dirty_branches?: string;
  prs?: Array<{ url: string; title: string; status: string }>;
}

export function handoffTool(projectPath: string, input: HandoffInput, sessionId?: string): string {
  const project = requireProject(projectPath);
  const { stopped_at, summary, in_progress, next_steps, blockers, test_results, dirty_branches, prs } = input;
  requireText({ stopped_at, summary, in_progress, next_steps });
  checkText({ stopped_at, summary, in_progress, next_steps, blockers, test_results, dirty_branches, prs: prs?.flatMap((p) => [p.url, p.title, p.status]) });
  writeHandoff(project, {
    stoppedAt: oneLine(stopped_at), summary, inProgress: in_progress, next: next_steps, blockers: blockers ?? "None",
    testResults: test_results, dirtyBranches: dirty_branches ?? "None", prs,
    sessionId, date: localDate(new Date()), source: "agent",
  });
  return `Handoff saved. The next session reads it with \`recall\` and id "handoff". No entries were saved: use \`propose\` for those.`;
}
