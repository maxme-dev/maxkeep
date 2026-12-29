/**
 * The two stores of entries, and the rules for what may go into them.
 *
 *   <project>/<storage>/   rules, decisions, gotchas        shared through git
 *   <project>/<storage>/automatic/   added without asking   this machine only
 *   ~/<storage>/           preferences, lessons, facts      this machine only
 *
 * The files are the only record; nothing is cached, so a hand edit counts at
 * once. What is replaced or retired moves to archive/, and nothing is deleted.
 */

import { chmodSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { STORAGE_DIR } from "../brand.js";
import { atomicWrite, readSafe } from "../storage/engine.js";
import { checkText, oneLine, requireText } from "../tools/save-input.js";
import { slugify } from "../utils/slug.js";
import {
  entryProblems, formatEntry, hasTrigger, isAutomatic, isCurrent, isDate, KINDS, localDate, NOT_AN_ENTRY, parseEntry, prefixOf, summary, SUMMARY_TARGET, takesLevel,
  type Entry, type EntryEvidence, type EntryKind, type EntryScope, type EntrySource,
} from "./entry.js";

const ARCHIVE = "archive";
/** Git leaves this folder out. What is retired stays in it too, so that nothing of it is ever shared. */
export const AUTOMATIC = "automatic";

export const storeRoot = (scope: EntryScope, projectPath: string): string =>
  join(scope === "personal" ? homedir() : projectPath, STORAGE_DIR);

export interface StoredEntry extends Entry { file: string }
export interface StoreProblem { file: string; problem: string }

/** Every entry of a store, archived ones included, and the files that need fixing. */
export function readStore(root: string): { entries: StoredEntry[]; problems: StoreProblem[] } {
  const entries: StoredEntry[] = [];
  const problems: StoreProblem[] = [];
  for (const file of entryFiles(root)) {
    const text = readSafe(file);
    if (isOldFormat(text)) continue;
    try {
      const entry = parseEntry(text);
      const dir = basename(dirname(file));
      if (isAutomatic(entry) !== (dir === AUTOMATIC)) throw new Error(`${entry.id} doesn't belong in ${dir}/`);
      if (dir !== ARCHIVE && dir !== AUTOMATIC && dir !== KINDS[entry.kind].dir) throw new Error(`a ${entry.kind} belongs in ${KINDS[entry.kind].dir}/, not ${dir}/`);
      entries.push({ ...entry, file });
    } catch (err) {
      problems.push({ file, problem: (err as Error).message });
    }
  }
  for (const [i, e] of entries.entries()) {
    const twin = entries.findIndex((o) => o.id === e.id);
    if (twin < i) problems.push({ file: e.file, problem: `${e.id} is also the id of ${basename(entries[twin].file)}; give one of them a new id` });
    // A crash can come between writing the new entry and marking the old one.
    const newer = e.status === "active" && entries.find((o) => o !== e && o.supersedes.includes(e.id));
    if (newer) Object.assign(e, { status: "superseded", superseded_by: newer.id });
  }
  return { entries, problems };
}

/** A decision or memory from before this format. Those share the decisions/ and archive/ folders. */
const isOldFormat = (text: string): boolean => {
  const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  return /^slug:/m.test(header) && !/^kind:/m.test(header);
};

/** The entries that hold today. */
export const currentEntries = (root: string, today = localDate()): StoredEntry[] =>
  readStore(root).entries.filter((e) => isCurrent(e, today));

const listFiles = (dir: string, wanted: (name: string) => boolean): string[] => {
  try { return readdirSync(dir).filter(wanted); } catch { return []; }
};

function entryFiles(root: string): string[] {
  const dirs = [...new Set(Object.values(KINDS).map((k) => k.dir as string)), ARCHIVE, AUTOMATIC];
  return dirs.flatMap((dir) =>
    listFiles(join(root, dir), (f) => f.endsWith(".md") && !/^(\.|(readme|index)\.md$)/i.test(f)).sort().map((f) => join(root, dir, f)));
}

// --- Saving ---

export interface SaveInput {
  /** Must be given, so that nobody shares something private by default. */
  scope: EntryScope;
  kind: EntryKind;
  title: string;
  text?: string;
  details?: string;
  load?: Entry["load"];
  enforce?: Entry["enforce"];
  paths?: string[];
  commands?: string[];
  errors?: string[];
  points_to?: string;
  evidence: EntryEvidence;
  source?: EntrySource;
  /** null takes the date away again when updating. */
  expires?: string | null;
  true_since?: string | null;
  /** Correct this entry. What is not given stays as it is. */
  update?: string;
  /** Put a new entry in the place of this one, which goes to the archive. */
  replaces?: string;
  /** Ids from the older format that it takes the place of. */
  supersedes?: string[];
  /** Entries that look alike but are about something else. */
  distinct_from?: string[];
}

export type SaveResult =
  | { outcome: "saved"; entry: StoredEntry; warnings: string[] }
  /** The same title and text is there already. */
  | { outcome: "exists"; entry: StoredEntry }
  /** Nothing saved: say whether to update, replace or keep both. */
  | { outcome: "similar"; entries: StoredEntry[] }
  /** Nothing saved: a person has to approve it first. */
  | { outcome: "needs-review"; reason: string };

export interface SaveOptions {
  /** A person saw exactly this entry and accepted it. */
  approved?: boolean;
  /** Nobody was asked. It gets an id and a folder of its own. */
  automatic?: boolean;
  today?: string;
  /** The id it already has, when a decision in the older format is converted. */
  id?: string;
  /** Gets the entry just before it is written. If this throws, nothing is saved. */
  check?: (entry: Entry) => void;
  /** Return the entry as it would be saved, and write nothing. */
  dryRun?: boolean;
}

/** Saves one entry. Throws, with nothing saved, when the input breaks a rule. */
export function saveEntry(projectPath: string, input: SaveInput, opts: SaveOptions = {}): SaveResult {
  if ((input.kind as string) === "safety") refuse(NOT_AN_ENTRY);
  const kind = KINDS[input.kind];
  if (!kind) refuse(`kind should be ${Object.keys(KINDS).join(", ")}`);
  if (input.scope !== "project" && input.scope !== "personal") refuse("scope is missing: say project or personal");
  if (input.scope !== kind.scope) refuse(`a ${input.kind} is ${kind.scope}, not ${input.scope}`);
  if (input.update && input.replaces) refuse("give update or replaces, not both");
  requireText({ title: input.title, "evidence quote": input.evidence?.quote });

  const today = opts.today ?? localDate();
  const root = storeRoot(input.scope, projectPath);
  return withLock(root, () => {
    const { entries } = readStore(root);
    const old = input.update ?? input.replaces;
    const target = old ? findActive(entries, old) : undefined;
    if (input.update && target!.kind !== input.kind) refuse(`${target!.id} is a ${target!.kind}; to make it a ${input.kind}, use replaces`);

    if (opts.id && entries.some((e) => e.id === opts.id)) refuse(`${opts.id} is already the id of another entry`);
    const entry = build(input, target, input.update ? target!.id : opts.id ?? nextId(root, prefixOf({ kind: input.kind, automatic: opts.automatic ? today : undefined }), entries), today);
    if (opts.automatic) entry.automatic = today;
    // An automatic one that a person only changes keeps its id, and stays automatic.
    else if (opts.approved && !entry.automatic) entry.approved = today;
    checkText({
      title: entry.title, text: entry.text, details: entry.details, "evidence quote": entry.evidence.quote, points_to: entry.points_to,
      paths: entry.paths, commands: entry.commands, errors: entry.errors, source: Object.values(entry.source),
    });
    const wrong = entryProblems(entry);
    if (entry.expires && isDate(entry.expires) && entry.expires < today) wrong.push("expires is in the past");
    if (wrong.length > 0) refuse(wrong.join("; "));
    // Nothing goes into a store that couldn't be read back.
    try { parseEntry(formatEntry(entry)); } catch (err) { refuse((err as Error).message); }

    if (!old) {
      const active = entries.filter((e) => e.status === "active");
      const same = active.find((e) => titleKey(e) === titleKey(entry) && e.kind === entry.kind && oneLine(e.text) === oneLine(entry.text) && e.points_to === entry.points_to);
      if (same) return { outcome: "exists", entry: same };
      const similar = findSimilar(active, entry).filter((e) => !input.distinct_from?.includes(e.id));
      if (similar.length > 0) return { outcome: "similar", entries: similar };
    }
    if (!opts.approved) {
      if (entry.evidence.type === "agent") return { outcome: "needs-review", reason: "an agent gave the quote, and nobody checked it" };
      if (entry.evidence.type === "older-entry") return { outcome: "needs-review", reason: "there is no quote for it" };
      if (entry.evidence.type === "tool-output") return { outcome: "needs-review", reason: "it rests on tool output, not on the user's words" };
      const found = input.scope === "project" ? personalDetail(textsOf(entry)) : null;
      if (found) return { outcome: "needs-review", reason: `project memory is shared, and ${found}` };
    }

    const file = input.update ? target!.file : join(root, opts.automatic ? AUTOMATIC : kind.dir, `${entry.id}-${slugify(entry.title, 60)}.md`);
    opts.check?.(entry);
    // Others don't have the automatic one, and one of their own may have its id.
    if (!opts.dryRun) entry.supersedes = entry.supersedes.filter((id) => !isAutomatic({ id }));
    // The new entry first: after a crash here, readStore still sees what it replaces.
    if (!opts.dryRun) write(file, entry, input.scope);
    if (input.replaces && !opts.dryRun) archive(root, target!, { status: "superseded", superseded_by: entry.id, true_until: today });

    const warnings: string[] = [];
    const length = [...summary(entry)].length;
    if (length > SUMMARY_TARGET) warnings.push(`The first paragraph has ${length} characters; aim for ${SUMMARY_TARGET} and move the rest to details.`);
    return { outcome: "saved", entry: { ...entry, file }, warnings };
  });
}

/** Takes an entry out of use. It stays readable in the archive, with the reason. */
export function retireEntry(projectPath: string, scope: EntryScope, id: string, reason: string, today = localDate()): StoredEntry {
  requireText({ reason });
  checkText({ reason });
  const root = storeRoot(scope, projectPath);
  return withLock(root, () =>
    archive(root, findActive(readStore(root).entries, id), { status: "archived", retired_reason: oneLine(reason), true_until: today }));
}

function refuse(why: string): never {
  throw new Error(`Not saved: ${why}.`);
}

function build(input: SaveInput, target: StoredEntry | undefined, id: string, today: string): Entry {
  const base = input.update ? target : undefined;
  const lines = (given: string[] | undefined, before: string[] | undefined) => [...new Set((given ?? before ?? []).map(oneLine).filter(Boolean))];
  // A replacement applies where the old entry did, and as strictly, unless it says otherwise.
  const triggers = {
    paths: lines(input.paths, target?.paths), commands: lines(input.commands, target?.commands), errors: lines(input.errors, target?.errors),
  };
  const date = (given: string | null | undefined, before: string | undefined) => (given === undefined ? before : given ?? undefined);
  const kept = target && (target.load !== "trigger" || hasTrigger(triggers)) ? target.load : undefined;
  return {
    id,
    kind: input.kind,
    title: oneLine(input.title),
    status: "active",
    load: input.load ?? kept ?? (hasTrigger(triggers) ? "trigger" : "search"),
    enforce: takesLevel(input.kind) ? input.enforce ?? target?.enforce ?? "advisory" : input.enforce,
    ...triggers,
    points_to: input.points_to ?? base?.points_to,
    evidence: { type: input.evidence.type, quote: oneLine(input.evidence.quote) },
    source: input.source ?? base?.source ?? {},
    created: base?.created ?? today,
    automatic: base?.automatic,
    last_verified: today,
    true_since: date(input.true_since, base?.true_since),
    expires: date(input.expires, base?.expires),
    supersedes: base?.supersedes ?? (input.replaces ? [target!.id] : input.supersedes ?? []),
    text: (input.text ?? base?.text ?? "").trim(),
    details: (input.details ?? base?.details ?? "").trim(),
    extra: base?.extra ?? {},
  };
}

function findActive(entries: StoredEntry[], id: string): StoredEntry {
  const found = entries.filter((e) => e.id === id);
  if (found.length === 0) refuse(`there is no entry ${id}`);
  if (found.length > 1) refuse(`${id} is the id of ${found.length} entries; give one of them a new id first`);
  const [e] = found;
  if (e.status === "superseded") refuse(`${id} was already replaced${e.superseded_by ? ` by ${e.superseded_by}` : ""}`);
  if (e.status === "archived") refuse(`${id} was retired`);
  return e;
}

/** One past the highest number in use. File names count too, so a damaged file keeps its id. */
function nextId(root: string, prefix: string, entries: StoredEntry[]): string {
  const names = [...entryFiles(root).map((f) => basename(f)), ...entries.flatMap((e) => [e.id, ...e.supersedes])];
  const used = names.map((n) => Number(new RegExp(`^${prefix}-(\\d+)`).exec(n)?.[1] ?? 0));
  return `${prefix}-${String(Math.max(0, ...used) + 1).padStart(3, "0")}`;
}

function write(file: string, entry: Entry, scope: EntryScope): void {
  atomicWrite(file, formatEntry(entry));
  if (scope === "personal") chmodSync(file, 0o600);
}

function archive(root: string, { file, ...entry }: StoredEntry, change: Partial<Entry>): StoredEntry {
  const done = { ...entry, ...change };
  if (isAutomatic(entry)) {
    write(file, done, "project");
    return { ...done, file };
  }
  const to = join(root, ARCHIVE, basename(file));
  mkdirSync(dirname(to), { recursive: true });
  // Marked in place, then moved: at no point are there two copies or none.
  write(file, done, KINDS[entry.kind].scope);
  renameSync(file, to);
  return { ...done, file: to };
}

// --- Looking alike ---

export const titleKey = (e: Pick<Entry, "title">) => e.title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const COMMON = new Set("the and for not but with that this from are was has have can use when before after into only all any its you your must always never should".split(" "));
export const words = (e: Pick<Entry, "title" | "text">) =>
  new Set((`${e.title} ${summary(e)}`.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? []).filter((w) => !COMMON.has(w)));

/** Entries with the same title, or that share most of their words. The closest three. */
export function findSimilar<T extends Pick<Entry, "title" | "text">>(entries: T[], entry: Pick<Entry, "title" | "text">): T[] {
  const mine = words(entry);
  return entries
    .map((e) => {
      const theirs = words(e);
      const shared = [...theirs].filter((w) => mine.has(w)).length;
      const share = shared / Math.max(1, Math.min(mine.size, theirs.size));
      return { e, score: titleKey(e) === titleKey(entry) ? 2 : shared >= 3 && share >= 0.6 ? share : 0 };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.e);
}

const textsOf = (e: Entry) => [e.title, e.text, e.details, e.evidence.quote, e.points_to, ...e.paths, ...e.commands, ...e.errors];

/**
 * What in these texts points at a person: an email address or a home folder. Names
 * of people and clients can't be told from other words here.
 */
export function personalDetail(texts: Array<string | undefined>): string | null {
  const all = texts.join("\n");
  const mail = [...all.matchAll(/[\w.+-]+@([\w-]+\.)+[a-z]{2,}/gi)].some((m) => !/^(git|no-?reply)@|@(\w+\.)*example\.\w+$/i.test(m[0]));
  if (mail) return "this holds an email address";
  if (/(?:\/Users\/|\/home\/|\\Users\\)(?!(?:runner|ubuntu|node|user|username|you|me|name)\b)\w/i.test(all)) return "this holds a path in someone's home folder";
  return null;
}

// --- One writer at a time ---

const WAIT_MS = 5_000;
const STALE_MS = 30_000;

/** Two sessions saving at once would otherwise take the same id. */
export function withLock<T>(root: string, work: () => T): T {
  const lock = join(root, ".entries.lock");
  mkdirSync(root, { recursive: true });
  for (const start = Date.now(); ;) {
    try {
      mkdirSync(lock); // fails if it is there, on every system
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
    // Saving takes milliseconds, so an old lock was left by a crash.
    const age = Date.now() - (statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (age > STALE_MS) rmSync(lock, { recursive: true, force: true });
    else if (Date.now() - start > WAIT_MS) refuse("another session is saving; try again");
    else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  try {
    return work();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}
