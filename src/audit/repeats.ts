/**
 * Whether something is written down already: in an entry, or in a file that gives Claude
 * instructions or notes. It compares words, so it can miss one and can find one too many.
 */

import { readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { FILES, OTHER_MEMORY } from "../brand.js";
import { words } from "../entries/store.js";
import { memoryFolders } from "../history/past-sessions.js";
import { readSafe } from "../storage/engine.js";

/** Also "price" and "prices", or "indent" and "indented". */
export const sameWord = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

/** Whether a text already says it: it holds most of the rule's words, or the rule holds nearly all of the text's. */
export function says(text: { title: string; text: string }, rule: { title: string; text: string }): boolean {
  const mine = words(rule), theirs = words(text);
  const shared = [...mine].filter((w) => [...theirs].some((t) => sameWord(t, w))).length;
  return shared > 0 && shared >= Math.min(3, mine.size) && (shared / mine.size >= 0.6 || shared / theirs.size >= 0.8);
}

const MOST_FILES = 300, LARGEST_FILE = 200_000;

/** The file with instructions or notes for Claude that already says this, by its name. Null if there is none. */
export function alreadyIn(projectPath: string, rule: { title: string; text: string }): string | null {
  const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  const single = [["CLAUDE.md"], ["CLAUDE.local.md"], ["AGENTS.md"], [".claude", "CLAUDE.md"]].map((f) => ({ path: join(projectPath, ...f), name: f.join("/") }));
  const files = [
    ...single, { path: join(config, "CLAUDE.md"), name: "your own CLAUDE.md" },
    ...markdownIn(join(projectPath, ".claude", "rules")).map((path) => ({ path, name: "a file in .claude/rules" })),
    ...memoryFolders(projectPath).flatMap(markdownIn).map((path) => ({ path, name: "Claude's own memory" })),
    ...OTHER_MEMORY.flatMap((d) => markdownIn(join(projectPath, d)).map((path) => ({ path, name: `${d}/` }))),
  ];
  for (const { path, name } of files) {
    if ((statSync(path, { throwIfNoEntry: false })?.size ?? Infinity) > LARGEST_FILE) continue;
    // One paragraph or list item at a time: a whole file holds the words of anything.
    if (readSafe(path).split(/\n\s*\n|\n(?=\s*(?:[-*+]|\d+[.)])\s|#)/).some((part) => says({ title: "", text: part.replace(/\n/g, " ") }, rule))) return name;
  }
  return null;
}

/** The app's own rule files are left out: their entries are compared themselves. */
function markdownIn(dir: string, depth = 0): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).flatMap((f) => {
      const path = join(dir, f.name);
      if (f.isDirectory()) return depth < 4 && f.name !== FILES ? markdownIn(path, depth + 1) : [];
      return f.isFile() && f.name.endsWith(".md") ? [path] : [];
    }).slice(0, MOST_FILES);
  } catch { return []; }
}
