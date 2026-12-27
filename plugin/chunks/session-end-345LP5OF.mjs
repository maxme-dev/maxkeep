import {
  codexInputAdapter
} from "./chunk-PX5Z5XCU.mjs";
import {
  cursorInputAdapter
} from "./chunk-XFLZ3CPY.mjs";
import {
  claudeCodeInputAdapter
} from "./chunk-BKAVBT5N.mjs";
import {
  queueEndedSession,
  waitingSessions
} from "./chunk-U42LHE7B.mjs";
import "./chunk-WEFFVYSG.mjs";
import {
  clearClaudeSessionMapping,
  ensureAppSessionForClaude,
  loadSession,
  readClaudeSessionMapping
} from "./chunk-RBSA5MZF.mjs";
import "./chunk-UZKQGYBY.mjs";
import "./chunk-HDCNQS2N.mjs";
import "./chunk-SZTH6YD2.mjs";
import {
  isOn
} from "./chunk-MTXSS2MU.mjs";
import "./chunk-LMGET7CT.mjs";
import "./chunk-WRAB3NTU.mjs";
import {
  BIN,
  ENV
} from "./chunk-SPPRDQP3.mjs";
import "./chunk-LR3JQIFO.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/utils/auditor-mode.ts
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
var VALID = ["cooperative", "background"];
function auditorModePath() {
  return join(homedir(), ".config", BIN, "auditor-mode");
}
function loadAuditorMode() {
  const p = auditorModePath();
  if (!existsSync(p)) return "background";
  try {
    const raw = readFileSync(p, "utf-8").trim();
    return VALID.includes(raw) ? raw : "background";
  } catch {
    return "background";
  }
}

// src/hooks/session-end.ts
function inputAdapterFor(ide) {
  if (ide === "cursor") return cursorInputAdapter;
  if (ide === "codex") return codexInputAdapter;
  return claudeCodeInputAdapter;
}
function handleSessionEnd(workspacePath, event) {
  if (!isOn(workspacePath)) return;
  const auditorMode = loadAuditorMode();
  if (auditorMode !== "background") return;
  if (!event.sessionId) return;
  let appSessionId = readClaudeSessionMapping(workspacePath, event.sessionId);
  if (!appSessionId && waitingSessions(workspacePath).some((id) => loadSession(workspacePath, id)?.claudeSessions?.some((r) => r.id === event.sessionId))) return;
  if (!appSessionId && event.transcriptPath) {
    appSessionId = ensureAppSessionForClaude(
      workspacePath,
      event.sessionId,
      event.transcriptPath,
      void 0,
      event.ide
    );
  }
  if (!appSessionId) return;
  queueEndedSession(workspacePath, appSessionId);
  clearClaudeSessionMapping(workspacePath, event.sessionId);
}
async function runSessionEndHook(workspacePath, ide = "claude-code") {
  if (process.env[ENV.SKIP_HOOKS] === "1") return;
  try {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    let raw = {};
    try {
      raw = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
    } catch {
    }
    if (!workspacePath) {
      const roots = raw?.workspace_roots;
      if (Array.isArray(roots) && typeof roots[0] === "string") {
        workspacePath = roots[0];
      } else {
        workspacePath = process.cwd();
      }
    }
    if (!workspacePath) return;
    const event = inputAdapterFor(ide).parse(raw, "sessionEnd");
    handleSessionEnd(workspacePath, event);
  } catch {
  }
}
export {
  runSessionEndHook
};
