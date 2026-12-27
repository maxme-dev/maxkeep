/**
 * The switch for personal rules. They load in every project, also where the app
 * isn't turned on, so turning a project on doesn't turn them on. Off until the
 * user says otherwise.
 */

import { existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { PRODUCT, STORAGE_DIR } from "../brand.js";
import { atomicWrite } from "./engine.js";

const switchFile = (): string => join(homedir(), STORAGE_DIR, "personal-on");

export const personalIsOn = (): boolean => existsSync(switchFile());

export function setPersonal(on: boolean): void {
  if (on) atomicWrite(switchFile(), `${PRODUCT}'s personal rules are turned on.\n`);
  else rmSync(switchFile(), { force: true });
}
