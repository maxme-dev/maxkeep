/**
 * Offers to turn decisions and memories from the older format into entries, one
 * at a time. A person decides about each. Until then they count as before.
 */

import { approvedEntries, convertApproved, moveOut, retireApproved, saveApproved, type Approved } from "../entries/approved.js";
import { mustMatch, ruleFile, showRuleFile, updateRuleFiles } from "../entries/rule-files.js";
import { isDate } from "../entries/entry.js";
import { personalDetail, type SaveInput } from "../entries/store.js";
import { checkText, clean, oneLine, requireText } from "../tools/save-input.js";
import { makeRoom, splitPaths } from "./make-room.js";
import { chooseLoad, editEntry, indent, saysYes, type ReviewIo } from "./review.js";

export const olderEntries = (projectPath: string): Approved[] => approvedEntries(projectPath).filter((e) => !e.entry);

export interface ConvertReport { converted: number; retired: number; left: number }

const KEYS = { d: "decision", r: "rule", g: "gotcha", p: "preference", l: "lesson" } as const;

export async function convertOlder(projectPath: string, io: ReviewIo): Promise<ConvertReport> {
  const report: ConvertReport = { converted: 0, retired: 0, left: 0 };
  const older = olderEntries(projectPath);
  report.left = older.length;
  if (older.length === 0) return report;
  const memories = older.filter((e) => e.kind === "memory").length;
  const count = [[older.length - memories, "decision", "decisions"], [memories, "memory", "memories"]]
    .filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(" and ");
  if (!saysYes(await io.ask(`\n${count} from an older version can be converted. Go through ${older.length === 1 ? "it" : "them"} now? [y/N] `))) return report;

  all: for (const [i, e] of older.entries()) {
    let now = { title: clean(e.title), text: clean(e.text) };
    const details = clean(e.details);
    const show = () => io.print(describe(e, now, details, i + 1, older.length));
    show();
    // A decision or rule holds for the project. What was learned can also be about the person.
    const kinds = e.kind === "memory" ? "[g]otcha  [r]ule  [d]ecision  [p]reference  [l]esson" : "[d]ecision  [r]ule";
    for (;;) {
      const key = (await io.ask(`Save as: ${kinds}   or: [e]dit  re[t]ire  [s]kip  [q]uit: `))?.trim().toLowerCase();
      if (key === undefined || key === "q" || key === "quit") break all;
      if (key === "s" || key === "skip") break;
      if (key === "e" || key === "edit") {
        const changed = editEntry(io, now);
        if (changed) { now = changed; show(); }
        continue;
      }
      try {
        if (key === "t" || key === "retire") {
          const why = clean((await io.ask("Why? (Enter to go back) ")) ?? "").trim();
          if (!why) continue;
          checkText({ reason: why });
          retireApproved(projectPath, e, oneLine(why));
          report.retired++;
          io.print(`Retired ${e.id}.`);
          updateRuleFiles(projectPath, io.print);
          break;
        }
        if (!Object.hasOwn(KEYS, key) || !kinds.includes(`[${key}]`)) continue;
        const kind = KEYS[key as keyof typeof KEYS];
        if (kind === "preference" || kind === "lesson") {
          requireText(now);
          const load = await chooseLoad(io);
          if (load === null) { io.print("Not saved."); continue; }
          const input: SaveInput = { scope: "personal", kind, ...now, details, load, evidence: evidenceOf(e), ...(isDate(e.date) ? { true_since: e.date } : {}) };
          const room = await makeRoom(projectPath, saveApproved(projectPath, input, undefined, "replace", { dryRun: true }).entry, io);
          if (!room) { io.print("Not saved."); continue; }
          if (room.paths) Object.assign(input, { paths: room.paths, load: "trigger" });
          const file = ruleFile(saveApproved(projectPath, input, undefined, "replace", { dryRun: true }).entry);
          io.print(`\n${showRuleFile(file)}\n`);
          if (!saysYes(await io.ask("Save it? [Y/n] "), true)) { io.print("Not saved."); continue; }
          const { entry } = saveApproved(projectPath, input, undefined, "replace", { check: mustMatch(file) });
          moveOut(projectPath, e, `Moved to your personal rules as ${entry.id}.`);
          io.print(`Saved as ${entry.id}, for every project, and taken out of this one.`);
        } else {
          const paths = await io.ask("Paths it applies to, such as docs/**, separated by commas (Enter for every session): ");
          if (paths === null) break all;
          const input: SaveInput = {
            scope: "project", kind, ...now, details, paths: splitPaths(paths),
            // An unlabelled one becomes advisory. Gotchas have no level.
            enforce: kind === "gotcha" ? undefined : e.enforce ?? "advisory",
            evidence: evidenceOf(e),
            ...(isDate(e.date) ? { true_since: e.date } : {}),
          };
          const room = await makeRoom(projectPath, convertApproved(projectPath, e, input, { dryRun: true }), io);
          if (!room) { io.print("Not saved."); continue; }
          Object.assign(input, room);
          const file = ruleFile(convertApproved(projectPath, e, input, { dryRun: true }));
          io.print(`\n${showRuleFile(file)}\n`);
          if (!saysYes(await io.ask("Save it? [Y/n] "), true)) { io.print("Not saved."); continue; }
          const saved = convertApproved(projectPath, e, input, { check: mustMatch(file) });
          io.print(`Saved as ${saved.id}.`);
        }
        updateRuleFiles(projectPath, io.print);
        report.converted++;
        break;
      } catch (err) { io.print(clean((err as Error).message)); }
    }
  }
  report.left = olderEntries(projectPath).length;
  return report;
}

const evidenceOf = (e: Approved): SaveInput["evidence"] =>
  ({ type: "older-entry", quote: `${e.kind} ${e.id}${e.date ? ` of ${e.date.slice(0, 10)}` : ""}, which kept no quote` });

function describe(e: Approved, now: { title: string; text: string }, details: string, n: number, of: number): string {
  const personal = personalDetail([now.title, now.text, details]);
  return [
    `\n[${n} of ${of}] ${e.kind === "memory" ? "Memory" : "Decision"} ${clean(e.id)}${e.enforce ? `, ${e.enforce}` : ""}${e.date ? `, ${clean(e.date)}` : ""}`,
    now.title,
    "",
    indent(now.text),
    ...(details ? ["", "  Details:", indent(details)] : []),
    ...(personal ? ["", `  (Project memory is meant to be shared, and ${personal}.)`] : []),
    "",
  ].join("\n");
}
