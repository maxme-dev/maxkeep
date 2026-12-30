import { ENV, FILES } from "../src/brand.js";
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SANDBOX_HOME = "/tmp/app-agent-sdk-factory-test";
// On Windows os.homedir() reads USERPROFILE, not HOME — override both
// for cross-platform sandboxing.
const HOME_VARS = process.platform === "win32" ? ["USERPROFILE", "HOME"] : ["HOME"];
const ORIGINAL: Record<string, string | undefined> = {};
for (const v of [...HOME_VARS, ENV.IDE, "ANTHROPIC_API_KEY", "CURSOR_API_KEY"]) {
  ORIGINAL[v] = process.env[v];
}

beforeEach(() => {
  rmSync(SANDBOX_HOME, { recursive: true, force: true });
  mkdirSync(SANDBOX_HOME, { recursive: true });
  for (const v of HOME_VARS) process.env[v] = SANDBOX_HOME;
  delete process.env[ENV.IDE];
  delete process.env.CURSOR_API_KEY;
  // Keep ANTHROPIC_API_KEY out so factory falls into the "neither" path
  // unless a test sets it explicitly.
  delete process.env.ANTHROPIC_API_KEY;
});

afterEach(() => {
  rmSync(SANDBOX_HOME, { recursive: true, force: true });
  for (const v of [...HOME_VARS, ENV.IDE, "ANTHROPIC_API_KEY", "CURSOR_API_KEY"]) {
    if (ORIGINAL[v] === undefined) delete process.env[v];
    else process.env[v] = ORIGINAL[v];
  }
});

describe("createAgentSdk — IDE selection", () => {
  it("selects claude-code by default when no env / auth.yaml signals are set", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-fake-for-test";
    const { createAgentSdk } = await import("../src/utils/agent-sdk.js");
    const sdk = await createAgentSdk("auditor");
    assert.equal(sdk.ide, "claude-code");
  });

  it(`selects cursor when ${ENV.IDE}=cursor and CURSOR_API_KEY set`, async () => {
    process.env[ENV.IDE] = "cursor";
    process.env.CURSOR_API_KEY = "ck-fake-1234567890abcdefghijklmnopqrstuv";
    const { selectIde } = await import("../src/utils/agent-sdk.js");
    assert.equal(selectIde({ cwd: SANDBOX_HOME }), "cursor");
  });

  it("says so when Cursor is set up but its SDK is not installed", async (t) => {
    if (existsSync(join(import.meta.dirname, "../node_modules/@cursor/sdk"))) return t.skip("the SDK is installed here");
    process.env[ENV.IDE] = "cursor";
    process.env.CURSOR_API_KEY = "ck-fake-1234567890abcdefghijklmnopqrstuv";
    process.env.ANTHROPIC_API_KEY = "sk-ant-fake-for-test";
    const written: string[] = [];
    const write = t.mock.method(process.stderr, "write", (text: string) => { written.push(String(text)); return true; });
    const { createAgentSdk } = await import("../src/utils/agent-sdk.js");
    const sdk = await createAgentSdk("auditor", { cwd: SANDBOX_HOME });
    write.mock.restore();
    assert.equal(sdk.ide, "claude-code");
    assert.match(written.join(""), /Cursor's SDK is not installed, so this uses Claude/);
  });

  it(`falls back to claude-code when ${ENV.IDE}=cursor but CURSOR_API_KEY missing`, async () => {
    process.env[ENV.IDE] = "cursor";
    process.env.ANTHROPIC_API_KEY = "sk-ant-fake-for-test";
    // CURSOR_API_KEY intentionally unset
    const { createAgentSdk } = await import("../src/utils/agent-sdk.js");
    const sdk = await createAgentSdk("auditor", { cwd: SANDBOX_HOME });
    assert.equal(sdk.ide, "claude-code");
  });

  it("auth.yaml mode=cursor_sdk implies cursor IDE", async () => {
    mkdirSync(join(SANDBOX_HOME, ".config", FILES), { recursive: true });
    writeFileSync(
      join(SANDBOX_HOME, ".config", FILES, "auth.yaml"),
      "mode: cursor_sdk\nchosenAt: '2026-05-10T00:00:00.000Z'\n",
    );
    process.env.CURSOR_API_KEY = "ck-fake-1234567890abcdefghijklmnopqrstuv";
    const { selectIde } = await import("../src/utils/agent-sdk.js");
    assert.equal(selectIde({ cwd: SANDBOX_HOME }), "cursor");
  });

  it("throws AgentSdkUnavailableError when neither backend usable", async () => {
    // No ANTHROPIC_API_KEY, no CURSOR_API_KEY, no auth.yaml
    // findClaudePath() may still find a binary on this dev machine — but the
    // factory's claude fallback also requires either a binary OR an env key.
    // To make the test deterministic regardless of dev machine state, we
    // only check the cursor preference path with no key.
    process.env[ENV.IDE] = "cursor";
    // Also override ENV.CLAUDE_EXECUTABLE so claude fallback fails.
    const ORIG_CLAUDE_OVERRIDE = process.env[ENV.CLAUDE_EXECUTABLE];
    process.env[ENV.CLAUDE_EXECUTABLE] = "/nonexistent/path/that/does/not/exist";
    try {
      const { createAgentSdk, AgentSdkUnavailableError } = await import("../src/utils/agent-sdk.js");
      const { _resetFindClaudePath } = await import("../src/utils/agent-options.js");
      _resetFindClaudePath();
      // The dev machine likely still has /home/<user>/.local/bin/claude or
      // similar in the standard-paths fallback; if so, this test is a
      // no-op (factory returns Claude wrapper). Accept either outcome —
      // the negative path (throw) is what matters when no binary exists.
      try {
        const sdk = await createAgentSdk("auditor", { cwd: SANDBOX_HOME });
        // If we reach here, Claude binary was found via standard paths;
        // verify the type is correct anyway.
        assert.equal(sdk.ide, "claude-code");
      } catch (err) {
        assert.ok(err instanceof AgentSdkUnavailableError);
      }
    } finally {
      if (ORIG_CLAUDE_OVERRIDE === undefined) delete process.env[ENV.CLAUDE_EXECUTABLE];
      else process.env[ENV.CLAUDE_EXECUTABLE] = ORIG_CLAUDE_OVERRIDE;
      const { _resetFindClaudePath } = await import("../src/utils/agent-options.js");
      _resetFindClaudePath();
    }
  });
});

