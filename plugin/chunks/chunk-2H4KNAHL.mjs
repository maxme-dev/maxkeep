import {
  MCP_SERVER,
  PRODUCT
} from "./chunk-YAFGQ22W.mjs";

// src/hooks/adapters/types.ts
var CANT_ASK = "This app can't ask them from here, so it was not run. Tell them what you wanted to do. If they agree, they can run it in their own terminal.";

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
  if (name === "Delete") return "Edit";
  const own = /^MCP:(read_session|submit_proposals|user_form)$/.exec(name)?.[1];
  return own ? `mcp__${MCP_SERVER}__${own}` : name;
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
    const cwd = [obj.cwd, toolInput?.cwd, toolInput?.working_directory].find((d) => typeof d === "string" && d !== "");
    const reason = kind === "sessionEnd" ? asString(obj.reason) : void 0;
    return {
      kind,
      ide: "cursor",
      toolName,
      toolInput,
      sessionId,
      transcriptPath,
      reason,
      raw: cwd ? { ...obj, cwd } : obj
    };
  }
};
var cursorOutputAdapter = {
  // The docs say that "ask" is accepted for preToolUse but not enforced, so an ask blocks.
  emitAsk(reason, kind) {
    return this.emitDeny(`${reason}. ${CANT_ASK}`, kind);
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
  CANT_ASK,
  cursorInputAdapter,
  cursorOutputAdapter
};
