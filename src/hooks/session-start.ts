/**
 * SessionStart in Codex and Cursor. Claude Code has `check-init`, and loads the
 * rule files itself. These two don't know that folder, so here the approved
 * rules are handed over as text. It writes no files, and says nothing where the
 * app is not turned on.
 *
 * Codex takes the JSON form only for text that starts with "[", as ours does:
 * it reads that as the start of a JSON document and reports the hook as failed
 * (seen live on codex-cli 0.166 and 0.180).
 */

import { ENV, PRODUCT } from "../brand.js";
import { rulesAsText } from "../entries/rules-text.js";
import { continueNotice } from "../history/last-session.js";
import { configExists } from "../storage/config.js";
import { isOn } from "../storage/turned-on.js";
import type { IdeKind } from "../types.js";

export function runSessionStartHook(projectPath: string | undefined, ide: IdeKind): void {
  if (process.env[ENV.SKIP_HOOKS] === "1" || !projectPath || !configExists(projectPath) || !isOn(projectPath)) return;
  let handoff = "";
  try { handoff = continueNotice(projectPath); } catch { /* the rules matter more than the note */ }
  let rules: string;
  try {
    rules = rulesAsText(projectPath, Buffer.byteLength(handoff));
  } catch (err) {
    // The person hears about it from the agent; there is no other way here.
    rules = `Its approved rules could not be read, so none are loaded. Tell the user: ${(err as Error).message}`;
  }
  const text = `[${PRODUCT}] Turned on for this project. \`recall\` finds its approved rules and decisions. In calls to its tools, pass project_path: ${JSON.stringify(projectPath)}.${handoff && ` ${handoff}`}${rules && `\n\n${rules}`}`;
  process.stdout.write(JSON.stringify(ide === "cursor"
    ? { additional_context: text }
    : { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } }) + "\n");
}
