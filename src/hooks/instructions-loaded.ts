/**
 * InstructionsLoaded hook — Claude Code runs it in the background each time it
 * loads an instruction file. It logs the app's own rule files and ignores all
 * others. It prints nothing and never fails: a session must not notice it.
 */

import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { BIN, ENV } from "../brand.js";
import { personalRulesDir } from "../entries/rule-files.js";
import { logLoad, logPersonalLoad } from "../storage/load-log.js";

const RULE_FILE = new RegExp(String.raw`^(.+)[/\\]\.claude[/\\]rules[/\\]${BIN}[/\\]([RDGA]-\d{3,})\.md$`);

/**
 * Which of the app's rules a file holds, and in which project. No project: one of
 * the user's own. The file says which project it is, also when the session runs in
 * a folder above or below it. Null for any other file.
 */
export function ownRule(file: string): { id: string; project?: string } | null {
  const own = /^([PL]-\d{3,})\.md$/.exec(basename(file));
  if (own && resolve(dirname(file)) === resolve(personalRulesDir())) return { id: own[1] };
  const m = RULE_FILE.exec(file);
  return m && { id: m[2], project: m[1] };
}

/** Logs the load, in the project that the file is in. */
export function handleInstructionsLoaded(event: unknown, at = new Date().toISOString()): void {
  const e = (typeof event === "object" && event !== null ? event : {}) as Record<string, unknown>;
  const text = (key: string) => (typeof e[key] === "string" && e[key] ? (e[key] as string) : undefined);
  const opened = text("trigger_file_path");
  const why = text("load_reason") ?? "unknown";
  const session = text("session_id") ? { session: text("session_id") } : {};
  const file = text("file_path") ?? "";
  const rule = ownRule(file);
  if (!rule) return;
  const { id, project } = rule;
  if (!project) {
    logPersonalLoad({ at, id, why, ...(opened ? { file: opened } : {}), ...session });
    return;
  }
  const inside = opened && relative(project, opened);
  logLoad(project, {
    at, id, why,
    ...(opened ? { file: inside && !inside.startsWith("..") && !isAbsolute(inside) ? inside.replaceAll("\\", "/") : opened } : {}),
    ...session,
  });
}

export async function runInstructionsLoadedHook(): Promise<void> {
  if (process.env[ENV.SKIP_HOOKS] === "1") return; // a model run of our own
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    handleInstructionsLoaded(JSON.parse(Buffer.concat(chunks).toString("utf-8")));
  } catch {
    // A missing line in the log is better than an error in the session.
  }
}
