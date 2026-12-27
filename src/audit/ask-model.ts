/**
 * One run of a small model over text that it reads from files, in the user's own
 * Claude Code. It can read the copy and nothing else, and it can't change anything.
 */

import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENV } from "../brand.js";
import { buildAgentEnv, claudePathForSdk } from "../utils/agent-options.js";
import { createAgentSdk, type AgentSdk } from "../utils/agent-sdk.js";

const MAX_COST_USD = 3;
const TIMEOUT_MS = 15 * 60_000;

export interface Question {
  /** How the prompt starts, such as "The session is in". */
  about: string;
  /** What to do once all is read, such as "return your proposals". */
  finish: string;
  system: string;
  schema: object;
  model: string;
  sdk?: AgentSdk;
}

/** Throws if the run fails or skips a file: an incomplete reading is never a result. */
export async function askAboutFiles(parts: string[], q: Question): Promise<{ output: { proposals?: unknown }; costUsd: number }> {
  // realpath: on macOS the temp folder is a link, and Read is limited to the real one.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "audit-")));
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const names = parts.map((_, i) => `part-${String(i + 1).padStart(3, "0")}.txt`);
    parts.forEach((p, i) => writeFileSync(join(dir, names[i]), p, { mode: 0o600 }));
    const sdk = q.sdk ?? (await createAgentSdk("auditor", { cwd: dir }));
    const claudePath = claudePathForSdk();
    const stream = sdk.query({
      prompt: `${q.about} ${names.length} file(s) in ${dir}, in order:\n${names.join("\n")}\n\nRead every file completely, then ${q.finish}.`,
      options: {
        cwd: dir,
        model: q.model,
        systemPrompt: q.system,
        settingSources: [],
        // Read-only, and nothing outside the copy. Connectors would also
        // overflow the context window with their tool descriptions.
        tools: ["Read", "Grep"],
        mcpServers: {},
        strictMcpConfig: true,
        permissionMode: "dontAsk",
        persistSession: false,
        maxTurns: names.length * 2 + 20,
        maxBudgetUsd: MAX_COST_USD,
        outputFormat: { type: "json_schema", schema: q.schema },
        abortController: abort,
        env: { ...buildAgentEnv(), [ENV.SKIP_HOOKS]: "1" },
        ...(claudePath ? { pathToClaudeCodeExecutable: claudePath } : {}),
      },
    });

    const unread = new Set(names);
    for await (const msg of stream) {
      if (msg.type === "assistant") {
        for (const b of msg.message?.content ?? []) {
          const input = b.input as { file_path?: string; offset?: number; limit?: number } | undefined;
          if (b.type === "tool_use" && b.name === "Read" && !input?.offset && !input?.limit) {
            unread.delete(String(input?.file_path).split(/[\\/]/).pop()!);
          }
        }
      } else if (msg.type === "result") {
        const output = msg.structured_output as { proposals?: unknown } | undefined;
        if (msg.subtype !== "success" || !output) throw new Error(`The audit gave no usable answer: ${msg.subtype} ${String(msg.result ?? "").slice(0, 200)}`);
        if (unread.size) throw new Error(`The audit skipped ${unread.size} of ${names.length} parts.`);
        return { output, costUsd: msg.total_cost_usd ?? 0 };
      }
    }
    throw new Error("The audit ended without an answer.");
  } finally {
    clearTimeout(timer);
    rmSync(dir, { recursive: true, force: true });
  }
}
