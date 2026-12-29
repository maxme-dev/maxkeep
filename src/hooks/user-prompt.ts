/** UserPromptSubmit in Codex: a person who types one of the commands gets its form. */

import { BIN, ENV, PRODUCT } from "../brand.js";
import { noteAsked, typedCommand } from "../forms/asked.js";
import { projectAt } from "../storage/turned-on.js";

export function runUserPromptHook(sent: unknown): void {
  if (process.env[ENV.SKIP_HOOKS] === "1") return;
  const { prompt, cwd } = (sent ?? {}) as Record<string, unknown>;
  const typed = typeof prompt === "string" && typeof cwd === "string" ? typedCommand(prompt) : null;
  if (!typed) return;
  noteAsked({ ...typed, project: projectAt(cwd as string) ?? (cwd as string) });
  const additionalContext = `The user typed a ${PRODUCT} command. Call the tool \`user_form\` of the ${BIN} server now, once, before anything else. It asks the user in a form. Then pass on its answer in full, and do nothing else.`;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext } }) + "\n");
}
