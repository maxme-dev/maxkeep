/**
 * In script mode (`claude -p`), Claude Code can load the instruction files before
 * it has read which hooks a plugin brings. The rules reach Claude, but the
 * InstructionsLoaded hook never runs for them. Claude Code also writes what it
 * loaded in its own file of the session, so the log is completed from there when
 * the session ends. That format isn't documented: if it changes, nothing is added.
 */

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { readLoads } from "../storage/load-log.js";
import { personalIsOn } from "../storage/personal-switch.js";
import { projectAt } from "../storage/turned-on.js";
import { handleInstructionsLoaded, ownRule } from "./instructions-loaded.js";

/** The hook may write its line a moment after Claude Code writes its own. */
const LATE_MS = 5_000;

/** Logs the rules that the session's file shows and the log doesn't. */
export function logMissedLoads(folder: string, session: string, sessionFile: string): void {
  if (!projectAt(folder) && !personalIsOn()) return;
  const before = new Map<string, number>(); // when each rule file was last seen in the session's file
  for (const { at, files } of loadedAtStart(readFileSync(sessionFile, "utf-8"), session)) {
    const until = Date.parse(at) + LATE_MS;
    for (const file of files) {
      const rule = ownRule(file);
      if (!rule) continue;
      const known = readLoads(rule.project ?? homedir()).some((l) => {
        const time = Date.parse(l.at);
        return l.id === rule.id && l.session === session && time > (before.get(file) ?? 0) && time <= until;
      });
      if (!known) handleInstructionsLoaded({ file_path: file, load_reason: "session_start", session_id: session }, at);
      before.set(file, until);
    }
  }
}

function loadedAtStart(text: string, session: string): Array<{ at: string; files: string[] }> {
  return text.split("\n").filter((line) => line.includes('"instructions"')).flatMap((line) => {
    try {
      const r = JSON.parse(line);
      // A session made from another one starts with a copy of its lines.
      if (r.type !== "attachment" || r.attachment?.type !== "instructions" || r.isSidechain || r.forkedFrom || r.sessionId !== session) return [];
      if (Number.isNaN(Date.parse(r.timestamp)) || !Array.isArray(r.attachment.files)) return [];
      return [{ at: r.timestamp as string, files: r.attachment.files.map((f: { path?: unknown }) => f?.path).filter((p: unknown): p is string => typeof p === "string") }];
    } catch { return []; }
  });
}
