import {
  redactSecrets
} from "./chunk-NIKN5KPI.mjs";
import {
  appendLine,
  readSafe
} from "./chunk-LR3JQIFO.mjs";
import {
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/audit/transcript-copy.ts
var RESULT_HEAD = 1e3;
var RESULT_TAIL = 500;
var ERROR_MAX = 8e3;
var COMMAND_MAX = 2e3;
var LINE_MAX = 1500;
var PART_MAX = 4e4;
function readSession(jsonl) {
  const blocks = [];
  const questionIds = /* @__PURE__ */ new Set();
  const codex = { typed: false };
  jsonl.split("\n").forEach((raw, i) => {
    if (!raw.trim()) return;
    let event;
    try {
      event = JSON.parse(raw);
    } catch {
      return;
    }
    for (const [speaker, text] of event.payload ? codexText(event, codex) : eventText(event, questionIds)) {
      const clean = trim(speaker, cleanText(text));
      if (clean) blocks.push({ line: i + 1, speaker, text: clean });
    }
  });
  return blocks;
}
function* eventText(event, questionIds) {
  if (event.type === "attachment" && event.attachment?.type === "queued_command") {
    const { prompt, commandMode } = event.attachment;
    const text = typeof prompt === "string" ? prompt : joinText(prompt);
    yield [commandMode === "prompt" && !isAutomated(text) ? "user" : "notice", text];
    return;
  }
  if (event.type !== "user" && event.type !== "assistant") return;
  const content = event.message?.content;
  const blocks = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
  for (const b of blocks) {
    if (b.type === "text") {
      if (event.type === "assistant") {
        yield ["assistant", String(b.text ?? "")];
        continue;
      }
      const text = String(b.text ?? "").replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "");
      const origin = event.origin?.kind;
      const typed = !event.isMeta && !event.isCompactSummary && (origin === "human" ? !/^\s*<(?:local-)?command-/.test(text) : !origin && !isAutomated(text));
      yield [typed ? "user" : "notice", text];
    } else if (b.type === "tool_use") {
      if (b.name === "AskUserQuestion") questionIds.add(b.id);
      yield ["command", `${b.name} ${toolInput(b.input)}`];
    } else if (b.type === "tool_result") {
      const text = typeof b.content === "string" ? b.content : joinText(b.content);
      if (b.is_error) yield ["error", text];
      else if (questionIds.has(b.tool_use_id)) yield ["user", text];
      else yield ["result", text];
    }
  }
}
var isCodexSession = (jsonl) => /^\{[^\n]*"type":"session_meta"/.test(jsonl) && jsonl.includes('"type":"item_completed"');
function* codexText({ type, payload }, session) {
  if (type === "session_meta") session.typed = payload.thread_source === "user" && payload.source !== "exec" && typeof payload.source === "string";
  if (type !== "event_msg" || payload.type !== "item_completed") return;
  const item = payload.item ?? {};
  if (item.type === "UserMessage") {
    const text = joinText(item.content);
    yield [session.typed && !isAutomated(text) ? "user" : "notice", text];
  } else if (item.type === "AgentMessage") yield ["assistant", joinText(item.content)];
  else if (item.type === "CommandExecution") {
    yield ["command", `Bash command: ${Array.isArray(item.command) ? item.command.at(-1) : item.command ?? ""}`];
    yield [item.exit_code ? "error" : "result", String(item.aggregated_output ?? "")];
  } else if (item.type === "FileChange") {
    yield ["command", `apply_patch ${toolInput(Object.fromEntries(Object.entries(item.changes ?? {}).map(([file, c]) => [file, c?.unified_diff ?? c?.content ?? c?.type ?? ""])))}`];
    if (item.stderr) yield ["error", String(item.stderr)];
  } else if (item.type === "McpToolCall") {
    yield ["command", `mcp__${item.server}__${item.tool} ${toolInput(item.arguments)}`];
    const failed = item.status === "failed" || item.result?.isError;
    yield [failed ? "error" : "result", joinText(item.result?.content) || (item.error?.message ?? "")];
  }
}
var joinText = (content) => Array.isArray(content) ? content.map((c) => typeof c?.text === "string" ? c.text : "").filter(Boolean).join("\n") : "";
function isAutomated(text) {
  return /^\s*(?:<[a-z][\w-]*>|\[(?:SYSTEM NOTIFICATION|Request interrupted|Cross-session)|Caveat:|This session is being continued from|Another Claude session sent)/i.test(text);
}
function toolInput(input) {
  if (!input || typeof input !== "object") return "";
  return Object.entries(input).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n");
}
var cleanText = (text) => redactSecrets(removePrivate(text)).trim();
function removePrivate(text) {
  return text.replace(/<private>[\s\S]*?(?:<\/private>|$)/gi, "[PRIVATE]");
}
function trim(speaker, text) {
  if (speaker === "command") return text.length > COMMAND_MAX ? `${text.slice(0, COMMAND_MAX)} [cut]` : text;
  if (speaker === "error") return middleCut(text, ERROR_MAX - RESULT_TAIL, RESULT_TAIL);
  if (speaker === "result" || speaker === "notice") return middleCut(text, RESULT_HEAD, RESULT_TAIL);
  return text;
}
function middleCut(text, head, tail) {
  if (text.length <= head + tail) return text;
  return `${text.slice(0, head)}
[... ${text.length - head - tail} characters cut ...]
${text.slice(-tail)}`;
}
var blockId = (line) => `B${line}`;
function renderParts(blocks) {
  const parts = [];
  let part = "";
  for (const b of blocks) {
    const text = `[${blockId(b.line)}] ${b.speaker.toUpperCase()}: ${b.text}

`.replace(new RegExp(`[^\\n]{${LINE_MAX}}`, "g"), "$&\n");
    for (let at = 0; at < text.length; at += PART_MAX) {
      const piece = text.slice(at, at + PART_MAX);
      if (part && part.length + piece.length > PART_MAX) {
        parts.push(part);
        part = "";
      }
      part += piece;
    }
  }
  if (part) parts.push(part);
  return parts;
}

// src/audit/inbox.ts
import { chmodSync } from "node:fs";
import { join } from "node:path";
var inboxPath = (projectPath) => join(projectPath, STORAGE_DIR, "inbox", "proposals.jsonl");
var answersPath = (projectPath) => join(projectPath, STORAGE_DIR, "inbox", "answers.jsonl");
var readInbox = (projectPath) => readLines(inboxPath(projectPath));
var readAnswers = (projectPath) => readLines(answersPath(projectPath));
function addToInbox(projectPath, proposals) {
  if (proposals.length === 0) return;
  appendLine(inboxPath(projectPath), proposals.map((p) => JSON.stringify(p)).join("\n"));
  chmodSync(inboxPath(projectPath), 384);
}
var proposalKey = (p) => `${p.change ? `${p.change} ` : ""}${p.kind}: ${p.title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim()}`;
var isRejected = (answers, p) => answers.some((a) => a.answer === "rejected" && a.key === proposalKey(p));
function readLines(path) {
  return readSafe(path).split("\n").flatMap((line) => {
    try {
      return line.trim() ? [JSON.parse(line)] : [];
    } catch {
      return [];
    }
  });
}

export {
  readSession,
  isCodexSession,
  blockId,
  renderParts,
  answersPath,
  readInbox,
  readAnswers,
  addToInbox,
  proposalKey,
  isRejected,
  readLines
};
