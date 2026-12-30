import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BIN, GATE_MARKER, OLD_BIN, OLD_GATE_MARKER, STORAGE_DIR } from "../src/brand.js";
import { typedCommand } from "../src/forms/asked.js";
import { applyGitSetting } from "../src/storage/git-share.js";
import { parseGateMarker } from "../src/storage/safety.js";
import { isOwnHookCommand } from "../src/utils/own-hooks.js";
import { runsOwnCommand } from "../src/utils/own-command.js";
import { checkToolWrite, protectedPlaces } from "../src/utils/self-protection.js";

let dir = "";
before(() => { dir = mkdtempSync(join(tmpdir(), "old-name-")); });
after(() => rmSync(dir, { recursive: true, force: true }));

describe("someone who had the plugin under its old name", () => {
  it("is protected as before: no agent runs the person's commands, by either name", () => {
    for (const n of [BIN, OLD_BIN]) {
      for (const c of [`${n} review`, `npx ${n} trust`, `node dist/${n}.js off`, `claude -p "/${n}:review"`, `script -q /dev/null ${n} review`, `node /x/${n}/server.mjs`]) assert.ok(runsOwnCommand(c), c);
    }
  });

  it("can't have either plugin turned off by an agent", () => {
    const path = join(dir, ".claude", "settings.json");
    mkdirSync(join(dir, ".claude"), { recursive: true });
    for (const n of [BIN, OLD_BIN]) {
      writeFileSync(path, JSON.stringify({ enabledPlugins: { [`${n}@market`]: true } }));
      const call = (tool: string, input: Record<string, unknown>) => checkToolWrite({ tool, input, cwd: dir, places: protectedPlaces([dir]) }).allowed;
      assert.equal(call("Write", { file_path: path, content: JSON.stringify({ enabledPlugins: { [`${n}@market`]: false } }) }), false, n);
      for (const c of [`claude plugin disable ${n}`, `claude plugin uninstall ${n}@market`, `codex mcp remove ${n}`]) assert.equal(call("Bash", { command: c }), false, c);
    }
  });

  it("has hooks, a commit marker and Codex messages that still count", () => {
    assert.ok(isOwnHookCommand(`"node" "/opt/${OLD_BIN}.js" hook pre-tool-use`));
    assert.deepEqual(parseGateMarker(`git push ${OLD_GATE_MARKER} pr=7 repo=o/r`), parseGateMarker(`git push ${GATE_MARKER} pr=7 repo=o/r`));
    assert.equal(parseGateMarker(`git push ${OLD_GATE_MARKER} pr=7 repo=o/r`)?.pr, "7");
    assert.equal(typedCommand(`${OLD_BIN} review`)?.action, "review");
  });

  it("gets no changed ignore file in the project", () => {
    const file = join(dir, STORAGE_DIR, ".gitignore");
    mkdirSync(join(dir, STORAGE_DIR), { recursive: true });
    writeFileSync(join(dir, STORAGE_DIR, "config.yaml"), "");
    applyGitSetting(dir);
    const old = readFileSync(file, "utf-8").replaceAll(BIN, OLD_BIN);
    writeFileSync(file, old);
    applyGitSetting(dir);
    assert.equal(readFileSync(file, "utf-8"), old);
  });
});
