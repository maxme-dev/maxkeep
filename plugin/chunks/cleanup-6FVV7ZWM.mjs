import {
  STORAGE_DIR
} from "./chunk-SPPRDQP3.mjs";
import {
  pathExists,
  readJson,
  removeFile
} from "./chunk-LR3JQIFO.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/tools/cleanup.ts
import { readdirSync, readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import { join, basename } from "node:path";
function cleanupLegacyArtifacts(projectPath, opts) {
  const log = opts.onProgress ?? (() => {
  });
  const result = {
    sessionsDeleted: 0,
    auditLogsDeleted: 0,
    legacyDirsRemoved: [],
    backupPath: null
  };
  const acDir = join(projectPath, STORAGE_DIR);
  if (!pathExists(acDir)) {
    log(`No ${STORAGE_DIR}/ found, nothing to clean.`);
    return result;
  }
  const backupDir = join(acDir, "backups", `legacy-${(/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-").slice(0, 19)}`);
  if (!opts.dryRun) {
    mkdirSync(backupDir, { recursive: true });
    result.backupPath = backupDir;
  }
  const sessionsDir = join(acDir, "sessions");
  if (pathExists(sessionsDir)) {
    for (const entry of readdirSync(sessionsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const metaPath = join(sessionsDir, entry.name, "meta.json");
      const session = readJson(metaPath);
      if (!session) continue;
      if (session.origin) continue;
      if (opts.dryRun) {
        log(`  [dry-run] would delete session ${entry.name} (no origin field)`);
      } else {
        const backupSessionDir = join(backupDir, "sessions", entry.name);
        mkdirSync(backupSessionDir, { recursive: true });
        try {
          copyFileSync(metaPath, join(backupSessionDir, "meta.json"));
        } catch {
        }
        rmSync(join(sessionsDir, entry.name), { recursive: true, force: true });
        log(`  deleted session ${entry.name} (no origin)`);
      }
      result.sessionsDeleted++;
    }
  }
  const auditLogsDir = join(acDir, "audit-logs");
  if (pathExists(auditLogsDir)) {
    for (const file of readdirSync(auditLogsDir).filter((f) => f.endsWith(".json"))) {
      const logPath = join(auditLogsDir, file);
      const auditLog = readJson(logPath);
      if (!auditLog) continue;
      if (auditLog.resume) continue;
      if (opts.dryRun) {
        log(`  [dry-run] would delete audit log ${file} (no resume field)`);
      } else {
        const backupLogsDir = join(backupDir, "audit-logs");
        mkdirSync(backupLogsDir, { recursive: true });
        try {
          copyFileSync(logPath, join(backupLogsDir, file));
        } catch {
        }
        removeFile(logPath);
        log(`  deleted audit log ${file} (no resume)`);
      }
      result.auditLogsDeleted++;
    }
  }
  const legacyPaths = [
    join(acDir, "pending-audits"),
    join(acDir, "active-session")
  ];
  for (const p of legacyPaths) {
    if (!pathExists(p)) continue;
    const name = basename(p) ?? p;
    if (opts.dryRun) {
      log(`  [dry-run] would remove legacy ${name}`);
    } else {
      rmSync(p, { recursive: true, force: true });
      log(`  removed legacy ${name}`);
    }
    result.legacyDirsRemoved.push(name);
  }
  return result;
}
function normalizeDecisions(workspacePath, opts) {
  const log = opts.onProgress ?? (() => {
  });
  let filesUpdated = 0;
  let filesSkipped = 0;
  let locations = 0;
  const targets = [];
  const wsDecDir = join(workspacePath, STORAGE_DIR, "decisions");
  if (pathExists(wsDecDir)) targets.push(wsDecDir);
  try {
    for (const entry of readdirSync(workspacePath, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const repoDecDir = join(workspacePath, entry.name, STORAGE_DIR, "decisions");
      if (pathExists(repoDecDir)) targets.push(repoDecDir);
    }
  } catch {
  }
  for (const decDir of targets) {
    locations++;
    const name = `${basename(join(decDir, "..", ".."))}/${STORAGE_DIR}`;
    let updated = 0;
    try {
      for (const file of readdirSync(decDir).filter((f) => f.startsWith("D-") && f.endsWith(".md"))) {
        const filePath = join(decDir, file);
        const content = readFileSync(filePath, "utf-8");
        if (/^status:\s/m.test(content)) {
          filesSkipped++;
          continue;
        }
        const insertAfter = content.match(/^(sessionId:.*$)/m);
        if (!insertAfter) {
          filesSkipped++;
          continue;
        }
        if (opts.dryRun) {
          filesUpdated++;
          updated++;
          continue;
        }
        const newContent = content.replace(
          insertAfter[0],
          insertAfter[0] + "\nstatus: active"
        );
        writeFileSync(filePath, newContent, "utf-8");
        filesUpdated++;
        updated++;
      }
    } catch {
    }
    if (updated > 0 || opts.dryRun) {
      log(`  ${name}: ${updated} decisions ${opts.dryRun ? "would be" : ""} normalized`);
    }
  }
  return { filesUpdated, filesSkipped, locations };
}
export {
  cleanupLegacyArtifacts,
  normalizeDecisions
};
