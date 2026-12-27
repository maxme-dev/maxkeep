/**
 * Checks the approved entries against the project and each other. The agent can
 * only read. What it proposes goes to the inbox, so a person decides on each.
 */

import { ENV } from "../brand.js";
import { approvedEntries } from "../entries/approved.js";
import { proposeTool, type ProposeInput } from "../tools/agent-tools.js";
import { DEFAULT_AUDITOR_MODEL } from "../types.js";
import { buildAgentEnv, claudePathForSdk } from "../utils/agent-options.js";
import { createAgentSdk, type AgentSdk } from "../utils/agent-sdk.js";
import { KB_PROMPT, MAX_PROPOSALS } from "./kb-prompt.js";

const MAX_COST_USD = 3;
const MAX_TURNS = 80;

const text = { type: "string" };
const SCHEMA = {
  type: "object", additionalProperties: false, required: ["proposals"],
  properties: { proposals: { type: "array", items: {
    type: "object", additionalProperties: false, required: ["change", "id", "title", "text", "why", "quote"],
    properties: { change: { enum: ["retire", "replace"] }, id: text, title: text, text, why: text, quote: text },
  } } },
};

export interface KbAudit { entries: number; added: number; notAdded: string[]; costUsd: number }

export async function runKbAudit(project: string, opts: { model?: string; sdk?: AgentSdk } = {}): Promise<KbAudit> {
  const entries = approvedEntries(project);
  if (entries.length === 0) return { entries: 0, added: 0, notAdded: [], costUsd: 0 };
  const sdk = opts.sdk ?? (await createAgentSdk("auditor", { cwd: project }));
  const claudePath = claudePathForSdk();
  const list = entries.map(({ id, kind, title, date, text, details }) => ({ id, kind, title, date, text, details }));
  const stream = sdk.query({
    prompt: `The approved entries of the project in ${project}:\n${JSON.stringify(list, null, 1)}`,
    options: {
      cwd: project,
      model: opts.model ?? DEFAULT_AUDITOR_MODEL,
      systemPrompt: KB_PROMPT,
      settingSources: [],
      tools: ["Read", "Grep", "Glob"],
      disallowedTools: ["Read(**/.env)", "Read(**/.env.*)", "Read(**/*.pem)", "Read(**/*.key)"],
      mcpServers: {},
      strictMcpConfig: true,
      permissionMode: "dontAsk",
      persistSession: false,
      maxTurns: MAX_TURNS,
      maxBudgetUsd: MAX_COST_USD,
      outputFormat: { type: "json_schema", schema: SCHEMA },
      env: { ...buildAgentEnv(), [ENV.SKIP_HOOKS]: "1" },
      ...(claudePath ? { pathToClaudeCodeExecutable: claudePath } : {}),
    },
  });
  for await (const msg of stream) {
    if (msg.type !== "result") continue;
    const proposals = (msg.structured_output as { proposals?: unknown } | undefined)?.proposals;
    if (msg.subtype !== "success" || !Array.isArray(proposals)) throw new Error(`The check gave no usable answer: ${msg.subtype} ${String(msg.result ?? "").slice(0, 200)}`);
    const result: KbAudit = { entries: entries.length, added: 0, notAdded: [], costUsd: msg.total_cost_usd ?? 0 };
    for (const p of proposals.slice(0, MAX_PROPOSALS) as Array<ProposeInput & { id: string }>) {
      const about = entries.find((e) => e.id === p.id);
      try {
        if (!about) throw new Error("there is no such entry");
        if (p.change !== "retire" && p.change !== "replace") throw new Error("only an existing entry can be changed");
        const said = proposeTool(project, { ...p, kind: about.kind === "memory" ? "gotcha" : about.kind as ProposeInput["kind"] });
        if (said.startsWith("Added")) result.added++; else result.notAdded.push(`${p.id}: ${said}`);
      } catch (err) { result.notAdded.push(`${p.id}: ${(err as Error).message}`); }
    }
    return result;
  }
  throw new Error("The check ended without an answer.");
}
