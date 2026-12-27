/**
 * Status tools - status, worklog.
 */

import { BIN, PRODUCT, STORAGE_DIR } from "../brand.js";
import { listSessions, getLastSession } from "../storage/sessions.js";
import { readWorklog } from "../storage/worklog.js";
import { approvedEntries, personalEntries } from "../entries/approved.js";
import { ALWAYS_LIMIT, alwaysLoaded, sizeOf } from "../entries/rule-files.js";
import { readStore, storeRoot } from "../entries/store.js";
import { safetyExists } from "../storage/safety.js";
import { personalIsOn } from "../storage/personal-switch.js";
import { isOn, whyNotOn } from "../storage/turned-on.js";
import { waitingProposals } from "../audit/review.js";
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { howToIn } from "../utils/how-to-run.js";

export function statusTool(projectPath: string): string {
  if (!isOn(projectPath)) {
    const why = existsSync(join(projectPath, STORAGE_DIR)) ? whyNotOn(projectPath) : null;
    return why ?? `${PRODUCT} is not turned on here. Run ${howToIn("init", "in a terminal")} to turn it on.`;
  }

  const all = approvedEntries(projectPath);
  const count = (kind: string, one: string, many: string, old = false) => {
    const n = all.filter((e) => e.kind === kind && !e.entry === old).length;
    return `${n} ${n === 1 ? one : many}`;
  };
  const { problems } = readStore(storeRoot("project", projectPath));
  const safety = safetyExists(projectPath) ? "standard rules and the project's own" : "standard rules";
  const sessions = listSessions(projectPath);
  const lastSession = getLastSession(projectPath);
  const waiting = waitingProposals(projectPath).length;
  const events = readWorklog(projectPath, { limit: 1 });

  const used = alwaysLoaded(projectPath).reduce((n, e) => n + sizeOf(e), 0);

  const lines = [
    `# ${PRODUCT} Status`,
    "",
    `Approved: ${count("rule", "rule", "rules")}, ${count("decision", "decision", "decisions")}, ${count("gotcha", "gotcha", "gotchas")}`,
    ...(all.some((e) => !e.entry) ? [`In the older format: ${count("decision", "decision", "decisions", true)}, ${count("memory", "memory", "memories", true)}`] : []),
    ...(problems.length ? ["Not in use until you fix the file:", ...problems.map((p) => `  ${relative(projectPath, p.file)}: ${p.problem}`)] : []),
    ...(used ? [`Loads in every session: ${used} of ${ALWAYS_LIMIT} characters`] : []),
    `Your own rules, for every project: ${personalIsOn() ? "on" : "off"}, ${personalEntries().length} approved`,
    `Safety: ${safety}`,
    `Sessions: ${sessions.length} total`,
    ...(waiting ? [`Inbox: ${waiting} waiting. The user reviews them with ${howToIn("review", "in a terminal")}.`] : []),
  ];

  if (lastSession) {
    lines.push(`Last session: ${lastSession.createdAt.slice(0, 19).replace("T", " ")} (${lastSession.filesChanged.length} files changed)`);
  }

  if (events.length > 0) {
    lines.push(`Last event: ${events[0].timestamp.slice(0, 19).replace("T", " ")} (${events[0].type})`);
  }

  return lines.join("\n");
}
