import {
  claudeCodeOutputAdapter
} from "./chunk-NWDVHT6H.mjs";
import {
  CANT_ASK
} from "./chunk-2H4KNAHL.mjs";

// src/hooks/adapters/codex.ts
import { isAbsolute, resolve } from "node:path";
function asString(v) {
  return typeof v === "string" ? v : void 0;
}
function asObject(v) {
  return v && typeof v === "object" && !Array.isArray(v) ? v : void 0;
}
var PATCH_HEADER = /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/;
function extractPatchPaths(patch, cwd) {
  const out = [];
  for (const line of patch.split(/\r?\n/)) {
    const m = PATCH_HEADER.exec(line);
    if (!m) continue;
    const raw = m[1].trim();
    if (!raw) continue;
    const abs = isAbsolute(raw) || !cwd ? raw : resolve(cwd, raw);
    if (!out.includes(abs)) out.push(abs);
  }
  return out;
}
var codexInputAdapter = {
  parse(raw, kind) {
    const obj = raw && typeof raw === "object" ? raw : {};
    const rawToolName = asString(obj.tool_name);
    const toolInput = asObject(obj.tool_input);
    const cwd = asString(obj.cwd);
    const sessionId = asString(obj.session_id);
    let transcriptPath;
    if (obj.transcript_path === null) transcriptPath = null;
    else transcriptPath = asString(obj.transcript_path);
    const reason = kind === "sessionEnd" ? asString(obj.reason) : void 0;
    let toolName = rawToolName;
    let filePaths;
    if (rawToolName === "apply_patch") {
      toolName = "Edit";
      const patch = asString(toolInput?.command) ?? asString(toolInput?.input) ?? "";
      filePaths = extractPatchPaths(patch, cwd);
    }
    return {
      kind,
      ide: "codex",
      toolName,
      toolInput,
      filePaths,
      sessionId,
      transcriptPath,
      reason,
      raw: obj
    };
  }
};
var codexOutputAdapter = {
  ...claudeCodeOutputAdapter,
  emitAsk: (reason, kind) => claudeCodeOutputAdapter.emitDeny(`${reason}. ${CANT_ASK}`, kind)
};

export {
  codexInputAdapter,
  codexOutputAdapter
};
