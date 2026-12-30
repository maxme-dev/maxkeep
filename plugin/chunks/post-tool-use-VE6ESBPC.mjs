import {
  codexInputAdapter
} from "./chunk-QEY2OQX2.mjs";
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
  isOn
} from "./chunk-2WDNZVLR.mjs";
import "./chunk-LEFYAKYC.mjs";
import {
  ensureAppSessionForClaude,
  trackFileChanged
} from "./chunk-DFOMS6PO.mjs";
import "./chunk-7JWD5WFV.mjs";
import "./chunk-QQWBCUXM.mjs";
import "./chunk-GWIXZRR5.mjs";
import "./chunk-LR3JQIFO.mjs";
import "./chunk-W2VXCJCX.mjs";
import {
  ENV,
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/hooks/post-tool-use.ts
function inputAdapterFor(ide) {
  if (ide === "cursor") return cursorInputAdapter;
  if (ide === "codex") return codexInputAdapter;
  return claudeCodeInputAdapter;
}
function handlePostToolUse(workspacePath, event) {
  const tool_name = event.toolName ?? "";
  const tool_input = event.toolInput ?? {};
  if (!isOn(workspacePath)) return;
  if (!event.sessionId || !event.transcriptPath) return;
  const appSessionId = ensureAppSessionForClaude(
    workspacePath,
    event.sessionId,
    event.transcriptPath,
    void 0,
    event.ide
  );
  if (!["Edit", "Write", "NotebookEdit"].includes(tool_name)) return;
  const single = tool_input.file_path || tool_input.path;
  const paths = event.filePaths ?? (typeof single === "string" && single ? [single] : []);
  for (const filePath of paths) {
    if (filePath.includes(STORAGE_DIR)) continue;
    trackFileChanged(workspacePath, appSessionId, filePath);
  }
}
async function runPostToolUseHook(workspacePath, ide = "claude-code") {
  if (process.env[ENV.SKIP_HOOKS] === "1") return;
  try {
    const raw = JSON.parse(await hookInput());
    if (!workspacePath) {
      const roots = raw?.workspace_roots;
      if (Array.isArray(roots) && typeof roots[0] === "string") {
        workspacePath = roots[0];
      } else {
        workspacePath = process.cwd();
      }
    }
    if (!workspacePath) return;
    const event = inputAdapterFor(ide).parse(raw, "postToolUse");
    handlePostToolUse(workspacePath, event);
  } catch {
  }
}
export {
  runPostToolUseHook
};
