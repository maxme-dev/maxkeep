/**
 * Plain-code check of what the auditor proposes. The model never decides who
 * said something: a quote counts only if it is in the session copy, and only
 * for the speaker found there.
 */

import { findSecret } from "../utils/secrets.js";
import { blockId, type CopyBlock, type Speaker } from "./transcript-copy.js";

export const KINDS = ["rule", "decision", "gotcha", "safety", "preference", "lesson"] as const;
export type Kind = (typeof KINDS)[number];

/** As the auditor gives it: the block's marker, such as B157, and words from it. */
export interface Quote { block: string; quote: string }
/** `why`: the reason given, or for a gotcha what goes wrong. `replaces`: what this entry ends. "" if the session shows none. */
export interface Proposal { kind: Kind; title: string; text: string; why?: string; replaces?: string; evidence: Quote[] }
/** A quote found in the session, with its real line in the session file. */
export interface Evidence { line: number; quote: string; from: Speaker }
export interface CheckedProposal extends Omit<Proposal, "evidence" | "why" | "replaces"> {
  evidence: Evidence[];
  /** `user`: the user confirmed it. `tool-output`: a gotcha shown by a failure and its fix. */
  basis: "user" | "tool-output";
}
export interface CheckResult {
  kept: CheckedProposal[];
  /** With the quotes as given, so a wrong drop can be traced. Left out if there is a secret. */
  dropped: Array<{ title: string; reason: string; kind?: string; text?: string; evidence?: Quote[] }>;
}

const MAX_TOOL_GOTCHAS = 3;
const squash = (s: string) => s.replace(/\s+/g, "");

export function checkProposals(proposals: unknown, blocks: CopyBlock[]): CheckResult {
  const result: CheckResult = { kept: [], dropped: [] };
  const texts = blocks.map((b) => ({ ...b, text: squash(b.text) }));
  let toolGotchas = 0;
  for (const p of Array.isArray(proposals) ? (proposals as Partial<Proposal>[]) : []) {
    const drop = (reason: string) => {
      if (findSecret(JSON.stringify(p) ?? "")) result.dropped.push({ title: "[hidden]", reason });
      else result.dropped.push({ title: String(p?.title ?? "untitled"), reason, kind: p?.kind, text: p?.text, evidence: p?.evidence });
    };
    if (!p?.title?.trim() || !p.text?.trim() || !KINDS.includes(p.kind as Kind) || !Array.isArray(p.evidence)) { drop("missing fields"); continue; }
    if (findSecret([p.title, p.text, p.why, p.replaces, ...p.evidence.map((e) => e?.quote)].join("\n"))) { drop("contains a secret"); continue; }

    const evidence = p.evidence.flatMap((e) => findQuote(e, texts) ?? []);
    if (evidence.length === 0) { drop("no quote found in the session"); continue; }

    const confirmed = evidence.some((e) => e.from === "user");
    if (!confirmed) {
      if (p.kind !== "gotcha") { drop("not confirmed by the user"); continue; }
      const shown = evidence.some((e) => e.from === "result" || e.from === "error");
      if (evidence.length < 2 || !shown) { drop("gotcha without both the failure and the fix"); continue; }
      if (++toolGotchas > MAX_TOOL_GOTCHAS) { drop(`more than ${MAX_TOOL_GOTCHAS} gotchas from tool output`); continue; }
    }
    const text = [p.text.trim(), labeled("Why", p.why), labeled("Replaces", p.replaces)].filter(Boolean).join("\n");
    result.kept.push({ kind: p.kind as Kind, title: p.title.trim(), text, evidence, basis: confirmed ? "user" : "tool-output" });
  }
  return result;
}

const labeled = (label: string, value: unknown): string =>
  typeof value === "string" && value.trim() ? `${label}: ${value.trim()}` : "";

/** Looks in the cited block first; a wrong marker alone doesn't sink a real quote. */
function findQuote(e: Quote | undefined, blocks: CopyBlock[]): Evidence | null {
  const wanted = squash(String(e?.quote ?? ""));
  if (!wanted) return null;
  const cited = blocks.filter((b) => blockId(b.line) === e!.block);
  // "yes" is a full answer in its cited block, but would match anywhere else.
  const hit = cited.find((b) => b.speaker === "user" ? b.text.includes(wanted) : wanted.length >= 8 && b.text.includes(wanted))
    ?? (wanted.length >= 20 ? blocks.find((b) => b.text.includes(wanted)) : undefined);
  return hit ? { line: hit.line, quote: e!.quote, from: hit.speaker } : null;
}
