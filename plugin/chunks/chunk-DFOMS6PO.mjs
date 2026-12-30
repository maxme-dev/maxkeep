import {
  logSessionStart
} from "./chunk-7JWD5WFV.mjs";
import {
  atomicWrite,
  ensureDir,
  pathExists,
  readJson,
  readSafe,
  removeFile,
  writeJson
} from "./chunk-LR3JQIFO.mjs";
import {
  PRODUCT,
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/storage/sessions.ts
import { join, resolve } from "node:path";
import { readdirSync, readFileSync, rmSync, openSync, closeSync, unlinkSync, statSync } from "node:fs";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
var SESSIONS_DIR = "sessions";
var ACTIVE_SESSIONS_DIR = "active-sessions";
var LEGACY_ACTIVE_SESSION_FILE = "active-session";
var LEGACY_PENDING_AUDITS_DIR = "pending-audits";
var AUDIT_STALE_TIMEOUT_MS = 15 * 60 * 1e3;
var RETRYABLE_ERROR_PATTERNS = [
  /429/i,
  /rate limit/i,
  /overloaded/i,
  /ETIMEDOUT/,
  /ECONNRESET/,
  /ECONNREFUSED/,
  /socket hang up/i,
  /network error/i,
  /timeout/i
];
function isRetryableError(errMsg) {
  return RETRYABLE_ERROR_PATTERNS.some((p) => p.test(errMsg));
}
function getClaudeCodePid() {
  const parent = readParentPidLinux(process.ppid);
  if (parent != null) return parent;
  return process.ppid;
}
function readParentPidLinux(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf-8");
    const closeParen = stat.lastIndexOf(")");
    if (closeParen > 0) {
      const parts = stat.slice(closeParen + 2).split(" ");
      const parent = parseInt(parts[1], 10);
      if (Number.isFinite(parent) && parent > 1) return parent;
    }
  } catch {
  }
  return null;
}
function readParentPidPosix(pid) {
  try {
    const out = execSync(`ps -o ppid= -p ${pid}`, { encoding: "utf-8", timeout: 2e3, stdio: ["ignore", "pipe", "ignore"] }).trim();
    const parent = parseInt(out, 10);
    if (Number.isFinite(parent) && parent > 1) return parent;
  } catch {
  }
  return null;
}
function getOwnAncestorPids(maxDepth = 4) {
  const chain = [];
  const seen = /* @__PURE__ */ new Set();
  let current = process.ppid;
  if (process.platform === "win32") {
    return getOwnAncestorPidsWindows(maxDepth);
  }
  for (let depth = 0; depth < maxDepth; depth++) {
    if (!Number.isFinite(current) || current <= 1 || seen.has(current)) break;
    chain.push(current);
    seen.add(current);
    const parent = process.platform === "linux" ? readParentPidLinux(current) : readParentPidPosix(current);
    if (parent == null) break;
    current = parent;
  }
  return chain.length > 0 ? chain : [process.ppid];
}
function getOwnAncestorPidsWindows(maxDepth) {
  try {
    const script = `$p=${process.ppid};$out=@();for($i=0;$i -lt ${maxDepth} -and $p -gt 1;$i++){$out+=$p;$p=(Get-CimInstance Win32_Process -Filter \\"ProcessId=$p\\" -ErrorAction SilentlyContinue).ParentProcessId};$out -join ','`;
    const out = execSync(`powershell -NoProfile -NonInteractive -Command "${script}"`, {
      encoding: "utf-8",
      timeout: 1e4,
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    const chain = out.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => Number.isFinite(n) && n > 1);
    if (chain.length > 0) return chain;
  } catch {
  }
  return [process.ppid];
}
function sessionsRoot(projectPath) {
  return join(projectPath, STORAGE_DIR, SESSIONS_DIR);
}
function activeSessionsDir(projectPath) {
  return join(projectPath, STORAGE_DIR, ACTIVE_SESSIONS_DIR);
}
function activeMappingPath(projectPath, claudeSessionId) {
  return join(activeSessionsDir(projectPath), `${claudeSessionId}.txt`);
}
function legacyActiveSessionPath(projectPath) {
  return join(projectPath, STORAGE_DIR, LEGACY_ACTIVE_SESSION_FILE);
}
function legacyPendingAuditsDir(projectPath) {
  return join(projectPath, STORAGE_DIR, LEGACY_PENDING_AUDITS_DIR);
}
function clearLegacyPendingAuditsDir(projectPath) {
  const dir = legacyPendingAuditsDir(projectPath);
  if (!pathExists(dir)) return;
  try {
    for (const entry of readdirSync(dir)) {
      removeFile(join(dir, entry));
    }
  } catch {
  }
  try {
    rmSync(dir, { recursive: false });
  } catch {
  }
}
function writeClaudeSessionMapping(projectPath, claudeSessionId, appSessionId) {
  ensureDir(activeSessionsDir(projectPath));
  const payload = {
    appSessionId,
    ownerPpid: getClaudeCodePid()
  };
  atomicWrite(activeMappingPath(projectPath, claudeSessionId), JSON.stringify(payload));
}
function readClaudeSessionMapping(projectPath, claudeSessionId) {
  const raw = readSafe(activeMappingPath(projectPath, claudeSessionId)).trim();
  if (!raw) return null;
  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw);
      return parsed.appSessionId || null;
    } catch {
      return null;
    }
  }
  return raw;
}
function readClaudeSessionMappingFull(projectPath, claudeSessionId) {
  const raw = readSafe(activeMappingPath(projectPath, claudeSessionId)).trim();
  if (!raw) return null;
  if (raw.startsWith("{")) {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return { appSessionId: raw };
}
function clearClaudeSessionMapping(projectPath, claudeSessionId) {
  removeFile(activeMappingPath(projectPath, claudeSessionId));
}
function listClaudeSessionMappings(projectPath) {
  const dir = activeSessionsDir(projectPath);
  if (!pathExists(dir)) return [];
  const result = [];
  try {
    for (const entry of readdirSync(dir)) {
      if (!entry.endsWith(".txt")) continue;
      const claudeSessionId = entry.slice(0, -4);
      const mapping = readClaudeSessionMappingFull(projectPath, claudeSessionId);
      if (mapping?.appSessionId) {
        result.push({
          claudeSessionId,
          appSessionId: mapping.appSessionId,
          ownerPpid: mapping.ownerPpid
        });
      }
    }
  } catch {
  }
  return result;
}
function clearLegacyActiveSession(projectPath) {
  removeFile(legacyActiveSessionPath(projectPath));
}
var LOCK_STALE_MS = 5e3;
var LOCK_WAIT_MS = 3e3;
var LOCK_POLL_MS = 50;
function sessionLockPath(projectPath, claudeSessionId) {
  return join(activeSessionsDir(projectPath), `${claudeSessionId}.lock`);
}
function acquireLock(projectPath, claudeSessionId) {
  const lp = sessionLockPath(projectPath, claudeSessionId);
  ensureDir(activeSessionsDir(projectPath));
  try {
    try {
      const st = statSync(lp);
      if (Date.now() - st.mtimeMs > LOCK_STALE_MS) unlinkSync(lp);
    } catch {
    }
    const fd = openSync(lp, "wx");
    closeSync(fd);
    return true;
  } catch {
    return false;
  }
}
function releaseLock(projectPath, claudeSessionId) {
  try {
    unlinkSync(sessionLockPath(projectPath, claudeSessionId));
  } catch {
  }
}
function waitForLock(projectPath, claudeSessionId) {
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (Date.now() < deadline) {
    if (acquireLock(projectPath, claudeSessionId)) return true;
    const start = Date.now();
    while (Date.now() - start < LOCK_POLL_MS) {
    }
  }
  return false;
}
function ensureAppSessionForClaude(projectPath, claudeSessionId, transcriptPath, toolName, ide) {
  const existing = readClaudeSessionMapping(projectPath, claudeSessionId);
  if (existing) {
    const existingSession = loadSession(projectPath, existing);
    const isStale = !existingSession || existingSession.auditedAt != null || existingSession.pid != null && !isPidAlive(existingSession.pid);
    if (!isStale) {
      attachClaudeSession(projectPath, existing, {
        id: claudeSessionId,
        transcriptPath,
        role: "main",
        ide
      });
      writeClaudeSessionMapping(projectPath, claudeSessionId, existing);
      return existing;
    }
    const READ_ONLY_TOOLS = ["Read", "Glob", "Grep"];
    if (toolName && READ_ONLY_TOOLS.includes(toolName)) {
      return existing;
    }
  }
  const gotLock = waitForLock(projectPath, claudeSessionId);
  try {
    const recheck = readClaudeSessionMapping(projectPath, claudeSessionId);
    if (recheck && recheck !== existing) {
      attachClaudeSession(projectPath, recheck, { id: claudeSessionId, transcriptPath, role: "main", ide });
      return recheck;
    }
    if (existing) {
      const existingSession = loadSession(projectPath, existing);
      process.stderr.write(
        `${PRODUCT}: stale mapping for Claude session ${claudeSessionId} \u2192 ${PRODUCT} ${existing} (audited=${existingSession?.auditedAt ?? "no"}, pid=${existingSession?.pid ?? "?"}). Creating fresh ${PRODUCT} session.
`
      );
    }
    const appSession = createSession(projectPath);
    try {
      logSessionStart(projectPath, appSession.id);
    } catch {
    }
    writeClaudeSessionMapping(projectPath, claudeSessionId, appSession.id);
    attachClaudeSession(projectPath, appSession.id, {
      id: claudeSessionId,
      transcriptPath,
      role: "main",
      ide
    });
    return appSession.id;
  } finally {
    if (gotLock) releaseLock(projectPath, claudeSessionId);
  }
}
function initSessionStore(projectPath) {
  ensureDir(sessionsRoot(projectPath));
}
function createSession(projectPath) {
  initSessionStore(projectPath);
  const session = {
    id: randomUUID(),
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    closedAt: null,
    filesChanged: [],
    // `origin` is the absolute path of the session's parent directory — the
    // directory that contains <storage>/. Stored at creation time and never
    // updated, so any later reader of this meta.json can find the correct
    // storage root unambiguously (origin + "/<storage>"). See SessionMeta
    // JSDoc in types.ts for the full rationale.
    origin: projectPath,
    pid: getClaudeCodePid()
  };
  writeSession(projectPath, session);
  return session;
}
function loadSession(projectPath, id) {
  return readJson(join(sessionsRoot(projectPath), id, "meta.json"));
}
function writeSession(projectPath, session) {
  const dir = join(sessionsRoot(projectPath), session.id);
  ensureDir(dir);
  writeJson(join(dir, "meta.json"), session);
}
function closeSession(projectPath, id) {
  const session = loadSession(projectPath, id);
  if (!session) return;
  session.closedAt = (/* @__PURE__ */ new Date()).toISOString();
  writeSession(projectPath, session);
}
function markAudited(projectPath, id) {
  const session = loadSession(projectPath, id);
  if (!session) return;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  session.auditedAt = now;
  session.auditStatus = "done";
  session.auditFinishedAt = now;
  session.lastAuditError = void 0;
  writeSession(projectPath, session);
}
function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err?.code === "EPERM") return true;
    return false;
  }
}
var MAX_AUDIT_ATTEMPTS = 1;
function findOrphanSessions(projectPath) {
  const orphans = [];
  const now = Date.now();
  for (const session of listSessions(projectPath)) {
    if (session.auditedAt) continue;
    if (session.pid == null) continue;
    if (isPidAlive(session.pid)) continue;
    if ((session.auditAttempts ?? 0) >= MAX_AUDIT_ATTEMPTS) {
      const isStalePending = session.auditStatus === "pending" && session.auditStartedAt != null && Number.isFinite(Date.parse(session.auditStartedAt)) && now - Date.parse(session.auditStartedAt) > AUDIT_STALE_TIMEOUT_MS;
      if (!isStalePending) continue;
    }
    orphans.push(session);
  }
  return orphans;
}
function listSessions(projectPath, opts) {
  const root = sessionsRoot(projectPath);
  const sessions = [];
  try {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const session = readJson(join(root, entry.name, "meta.json"));
      if (session) sessions.push(session);
    }
  } catch {
  }
  sessions.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  if (opts?.limit) return sessions.slice(0, opts.limit);
  return sessions;
}
function getLastSession(projectPath) {
  const sessions = listSessions(projectPath, { limit: 1 });
  return sessions[0] ?? null;
}
function trackFileChanged(projectPath, sessionId, filePath) {
  const session = loadSession(projectPath, sessionId);
  if (!session) return;
  const normalized = resolve(filePath);
  if (!session.filesChanged.includes(normalized)) {
    session.filesChanged.push(normalized);
    writeSession(projectPath, session);
  }
}
function attachClaudeSession(projectPath, appSessionId, ref) {
  if (!ref.id || !ref.transcriptPath) return;
  let session = loadSession(projectPath, appSessionId);
  if (!session) {
    const waitArr = new Int32Array(new SharedArrayBuffer(4));
    for (let retry = 0; retry < 3 && !session; retry++) {
      Atomics.wait(waitArr, 0, 0, 50);
      session = loadSession(projectPath, appSessionId);
    }
    if (!session) return;
  }
  if (!session.claudeSessions) session.claudeSessions = [];
  if (session.claudeSessions.some((c) => c.id === ref.id)) return;
  const entry = {
    id: ref.id,
    transcriptPath: ref.transcriptPath,
    firstSeen: (/* @__PURE__ */ new Date()).toISOString(),
    ...ref.role ? { role: ref.role } : {},
    ...ref.ide ? { ide: ref.ide } : {}
  };
  session.claudeSessions.push(entry);
  writeSession(projectPath, session);
}

export {
  isRetryableError,
  getOwnAncestorPids,
  clearLegacyPendingAuditsDir,
  readClaudeSessionMapping,
  clearClaudeSessionMapping,
  listClaudeSessionMappings,
  clearLegacyActiveSession,
  ensureAppSessionForClaude,
  createSession,
  loadSession,
  closeSession,
  markAudited,
  isPidAlive,
  findOrphanSessions,
  listSessions,
  getLastSession,
  trackFileChanged,
  attachClaudeSession
};
