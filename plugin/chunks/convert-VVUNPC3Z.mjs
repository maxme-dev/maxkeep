import {
  chooseLoad,
  editEntry,
  indent,
  makeRoom,
  saysYes,
  splitPaths
} from "./chunk-6I7WVSP7.mjs";
import "./chunk-UZKQGYBY.mjs";
import "./chunk-IG2HWB3L.mjs";
import {
  approvedEntries,
  convertApproved,
  moveOut,
  retireApproved,
  saveApproved
} from "./chunk-3XOZBADA.mjs";
import {
  checkText,
  clean,
  isDate,
  mustMatch,
  oneLine,
  personalDetail,
  requireText,
  ruleFile,
  showRuleFile,
  updateRuleFiles
} from "./chunk-ZJJAU63M.mjs";
import "./chunk-MTXSS2MU.mjs";
import "./chunk-UJZ5ELMS.mjs";
import "./chunk-B5HZIK3A.mjs";
import "./chunk-LEXWVZLY.mjs";
import "./chunk-LNTKUHOU.mjs";
import "./chunk-LMGET7CT.mjs";
import "./chunk-WRAB3NTU.mjs";
import "./chunk-SPPRDQP3.mjs";
import "./chunk-LR3JQIFO.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/audit/convert.ts
var olderEntries = (projectPath) => approvedEntries(projectPath).filter((e) => !e.entry);
var KEYS = { d: "decision", r: "rule", g: "gotcha", p: "preference", l: "lesson" };
async function convertOlder(projectPath, io) {
  const report = { converted: 0, retired: 0, left: 0 };
  const older = olderEntries(projectPath);
  report.left = older.length;
  if (older.length === 0) return report;
  const memories = older.filter((e) => e.kind === "memory").length;
  const count = [[older.length - memories, "decision", "decisions"], [memories, "memory", "memories"]].filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(" and ");
  if (!saysYes(await io.ask(`
${count} from an older version can be converted. Go through ${older.length === 1 ? "it" : "them"} now? [y/N] `))) return report;
  all: for (const [i, e] of older.entries()) {
    let now = { title: clean(e.title), text: clean(e.text) };
    const details = clean(e.details);
    const show = () => io.print(describe(e, now, details, i + 1, older.length));
    show();
    const kinds = e.kind === "memory" ? "[g]otcha  [r]ule  [d]ecision  [p]reference  [l]esson" : "[d]ecision  [r]ule";
    for (; ; ) {
      const key = (await io.ask(`Save as: ${kinds}   or: [e]dit  re[t]ire  [s]kip  [q]uit: `))?.trim().toLowerCase();
      if (key === void 0 || key === "q" || key === "quit") break all;
      if (key === "s" || key === "skip") break;
      if (key === "e" || key === "edit") {
        const changed = editEntry(io, now);
        if (changed) {
          now = changed;
          show();
        }
        continue;
      }
      try {
        if (key === "t" || key === "retire") {
          const why = clean(await io.ask("Why? (Enter to go back) ") ?? "").trim();
          if (!why) continue;
          checkText({ reason: why });
          retireApproved(projectPath, e, oneLine(why));
          report.retired++;
          io.print(`Retired ${e.id}.`);
          updateRuleFiles(projectPath, io.print);
          break;
        }
        if (!Object.hasOwn(KEYS, key) || !kinds.includes(`[${key}]`)) continue;
        const kind = KEYS[key];
        if (kind === "preference" || kind === "lesson") {
          requireText(now);
          const load = await chooseLoad(io);
          if (load === null) {
            io.print("Not saved.");
            continue;
          }
          const input = { scope: "personal", kind, ...now, details, load, evidence: evidenceOf(e), ...isDate(e.date) ? { true_since: e.date } : {} };
          const room = await makeRoom(projectPath, saveApproved(projectPath, input, void 0, "replace", { dryRun: true }).entry, io);
          if (!room) {
            io.print("Not saved.");
            continue;
          }
          if (room.paths) Object.assign(input, { paths: room.paths, load: "trigger" });
          const file = ruleFile(saveApproved(projectPath, input, void 0, "replace", { dryRun: true }).entry);
          io.print(`
${showRuleFile(file)}
`);
          if (!saysYes(await io.ask("Save it? [Y/n] "), true)) {
            io.print("Not saved.");
            continue;
          }
          const { entry } = saveApproved(projectPath, input, void 0, "replace", { check: mustMatch(file) });
          moveOut(projectPath, e, `Moved to your personal rules as ${entry.id}.`);
          io.print(`Saved as ${entry.id}, for every project, and taken out of this one.`);
        } else {
          const paths = await io.ask("Paths it applies to, such as docs/**, separated by commas (Enter for every session): ");
          if (paths === null) break all;
          const input = {
            scope: "project",
            kind,
            ...now,
            details,
            paths: splitPaths(paths),
            // An unlabelled one becomes advisory. Gotchas have no level.
            enforce: kind === "gotcha" ? void 0 : e.enforce ?? "advisory",
            evidence: evidenceOf(e),
            ...isDate(e.date) ? { true_since: e.date } : {}
          };
          const room = await makeRoom(projectPath, convertApproved(projectPath, e, input, { dryRun: true }), io);
          if (!room) {
            io.print("Not saved.");
            continue;
          }
          Object.assign(input, room);
          const file = ruleFile(convertApproved(projectPath, e, input, { dryRun: true }));
          io.print(`
${showRuleFile(file)}
`);
          if (!saysYes(await io.ask("Save it? [Y/n] "), true)) {
            io.print("Not saved.");
            continue;
          }
          const saved = convertApproved(projectPath, e, input, { check: mustMatch(file) });
          io.print(`Saved as ${saved.id}.`);
        }
        updateRuleFiles(projectPath, io.print);
        report.converted++;
        break;
      } catch (err) {
        io.print(clean(err.message));
      }
    }
  }
  report.left = olderEntries(projectPath).length;
  return report;
}
var evidenceOf = (e) => ({ type: "older-entry", quote: `${e.kind} ${e.id}${e.date ? ` of ${e.date.slice(0, 10)}` : ""}, which kept no quote` });
function describe(e, now, details, n, of) {
  const personal = personalDetail([now.title, now.text, details]);
  return [
    `
[${n} of ${of}] ${e.kind === "memory" ? "Memory" : "Decision"} ${clean(e.id)}${e.enforce ? `, ${e.enforce}` : ""}${e.date ? `, ${clean(e.date)}` : ""}`,
    now.title,
    "",
    indent(now.text),
    ...details ? ["", "  Details:", indent(details)] : [],
    ...personal ? ["", `  (Project memory is meant to be shared, and ${personal}.)`] : [],
    ""
  ].join("\n");
}
export {
  convertOlder,
  olderEntries
};
