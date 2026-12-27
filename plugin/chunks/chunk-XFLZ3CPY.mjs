import {
  PRODUCT
} from "./chunk-SPPRDQP3.mjs";

// src/hooks/adapters/cursor.ts
function asString(v) {
  return typeof v === "string" ? v : void 0;
}
function asObject(v) {
  return v && typeof v === "object" && !Array.isArray(v) ? v : void 0;
}
function normalizeCursorToolName(name) {
  if (!name) return name;
  if (name === "Shell") return "Bash";
  return name;
}
var cursorInputAdapter = {
  parse(raw, kind) {
    const obj = raw && typeof raw === "object" ? raw : {};
    const toolName = normalizeCursorToolName(asString(obj.tool_name));
    const toolInput = asObject(obj.tool_input);
    const sessionId = asString(obj.conversation_id) ?? asString(obj.session_id);
    let transcriptPath;
    if (obj.transcript_path === null) transcriptPath = null;
    else transcriptPath = asString(obj.transcript_path);
    const reason = kind === "sessionEnd" ? asString(obj.reason) : void 0;
    return {
      kind,
      ide: "cursor",
      toolName,
      toolInput,
      sessionId,
      transcriptPath,
      reason,
      raw: obj
    };
  }
};
var cursorOutputAdapter = {
  // Not maintained for now, so an ask blocks.
  emitAsk(reason, kind) {
    return this.emitDeny(reason, kind);
  },
  emitDeny(reason, _kind) {
    const message = `[${PRODUCT} Safety] ${reason}`;
    const output = {
      permission: "deny",
      user_message: message,
      agent_message: message
    };
    return { stdout: JSON.stringify(output), exitCode: 2 };
  }
};

export {
  cursorInputAdapter,
  cursorOutputAdapter
};
