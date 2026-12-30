/**
 * `trust`: shows what a project's storage would bring along, and lets it count on
 * a yes. Everything shown comes from someone else's files, so it is printed
 * without characters that could change what the terminal shows.
 */

import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { FILES, PRODUCT, STORAGE_DIR } from "../brand.js";
import { approvedEntries } from "../entries/approved.js";
import { configValue, resolveConfig } from "../storage/config.js";
import { defaultRules, loadSafetyRules } from "../storage/safety.js";
import { trust, trusts } from "../storage/turned-on.js";

export interface TrustIo { ask: (question: string) => Promise<string | null>; print: (text: string) => void }

/** True if the project is trusted now. */
export async function askToTrust(projectPath: string, io: TrustIo): Promise<boolean> {
  if (resolve(projectPath) === resolve(homedir())) { io.print("This is your home folder. Its settings are your own and always count."); return false; }
  if (trusts(projectPath)) { io.print(`You already trust ${projectPath}.`); return true; }
  io.print(whatItBrings(projectPath));
  const answer = await io.ask(`\nTrust this project on this computer? [y/N] `);
  if (!/^y(?:es)?$/i.test(answer?.trim() ?? "")) { io.print(`Not trusted. ${PRODUCT} keeps ignoring its ${STORAGE_DIR}/ folder.`); return false; }
  trust(projectPath);
  io.print(`Trusted: ${projectPath}`);
  return true;
}

/** What starts to count with a yes, and what counts already. */
export function whatItBrings(projectPath: string): string {
  const entries = attempt(() => approvedEntries(projectPath).map((e) => `${e.kind}: ${e.title}`));
  const gate = attempt(() => gateChanges(projectPath));
  const settings = attempt(() => {
    const { config, sources } = resolveConfig(projectPath);
    return Object.keys(sources).filter((k) => sources[k] === "project").map((k) => `${k} = ${configValue(config, k)}`);
  });
  const rulesDir = join(projectPath, ".claude", "rules", FILES);
  const files = existsSync(rulesDir) ? readdirSync(rulesDir).filter((f) => f.endsWith(".md")).length : 0;
  return plain([
    `${projectPath} has a ${STORAGE_DIR}/ folder that you haven't trusted on this computer. It may come from someone else. If you trust it, this counts here:`,
    "", "Safety gate, compared with the standard rules:", ...list(gate, "no difference"),
    "", "Settings:", ...list(settings, "none"),
    "", "Entries that agents can look up:", ...list(entries, "none"),
    "", "Later changes to these files count too, such as those from a git pull.",
    ...(files ? ["", `This doesn't decide about the ${files === 1 ? "rule file" : `${files} rule files`} in .claude/rules/${FILES}/. Claude Code loads ${files === 1 ? "it" : "them"} by itself, whatever you answer. To stop that, delete that folder.`] : []),
  ].join("\n"));
}

/** Each difference in words. What the project takes away from the standard rules comes first. */
function gateChanges(projectPath: string): string[] {
  const [standard, own] = [defaultRules(), loadSafetyRules(projectPath)] as unknown as Array<Record<string, Record<string, unknown>>>;
  const [less, more]: [string[], string[]] = [[], []];
  for (const [section, fields] of Object.entries(standard)) {
    for (const [field, before] of Object.entries(fields)) {
      const after = own[section][field];
      if (Array.isArray(before) && Array.isArray(after)) {
        const gone = before.filter((v) => !after.includes(v));
        const added = after.filter((v) => !before.includes(v));
        if (gone.length) less.push(`${field}, taken out: ${gone.join(", ")}`);
        if (added.length) more.push(`${field}, added: ${added.join(", ")}`);
      } else if (before !== after) less.push(`${field}: ${after} instead of ${before}`);
    }
  }
  return [...less, ...more];
}

/** A file that can't be used is shown as such: it is one more thing to know before a yes. */
function attempt(run: () => string[]): string[] {
  try { return run(); } catch (err) { return [`can't be read: ${(err as Error).message}`]; }
}

const list = (lines: string[], none: string): string[] =>
  (lines.length ? lines : [none]).map((l) => `  ${l.replace(/\s+/g, " ")}`);

const plain = (text: string): string => text.replace(/(?!\n)[\p{Cc}\p{Cf}]/gu, "?");
