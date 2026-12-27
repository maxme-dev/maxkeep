/** Turning the app on in one project. It starts with no rules: those come from the user's review. */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { PRODUCT, STORAGE_DIR } from "../brand.js";
import { findBlock, removeBlock } from "../setup/instructions-section.js";
import { configExists, createProjectConfig } from "../storage/config.js";
import { removeFile } from "../storage/engine.js";
import { offFile, trust, trusts } from "../storage/turned-on.js";

/**
 * Makes the project's storage. If it was there already, only the mark that it was
 * turned off goes. Storage that came from elsewhere is left alone: the user has to
 * trust it first.
 */
export function initProject(projectPath: string): "new" | "again" | "already" | "untrusted" {
  if (resolve(projectPath) === resolve(homedir())) {
    throw new Error(`This is your home folder. ${PRODUCT} is turned on per project: run this in a project's folder.`);
  }
  if (existsSync(join(projectPath, STORAGE_DIR))) {
    if (!trusts(projectPath)) return "untrusted";
  } else trust(projectPath);
  const wasOff = removeFile(offFile(projectPath));
  if (configExists(projectPath)) return wasOff ? "again" : "already";
  createProjectConfig(projectPath);
  return "new";
}

export interface CleanUpIo {
  print: (text: string) => void;
  /** Null when there is no person to ask. */
  ask: (question: string) => Promise<string | null>;
}

/** Shows the block an older version wrote into the instruction files, and removes it on a yes. */
export async function offerCleanUp(projectPath: string, io: CleanUpIo): Promise<void> {
  for (const name of ["CLAUDE.md", "AGENTS.md"]) {
    const path = join(projectPath, name);
    const content = existsSync(path) ? readFileSync(path, "utf-8") : "";
    const block = findBlock(content);
    if (!block) continue;
    io.print(`\n${name} has a block from an older version of ${PRODUCT}, which is out of date:\n`);
    io.print(content.slice(block.start, block.end).replace(/^/gm, "  | "));
    const answer = await io.ask(`\nRemove it? Your other text in ${name} stays. [y/N] `);
    if (!/^y(?:es)?$/i.test(answer?.trim() ?? "")) { io.print(`  ${name}: not changed`); continue; }
    writeFileSync(path, removeBlock(content, block));
    io.print(`  ${name}: block removed`);
  }
}
