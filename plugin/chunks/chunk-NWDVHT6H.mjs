import {
  PRODUCT
} from "./chunk-YAFGQ22W.mjs";

// src/hooks/adapters/claude-code.ts
function pascalCaseFor(kind) {
  switch (kind) {
    case "preToolUse":
      return "PreToolUse";
    case "postToolUse":
      return "PostToolUse";
    case "sessionEnd":
      return "SessionEnd";
  }
}
var claudeCodeInputAdapter = {
  parse(raw, kind) {
    const obj = raw && typeof raw === "object" ? raw : {};
    const toolName = typeof obj.tool_name === "string" ? obj.tool_name : void 0;
    const toolInput = obj.tool_input && typeof obj.tool_input === "object" ? obj.tool_input : void 0;
    const sessionId = typeof obj.session_id === "string" ? obj.session_id : void 0;
    const transcriptPath = typeof obj.transcript_path === "string" ? obj.transcript_path : void 0;
    return {
      kind,
      ide: "claude-code",
      toolName,
      toolInput,
      sessionId,
      transcriptPath,
      raw: obj
    };
  }
};
function decision(permissionDecision, reason, kind) {
  const output = {
    hookSpecificOutput: {
      hookEventName: pascalCaseFor(kind),
      permissionDecision,
      permissionDecisionReason: `[${PRODUCT} Safety] ${reason}`
    }
  };
  return { stdout: JSON.stringify(output), exitCode: 0 };
}
var claudeCodeOutputAdapter = {
  emitDeny: (reason, kind) => decision("deny", reason, kind),
  emitAsk: (reason, kind) => decision("ask", reason, kind)
};

export {
  claudeCodeInputAdapter,
  claudeCodeOutputAdapter
};
