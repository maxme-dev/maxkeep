/**
 * One entry of memory, and the text file it is kept in: a YAML header, then the
 * text agents see, then "## Details", which loads only when asked for.
 *
 * People edit these files by hand, so a mistake in one is reported with what to
 * fix. It is never guessed at, and never read as something weaker than was meant.
 */

import yaml from "js-yaml";

/** What each kind is called in its id, which folder it lives in, and in which store. */
export const KINDS = {
  rule: { prefix: "R", dir: "rules", scope: "project" },
  decision: { prefix: "D", dir: "decisions", scope: "project" },
  gotcha: { prefix: "G", dir: "gotchas", scope: "project" },
  preference: { prefix: "P", dir: "preferences", scope: "personal" },
  lesson: { prefix: "L", dir: "lessons", scope: "personal" },
  fact: { prefix: "L", dir: "facts", scope: "personal" },
} as const;

export type EntryKind = keyof typeof KINDS;
export type EntryScope = "project" | "personal";
export const scopeOf = (e: { kind: EntryKind }): EntryScope => KINDS[e.kind].scope;
export const STATUSES = ["active", "superseded", "archived"] as const;
export const LOADS = ["always", "trigger", "search"] as const;
export const LEVELS = ["required", "advisory"] as const;
/**
 * `agent`: an agent gave the quote, and nothing compared it with the session.
 * `older-entry`: converted from a format that kept no quote; `quote` says what it was.
 */
export const EVIDENCE = ["user", "tool-output", "agent", "older-entry"] as const;

/** Safety rules are applied by the gate, which has its own file. */
export const NOT_AN_ENTRY = "a safety rule belongs in safety/rules.yaml, where the gate reads it";

export interface EntryEvidence { type: (typeof EVIDENCE)[number]; quote: string }
export interface EntrySource { session?: string; commit?: string; pr?: string }

export interface Entry {
  id: string;
  kind: EntryKind;
  title: string;
  status: (typeof STATUSES)[number];
  load: (typeof LOADS)[number];
  /** Rules and decisions only. */
  enforce?: (typeof LEVELS)[number];
  paths: string[];
  commands: string[];
  errors: string[];
  /** Where the decision is recorded, when this entry only points to it. */
  points_to?: string;
  evidence: EntryEvidence;
  source: EntrySource;
  /** Dates are YYYY-MM-DD. */
  created: string;
  last_verified: string;
  /** The day a person accepted it in the review. Missing if they wrote the file themselves. */
  approved?: string;
  /** The day it was added without asking. Its id starts with A, and it stays on this machine. */
  automatic?: string;
  true_since?: string;
  /** Set when it is replaced or retired. */
  true_until?: string;
  /** The last day it holds. */
  expires?: string;
  supersedes: string[];
  superseded_by?: string;
  retired_reason?: string;
  text: string;
  details: string;
  /** Header fields this version doesn't know, kept as they were. */
  extra: Record<string, unknown>;
}

/** The target length of a summary. Longer is a warning, not a refusal. */
export const SUMMARY_TARGET = 400;

/** The first paragraph, which is what agents are shown. */
export const summary = (e: Pick<Entry, "text">): string => e.text.split(/\n\s*\n/, 1)[0].trim();

/** Added without asking, and nobody has approved it since: an approved one gets a new id. */
export const isAutomatic = (e: { id: string }): boolean => e.id.startsWith(`${AUTOMATIC_PREFIX}-`);
export const AUTOMATIC_PREFIX = "A";
export const prefixOf = (e: Pick<Entry, "kind" | "automatic">): string => (e.automatic ? AUTOMATIC_PREFIX : KINDS[e.kind].prefix);

export const takesLevel = (kind: EntryKind): boolean => kind === "rule" || kind === "decision";
export const hasTrigger = (e: Pick<Entry, "paths" | "commands" | "errors">): boolean =>
  e.paths.length + e.commands.length + e.errors.length > 0;

/** Holds today: active, and not past its last day. */
export const isCurrent = (e: Pick<Entry, "status" | "expires">, today: string): boolean =>
  e.status === "active" && (!e.expires || e.expires >= today);

/** The local date, because that is the day the user means. */
export function localDate(d = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) === value;
}

/** Relative, and not outside the project. */
export const isProjectPath = (p: string): boolean => !/^([/\\~]|[a-z]:)|(^|[/\\])\.\.([/\\]|$)/i.test(p);

/** What is wrong with an entry, in words that say how to fix it. Empty when nothing is. */
export function entryProblems(e: Entry): string[] {
  const out: string[] = [];
  const prefix = prefixOf(e);
  if (!new RegExp(`^${prefix}-\\d{3,}$`).test(e.id)) out.push(`id "${e.id}" should look like ${prefix}-001 for ${e.automatic ? "one that was added automatically" : `a ${e.kind}`}`);
  if (e.automatic && scopeOf(e) === "personal") out.push(`a ${e.kind} can't be added automatically`);
  if (e.automatic && e.approved) out.push("it is either automatic or approved, not both");
  if (!e.title) out.push("title is missing");
  if (!e.text && !e.points_to) out.push("the text is missing");
  if (e.enforce && !takesLevel(e.kind)) out.push(`a ${e.kind} has no enforce level; remove it`);
  if (e.points_to && e.kind !== "decision") out.push("only a decision can have points_to");
  if (e.load === "trigger" && !hasTrigger(e)) out.push("load is trigger, but there are no paths, commands or errors");
  if (e.enforce === "required" && e.load !== "always" && e.paths.length + e.commands.length === 0) {
    out.push("a required entry needs paths or commands that say when it applies, or load: always");
  }
  if (!e.evidence.quote) out.push("evidence needs a quote");
  if (e.evidence.type === "tool-output" && e.kind !== "gotcha") out.push("only a gotcha can rest on tool output; the others need the user's words");
  for (const field of ["created", "last_verified", "approved", "automatic", "true_since", "true_until", "expires"] as const) {
    if (e[field] && !isDate(e[field])) out.push(`${field} should be a date such as 2026-12-24`);
  }
  for (const p of e.paths) {
    if (!isProjectPath(p)) out.push(`path "${p}" should be relative to the project`);
  }
  return out;
}

// --- File format ---

const HEADER = ["id", "kind", "title", "status", "load", "enforce", "paths", "commands", "errors", "points_to", "evidence", "source",
  "created", "last_verified", "approved", "automatic", "true_since", "true_until", "expires", "supersedes", "superseded_by", "retired_reason"] as const;

/** Fields without a value are left out. */
export function formatEntry(e: Entry): string {
  const header: Record<string, unknown> = {};
  for (const [key, value] of [...HEADER.map((k) => [k, e[k]] as const), ...Object.entries(e.extra)]) {
    const empty = value === undefined || value === "" || (typeof value === "object" && value !== null && Object.keys(value).length === 0);
    if (!empty) header[key] = value;
  }
  // Lists and evidence each on one line, so a change shows as one changed line.
  const top = yaml.dump(header, { schema: yaml.CORE_SCHEMA, lineWidth: -1, flowLevel: 1 });
  const body = [e.text.trim(), e.details.trim() && `## Details\n\n${e.details.trim()}`].filter(Boolean).join("\n\n");
  return `---\n${top}---\n${body}\n`;
}

/** Throws an Error that says what to fix. */
export function parseEntry(file: string): Entry {
  const m = /^---\n([\s\S]*?)\n---[ \t]*(?:\n([\s\S]*))?$/.exec(file.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"));
  if (!m) throw new Error("the header between two --- lines is missing");
  let raw: unknown;
  try {
    // Every value as text: a commit such as 1234567 or 12e5 is not a number.
    raw = yaml.load(m[1], { schema: yaml.FAILSAFE_SCHEMA });
  } catch (err) {
    throw new Error(`the header is not valid YAML: ${(err as Error).message.split("\n")[0]}`);
  }
  if (!isMap(raw)) throw new Error("the header has no fields");
  const h = raw;

  const words = (key: string, from: Record<string, unknown> = h): string | undefined => {
    const value = from[key];
    if (value === undefined || value === null) return undefined;
    if (typeof value !== "string") throw new Error(`${key} should be a single value`);
    return value.trim() || undefined;
  };
  const text = (key: string, from?: Record<string, unknown>): string | undefined => {
    const value = words(key, from);
    return value === "null" || value === "~" ? undefined : value;
  };
  const list = (key: string): string[] => {
    const value = h[key];
    if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value as string[];
    const one = text(key);
    return one === undefined ? [] : [one];
  };
  const choice = <T extends string>(key: string, options: readonly T[], from?: Record<string, unknown>): T | undefined => {
    const value = text(key, from);
    if (value !== undefined && !options.includes(value as T)) throw new Error(`${key} "${value}" should be ${options.join(", ")}`);
    return value as T | undefined;
  };
  const need = <T>(key: string, value: T | undefined): T => {
    if (value === undefined) throw new Error(`${key} is missing`);
    return value;
  };
  const map = (key: string): Record<string, unknown> => {
    if (h[key] !== undefined && !isMap(h[key]) && text(key) !== undefined) throw new Error(`${key} should hold named values`);
    return isMap(h[key]) ? h[key] : {};
  };

  const body = m[2] ?? "";
  const cut = /^## Details[ \t]*$/m.exec(body);
  const source = map("source");
  if (text("kind") === "safety") throw new Error(NOT_AN_ENTRY);
  const kind = need("kind", choice("kind", Object.keys(KINDS) as EntryKind[]));
  const entry: Entry = {
    id: need("id", text("id")),
    kind,
    title: need("title", words("title")),
    status: need("status", choice("status", STATUSES)),
    load: need("load", choice("load", LOADS)),
    // A level that was left out is the weaker one, as for a new entry. A misspelled one is refused above.
    enforce: choice("enforce", LEVELS) ?? (takesLevel(kind) ? "advisory" : undefined),
    paths: list("paths"),
    commands: list("commands"),
    errors: list("errors"),
    points_to: text("points_to"),
    evidence: { type: need("evidence type", choice("type", EVIDENCE, map("evidence"))), quote: words("quote", map("evidence")) ?? "" },
    source: { session: text("session", source), commit: text("commit", source), pr: text("pr", source) },
    created: need("created", text("created")),
    last_verified: text("last_verified") ?? need("created", text("created")),
    approved: text("approved"),
    automatic: text("automatic"),
    true_since: text("true_since"),
    true_until: text("true_until"),
    expires: text("expires"),
    supersedes: list("supersedes"),
    superseded_by: text("superseded_by"),
    retired_reason: text("retired_reason"),
    text: (cut ? body.slice(0, cut.index) : body).trim(),
    details: cut ? body.slice(cut.index + cut[0].length).trim() : "",
    extra: Object.fromEntries(Object.entries(h).filter(([k]) => !(HEADER as readonly string[]).includes(k))),
  };
  for (const key of ["session", "commit", "pr"] as const) if (entry.source[key] === undefined) delete entry.source[key];
  const problems = entryProblems(entry);
  if (problems.length > 0) throw new Error(problems.join("; "));
  return entry;
}

const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
