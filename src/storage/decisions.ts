/**
 * Decisions in the format from before `src/entries/`. They can be read,
 * replaced and retired; new ones are entries.
 *
 * Files:
 *   <storage>/decisions/index.md          summary
 *   <storage>/decisions/D-001-<slug>.md   individual records
 */

import { STORAGE_DIR } from "../brand.js";
import { readFileSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import { atomicWrite, pathExists, removeFile } from "./engine.js";
import type { Decision } from "../types.js";

const DECISIONS_DIR = "decisions";

/**
 * List decisions, defaulting to only active ones.
 * Pass `{ includeAll: true }` to include superseded/deprecated/revoked.
 * Decisions without a `status` field are treated as active (backward compat).
 */
export function listDecisions(projectPath: string, opts?: { includeAll?: boolean }): Decision[] {
  const dir = decisionsDir(projectPath);
  if (!pathExists(dir)) return [];

  const files = listDecisionFiles(dir);
  const all = files.map(f => parseDecisionFile(join(dir, f))).filter((d): d is Decision => d !== null);
  if (opts?.includeAll) return all;
  return all.filter(d => !d.status || d.status === "active");
}

/** Marks a decision as replaced by an entry in today's format. */
export function markSuperseded(projectPath: string, id: string, by: string): void {
  const d = getDecision(projectPath, id);
  if (!d) throw new Error(`Decision ${id} not found`);
  d.status = "superseded";
  d.supersededBy = by;
  atomicWrite(join(decisionsDir(projectPath), `${d.id}-${d.slug}.md`), formatDecisionFile(d));
  rebuildIndex(projectPath);
}

/**
 * Moves a decision out of the way of its converted copy, which has the same id
 * and may have the same file name. `save` writes the copy; if it throws, nothing changes.
 */
export function convertDecision<T extends { file: string }>(projectPath: string, id: string, save: () => T): T {
  const dir = decisionsDir(projectPath);
  const name = listDecisionFiles(dir).find((f) => parseDecisionFile(join(dir, f))?.id === id);
  if (!name) throw new Error(`Decision ${id} not found`);
  const file = join(dir, name);
  const now = new Date().toISOString();
  const copy = join(projectPath, STORAGE_DIR, "archive", `${name.slice(0, -3)}-${now.replace(/[:.]/g, "-")}.md`);
  atomicWrite(copy, `${readFileSync(file, "utf-8").trimEnd()}\n\n## Archived ${now.slice(0, 10)}\n\nConverted to the current format, with the same id.\n`);
  try {
    const saved = save();
    if (saved.file !== file) removeFile(file);
    rebuildIndex(projectPath);
    return saved;
  } catch (err) {
    removeFile(copy);
    throw err;
  }
}

/**
 * Revoke a decision without replacement (e.g. rule no longer applies).
 */
export function revokeDecision(
  projectPath: string,
  idOrSlug: string,
  reason: string,
): Decision {
  const d = getDecision(projectPath, idOrSlug);
  if (!d) throw new Error(`Decision ${idOrSlug} not found`);

  d.status = "revoked";
  d.revokedAt = new Date().toISOString();
  d.revokedReason = reason;
  const dir = decisionsDir(projectPath);
  atomicWrite(join(dir, `${d.id}-${d.slug}.md`), formatDecisionFile(d));
  rebuildIndex(projectPath);

  return d;
}

export function getDecision(projectPath: string, idOrSlug: string): Decision | null {
  return listDecisions(projectPath).find(d =>
    d.id === idOrSlug || d.slug === idOrSlug || d.id.toLowerCase() === idOrSlug.toLowerCase()
  ) ?? null;
}

export function decisionsDir(projectPath: string): string {
  return join(projectPath, STORAGE_DIR, DECISIONS_DIR);
}

export function listScopedDecisions(projectPath: string, workspacePath?: string): Decision[] {
  const projectDecisions = listDecisions(projectPath);
  if (!workspacePath || workspacePath === projectPath) return projectDecisions;

  const projectName = basename(projectPath);
  const wsDecisions = listDecisions(workspacePath);
  const relevantWs = wsDecisions.filter(d =>
    d.scope && (d.scope.includes(projectName) || d.scope.includes("all"))
  );
  const projectIds = new Set(projectDecisions.map(d => d.id));
  return [...projectDecisions, ...relevantWs.filter(d => !projectIds.has(d.id))];
}

// --- Internal ---

function listDecisionFiles(dir: string): string[] {
  try {
    return readdirSync(dir).filter(f => f.startsWith("D-") && f.endsWith(".md")).sort();
  } catch {
    return [];
  }
}

function formatDecisionFile(d: Decision): string {
  const scopeLine = d.scope?.length ? `\nscope: ${d.scope.join(", ")}` : "";
  const statusLine = d.status ? `\nstatus: ${d.status}` : "";
  const supersededByLine = d.supersededBy ? `\nsupersededBy: ${d.supersededBy}` : "";
  const supersedesLine = d.supersedes?.length ? `\nsupersedes: ${d.supersedes.join(", ")}` : "";
  const revokedAtLine = d.revokedAt ? `\nrevokedAt: ${d.revokedAt}` : "";
  const revokedReasonLine = d.revokedReason ? `\nrevokedReason: ${d.revokedReason}` : "";
  return `---
id: ${d.id}
slug: ${d.slug}
title: ${d.title}
date: ${d.date}
source: ${d.source}
enforce: ${d.enforce ?? ""}
sessionId: ${d.sessionId ?? ""}${scopeLine}${statusLine}${supersededByLine}${supersedesLine}${revokedAtLine}${revokedReasonLine}
---

# ${d.title}

${d.decision}

## Reasoning

${d.reasoning}
`;
}

function parseDecisionFile(filePath: string): Decision | null {
  try {
    const content = readFileSync(filePath, "utf-8");
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!fmMatch) return null;

    const fm = fmMatch[1];
    const body = fmMatch[2];
    if (/^kind:/m.test(fm)) return null; // an entry in today's format, which has its own reader
    const get = (key: string): string => {
      const m = fm.match(new RegExp(`^${key}:\\s*(.*)$`, "m"));
      return m ? m[1].trim() : "";
    };

    const id = get("id");
    const title = get("title");
    if (!id || !title) return null;

    const enforceRaw = get("enforce");
    const scopeRaw = get("scope");

    // Try to split body into decision + reasoning. If no ## Reasoning section, entire body after title is the decision.
    const decisionMatch = body.match(/#\s+.*?\n\n([\s\S]*?)(?=\n## Reasoning)/m)
      ?? body.match(/#\s+.*?\n\n([\s\S]*)/m);
    const reasoningMatch = body.match(/## Reasoning\n\n([\s\S]*)/m);

    const statusRaw = get("status");
    const supersededByRaw = get("supersededBy");
    const supersedesRaw = get("supersedes");
    const revokedAtRaw = get("revokedAt");
    const revokedReasonRaw = get("revokedReason");

    return {
      id,
      slug: get("slug"),
      title,
      decision: decisionMatch?.[1]?.trim() ?? "",
      reasoning: reasoningMatch?.[1]?.trim() ?? "",
      date: get("date"),
      source: (get("source") || "manual") as Decision["source"],
      enforce: enforceRaw === "required" || enforceRaw === "advisory" ? enforceRaw : null,
      sessionId: get("sessionId") || null,
      ...(scopeRaw ? { scope: scopeRaw.split(",").map(s => s.trim()).filter(Boolean) } : {}),
      ...(statusRaw && ["active", "superseded", "deprecated", "revoked"].includes(statusRaw)
        ? { status: statusRaw as Decision["status"] } : {}),
      ...(supersededByRaw ? { supersededBy: supersededByRaw } : {}),
      ...(supersedesRaw ? { supersedes: supersedesRaw.split(",").map(s => s.trim()).filter(Boolean) } : {}),
      ...(revokedAtRaw ? { revokedAt: revokedAtRaw } : {}),
      ...(revokedReasonRaw ? { revokedReason: revokedReasonRaw } : {}),
    };
  } catch {
    return null;
  }
}

function rebuildIndex(projectPath: string): void {
  const decisions = listDecisions(projectPath);
  const dir = decisionsDir(projectPath);
  if (decisions.length === 0) { // entries have no index, so an empty one would only mislead
    removeFile(join(dir, "index.md"));
    return;
  }
  const lines = ["# Decision Log", "", `${decisions.length} decision(s) recorded.`, "", "| ID | Title | Enforce | Source | Date |", "|---|---|---|---|---|"];
  for (const d of decisions) lines.push(`| ${d.id} | ${d.title} | ${d.enforce ?? "-"} | ${d.source} | ${d.date} |`);
  atomicWrite(join(dir, "index.md"), lines.join("\n") + "\n");
}
