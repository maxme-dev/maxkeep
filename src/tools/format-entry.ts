/** One entry as text, for `recall`. */

import type { StoredEntry } from "../entries/store.js";
import type { Memory, Decision } from "../types.js";

const SAID = { user: "the user said", "tool-output": "from tool output", agent: "quoted by an agent, not checked", "older-entry": "converted by the user" };

export function formatStored(e: StoredEntry): string {
  const field = (name: string, value: string | undefined) => (value ? [`- **${name}**: ${value}`] : []);
  return [
    `# ${e.id}: ${e.title}`,
    "",
    ...field("kind", e.kind),
    ...field("enforce", e.enforce),
    ...field("applies to", [...e.paths, ...e.commands, ...e.errors].join(", ")),
    ...field("approved", e.approved),
    ...field("added automatically, not reviewed", e.automatic),
    ...field("holds until", e.expires),
    ...field("replaces", e.supersedes.join(", ")),
    ...field("recorded in", e.points_to),
    ...field("evidence", `"${e.evidence.quote}" (${SAID[e.evidence.type]})`),
    ...(e.text ? ["", e.text] : []),
    ...(e.details ? ["", "## Details", "", e.details] : []),
  ].join("\n");
}

export function formatMemory(m: Memory): string {
  const lines = [
    `# ${m.title}`,
    "",
    `- **type**: ${m.type}`,
    `- **slug**: ${m.slug}`,
    `- **date**: ${m.date}`,
    `- **source**: ${m.source}`,
    ...(m.scope ? [`- **scope**: ${m.scope.join(", ")}`] : []),
    ...(m.keywords && m.keywords.length ? [`- **keywords**: ${m.keywords.join(", ")}`] : []),
    "",
    "## Description",
    "",
    m.description,
  ];
  if (m.body) {
    lines.push("", "## Body", "", m.body);
  }
  return lines.join("\n");
}

export function formatDecision(d: Decision): string {
  const lines = [
    `# ${d.id}: ${d.title}`,
    "",
    `- **enforce**: ${d.enforce ?? "-"}`,
    `- **status**: ${d.status ?? "active"}`,
    `- **date**: ${d.date}`,
    `- **source**: ${d.source}`,
    ...(d.scope ? [`- **scope**: ${d.scope.join(", ")}`] : []),
    "",
    "## Decision",
    "",
    d.decision,
  ];
  if (d.reasoning) {
    lines.push("", "## Reasoning", "", d.reasoning);
  }
  return lines.join("\n");
}
