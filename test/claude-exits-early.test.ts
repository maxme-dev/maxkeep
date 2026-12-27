import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENV } from "../src/brand.js";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "early-"));
});
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe("claude exiting before it reads its input", { skip: process.platform === "win32" }, () => {
  for (const [code, says] of [[0, /stopped before it gave a result/], [3, /exited with code 3/]] as const) {
    it(`does not crash an audit (exit code ${code})`, () => {
      const claude = join(dir, "claude");
      writeFileSync(claude, `#!/bin/sh\n[ "$1" = auth ] && { echo '{"loggedIn":true}'; exit 0; }\nexec 0<&-\nexit ${code}\n`);
      chmodSync(claude, 0o755);
      const session = join(dir, "s.jsonl");
      writeFileSync(session, JSON.stringify({ type: "user", message: { role: "user", content: "never deploy on a Friday" } }) + "\n");
      const r = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "propose", session, "--out", join(dir, "out.json")], {
        encoding: "utf-8", env: { ...process.env, HOME: dir, [ENV.CLAUDE_EXECUTABLE]: claude },
      });
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.doesNotMatch(r.stderr + r.stdout, /EPIPE/);
      assert.match(r.stderr + r.stdout, says);
      assert.ok(!existsSync(join(dir, "out.json")));
    });
  }
});
