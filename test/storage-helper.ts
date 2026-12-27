import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { STORAGE_DIR } from "../src/brand.js";
import { TRUST_FILE, trustKey } from "../src/launcher.mjs";

/** The app's storage in a project, trusted by the user with this home folder, as `init` leaves it. */
export function makeStorage(dir: string, home = homedir()): void {
  for (const d of [dir, home]) mkdirSync(join(d, STORAGE_DIR), { recursive: true });
  appendFileSync(join(home, STORAGE_DIR, TRUST_FILE), `${trustKey(dir)}\n`);
}
