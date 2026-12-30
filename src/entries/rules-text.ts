/**
 * The approved rules as one text, for apps that don't load the rule files
 * themselves. It is made from those same files, so a person approves one wording.
 */

import { wantedFiles, wantedPersonalFiles } from "./rule-files.js";

/**
 * How much of it there may be, in bytes. Codex cuts the middle out of what a hook
 * says after about 10,000 (seen on codex-cli 0.180), so a rule could go missing
 * without a word. What doesn't fit is named instead.
 */
export const TEXT_LIMIT = 9_000;

/** `taken`: bytes that something else in the same message needs. */
export function rulesAsText(projectPath: string, taken = 0): string {
  const always: string[] = [];
  const forPaths: string[] = [];
  const leftOut: string[] = [];
  let left = TEXT_LIMIT - taken;
  const add = (to: string[], id: string, line: string) => {
    const size = Buffer.byteLength(line) + 1;
    if (size > left) { leftOut.push(id); return; }
    left -= size;
    to.push(line);
  };

  const stores = [wantedFiles(projectPath), wantedPersonalFiles()];
  const files = stores.flatMap(({ wanted }) => [...wanted].map(([id, file]) => ({ id, ...split(file) })));
  // The ones for every session first: those have to be there from the start.
  for (const { id, paths, text } of files) if (!paths) add(always, id, `- ${text}`);
  for (const { id, paths, text } of files) if (paths) add(forPaths, id, `- For ${paths.join(", ")}: ${text}`);
  leftOut.push(...stores.flatMap((s) => s.leftOut));

  const parts: string[] = [];
  if (always.length) parts.push(`Rules the user approved. Follow them in the whole session:\n${always.join("\n")}`);
  if (forPaths.length) parts.push(`Rules the user approved for certain files. Follow each one when you read or change a file that matches:\n${forPaths.join("\n")}`);
  if (leftOut.length) parts.push(`${leftOut.length} more approved ${leftOut.length === 1 ? "rule" : "rules"} did not fit here. Use \`recall\` to find those for a file or subject before you work on it. ${leftOut.slice(0, 40).join(", ")}${leftOut.length > 40 ? " and others" : ""}.`);
  return parts.join("\n\n");
}

/** Takes a rule file apart again. See ruleFile() for how it is made. */
function split(file: string): { paths: string[] | null; text: string } {
  const m = /^---\npaths: (\[.*\])\n---\n/.exec(file);
  const text = file.slice(m?.[0].length ?? 0).trim().replace(/\n/g, "\n  ");
  return { paths: m && (JSON.parse(m[1]) as string[]).map((p) => p.replace(/\\([[\]])/g, "$1")), text };
}
