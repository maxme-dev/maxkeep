/**
 * The simplest audit: one agent reads the whole session copy once and
 * proposes entries; plain code checks them. Nothing is written to memory.
 */

import { readFileSync } from "node:fs";
import { DEFAULT_ANALYZE_MODEL } from "../types.js";
import type { AgentSdk } from "../utils/agent-sdk.js";
import { askAboutFiles } from "./ask-model.js";
import { AUDIT_PROMPT } from "./audit-prompt.js";
import { checkProposals, KINDS, type CheckResult } from "./check-proposals.js";
import { readSession, renderParts } from "./transcript-copy.js";

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["proposals"],
  properties: {
    proposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "title", "text", "why", "replaces", "evidence"],
        properties: {
          kind: { enum: KINDS },
          title: { type: "string" },
          text: { type: "string" },
          why: { type: "string" },
          replaces: { type: "string" },
          evidence: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["block", "quote"],
              properties: { block: { type: "string", pattern: "^B[0-9]+$" }, quote: { type: "string" } },
            },
          },
        },
      },
    },
  },
};

export interface SessionAudit extends CheckResult {
  model: string;
  costUsd: number;
  parts: number;
  /** Last complete line read. A resumed session continues after it. */
  lastLine: number;
}

/** Throws if the run fails or skips part of the session: an incomplete audit is never a result. */
export async function auditSession(
  transcriptPath: string,
  opts: { model?: string; sdk?: AgentSdk; afterLine?: number } = {},
): Promise<SessionAudit> {
  const model = opts.model ?? DEFAULT_ANALYZE_MODEL;
  const jsonl = readFileSync(transcriptPath, "utf-8");
  const lastLine = jsonl.split("\n").length - 1;
  const blocks = readSession(jsonl).filter((b) => b.line > (opts.afterLine ?? 0));
  // Without a word from a person there is nothing to confirm an entry.
  const parts = blocks.some((b) => b.speaker === "user") ? renderParts(blocks) : [];
  if (parts.length === 0) return { model, costUsd: 0, parts: 0, lastLine, kept: [], dropped: [] };

  const { output, costUsd } = await askAboutFiles(parts, {
    about: "The session is in", finish: "return your proposals", system: AUDIT_PROMPT, schema: SCHEMA, model, sdk: opts.sdk,
  });
  return { model, costUsd, parts: parts.length, lastLine, ...checkProposals(output.proposals, blocks) };
}
