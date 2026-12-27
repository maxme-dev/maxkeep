/** What the review asks when a rule would take the every-session rules over their limit. */

import { givePath, retireApproved, type Approved } from "../entries/approved.js";
import { scopeOf, type Entry } from "../entries/entry.js";
import { alwaysLoaded, limitFor, overLimit, ruleFile, showRuleFile, sizeOf, updateRuleFiles } from "../entries/rule-files.js";
import { checkText, clean, oneLine } from "../tools/save-input.js";
import { saysYes, type ReviewIo } from "./review.js";

const count = (n: number) => n.toLocaleString("en-US");

/** Null to cancel. With `paths`, the entry gets those and no longer loads in every session. */
export async function makeRoom(projectPath: string, entry: Entry, io: ReviewIo): Promise<{ paths?: string[] } | null> {
  for (;;) {
    const over = overLimit(projectPath, entry);
    if (!over) return {};
    const others = alwaysLoaded(projectPath, entry);
    io.print([
      `\n${scopeOf(entry) === "personal" ? "Personal rules" : "Rules"} that load in every session get ${count(limitFor(scopeOf(entry)))} characters together. This one needs ${count(over.needs)}, and ${count(over.left)} are left.`,
      ...others.map((e) => `  ${e.id}  ${count(sizeOf(e)).padStart(6)}  ${clean(e.title)}`), "",
    ].join("\n"));
    const key = (await io.ask(`Give [t]his one a path  ${others.length ? "give [a]nother one a path  [d]rop one  " : ""}[c]ancel: `))?.trim().toLowerCase();
    if (key === undefined || key === "c" || key === "cancel") return null;
    if (key === "t" || key === "this") {
      const paths = await askPaths(io);
      if (paths.length) return { paths };
    } else if (others.length && (key === "a" || key === "another" || key === "d" || key === "drop")) {
      const id = (await io.ask(`Which one? (${others.map((e) => e.id).join(", ")}, or Enter to go back) `))?.trim().toLowerCase();
      const other = others.find((e) => e.id.toLowerCase() === id);
      if (!other) continue;
      try {
        if (key.startsWith("a")) await narrow(projectPath, other, io);
        else await drop(projectPath, other, io);
      } catch (err) { io.print(clean((err as Error).message)); }
    }
  }
}

const askPaths = async (io: ReviewIo): Promise<string[]> =>
  splitPaths((await io.ask("Paths it applies to, such as docs/**, separated by commas (Enter to go back): ")) ?? "");

export const splitPaths = (text: string): string[] => clean(text).split(",").map((p) => p.trim()).filter(Boolean);

async function narrow(projectPath: string, e: ReturnType<typeof alwaysLoaded>[number], io: ReviewIo): Promise<void> {
  const paths = await askPaths(io);
  if (!paths.length) return;
  io.print(`\n${showRuleFile(ruleFile(givePath(projectPath, e, paths, { dryRun: true })))}\n`);
  if (!saysYes(await io.ask("Save it? [Y/n] "), true)) return;
  givePath(projectPath, e, paths);
  updateRuleFiles(projectPath, io.print);
  io.print(`Updated ${e.id}.`);
}

async function drop(projectPath: string, e: ReturnType<typeof alwaysLoaded>[number], io: ReviewIo): Promise<void> {
  const why = clean((await io.ask("Why? (Enter to go back) ")) ?? "").trim();
  if (!why) return;
  checkText({ reason: why });
  retireApproved(projectPath, { id: e.id, entry: e } as Approved, oneLine(why));
  updateRuleFiles(projectPath, io.print);
  io.print(`Retired ${e.id}.`);
}
