/** The switch for the daily reminder, for every project of this user. On until they turn it off. */

import { existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { PRODUCT, STORAGE_DIR } from "../brand.js";
import { atomicWrite } from "./engine.js";

const switchFile = (): string => join(homedir(), STORAGE_DIR, "reminders-off");

export const remindersAreOn = (): boolean => !existsSync(switchFile());

export function setReminders(on: boolean): void {
  if (on) rmSync(switchFile(), { force: true });
  else atomicWrite(switchFile(), `${PRODUCT}'s daily reminder is turned off.\n`);
}

export const remindersStatus = (): string => (remindersAreOn()
  ? `${PRODUCT} reminds you at the start of a session, at most once a day in each project, when suggestions or finished sessions wait.`
  : `${PRODUCT} doesn't remind you of anything.`);
