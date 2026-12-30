import {
  codexInputAdapter
} from "./chunk-QEY2OQX2.mjs";
import {
  handleInstructionsLoaded,
  ownRule
} from "./chunk-XAJQ4KW3.mjs";
import {
  cursorInputAdapter
} from "./chunk-2H4KNAHL.mjs";
import {
  claudeCodeInputAdapter
} from "./chunk-NWDVHT6H.mjs";
import {
  hookInput
} from "./chunk-TCIXXWHL.mjs";
import {
  readLoads
} from "./chunk-JQ3R7ONK.mjs";
import {
  queueEndedSession,
  waitingSessions
} from "./chunk-5DOZMGTU.mjs";
import "./chunk-5WYI5UFI.mjs";
import {
  personalIsOn
} from "./chunk-WNF3V5W2.mjs";
import {
  isOn,
  projectAt
} from "./chunk-2WDNZVLR.mjs";
import "./chunk-DACRIX4P.mjs";
import "./chunk-LEFYAKYC.mjs";
import {
  clearClaudeSessionMapping,
  ensureAppSessionForClaude,
  loadSession,
  readClaudeSessionMapping
} from "./chunk-DFOMS6PO.mjs";
import "./chunk-LYLELYCV.mjs";
import "./chunk-NIKN5KPI.mjs";
import "./chunk-7JWD5WFV.mjs";
import "./chunk-TOTZBVY5.mjs";
import "./chunk-JIV6GFMR.mjs";
import "./chunk-JZ26DZMD.mjs";
import "./chunk-LNTKUHOU.mjs";
import "./chunk-QQWBCUXM.mjs";
import "./chunk-GWIXZRR5.mjs";
import "./chunk-LR3JQIFO.mjs";
import "./chunk-W2VXCJCX.mjs";
import {
  ENV,
  FILES
} from "./chunk-YAFGQ22W.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/utils/auditor-mode.ts
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
var VALID = ["cooperative", "background"];
function auditorModePath() {
  return join(homedir(), ".config", FILES, "auditor-mode");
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

// src/hooks/missed-loads.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { homedir as homedir2 } from "node:os";
var LATE_MS = 5e3;
function logMissedLoads(folder, session, sessionFile) {
  if (!projectAt(folder) && !personalIsOn()) return;
  const before = /* @__PURE__ */ new Map();
  for (const { at, files } of loadedAtStart(readFileSync2(sessionFile, "utf-8"), session)) {
    const until = Date.parse(at) + LATE_MS;
    for (const file of files) {
      const rule = ownRule(file);
      if (!rule) continue;
      const known = readLoads(rule.project ?? homedir2()).some((l) => {
        const time = Date.parse(l.at);
        return l.id === rule.id && l.session === session && time > (before.get(file) ?? 0) && time <= until;
      });
      if (!known) handleInstructionsLoaded({ file_path: file, load_reason: "session_start", session_id: session }, at);
      before.set(file, until);
    }
  }
}
function loadedAtStart(text, session) {
  return text.split("\n").filter((line) => line.includes('"instructions"')).flatMap((line) => {
    try {
      const r = JSON.parse(line);
      if (r.type !== "attachment" || r.attachment?.type !== "instructions" || r.isSidechain || r.forkedFrom || r.sessionId !== session) return [];
      if (Number.isNaN(Date.parse(r.timestamp)) || !Array.isArray(r.attachment.files)) return [];
      return [{ at: r.timestamp, files: r.attachment.files.map((f) => f?.path).filter((p) => typeof p === "string") }];
    } catch {
      return [];
    }
  });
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
    let raw = {};
    try {
      raw = JSON.parse(await hookInput());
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
    if (ide === "claude-code" && event.sessionId && event.transcriptPath) {
      try {
        logMissedLoads(workspacePath, event.sessionId, event.transcriptPath);
      } catch {
      }
    }
    handleSessionEnd(workspacePath, event);
  } catch {
  }
}
export {
  runSessionEndHook
};
