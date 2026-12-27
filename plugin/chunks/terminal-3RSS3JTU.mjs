import "./chunk-KU5ELU4C.mjs";

// src/utils/terminal.ts
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
function askLine(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((done) => {
    let answer = null;
    rl.on("close", () => done(answer));
    rl.question(question, (text) => {
      answer = text;
      rl.close();
    });
  });
}
function editText(text) {
  const dir = mkdtempSync(join(tmpdir(), "review-"));
  const file = join(dir, "proposal.txt");
  try {
    writeFileSync(file, text, { mode: 384 });
    const editor = process.env.VISUAL || process.env.EDITOR || (process.platform === "win32" ? "notepad" : "vi");
    const run = spawnSync(`${editor} "${file}"`, { shell: true, stdio: "inherit" });
    const changed = readFileSync(file, "utf-8");
    return run.status === 0 && changed !== text ? changed : null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export {
  askLine,
  editText
};
