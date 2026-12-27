/**
 * Memories in the format from before `src/entries/`. They can be read,
 * replaced and retired; new ones are entries.
 *
 * Files:
 *   <storage>/memory/feedback/<slug>.md
 *   <storage>/memory/patterns/<slug>.md
 */

import { STORAGE_DIR } from "../brand.js";
import { readFileSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import { atomicWrite, pathExists, removeFile } from "./engine.js";
import type { Memory, MemoryType } from "../types.js";

const MEMORY_DIR = "memory";
const FEEDBACK_DIR = "feedback";
const PATTERNS_DIR = "patterns";

export function listMemories(projectPath: string, type?: MemoryType): Memory[] {
  const result: Memory[] = [];
  const dirs: { subdir: string; type: MemoryType }[] = [
    { subdir: FEEDBACK_DIR, type: "feedback" },
    { subdir: PATTERNS_DIR, type: "pattern" },
  ];

  for (const { subdir, type: dirType } of dirs) {
    if (type && type !== dirType) continue;
    const dir = join(memoryDir(projectPath), subdir);
    if (!pathExists(dir)) continue;
    try {
      for (const f of readdirSync(dir).filter(f => f.endsWith(".md")).sort()) {
        const m = parseMemoryFile(join(dir, f));
        if (m) result.push(m);
      }
    } catch {}
  }
  return result;
}

export function listScopedMemories(projectPath: string, workspacePath?: string): Memory[] {
  const projectMemories = listMemories(projectPath);
  if (!workspacePath || workspacePath === projectPath) return projectMemories;

  const projectName = basename(projectPath);
  const wsMemories = listMemories(workspacePath);
  const relevantWs = wsMemories.filter(m =>
    m.scope && (m.scope.includes(projectName) || m.scope.includes("all"))
  );
  const projectSlugs = new Set(projectMemories.map(m => m.slug));
  return [...projectMemories, ...relevantWs.filter(m => !projectSlugs.has(m.slug))];
}

export function getMemory(projectPath: string, slug: string): Memory | null {
  return listMemories(projectPath).find(m => m.slug === slug) ?? null;
}

/** Keeps a copy of a memory that is about to be replaced or retired. Nothing loads these. */
export function archiveMemory(projectPath: string, m: Memory, reason: string): void {
  const now = new Date().toISOString();
  const file = `${m.slug}-${now.replace(/[:.]/g, "-")}.md`;
  atomicWrite(join(projectPath, STORAGE_DIR, "archive", file), `${formatMemoryFile(m)}\n## Archived ${now.slice(0, 10)}\n\n${reason}\n`);
}

export function deleteMemory(projectPath: string, slug: string, type?: MemoryType): boolean {
  for (const subdir of [FEEDBACK_DIR, PATTERNS_DIR]) {
    if (type && subdir !== (type === "feedback" ? FEEDBACK_DIR : PATTERNS_DIR)) continue;
    if (removeFile(join(memoryDir(projectPath), subdir, `${slug}.md`))) return true;
  }
  return false;
}

export function memoryDir(projectPath: string): string {
  return join(projectPath, STORAGE_DIR, MEMORY_DIR);
}

// --- File format ---

function formatMemoryFile(m: Memory): string {
  return `---
slug: ${m.slug}
type: ${m.type}
title: ${m.title}
source: ${m.source}
date: ${m.date}
keywords: ${m.keywords.join(", ")}
sessionId: ${m.sessionId ?? ""}${m.scope ? `\nscope: ${m.scope.join(", ")}` : ""}
---

# ${m.title}

${m.description}

## Details

${m.body}
`;
}

function parseMemoryFile(filePath: string): Memory | null {
  try {
    const content = readFileSync(filePath, "utf-8");
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!fmMatch) return null;

    const fm = fmMatch[1];
    const body = fmMatch[2];
    const get = (key: string): string => {
      const m = fm.match(new RegExp(`^${key}:[ \\t]*(.*)$`, "m"));
      return m ? m[1].trim() : "";
    };

    const slug = get("slug");
    const type = get("type") as MemoryType;
    const title = get("title");
    if (!slug || !title || (type !== "feedback" && type !== "pattern")) return null;

    const keywordsRaw = get("keywords");
    const scopeRaw = get("scope");

    // Try to split body into description + details. If no ## Details section, entire body after title is the description.
    const descMatch = body.match(/#\s+.*?\n\n([\s\S]*?)(?=\n## Details)/m)
      ?? body.match(/#\s+.*?\n\n([\s\S]*)/m);
    const detailsMatch = body.match(/## Details\n\n([\s\S]*)/m);

    return {
      slug, type, title,
      description: descMatch?.[1]?.trim() ?? "",
      keywords: keywordsRaw ? keywordsRaw.split(",").map(k => k.trim()).filter(Boolean) : [],
      source: (get("source") || "manual") as Memory["source"],
      sessionId: get("sessionId") || null,
      date: get("date"),
      body: detailsMatch?.[1]?.trim() ?? "",
      ...(scopeRaw ? { scope: scopeRaw.split(",").map(s => s.trim()).filter(Boolean) } : {}),
    };
  } catch {
    return null;
  }
}
