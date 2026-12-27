/**
 * Claude Agent SDK wrapper conforming to the AgentSdk interface.
 *
 * Thin pass-through over `await import("@anthropic-ai/claude-agent-sdk")`.
 * Two failures are handled here: Claude Code exiting early, and ending without
 * a result.
 * Today's hot path: every `for await (const msg of q)` loop in
 * src/agents/* receives the raw SDK message stream — we yield it as-is
 * and rely on the AgentMessage shape being a superset of the Claude SDK
 * Message envelope.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SpawnedProcess, SpawnOptions } from "@anthropic-ai/claude-agent-sdk";
import type { AgentRole } from "./agent-options.js";
import type { AgentMessage, AgentQuery, AgentSdk } from "./agent-sdk.js";

/**
 * What the SDK does by default, except that a failed write is not fatal. If
 * `claude` exits before reading its input, the write fails with EPIPE, and an
 * error event nobody listens to ends our own process, cleanup included.
 */
function spawnClaude({ command, args, cwd, env, signal }: SpawnOptions): SpawnedProcess {
  const child = spawn(command, args, {
    cwd, env, signal, windowsHide: true,
    stdio: ["pipe", "pipe", process.env.DEBUG_CLAUDE_AGENT_SDK ? "inherit" : "ignore"],
  });
  child.stdin!.on("error", () => { /* the exit code, or the missing result, says what went wrong */ });
  return child as unknown as SpawnedProcess;
}

/**
 * The plugin comes without this package, so say how to get it. Nothing installs it by
 * itself. Its optional part is a 200 MB copy of Claude Code, which the user already has.
 */
async function loadSdk() {
  try {
    return await import("@anthropic-ai/claude-agent-sdk");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ERR_MODULE_NOT_FOUND") throw err;
    let dir = dirname(process.argv[1] ?? ".");
    while (!existsSync(join(dir, "package.json")) && dirname(dir) !== dir) dir = dirname(dir);
    throw new Error(`The audit needs a package that is not installed. Install it with: npm install --prefix "${dir}" --omit=dev --omit=optional --ignore-scripts`);
  }
}

export function createClaudeAgentSdk(_role: AgentRole): AgentSdk {
  return {
    ide: "claude-code",
    async *query(q: AgentQuery): AsyncIterable<AgentMessage> {
      const sdk = await loadSdk();
      // The Claude SDK's Options type is the source of truth here; we
      // pass our AgentQuery options through with a structural cast.
      // Callers already produce the right shape.
      const stream = sdk.query({
        prompt: q.prompt,
        options: { spawnClaudeCodeProcess: spawnClaude, ...q.options } as unknown as Parameters<typeof sdk.query>[0]["options"],
      });
      let finished = false;
      for await (const msg of stream) {
        if (msg.type === "result") finished = true;
        yield msg as unknown as AgentMessage;
      }
      // Otherwise callers would take an empty answer for a real one.
      if (!finished) throw new Error("Claude Code stopped before it gave a result");
    },
  };
}
