/**
 * One line for the person at the start of a session: what waits for them. At most once a
 * day in each project. It starts nothing and approves nothing.
 */

import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { PRODUCT, STORAGE_DIR } from "../brand.js";
import { approvedEntries } from "../entries/approved.js";
import { localDate } from "../entries/entry.js";
import { atomicWrite, readSafe } from "../storage/engine.js";
import { remindersAreOn } from "../storage/reminders-switch.js";
import { loadSession } from "../storage/sessions.js";
import type { ClaudeSessionRef } from "../types.js";
import { howTo } from "../utils/how-to-run.js";
import { waitingProposals } from "./review.js";
import { waitingSessions } from "./run-queue.js";

/** Fewer unread sessions aren't worth a word. */
export const SESSIONS = 5;
/** From this many rules on, a check for outdated and double ones is worth it, once in a while. */
export const RULES = 20;
const TIDY_EVERY_DAYS = 30;

interface Said { day?: string; tidy?: string }
const saidPath = (projectPath: string) => join(projectPath, STORAGE_DIR, "log", "reminded.json");
function readSaid(projectPath: string): Said {
  try { return (JSON.parse(readSafe(saidPath(projectPath))) as Said | null) ?? {}; } catch { return {}; }
}

/** By the look of it. Opening each file would slow the start down. */
const canBeRead = (refs: ClaudeSessionRef[] = []) => refs.some((r) => ["claude-code", "codex"].includes(r.ide ?? "claude-code") && existsSync(r.transcriptPath));

/** The line, or null if nothing waits, it was said today, or the person turned it off. Notes that it was said. */
export function reminder(projectPath: string, now = new Date()): string | null {
  if (!remindersAreOn()) return null;
  const today = localDate(now);
  const said = readSaid(projectPath);
  if (said.day === today) return null;

  const parts: string[] = [];
  const proposals = waitingProposals(projectPath, now.getTime()).length;
  if (proposals) parts.push(`${proposals} ${proposals === 1 ? "suggestion waits" : "suggestions wait"} for your review: ${howTo("review")}`);
  const sessions = waitingSessions(projectPath).filter((id) => canBeRead(loadSession(projectPath, id)?.claudeSessions)).length;
  if (sessions >= SESSIONS) parts.push(`${sessions} finished sessions can be read for rules: ${howTo("dream")}`);
  const tidyDue = !said.tidy || Date.parse(today) - Date.parse(said.tidy) >= TIDY_EVERY_DAYS * 86_400_000;
  const rules = tidyDue ? approvedEntries(projectPath).length : 0;
  if (rules >= RULES) parts.push(`you have ${rules} rules, and a check finds old or double ones: ${howTo("tidy")}`);
  if (!parts.length) return null;

  mkdirSync(dirname(saidPath(projectPath)), { recursive: true });
  atomicWrite(saidPath(projectPath), JSON.stringify({ ...said, day: today, ...(rules >= RULES ? { tidy: today } : {}) }));
  return `${PRODUCT}: ${parts.join(". ")}. Said once a day at most. To stop it: ${howTo("reminders off")}`;
}
