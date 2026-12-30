import {
  readLoads
} from "./chunk-JQ3R7ONK.mjs";
import {
  approvedEntries,
  findApproved
} from "./chunk-P5A45SAK.mjs";
import {
  clean,
  isAutomatic,
  isCurrent,
  localDate,
  personalIsOn,
  personalRulesDir,
  readStore,
  ruleFile,
  rulesDir,
  scopeOf,
  showRuleFile,
  storeRoot
} from "./chunk-WNF3V5W2.mjs";
import {
  isOff,
  trusts,
  whyNotOn
} from "./chunk-2WDNZVLR.mjs";
import {
  howTo
} from "./chunk-QQWBCUXM.mjs";
import {
  FILES,
  PRODUCT
} from "./chunk-YAFGQ22W.mjs";

// src/tools/rules.ts
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";
var SOURCE = {
  user: "your words",
  "tool-output": "tool output",
  agent: "a quote from an agent, not checked against the session",
  "older-entry": "converted from the older format, which kept no quote"
};
var WHY = {
  session_start: "a session started",
  path_glob_match: "Claude opened",
  compact: "a long session was shortened"
};
var SHOWN_LOADS = 5;
var localTime = (at) => {
  const d = new Date(at);
  return `${localDate(d)} ${d.toTimeString().slice(0, 5)}`;
};
var whyLoaded = (l) => `${WHY[l.why] ?? l.why}${l.file ? ` ${l.file}` : ""}`;
var cap = (s) => s[0].toUpperCase() + s.slice(1);
var approval = (e) => isAutomatic(e) ? `added automatically ${e.automatic}, not reviewed` : e.approved ? `approved ${e.approved}` : "no approval recorded";
var applies = (e) => [["Files", e.paths], ["Commands", e.commands], ["Errors", e.errors]].filter(([, v]) => v.length).map(([k, v]) => `${k}: ${v.join(", ")}`);
var isOwn = (e) => scopeOf(e) === "personal";
var filePath = (projectPath, e) => join(isOwn(e) ? personalRulesDir() : rulesDir(projectPath), `${e.id}.md`);
var noFile = (projectPath, e) => isOwn(e) && !personalIsOn() ? `Not loaded: personal rules are turned off. To turn them on: ${howTo("personal on")}` : !isOwn(e) && isOff(projectPath) ? "Not loaded: turned off here." : `Not loaded: it has no rule file. \`${howTo("review")}\` writes it, or says why not.`;
function listRules(projectPath, today = localDate()) {
  const { entries, problems } = readStore(storeRoot("project", projectPath));
  const current = entries.filter((e) => isCurrent(e, today) && !isOwn(e));
  const mine = readStore(storeRoot("personal", projectPath));
  const own = mine.entries.filter((e) => isCurrent(e, today) && isOwn(e));
  const older = approvedEntries(projectPath).filter((e) => !e.entry);
  const loads = readLoads(projectPath);
  const last = new Map([...loads, ...readLoads(homedir())].map((l) => [l.id, l.at]));
  const loaded = (e) => {
    if (!existsSync(filePath(projectPath, e))) return noFile(projectPath, e);
    const at = last.get(e.id);
    return at ? `Last loaded ${localTime(at)}.` : "No load logged.";
  };
  const row = (e, byItself2) => [
    `  ${e.id}  ${e.title}${e.enforce === "required" ? " [required]" : ""}`,
    ...[...applies(e), `${cap(SOURCE[e.evidence.type])}, ${approval(e)}.${e.expires ? ` Until ${e.expires}.` : ""}`, ...byItself2 ? [loaded(e)] : []].map((l) => `         ${l}`)
  ].join("\n");
  const group = (title, list, loads2 = true) => list.length ? [`${title}
${list.sort((a, b) => a.id < b.id ? -1 : 1).map((e) => row(e, loads2)).join("\n")}`] : [];
  const byItself = current.filter((e) => ruleFile(e) !== null);
  const blocks = [
    ...group("In every session:", byItself.filter((e) => e.load === "always")),
    ...group("When Claude opens certain files:", byItself.filter((e) => e.load !== "always")),
    ...group("Only when Claude looks it up with `recall`, which isn't logged:", current.filter((e) => ruleFile(e) === null), false),
    ...older.length ? [`In the older format, which Claude doesn't load by itself. \`${howTo("review")}\` converts them:
${older.map((e) => `  ${e.id}  ${e.title}`).join("\n")}`] : [],
    ...problems.length ? [`Not in use until you fix the file:
${problems.map((p) => `  ${relative(projectPath, p.file)}: ${p.problem}`).join("\n")}`] : []
  ];
  if (!blocks.length) blocks.push(`No approved rules. Agents propose them, and you accept them with \`${howTo("review")}\`.`);
  blocks.push(
    ...group("Yours, in every session of every project:", own.filter((e) => ruleFile(e) !== null && e.load === "always")),
    ...group("Yours, when Claude opens certain files in any project:", own.filter((e) => ruleFile(e) !== null && e.load !== "always")),
    ...group(`Yours, only when Claude looks it up with \`recall\`${personalIsOn() ? "" : ", which needs personal rules turned on"}:`, own.filter((e) => ruleFile(e) === null), false),
    ...mine.problems.length ? [`Yours, not in use until you fix the file:
${mine.problems.map((p) => `  ${p.file}: ${p.problem}`).join("\n")}`] : []
  );
  if (byItself.length) {
    blocks.push(loads.length ? `The log of loads on this machine starts ${localTime(loads[0].at)}.` : `No loads are logged on this machine yet. If you turned this project on before the log existed, run \`${howTo("init")}\` once.`);
  }
  if (!trusts(projectPath)) blocks.unshift(`${whyNotOn(projectPath)}
Claude Code loads the rule files in .claude/rules/${FILES}/ all the same.`);
  else if (isOff(projectPath)) blocks.unshift(`${PRODUCT} is turned off here. To turn it on again: ${howTo("init")}`);
  if (current.length + own.length) blocks.push(`More about one: ${howTo("rules <ID>")}. To take one out: ${howTo("retire <ID>")}`);
  return clean(blocks.join("\n\n"));
}
function showRule(projectPath, id, today = localDate()) {
  const wanted = id.trim().toLowerCase();
  const { entries } = readStore(storeRoot(/^[pl]-\d+$/.test(wanted) ? "personal" : "project", projectPath));
  const show = (file2) => {
    const inside = relative(projectPath, file2);
    return inside.startsWith("..") ? file2 : inside;
  };
  const e = entries.find((x) => x.id.toLowerCase() === wanted);
  if (!e) {
    const old = findApproved(projectPath, id);
    return old && clean([
      `${old.id}  ${old.title}`,
      `${cap(old.kind)} in the older format, from ${old.date.slice(0, 10)}. It kept no quote or approval.`,
      old.text,
      ...old.details ? [old.details] : [],
      `Claude doesn't load it by itself. \`${howTo("review")}\` converts it.`
    ].join("\n\n"));
  }
  const named = (other) => {
    const o = entries.find((x) => x.id === other);
    return o ? `${other} (${o.title})` : other;
  };
  const current = isCurrent(e, today);
  const state = current ? "in use" : e.status === "superseded" ? `replaced${e.superseded_by ? ` by ${named(e.superseded_by)}` : ""}` : e.status === "archived" ? "retired" : `expired, the last day was ${e.expires}`;
  const history = [
    `${e.created}  Created`,
    ...e.approved ? [`${e.approved}  ${e.approved === e.created ? "Approved" : "Last approved"}`] : isAutomatic(e) ? ["Added automatically. Nobody has reviewed it, and git leaves it out."] : ["No approval is recorded, so somebody wrote the file by hand."],
    ...e.supersedes.length ? [`Took the place of ${e.supersedes.map(named).join(", ")}`] : [],
    ...e.true_until && !current ? [`${e.true_until}  ${cap(state)}${e.retired_reason ? `: ${e.retired_reason}` : ""}`] : [],
    ...e.expires && current ? [`${e.expires}  Last day`] : []
  ];
  const from = Object.entries(e.source).map(([k, v]) => `${k} ${v}`).join(", ");
  const file = current ? ruleFile(e) : null;
  const written = file !== null && existsSync(filePath(projectPath, e));
  const loads = readLoads(isOwn(e) ? homedir() : projectPath).filter((l) => l.id === e.id).reverse();
  const section = (title, lines) => lines.length ? [`${title}
${lines.map((l) => `  ${l}`).join("\n")}`] : [];
  return clean([
    `${e.id}  ${e.title}
${cap(e.kind)}${e.enforce ? `, ${e.enforce}` : ""}, ${state}.`,
    ...section("Text:", [e.text, e.details].filter(Boolean).join("\n\n").split("\n")),
    ...section("Recorded in:", e.points_to ? [e.points_to] : []),
    ...section("Applies to:", applies(e)),
    ...section(`Why it is here, from ${SOURCE[e.evidence.type]}:`, [`"${e.evidence.quote}"`, ...from ? [`From ${from}`] : []]),
    ...section("History:", history),
    ...current ? [showRuleFile(file).trimStart()] : [],
    ...section(loads.length ? `Loads in the log: ${loads.length}` : "Loads:", [
      ...file !== null && !written ? [noFile(projectPath, e)] : file !== null && !loads.length ? ["No load logged."] : [],
      ...loads.slice(0, SHOWN_LOADS).map((l) => `${localTime(l.at)}  ${whyLoaded(l)}`),
      ...loads.length > SHOWN_LOADS ? [`and ${loads.length - SHOWN_LOADS} earlier`] : []
    ]),
    ...section("Files:", [show(e.file), ...written ? [show(filePath(projectPath, e))] : []])
  ].join("\n\n"));
}

export {
  localTime,
  whyLoaded,
  listRules,
  showRule
};
