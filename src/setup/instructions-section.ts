/**
 * The block that older versions wrote into a user's CLAUDE.md or AGENTS.md.
 * Nothing writes it any more: this finds it, so that `init` can offer to
 * remove it. Only text between both markers is ours.
 */

import { FILES } from "../brand.js";

export const SECTION_START = `<!-- ${FILES}:start -->`;
export const SECTION_END = `<!-- ${FILES}:end -->`;

/** Where the block is, or null unless both markers are there. */
export function findBlock(content: string): { start: number; end: number } | null {
  const start = content.indexOf(SECTION_START);
  const end = start === -1 ? -1 : content.indexOf(SECTION_END, start);
  return end === -1 ? null : { start, end: end + SECTION_END.length };
}

/** The text without the block and the blank lines that came with it. */
export function removeBlock(content: string, block: { start: number; end: number }): string {
  const before = content.slice(0, block.start);
  const after = content.slice(block.end);
  if (after.trim()) return before + (before === "" || before.endsWith("\n") ? after.replace(/^(?:[ \t]*\r?\n)+/, "") : after);
  return before.trim() ? before.trimEnd() + (content.includes("\r\n") ? "\r\n" : "\n") : "";
}
