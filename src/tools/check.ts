/** `check`: whether the rule files are exactly what was approved. Only reads, and needs no login. */

import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { BIN, PRODUCT } from "../brand.js";
import { localDate } from "../entries/entry.js";
import { ALWAYS_LIMIT, rulesDir, wantedFiles } from "../entries/rule-files.js";
import { readStore, storeRoot } from "../entries/store.js";
import { readSafe } from "../storage/engine.js";
import { isOff } from "../storage/turned-on.js";
import { clean } from "./save-input.js";
import { howTo } from "../utils/how-to-run.js";

export function checkRules(projectPath: string, today = localDate()): { ok: boolean; text: string } {
  const dir = rulesDir(projectPath);
  const show = (file: string) => relative(projectPath, file).replaceAll("\\", "/");
  if (isOff(projectPath)) {
    const left = markdownIn(dir).map((f) => `  ${show(join(dir, f))}`);
    return left.length ? { ok: false, text: clean(`${PRODUCT} is turned off here, but Claude still loads these files:\n\n${left.join("\n")}\n\nGit may have brought them back. To remove the rule files again: ${howTo("off")}`) }
      : { ok: true, text: `OK: ${PRODUCT} is turned off here, and there are no rule files.` };
  }
  const { wanted, leftOut } = wantedFiles(projectPath, today);
  const { entries, problems } = readStore(storeRoot("project", projectPath));
  const found = markdownIn(dir);

  const again: string[] = []; // what writing the files again puts right
  for (const [id, text] of wanted) {
    const name = `${id}.md`;
    if (!found.includes(name)) again.push(`${show(join(dir, name))} is missing`);
    // Git may have changed the line ends on Windows.
    else if (readSafe(join(dir, name)).replaceAll("\r\n", "\n") !== text) again.push(`${show(join(dir, name))} is not what was approved`);
  }
  const strange: string[] = [];
  for (const name of found) {
    const id = /^([RDGA]-\d{3,})\.md$/.exec(name)?.[1];
    if (id && wanted.has(id)) continue;
    if (!id) { strange.push(`${show(join(dir, name))} was not made by ${BIN}, and Claude loads it like the others`); continue; }
    const why = leftOut.includes(id) ? "is over the limit" : entries.some((e) => e.id === id) ? "belongs to a rule that is not in use" : "belongs to no approved rule";
    again.push(`${show(join(dir, name))} ${why}`);
  }

  const part = (lines: string[], fix: string) => (lines.length ? [`${lines.sort().map((l) => `  ${l}`).join("\n")}\n${fix}`] : []);
  const parts = [
    ...part(problems.map((p) => `${show(p.file)}: ${p.problem}`), "Fix these entries first. Until then they are not in use."),
    ...part(again, `To write the files again from the approved rules: ${howTo("review")}`),
    ...part(strange, "Move or delete these yourself."),
    ...part(leftOut.map((id) => `${id} is not loaded`), `Rules for every session may hold ${ALWAYS_LIMIT} characters together. Give one a path or retire one.`),
  ];
  const n = problems.length + again.length + strange.length + leftOut.length;
  if (n === 0) return { ok: true, text: wanted.size ? `OK: ${wanted.size} rule ${wanted.size === 1 ? "file matches" : "files match"} what was approved.` : "OK: there are no rule files, and none are needed." };
  return { ok: false, text: clean(`${n} ${n === 1 ? "problem" : "problems"} found:\n\n${parts.join("\n\n")}`) };
}

/** Claude Code also loads the files in subfolders. */
function markdownIn(dir: string, under = ""): string[] {
  try {
    return readdirSync(join(dir, under), { withFileTypes: true }).flatMap((f) => {
      const name = join(under, f.name);
      return f.isDirectory() ? markdownIn(dir, name) : f.name.toLowerCase().endsWith(".md") ? [name] : [];
    });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}
