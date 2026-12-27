/**
 * What another memory program knew, from before the session files on this machine
 * begin. `import` puts a copy here, already without secrets and private text.
 * Nothing in it is a rule, and it belongs to no project that code could tell.
 */

import { homedir } from "node:os";
import { join } from "node:path";
import { STORAGE_DIR } from "../brand.js";
import { readJson } from "../storage/engine.js";

export interface OldMemory { id: string; title: string; time: string; text: string }

export const memoriesPath = () => join(homedir(), STORAGE_DIR, "history", "echomem.json");

export const oldMemories = (): OldMemory[] => {
  try { const all = readJson<OldMemory[]>(memoriesPath()); return Array.isArray(all) ? all : []; } catch { return []; }
};
