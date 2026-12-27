/** Questions and an editor for commands that a person runs in a terminal. */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

/** The answer, or null on Ctrl-D or Ctrl-C. */
export function askLine(question: string): Promise<string | null> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((done) => {
    let answer: string | null = null;
    rl.on("close", () => done(answer));
    rl.question(question, (text) => { answer = text; rl.close(); });
  });
}

/** Opens $VISUAL, $EDITOR or vi. Null if the text stayed the same or the editor failed. */
export function editText(text: string): string | null {
  const dir = mkdtempSync(join(tmpdir(), "review-"));
  const file = join(dir, "proposal.txt");
  try {
    writeFileSync(file, text, { mode: 0o600 });
    const editor = process.env.VISUAL || process.env.EDITOR || (process.platform === "win32" ? "notepad" : "vi");
    const run = spawnSync(`${editor} "${file}"`, { shell: true, stdio: "inherit" });
    const changed = readFileSync(file, "utf-8");
    return run.status === 0 && changed !== text ? changed : null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
