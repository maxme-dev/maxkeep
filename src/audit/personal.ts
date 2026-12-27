/**
 * The list that earlier versions put accepted preferences and lessons on, before
 * there was a personal store. Nothing ever loaded it, and nobody chose when its
 * entries should load. So they become proposals again, to be accepted for real.
 */

import { createHash } from "node:crypto";
import { existsSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { STORAGE_DIR } from "../brand.js";
import { storeRoot, withLock } from "../entries/store.js";
import { addToInbox, proposalKey, readInbox, readLines, type InboxProposal } from "./inbox.js";

interface OldEntry { kind: InboxProposal["kind"]; title: string; text: string; reason: string; project: string; acceptedAt: string }

export const oldListPath = () => join(homedir(), STORAGE_DIR, "inbox", "accepted-personal.jsonl");

/** Returns how many were moved to the personal inbox. The list is kept under another name. */
export function moveOldList(): number {
  if (!existsSync(oldListPath())) return 0;
  return withLock(storeRoot("personal", ""), () => {
    // The last line with a title is the one that counted.
    const list = [...new Map(readLines<OldEntry>(oldListPath()).map((e) => [proposalKey(e), e])).values()];
    const known = new Set(readInbox(homedir()).map((p) => p.id));
    const moved = list.map(proposalOf).filter((p) => !known.has(p.id));
    addToInbox(homedir(), moved);
    renameSync(oldListPath(), oldListPath().replace(/\.jsonl$/, `-until-${Date.now()}.jsonl`));
    return moved.length;
  });
}

function proposalOf(e: OldEntry): InboxProposal {
  const [before] = e.reason.split(/(?:^|\n\n)Evidence \(/);
  const why = before.replace(/(?:^|\n\n)Applies to: .*$/s, "").trim();
  const said = [...e.reason.matchAll(/^- You said: "(.*)"$/gm)].map((m) => m[1]);
  return {
    id: `list-${createHash("sha256").update(JSON.stringify(e)).digest("hex").slice(0, 16)}`,
    session: "", proposedAt: e.acceptedAt, kind: e.kind, title: e.title, text: e.text + (why ? `\nWhy: ${why}` : ""),
    ...(said.length
      ? { basis: "user" as const, evidence: said.map((quote) => ({ line: 0, quote, from: "user" as const })) }
      : { basis: "unchecked" as const, evidence: [{ line: 0, quote: `Accepted on ${e.acceptedAt.slice(0, 10)}, without a quote of yours`, from: "agent" as const }] }),
  };
}
