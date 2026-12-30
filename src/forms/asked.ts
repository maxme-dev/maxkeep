/**
 * In Codex, a hook can't open a form itself. The hook on what the person types leaves a
 * note here, and the server opens a form only for such a note, once. So an agent can't
 * open one by itself, and doesn't choose what the form is about.
 */

import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ANY_BIN, STORAGE_DIR } from "../brand.js";
import { atomicWrite, readSafe, removeFile } from "../storage/engine.js";
import { ACTIONS, type Action } from "./person.js";

export interface Asked { action: Action; args: string; project: string }

const file = () => join(homedir(), STORAGE_DIR, "asked-form.json");
/** Long enough for the agent to start, too short to be of use later. */
const VALID_MS = 120_000;

const TYPED = new RegExp(String.raw`^\s*(?:\$${ANY_BIN}:commands\s+|[$/]?${ANY_BIN}(?::|\s+))(${ACTIONS.join("|")})(?:\s+(\S+))?\s*[.!]?\s*$`, "i");

/** What the person asked for, if the whole message is one of the commands. */
export function typedCommand(prompt: string): { action: Action; args: string } | null {
  const m = TYPED.exec(prompt);
  return m && { action: m[1].toLowerCase() as Action, args: m[2] ?? "" };
}

export function noteAsked(asked: Asked, now = Date.now()): void {
  mkdirSync(join(homedir(), STORAGE_DIR), { recursive: true });
  atomicWrite(file(), JSON.stringify({ ...asked, at: now }));
}

/** Takes the note away. Null if there is none, or an old one. */
export function takeAsked(now = Date.now()): Asked | null {
  let note: (Asked & { at: number }) | null;
  try { note = JSON.parse(readSafe(file())); } catch { note = null; }
  if (!note) return null;
  removeFile(file());
  const fresh = now - note.at >= 0 && now - note.at < VALID_MS;
  return fresh && ACTIONS.includes(note.action) ? { action: note.action, args: note.args, project: note.project } : null;
}
