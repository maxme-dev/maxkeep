/**
 * The files through which approved entries reach Claude Code: one per entry, in
 * .claude/rules/<bin>/. Claude Code loads them itself, at the start of a session
 * or when a file that matches `paths` is opened.
 *
 * They are made from the entries and hold nothing of their own, so they are
 * compared with the entries as a whole each time, and hand edits don't last.
 *
 * Personal entries get theirs in the user's own Claude folder, for every project,
 * while the switch for them is on.
 */

import { chmodSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { FILES, RULE_TAG } from "../brand.js";
import { atomicWrite, readSafe, removeFile } from "../storage/engine.js";
import { applyGitSetting } from "../storage/git-share.js";
import { personalIsOn } from "../storage/personal-switch.js";
import { isOff } from "../storage/turned-on.js";
import { clean } from "../tools/save-input.js";
import { isAutomatic, localDate, scopeOf, summary, type Entry, type EntryScope } from "./entry.js";
import { currentEntries, storeRoot, withLock, type StoredEntry } from "./store.js";
import { howTo } from "../utils/how-to-run.js";

export const rulesDir = (projectPath: string): string => join(projectPath, ".claude", "rules", FILES);
/** Claude Code reads the user's rules from CLAUDE_CONFIG_DIR alone when that is set. */
export const personalRulesDir = (): string => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "rules", FILES);

/** The exact file for an entry, or null if it is only found through recall. */
export function ruleFile(e: Entry): string | null {
  const always = e.load === "always";
  if (!always && (e.load !== "trigger" || e.paths.length === 0)) return null;
  // JSON strings are valid YAML, whatever is in them.
  const header = always ? "" : `---\npaths: [${e.paths.map((p) => JSON.stringify(literalNames(p))).join(", ")}]\n---\n`;
  const text = summary(e) || `${e.title}. Recorded in ${e.points_to}`;
  const level = e.enforce === "required" ? "[required] " : "";
  const until = e.expires ? ` (Until ${e.expires}.)` : "";
  // Cleaned, so that what a person is shown on screen is all there is.
  return clean(`${header}[${RULE_TAG} ${e.id}] ${level}${plain(text)}${until}\n`);
}

/** How the review shows it: each line of the file after a bar. */
export function showRuleFile(file: string | null): string {
  if (file === null) return `  Claude won't load this by itself. It finds it with \`recall\`.`;
  const when = file.startsWith("---\n") ? "when it opens a file under these paths" : "in every session";
  return `  What Claude gets, ${when}:\n${file.replace(/\n$/, "").replace(/^/gm, "  | ")}`;
}

/** The most that the files which load in every session may hold together, in characters. */
export const ALWAYS_LIMIT = 10_000;
/**
 * The same for the personal ones, on top of a project's. It is a limit of its own because
 * a project's files are shared: which of them fit can't depend on who opens the project.
 */
export const PERSONAL_LIMIT = 2_000;
/** The part of a project's that the automatic ones may use, so that they never push out an approved one. */
export const AUTOMATIC_LIMIT = 2_000;
export const limitFor = (scope: EntryScope): number => (scope === "personal" ? PERSONAL_LIMIT : ALWAYS_LIMIT);

export const sizeOf = (e: Entry): number => [...(ruleFile(e) ?? "")].length;
const total = (entries: Entry[]) => entries.reduce((n, e) => n + sizeOf(e), 0);

/** A store's entries that hold today. One of the other store's kinds doesn't count there. */
const current = (scope: EntryScope, projectPath: string, today: string): StoredEntry[] =>
  currentEntries(storeRoot(scope, projectPath), today).filter((e) => scopeOf(e) === scope);

/**
 * The entries that load in every session, without `besides` and what that takes the place of.
 * Automatic ones are left out: they make room for the others by themselves.
 */
export function alwaysLoaded(projectPath: string, besides?: Entry, scope: EntryScope = besides ? scopeOf(besides) : "project"): StoredEntry[] {
  const out = besides ? [besides.id, ...besides.supersedes] : [];
  return current(scope, projectPath, localDate()).filter((e) => e.load === "always" && !isAutomatic(e) && !out.includes(e.id));
}

/** Whether an automatic entry fits, next to the approved ones and the other automatic ones. */
export function automaticFits(projectPath: string, entry: Entry): boolean {
  if (entry.load !== "always") return true;
  const others = total(current("project", projectPath, localDate()).filter((e) => isAutomatic(e) && e.load === "always" && e.id !== entry.id));
  return others + sizeOf(entry) <= AUTOMATIC_LIMIT && total(alwaysLoaded(projectPath)) + others + sizeOf(entry) <= ALWAYS_LIMIT;
}

/** Set if saving this entry would pass the limit. Making what is there smaller is always allowed. */
export function overLimit(projectPath: string, entry: Entry): { needs: number; left: number } | null {
  if (entry.load !== "always") return null;
  const needs = sizeOf(entry);
  const others = total(alwaysLoaded(projectPath, entry));
  const limit = limitFor(scopeOf(entry));
  if (others + needs <= limit || others + needs <= total(alwaysLoaded(projectPath, undefined, scopeOf(entry)))) return null;
  return { needs, left: Math.max(0, limit - others) };
}

/** For SaveOptions. */
export function mustFit(projectPath: string, entry: Entry): void {
  if (overLimit(projectPath, entry)) {
    throw new Error(`Not saved: rules that load in every session would pass ${limitFor(scopeOf(entry))} characters together. Retire one, or give one a path.`);
  }
}

export class ChangedError extends Error {}

/** For SaveOptions: refuses to save an entry whose file is not the one that was shown. */
export const mustMatch = (shown: string | null) => (e: Entry): void => {
  if (ruleFile(e) !== shown) throw new ChangedError("Not saved: something changed since this was shown. Look at it again.");
};

/**
 * The files there should be, by id, and the entries that get none because the limit is
 * reached. While the app is turned off here, there should be no files.
 */
export const wantedFiles = (projectPath: string, today = localDate()): Wanted =>
  isOff(projectPath) ? { wanted: new Map(), leftOut: [] } : choose(current("project", projectPath, today), ALWAYS_LIMIT);

/** The same for the personal ones. */
export const wantedPersonalFiles = (today = localDate()): Wanted =>
  personalIsOn() ? choose(current("personal", "", today), PERSONAL_LIMIT) : { wanted: new Map(), leftOut: [] };

interface Wanted { wanted: Map<string, string>; leftOut: string[] }

function choose(entries: StoredEntry[], limit: number): Wanted {
  const wanted = new Map<string, string>();
  const leftOut: string[] = [];
  let used = 0;
  // Approved ones first, of those the required ones, then the oldest, so that a new one doesn't push others out.
  const order = (e: Entry) => `${isAutomatic(e) ? 1 : 0} ${e.enforce === "required" ? 0 : 1} ${e.created} ${e.id}`;
  for (const e of entries.sort((a, b) => (order(a) < order(b) ? -1 : 1))) {
    const file = ruleFile(e);
    if (file === null || wanted.has(e.id)) continue;
    if (e.load === "always") {
      if (used + sizeOf(e) > limit) { leftOut.push(e.id); continue; }
      used += sizeOf(e);
    }
    wanted.set(e.id, file);
  }
  return { wanted, leftOut: leftOut.sort() };
}

/**
 * Makes the folder match the entries that hold today. Files with other names are left alone.
 * Returns the ids of the files that changed, and of the entries that got none because the
 * limit was reached. That takes an entry written by hand: the review doesn't save one.
 */
export function syncRuleFiles(projectPath: string, today = localDate()): { written: string[]; removed: string[]; leftOut: string[] } {
  const dir = rulesDir(projectPath);
  return withLock(storeRoot("project", projectPath), () => {
    const { wanted, leftOut } = wantedFiles(projectPath, today);
    if (!isOff(projectPath)) applyGitSetting(projectPath); // before the first file, so that none shows up in git with the setting off
    const { written, removed } = writeFiles(dir, wanted, PROJECT_FILE);
    if (written.length) applyGitSetting(projectPath); // now that the folder is there
    return { written, removed, leftOut };
  });
}

/** The same for the personal ones. With the switch off, it only takes files away. */
export function syncPersonalFiles(today = localDate()): { written: string[]; removed: string[]; leftOut: string[] } {
  const dir = personalRulesDir();
  if (!personalIsOn() && ownFiles(dir, PERSONAL_FILE).length === 0) return { written: [], removed: [], leftOut: [] };
  return withLock(storeRoot("personal", ""), () => {
    const { wanted, leftOut } = wantedPersonalFiles(today);
    const done = writeFiles(dir, wanted, PERSONAL_FILE);
    for (const id of done.written) chmodSync(join(dir, `${id}.md`), 0o600);
    return { ...done, leftOut };
  });
}

function writeFiles(dir: string, wanted: Map<string, string>, own: RegExp): { written: string[]; removed: string[] } {
  const removed = ownFiles(dir, own).filter((id) => !wanted.has(id));
  for (const id of removed) removeFile(join(dir, `${id}.md`));
  const written = [...wanted.keys()].filter((id) => readSafe(join(dir, `${id}.md`)) !== wanted.get(id)).sort();
  for (const id of written) atomicWrite(join(dir, `${id}.md`), wanted.get(id)!);
  return { written, removed };
}

/** The same, for after a save. That has already happened, so a failure here is only reported. */
export function updateRuleFiles(projectPath: string, print: (text: string) => void): void {
  // The home folder's own storage is the personal one, and no project.
  if (resolve(projectPath) !== resolve(homedir())) update(`.claude/rules/${FILES}/`, ALWAYS_LIMIT, () => syncRuleFiles(projectPath), print);
  update(personalRulesDir(), PERSONAL_LIMIT, syncPersonalFiles, print);
}

function update(folder: string, limit: number, sync: () => { leftOut: string[] }, print: (text: string) => void): void {
  try {
    const { leftOut } = sync();
    if (leftOut.length) print(`Not loaded, because rules for every session may hold ${limit} characters together: ${leftOut.join(", ")}. Give one a path or retire one.`);
  } catch (err) {
    print(`The rule files in ${folder} are not up to date: ${(err as Error).message}\nFix that, then run \`${howTo("review")}\` again.`);
  }
}

const PROJECT_FILE = /^([RDGA]-\d{3,})\.md$/;
const PERSONAL_FILE = /^([PL]-\d{3,})\.md$/;

function ownFiles(dir: string, own: RegExp): string[] {
  try { return readdirSync(dir).flatMap((f) => own.exec(f)?.[1] ?? []).sort(); } catch { return []; }
}

/**
 * In a pattern, [id] means "i or d". As a whole name, such as app/[id]/page.tsx, it is
 * a folder or file called that. A [ that is never closed would make the pattern match nothing.
 */
function literalNames(path: string): string {
  return path.split("/").map((name) => {
    const isName = /^\[\[?(\.\.\.)?[\w-]+\]\]?(\.\w+)*$/.test(name) && !/^\[\w-\w\]/.test(name);
    if (isName) return name.replace(/[[\]]/g, "\\$&");
    return name.replace(/\\.|\[[^\]]+\]|\[/g, (m) => (m === "[" ? "\\[" : m));
  }).join("/");
}

/** Claude Code replaces @file with that file, and drops HTML comments. Neither happens to these. */
const plain = (text: string): string =>
  text.split(/(`+[^`]+`+)/).map((part, i) => (i % 2 ? part : part.replace(/(^|\s)(@[^\s`]*[^\s`.,;:!?)])/g, "$1`$2`").replace(/<!--/g, "\\<!--"))).join("");
