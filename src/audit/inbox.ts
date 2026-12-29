/**
 * The inbox: what the audit or an agent proposed, and the answers a person gave.
 * Both files are only ever added to.
 */

import { chmodSync } from "node:fs";
import { join } from "node:path";
import { STORAGE_DIR } from "../brand.js";
import { appendLine, readSafe } from "../storage/engine.js";
import type { CheckedProposal, Evidence } from "./check-proposals.js";

export interface InboxProposal extends Omit<CheckedProposal, "basis" | "evidence"> {
  id: string;
  /** Who proposed it. Missing means the audit, from before agents could. */
  source?: "audit" | "agent" | "import";
  /** The Claude session the evidence lines point into, or "" if it isn't known. */
  session: string;
  proposedAt: string;
  model?: string;
  /** `unchecked`: nothing shows that the user said it. An agent gave the quote, or it is from an older memory. */
  basis: CheckedProposal["basis"] | "unchecked";
  evidence: Array<Omit<Evidence, "from"> & { from: Evidence["from"] | "agent" | "import" }>;
  /** Where it applies. */
  paths?: string[];
  /** What it does to `target`, the id of an entry. Missing means a new entry. */
  change?: "replace" | "retire";
  target?: string;
  /** Why it wasn't added automatically, where that is turned on. For the person, not for the agent. */
  asks?: string;
}

export interface Answer {
  id: string;
  /** Kind and title, so the same proposal from a later session is recognized. */
  key: string;
  at: string;
  answer: "accepted" | "rejected";
  savedAs?: string;
  edited?: boolean;
}

export const inboxPath = (projectPath: string) => join(projectPath, STORAGE_DIR, "inbox", "proposals.jsonl");
export const answersPath = (projectPath: string) => join(projectPath, STORAGE_DIR, "inbox", "answers.jsonl");

export const readInbox = (projectPath: string) => readLines<InboxProposal>(inboxPath(projectPath));
export const readAnswers = (projectPath: string) => readLines<Answer>(answersPath(projectPath));

export function addToInbox(projectPath: string, proposals: InboxProposal[]): void {
  if (proposals.length === 0) return;
  appendLine(inboxPath(projectPath), proposals.map((p) => JSON.stringify(p)).join("\n"));
  chmodSync(inboxPath(projectPath), 0o600); // quotes from private sessions
}

export const proposalKey = (p: { kind: string; title: string; change?: string }): string =>
  `${p.change ? `${p.change} ` : ""}${p.kind}: ${p.title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim()}`;

/** Rejected before under the same kind and title. Another wording is not recognized. */
export const isRejected = (answers: Answer[], p: { kind: string; title: string; change?: string }): boolean =>
  answers.some((a) => a.answer === "rejected" && a.key === proposalKey(p));

export function readLines<T>(path: string): T[] {
  return readSafe(path).split("\n").flatMap((line) => {
    try { return line.trim() ? [JSON.parse(line) as T] : []; } catch { return []; } // cut off mid-write
  });
}
