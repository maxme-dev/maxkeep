/**
 * Everything a person has approved, for themselves or for a project: the entries, and the
 * decisions and memories from before the entry format, which are only read,
 * replaced or retired. Nothing new is written in the older format.
 */

import { convertDecision, getDecision, listDecisions, markSuperseded, revokeDecision } from "../storage/decisions.js";
import { archiveMemory, deleteMemory, getMemory, listMemories } from "../storage/memory.js";
import type { Decision, Memory } from "../types.js";
import { hasTrigger, KINDS, scopeOf, type Entry, type EntryKind } from "./entry.js";
import { mustFit } from "./rule-files.js";
import { currentEntries, readStore, retireEntry, saveEntry, storeRoot, type SaveInput, type SaveOptions, type StoredEntry } from "./store.js";

export interface Approved {
  id: string;
  kind: EntryKind | "memory";
  title: string;
  text: string;
  details: string;
  enforce?: Entry["enforce"];
  date: string;
  /** Set for an entry in today's format. */
  entry?: StoredEntry;
}

export const fromDecision = (d: Decision): Approved =>
  ({ id: d.id, kind: "decision", title: d.title, text: d.decision, details: d.reasoning, enforce: d.enforce ?? undefined, date: d.date });
export const fromMemory = (m: Memory): Approved =>
  ({ id: m.slug, kind: "memory", title: m.title, text: m.description, details: `${m.keywords.join(" ")} ${m.body}`.trim(), date: m.date });
const fromEntry = (e: StoredEntry): Approved =>
  ({ id: e.id, kind: e.kind, title: e.title, text: e.text, details: e.details, enforce: e.enforce, date: e.created, entry: e });

/** What holds today. `old` replaces the project's own older ones, to add those of a workspace. */
export function approvedEntries(projectPath: string, old?: { decisions: Decision[]; memories: Memory[] }): Approved[] {
  const root = storeRoot("project", projectPath);
  // An entry's id is its own, also against a workspace's. And a crash can come between saving an
  // entry and marking the older one it replaces.
  const taken = new Set(readStore(root).entries.flatMap((e) => [e.id, ...e.supersedes]));
  return [
    ...currentEntries(root).filter((e) => scopeOf(e) === "project").map(fromEntry),
    ...[...(old?.decisions ?? listDecisions(projectPath)).map(fromDecision), ...(old?.memories ?? listMemories(projectPath)).map(fromMemory)]
      .filter((e) => !taken.has(e.id)),
  ];
}

/** The user's own, which hold in every project. */
export const personalEntries = (): Approved[] =>
  currentEntries(storeRoot("personal", "")).filter((e) => scopeOf(e) === "personal").map(fromEntry);

/** In the project, or else the user's own. */
export function findApproved(projectPath: string, id: string): Approved | null {
  const wanted = id.trim().toLowerCase();
  return [...approvedEntries(projectPath), ...personalEntries()].find((e) => e.id.toLowerCase() === wanted) ?? null;
}

export const isPersonalKind = (kind: string): boolean => Object.hasOwn(KINDS, kind) && KINDS[kind as EntryKind].scope === "personal";

/** Whether a proposal of this kind can be about this entry: rules and decisions, what was learned, or the user's own. */
export const sameFamily = (kind: string, e: Approved): boolean => familyOf(kind) === familyOf(e.kind);
const familyOf = (kind: string) => (isPersonalKind(kind) ? "personal" : kind === "rule" || kind === "decision" ? "ruling" : "learned");

const sameStore = (projectPath: string, kind: string): Approved[] => (isPersonalKind(kind) ? personalEntries() : approvedEntries(projectPath));

/** The entries that a proposal of this kind can be about. */
export const entriesLike = (projectPath: string, kind: string): Approved[] =>
  sameStore(projectPath, kind).filter((e) => sameFamily(kind, e));

/**
 * Saves an entry that a person accepted. If `on` is given, it takes the place of
 * that one, or with `how: "update"` corrects it and keeps its id.
 */
export function saveApproved(projectPath: string, input: SaveInput, on?: Approved, how: "replace" | "update" = "replace", opts: Opts = {}): { entry: StoredEntry; warnings: string[] } {
  if (how === "update") {
    if (!on?.entry) throw new Error("Not saved: only an entry in the current format can be updated.");
    const r = saveEntry(projectPath, { ...input, update: on.id }, { ...withLimit(projectPath, opts), approved: true });
    if (r.outcome !== "saved") throw new Error("Not saved: another entry changed at the same time. Try again.");
    return r;
  }
  const replaces = on;
  const older = replaces && !replaces.entry ? replaces : undefined;
  // Without a path it applies everywhere, unless the entry it replaces says when.
  const everywhere = !hasTrigger({ paths: input.paths ?? [], commands: input.commands ?? [], errors: input.errors ?? [] }) && !replaces?.entry;
  const r = saveEntry(projectPath, {
    ...(everywhere ? { load: "always" } : {}),
    ...input,
    ...(replaces?.entry ? { replaces: replaces.id } : {}),
    // The person decided what it is close to, so nothing here asks again.
    ...(older ? { supersedes: [older.id], enforce: input.enforce ?? older.enforce } : {}),
    distinct_from: sameStore(projectPath, input.kind).map((e) => e.id),
  }, { ...withLimit(projectPath, opts), approved: true });
  if (r.outcome !== "saved" && r.outcome !== "exists") throw new Error("Not saved: another entry was added at the same time. Try again.");
  if (older && !opts.dryRun) dropOlder(projectPath, older, `Replaced by ${r.entry.id}.`, r.entry.id);
  return { entry: r.entry, warnings: r.outcome === "saved" ? r.warnings : [] };
}

/** Saves an entry from the older format in this one. A decision that stays a decision keeps its id. */
export function convertApproved(projectPath: string, older: Approved, input: SaveInput, opts: Opts = {}): StoredEntry {
  if (older.kind !== "decision" || input.kind !== "decision") return saveApproved(projectPath, input, older, "replace", opts).entry;
  const save = () => {
    const r = saveEntry(projectPath, {
      ...input, ...(input.paths?.length ? {} : { load: "always" }), distinct_from: approvedEntries(projectPath).map((e) => e.id),
    }, { ...withLimit(projectPath, opts), approved: true, id: older.id });
    if (r.outcome !== "saved" && r.outcome !== "exists") throw new Error("Not saved: another entry was added at the same time. Try again.");
    return r.entry;
  };
  return opts.dryRun ? save() : convertDecision(projectPath, older.id, save);
}

/** Makes an entry load only with files under these paths, and no longer in every session. */
export function givePath(projectPath: string, e: StoredEntry, paths: string[], opts: Pick<SaveOptions, "dryRun"> = {}): StoredEntry {
  const r = saveEntry(projectPath, {
    scope: scopeOf(e), kind: e.kind, title: e.title, evidence: e.evidence, update: e.id, paths, load: "trigger",
  }, { ...opts, approved: true });
  if (r.outcome !== "saved") throw new Error("Not saved: another entry changed at the same time. Try again.");
  return r.entry;
}

type Opts = Pick<SaveOptions, "check" | "dryRun">;
/** Nothing is saved past the limit. A dry run may show it. */
const withLimit = (projectPath: string, opts: Opts): Opts =>
  opts.dryRun ? opts : { check: (e) => { opts.check?.(e); mustFit(projectPath, e); } };

/** Takes a memory that became personal out of the project. */
export const moveOut = (projectPath: string, e: Approved, reason: string): void => dropOlder(projectPath, e, reason);

export function retireApproved(projectPath: string, e: Approved, reason: string): void {
  if (e.entry) retireEntry(projectPath, scopeOf(e.entry), e.id, reason);
  else dropOlder(projectPath, e, reason);
}

function dropOlder(projectPath: string, e: Approved, reason: string, by?: string): void {
  if (e.kind === "memory") {
    const m = getMemory(projectPath, e.id);
    if (!m) return;
    archiveMemory(projectPath, m, reason);
    deleteMemory(projectPath, m.slug, m.type);
  } else if (getDecision(projectPath, e.id)) {
    if (by) markSuperseded(projectPath, e.id, by);
    else revokeDecision(projectPath, e.id, reason);
  }
}
