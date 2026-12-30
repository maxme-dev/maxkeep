/**
 * What the hook on a typed command gives back to Claude Code after the form.
 *
 * Stopping the command would keep the model out of it, but Claude Code 2.1.358 shows every way
 * to stop one as a warning, such as "A hook blocked your prompt", and people took that for a
 * failed install. So the command goes on, and Claude passes the answer on as its reply. What
 * the person chose was saved before that, and only the outcome gets here.
 */

import { BIN, PRODUCT } from "../brand.js";

const TAG = `${BIN}-answer`;
/** Claude Code puts longer text in a file, and then Claude sees only its start. */
const LIMIT = 9_000;

export function answerForHook(outcome: string): Record<string, unknown> {
  // An outcome can hold names from the project's files, which must not end the marked part.
  const inside = outcome.replaceAll(`</${TAG}`, `< /${TAG}`);
  const additionalContext = `${PRODUCT} has dealt with the command that the user typed. Nothing is left to do. This is the outcome to pass on:\n<${TAG}>\n${inside}\n</${TAG}>`;
  if (additionalContext.length > LIMIT) return { decision: "block", reason: `This is ${PRODUCT}'s answer, not an error.\n${outcome}` };
  return { hookSpecificOutput: { hookEventName: "UserPromptExpansion", additionalContext } };
}
