/**
 * SessionStart hook — Codex only (the Claude Code plugin has `check-init`).
 *
 * Codex adds what this prints to the session. It writes no files, and says
 * nothing where the app is not turned on.
 *
 * Output uses the documented JSON form
 * (`hookSpecificOutput.additionalContext`). Plain text would also reach the
 * model — except that ours starts with "[", which Codex takes as the start
 * of a JSON document, fails to parse, and reports the hook as Failed with
 * no context delivered (seen live on codex-cli 0.166).
 */

import { ENV, PRODUCT } from "../brand.js";
import { configExists } from "../storage/config.js";
import { isOn } from "../storage/turned-on.js";

export async function runSessionStartHook(workspacePath?: string): Promise<void> {
  if (process.env[ENV.SKIP_HOOKS] === "1") return;

  let cwdFromStdin: string | undefined;
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const raw = JSON.parse(Buffer.concat(chunks).toString("utf-8")) as { cwd?: unknown };
    if (typeof raw.cwd === "string") cwdFromStdin = raw.cwd;
  } catch {
    // Empty or non-JSON stdin is fine — --workspace / cwd fallback below.
  }

  const root = workspacePath ?? cwdFromStdin ?? process.cwd();
  if (!configExists(root) || !isOn(root)) return;
  const additionalContext = `[${PRODUCT}] Turned on for this project. \`recall\` finds its approved rules and decisions.`;
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } }) + "\n",
  );
}
