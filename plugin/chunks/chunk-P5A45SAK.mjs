import {
  KINDS,
  currentEntries,
  hasTrigger,
  mustFit,
  readStore,
  retireEntry,
  saveEntry,
  scopeOf,
  storeRoot
} from "./chunk-WNF3V5W2.mjs";
import {
  atomicWrite,
  pathExists,
  removeFile
} from "./chunk-LR3JQIFO.mjs";
import {
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/storage/decisions.ts
import { readFileSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
var DECISIONS_DIR = "decisions";
function listDecisions(projectPath, opts) {
  const dir = decisionsDir(projectPath);
  if (!pathExists(dir)) return [];
  const files = listDecisionFiles(dir);
  const all = files.map((f) => parseDecisionFile(join(dir, f))).filter((d) => d !== null);
  if (opts?.includeAll) return all;
  return all.filter((d) => !d.status || d.status === "active");
}
function markSuperseded(projectPath, id, by) {
  const d = getDecision(projectPath, id);
  if (!d) throw new Error(`Decision ${id} not found`);
  d.status = "superseded";
  d.supersededBy = by;
  atomicWrite(join(decisionsDir(projectPath), `${d.id}-${d.slug}.md`), formatDecisionFile(d));
  rebuildIndex(projectPath);
}
function convertDecision(projectPath, id, save) {
  const dir = decisionsDir(projectPath);
  const name = listDecisionFiles(dir).find((f) => parseDecisionFile(join(dir, f))?.id === id);
  if (!name) throw new Error(`Decision ${id} not found`);
  const file = join(dir, name);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const copy = join(projectPath, STORAGE_DIR, "archive", `${name.slice(0, -3)}-${now.replace(/[:.]/g, "-")}.md`);
  atomicWrite(copy, `${readFileSync(file, "utf-8").trimEnd()}

## Archived ${now.slice(0, 10)}

Converted to the current format, with the same id.
`);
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
function revokeDecision(projectPath, idOrSlug, reason) {
  const d = getDecision(projectPath, idOrSlug);
  if (!d) throw new Error(`Decision ${idOrSlug} not found`);
  d.status = "revoked";
  d.revokedAt = (/* @__PURE__ */ new Date()).toISOString();
  d.revokedReason = reason;
  const dir = decisionsDir(projectPath);
  atomicWrite(join(dir, `${d.id}-${d.slug}.md`), formatDecisionFile(d));
  rebuildIndex(projectPath);
  return d;
}
function getDecision(projectPath, idOrSlug) {
  return listDecisions(projectPath).find(
    (d) => d.id === idOrSlug || d.slug === idOrSlug || d.id.toLowerCase() === idOrSlug.toLowerCase()
  ) ?? null;
}
function decisionsDir(projectPath) {
  return join(projectPath, STORAGE_DIR, DECISIONS_DIR);
}
function listScopedDecisions(projectPath, workspacePath) {
  const projectDecisions = listDecisions(projectPath);
  if (!workspacePath || workspacePath === projectPath) return projectDecisions;
  const projectName = basename(projectPath);
  const wsDecisions = listDecisions(workspacePath);
  const relevantWs = wsDecisions.filter(
    (d) => d.scope && (d.scope.includes(projectName) || d.scope.includes("all"))
  );
  const projectIds = new Set(projectDecisions.map((d) => d.id));
  return [...projectDecisions, ...relevantWs.filter((d) => !projectIds.has(d.id))];
}
function listDecisionFiles(dir) {
  try {
    return readdirSync(dir).filter((f) => f.startsWith("D-") && f.endsWith(".md")).sort();
  } catch {
    return [];
  }
}
function formatDecisionFile(d) {
  const scopeLine = d.scope?.length ? `
scope: ${d.scope.join(", ")}` : "";
  const statusLine = d.status ? `
status: ${d.status}` : "";
  const supersededByLine = d.supersededBy ? `
supersededBy: ${d.supersededBy}` : "";
  const supersedesLine = d.supersedes?.length ? `
supersedes: ${d.supersedes.join(", ")}` : "";
  const revokedAtLine = d.revokedAt ? `
revokedAt: ${d.revokedAt}` : "";
  const revokedReasonLine = d.revokedReason ? `
revokedReason: ${d.revokedReason}` : "";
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
function parseDecisionFile(filePath) {
  try {
    const content = readFileSync(filePath, "utf-8");
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!fmMatch) return null;
    const fm = fmMatch[1];
    const body = fmMatch[2];
    if (/^kind:/m.test(fm)) return null;
    const get = (key) => {
      const m = fm.match(new RegExp(`^${key}:\\s*(.*)$`, "m"));
      return m ? m[1].trim() : "";
    };
    const id = get("id");
    const title = get("title");
    if (!id || !title) return null;
    const enforceRaw = get("enforce");
    const scopeRaw = get("scope");
    const decisionMatch = body.match(/#\s+.*?\n\n([\s\S]*?)(?=\n## Reasoning)/m) ?? body.match(/#\s+.*?\n\n([\s\S]*)/m);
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
      source: get("source") || "manual",
      enforce: enforceRaw === "required" || enforceRaw === "advisory" ? enforceRaw : null,
      sessionId: get("sessionId") || null,
      ...scopeRaw ? { scope: scopeRaw.split(",").map((s) => s.trim()).filter(Boolean) } : {},
      ...statusRaw && ["active", "superseded", "deprecated", "revoked"].includes(statusRaw) ? { status: statusRaw } : {},
      ...supersededByRaw ? { supersededBy: supersededByRaw } : {},
      ...supersedesRaw ? { supersedes: supersedesRaw.split(",").map((s) => s.trim()).filter(Boolean) } : {},
      ...revokedAtRaw ? { revokedAt: revokedAtRaw } : {},
      ...revokedReasonRaw ? { revokedReason: revokedReasonRaw } : {}
    };
  } catch {
    return null;
  }
}
function rebuildIndex(projectPath) {
  const decisions = listDecisions(projectPath);
  const dir = decisionsDir(projectPath);
  if (decisions.length === 0) {
    removeFile(join(dir, "index.md"));
    return;
  }
  const lines = ["# Decision Log", "", `${decisions.length} decision(s) recorded.`, "", "| ID | Title | Enforce | Source | Date |", "|---|---|---|---|---|"];
  for (const d of decisions) lines.push(`| ${d.id} | ${d.title} | ${d.enforce ?? "-"} | ${d.source} | ${d.date} |`);
  atomicWrite(join(dir, "index.md"), lines.join("\n") + "\n");
}

// src/storage/memory.ts
import { readFileSync as readFileSync2, readdirSync as readdirSync2 } from "node:fs";
import { join as join2, basename as basename2 } from "node:path";
var MEMORY_DIR = "memory";
var FEEDBACK_DIR = "feedback";
var PATTERNS_DIR = "patterns";
function listMemories(projectPath, type) {
  const result = [];
  const dirs = [
    { subdir: FEEDBACK_DIR, type: "feedback" },
    { subdir: PATTERNS_DIR, type: "pattern" }
  ];
  for (const { subdir, type: dirType } of dirs) {
    if (type && type !== dirType) continue;
    const dir = join2(memoryDir(projectPath), subdir);
    if (!pathExists(dir)) continue;
    try {
      for (const f of readdirSync2(dir).filter((f2) => f2.endsWith(".md")).sort()) {
        const m = parseMemoryFile(join2(dir, f));
        if (m) result.push(m);
      }
    } catch {
    }
  }
  return result;
}
function listScopedMemories(projectPath, workspacePath) {
  const projectMemories = listMemories(projectPath);
  if (!workspacePath || workspacePath === projectPath) return projectMemories;
  const projectName = basename2(projectPath);
  const wsMemories = listMemories(workspacePath);
  const relevantWs = wsMemories.filter(
    (m) => m.scope && (m.scope.includes(projectName) || m.scope.includes("all"))
  );
  const projectSlugs = new Set(projectMemories.map((m) => m.slug));
  return [...projectMemories, ...relevantWs.filter((m) => !projectSlugs.has(m.slug))];
}
function getMemory(projectPath, slug) {
  return listMemories(projectPath).find((m) => m.slug === slug) ?? null;
}
function archiveMemory(projectPath, m, reason) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const file = `${m.slug}-${now.replace(/[:.]/g, "-")}.md`;
  atomicWrite(join2(projectPath, STORAGE_DIR, "archive", file), `${formatMemoryFile(m)}
## Archived ${now.slice(0, 10)}

${reason}
`);
}
function deleteMemory(projectPath, slug, type) {
  for (const subdir of [FEEDBACK_DIR, PATTERNS_DIR]) {
    if (type && subdir !== (type === "feedback" ? FEEDBACK_DIR : PATTERNS_DIR)) continue;
    if (removeFile(join2(memoryDir(projectPath), subdir, `${slug}.md`))) return true;
  }
  return false;
}
function memoryDir(projectPath) {
  return join2(projectPath, STORAGE_DIR, MEMORY_DIR);
}
function formatMemoryFile(m) {
  return `---
slug: ${m.slug}
type: ${m.type}
title: ${m.title}
source: ${m.source}
date: ${m.date}
keywords: ${m.keywords.join(", ")}
sessionId: ${m.sessionId ?? ""}${m.scope ? `
scope: ${m.scope.join(", ")}` : ""}
---

# ${m.title}

${m.description}

## Details

${m.body}
`;
}
function parseMemoryFile(filePath) {
  try {
    const content = readFileSync2(filePath, "utf-8");
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!fmMatch) return null;
    const fm = fmMatch[1];
    const body = fmMatch[2];
    const get = (key) => {
      const m = fm.match(new RegExp(`^${key}:[ \\t]*(.*)$`, "m"));
      return m ? m[1].trim() : "";
    };
    const slug = get("slug");
    const type = get("type");
    const title = get("title");
    if (!slug || !title || type !== "feedback" && type !== "pattern") return null;
    const keywordsRaw = get("keywords");
    const scopeRaw = get("scope");
    const descMatch = body.match(/#\s+.*?\n\n([\s\S]*?)(?=\n## Details)/m) ?? body.match(/#\s+.*?\n\n([\s\S]*)/m);
    const detailsMatch = body.match(/## Details\n\n([\s\S]*)/m);
    return {
      slug,
      type,
      title,
      description: descMatch?.[1]?.trim() ?? "",
      keywords: keywordsRaw ? keywordsRaw.split(",").map((k) => k.trim()).filter(Boolean) : [],
      source: get("source") || "manual",
      sessionId: get("sessionId") || null,
      date: get("date"),
      body: detailsMatch?.[1]?.trim() ?? "",
      ...scopeRaw ? { scope: scopeRaw.split(",").map((s) => s.trim()).filter(Boolean) } : {}
    };
  } catch {
    return null;
  }
}

// src/entries/approved.ts
var fromDecision = (d) => ({ id: d.id, kind: "decision", title: d.title, text: d.decision, details: d.reasoning, enforce: d.enforce ?? void 0, date: d.date });
var fromMemory = (m) => ({ id: m.slug, kind: "memory", title: m.title, text: m.description, details: `${m.keywords.join(" ")} ${m.body}`.trim(), date: m.date });
var fromEntry = (e) => ({ id: e.id, kind: e.kind, title: e.title, text: e.text, details: e.details, enforce: e.enforce, date: e.created, entry: e });
function approvedEntries(projectPath, old) {
  const root = storeRoot("project", projectPath);
  const taken = new Set(readStore(root).entries.flatMap((e) => [e.id, ...e.supersedes]));
  return [
    ...currentEntries(root).filter((e) => scopeOf(e) === "project").map(fromEntry),
    ...[...(old?.decisions ?? listDecisions(projectPath)).map(fromDecision), ...(old?.memories ?? listMemories(projectPath)).map(fromMemory)].filter((e) => !taken.has(e.id))
  ];
}
var personalEntries = () => currentEntries(storeRoot("personal", "")).filter((e) => scopeOf(e) === "personal").map(fromEntry);
function findApproved(projectPath, id) {
  const wanted = id.trim().toLowerCase();
  return [...approvedEntries(projectPath), ...personalEntries()].find((e) => e.id.toLowerCase() === wanted) ?? null;
}
var isPersonalKind = (kind) => Object.hasOwn(KINDS, kind) && KINDS[kind].scope === "personal";
var sameFamily = (kind, e) => familyOf(kind) === familyOf(e.kind);
var familyOf = (kind) => isPersonalKind(kind) ? "personal" : kind === "rule" || kind === "decision" ? "ruling" : "learned";
var sameStore = (projectPath, kind) => isPersonalKind(kind) ? personalEntries() : approvedEntries(projectPath);
var entriesLike = (projectPath, kind) => sameStore(projectPath, kind).filter((e) => sameFamily(kind, e));
function saveApproved(projectPath, input, on, how = "replace", opts = {}) {
  if (how === "update") {
    if (!on?.entry) throw new Error("Not saved: only an entry in the current format can be updated.");
    const r2 = saveEntry(projectPath, { ...input, update: on.id }, { ...withLimit(projectPath, opts), approved: true });
    if (r2.outcome !== "saved") throw new Error("Not saved: another entry changed at the same time. Try again.");
    return r2;
  }
  const replaces = on;
  const older = replaces && !replaces.entry ? replaces : void 0;
  const everywhere = !hasTrigger({ paths: input.paths ?? [], commands: input.commands ?? [], errors: input.errors ?? [] }) && !replaces?.entry;
  const r = saveEntry(projectPath, {
    ...everywhere ? { load: "always" } : {},
    ...input,
    ...replaces?.entry ? { replaces: replaces.id } : {},
    // The person decided what it is close to, so nothing here asks again.
    ...older ? { supersedes: [older.id], enforce: input.enforce ?? older.enforce } : {},
    distinct_from: sameStore(projectPath, input.kind).map((e) => e.id)
  }, { ...withLimit(projectPath, opts), approved: true });
  if (r.outcome !== "saved" && r.outcome !== "exists") throw new Error("Not saved: another entry was added at the same time. Try again.");
  if (older && !opts.dryRun) dropOlder(projectPath, older, `Replaced by ${r.entry.id}.`, r.entry.id);
  return { entry: r.entry, warnings: r.outcome === "saved" ? r.warnings : [] };
}
function convertApproved(projectPath, older, input, opts = {}) {
  if (older.kind !== "decision" || input.kind !== "decision") return saveApproved(projectPath, input, older, "replace", opts).entry;
  const save = () => {
    const r = saveEntry(projectPath, {
      ...input,
      ...input.paths?.length ? {} : { load: "always" },
      distinct_from: approvedEntries(projectPath).map((e) => e.id)
    }, { ...withLimit(projectPath, opts), approved: true, id: older.id });
    if (r.outcome !== "saved" && r.outcome !== "exists") throw new Error("Not saved: another entry was added at the same time. Try again.");
    return r.entry;
  };
  return opts.dryRun ? save() : convertDecision(projectPath, older.id, save);
}
function givePath(projectPath, e, paths, opts = {}) {
  const r = saveEntry(projectPath, {
    scope: scopeOf(e),
    kind: e.kind,
    title: e.title,
    evidence: e.evidence,
    update: e.id,
    paths,
    load: "trigger"
  }, { ...opts, approved: true });
  if (r.outcome !== "saved") throw new Error("Not saved: another entry changed at the same time. Try again.");
  return r.entry;
}
var withLimit = (projectPath, opts) => opts.dryRun ? opts : { check: (e) => {
  opts.check?.(e);
  mustFit(projectPath, e);
} };
var moveOut = (projectPath, e, reason) => dropOlder(projectPath, e, reason);
function retireApproved(projectPath, e, reason) {
  if (e.entry) retireEntry(projectPath, scopeOf(e.entry), e.id, reason);
  else dropOlder(projectPath, e, reason);
}
function dropOlder(projectPath, e, reason, by) {
  if (e.kind === "memory") {
    const m = getMemory(projectPath, e.id);
    if (!m) return;
    archiveMemory(projectPath, m, reason);
    deleteMemory(projectPath, m.slug, m.type);
  } else if (getDecision(projectPath, e.id)) {
    if (by) markSuperseded(projectPath, e.id, by);
    else revokeDecision(projectPath, e.id, reason);
  }
}

export {
  listScopedDecisions,
  listScopedMemories,
  approvedEntries,
  personalEntries,
  findApproved,
  isPersonalKind,
  sameFamily,
  entriesLike,
  saveApproved,
  convertApproved,
  givePath,
  moveOut,
  retireApproved
};
