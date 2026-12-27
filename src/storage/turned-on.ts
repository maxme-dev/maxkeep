/**
 * Whether the app is on in a project: its storage is there, the user trusts it
 * on this machine, and nobody turned it off. `off` leaves the storage and puts a file in it, which hooks from the
 * plugin and from sessions that are still open see too. Git leaves it out, so
 * it counts on this machine only.
 */

import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { BIN, PRODUCT, STORAGE_DIR } from "../brand.js";
import { OFF_FILE, TRUST_FILE, isTrusted, projectOf, trustKey } from "../launcher.mjs";
import { howTo } from "../utils/how-to-run.js";

export const offFile = (projectPath: string): string => join(projectPath, STORAGE_DIR, OFF_FILE);
export const isOff = (projectPath: string): boolean => existsSync(offFile(projectPath));
export const isOn = (projectPath: string): boolean => existsSync(join(projectPath, STORAGE_DIR)) && trusts(projectPath) && !isOff(projectPath);
export const trusts = (projectPath: string): boolean => isTrusted(projectPath, STORAGE_DIR);

/** The project that a folder belongs to, if the app is on there. */
export const projectAt = (folder: string): string | null => projectOf(folder, STORAGE_DIR);

/** From now on, the project's storage counts on this machine. */
export function trust(projectPath: string): void {
  if (trusts(projectPath)) return;
  mkdirSync(join(homedir(), STORAGE_DIR), { recursive: true });
  appendFileSync(join(homedir(), STORAGE_DIR, TRUST_FILE), `${trustKey(projectPath)}\n`, { mode: 0o600 });
}

/** Why the app isn't on in a project that has its storage, and what to do. Null if it is on. */
export function whyNotOn(projectPath: string): string | null {
  if (!trusts(projectPath)) return `${PRODUCT} ignores the ${STORAGE_DIR}/ folder in ${projectPath}, because you haven't said on this computer that you trust it. To look at it and decide: ${howTo("trust")}`;
  return isOff(projectPath) ? `${PRODUCT} is turned off in ${projectPath}. To turn it on again: ${howTo("init")}` : null;
}
