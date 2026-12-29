/**
 * The switch for adding rules without asking. Off until the user turns it on, for
 * one project at a time. It is kept in the user's own folder, so that a project
 * that was cloned can't turn it on.
 */

import { homedir } from "node:os";
import { join } from "node:path";
import { STORAGE_DIR } from "../brand.js";
import { trustKey } from "../launcher.mjs";
import { atomicWrite, readSafe } from "./engine.js";

const switchFile = (): string => join(homedir(), STORAGE_DIR, "automatic-on");
const turnedOn = (): string[] => readSafe(switchFile()).split("\n").filter(Boolean);

export const automaticIsOn = (projectPath: string): boolean => turnedOn().includes(trustKey(projectPath));

export function setAutomatic(projectPath: string, on: boolean): void {
  const others = turnedOn().filter((l) => l !== trustKey(projectPath));
  atomicWrite(switchFile(), [...others, ...(on ? [trustKey(projectPath)] : []), ""].join("\n"));
}
