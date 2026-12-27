/** `log`: which rules Claude Code loaded, and what the gate blocked or asked about. Newest first. Only reads. */

import { BIN } from "../brand.js";
import { readLoads, type RuleLoad } from "../storage/load-log.js";
import { readWorklog } from "../storage/worklog.js";
import { localTime, whyLoaded } from "./rules.js";
import { clean, oneLine } from "./save-input.js";
import { howTo } from "../utils/how-to-run.js";

export const SHOWN = 30;

interface Row { at: number; what: "loaded" | "blocked" | "asked"; text: string; reason?: string }

export function showLog(projectPath: string, limit = SHOWN): string {
  const rows = [...loadRows(readLoads(projectPath)), ...gateRows(projectPath)].sort((a, b) => b.at - a.at);
  if (!rows.length) {
    return `Nothing is logged on this machine yet. If you turned this project on before the log existed, run \`${howTo("init")}\` once.`;
  }
  const out = rows.slice(0, limit).map((r) => {
    const start = `${localTime(r.at)}  ${r.what.padEnd(9)}`;
    return [start + shown(r.text), ...(r.reason ? [" ".repeat(start.length) + shown(r.reason)] : [])].join("\n");
  });
  if (rows.length > limit) out.push(`\n${rows.length - limit} earlier. To see more: ${howTo(`log --limit ${Math.min(rows.length, limit * 10)}`)}`);
  return out.join("\n");
}

const shown = (text: string) => clean(oneLine(text));

/** Rules that loaded together, such as at the start of a session, are one row. */
function loadRows(loads: RuleLoad[]): Row[] {
  const groups: { key: string; at: number; ids: Set<string>; load: RuleLoad }[] = [];
  for (const l of loads) {
    const at = Date.parse(l.at);
    const key = JSON.stringify([l.session, l.why, l.file]);
    const same = groups.find((g) => at - g.at < TOGETHER_MS && g.key === key);
    if (same) same.ids.add(l.id);
    else groups.push({ key, at, ids: new Set([l.id]), load: l });
  }
  return groups.map((g) => ({ at: g.at, what: "loaded", text: `${[...g.ids].sort().join(", ")}: ${whyLoaded(g.load)}` }));
}
const TOGETHER_MS = 5_000;

function gateRows(projectPath: string): Row[] {
  return readWorklog(projectPath, { type: "safety_block" }).flatMap((e) => {
    const at = Date.parse(e.timestamp);
    const text = (key: string) => (typeof e.data?.[key] === "string" ? (e.data[key] as string) : "");
    if (Number.isNaN(at)) return [];
    return [{ at, what: text("rule") === "ask" ? "asked" as const : "blocked" as const, text: `${text("tool")}: ${text("target")}`, reason: text("reason") }];
  });
}
