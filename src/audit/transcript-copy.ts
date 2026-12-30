/**
 * The auditor's copy of a session: who said what, with long output trimmed
 * and secrets and private text removed. The original is only read.
 */

import { redactSecrets } from "../utils/secrets.js";

/** Only `user` can confirm a rule. `notice` is automated text in a user slot. */
export type Speaker = "user" | "assistant" | "command" | "result" | "error" | "notice";

export interface CopyBlock {
  /** 1-based line in the session file. */
  line: number;
  speaker: Speaker;
  text: string;
}

const RESULT_HEAD = 1000;
const RESULT_TAIL = 500;
/** Errors are kept whole up to a size no real error message needs. */
const ERROR_MAX = 8000;
const COMMAND_MAX = 2000;
/** The Read tool cuts lines above 2,000 characters. */
const LINE_MAX = 1500;
/** Small enough that one Read call returns a whole part. */
const PART_MAX = 40_000;

type Json = Record<string, any>;

export function readSession(jsonl: string): CopyBlock[] {
  const blocks: CopyBlock[] = [];
  const questionIds = new Set<string>();
  const codex = { typed: false };
  jsonl.split("\n").forEach((raw, i) => {
    if (!raw.trim()) return;
    let event: Json;
    try { event = JSON.parse(raw); } catch { return; } // a session cut off mid-write
    for (const [speaker, text] of event.payload ? codexText(event, codex) : eventText(event, questionIds)) {
      const clean = trim(speaker, cleanText(text));
      if (clean) blocks.push({ line: i + 1, speaker, text: clean });
    }
  });
  return blocks;
}

function* eventText(event: Json, questionIds: Set<string>): Generator<[Speaker, string]> {
  // A message typed while the agent was working is stored as an attachment.
  if (event.type === "attachment" && event.attachment?.type === "queued_command") {
    const { prompt, commandMode } = event.attachment;
    const text = typeof prompt === "string" ? prompt : joinText(prompt);
    yield [commandMode === "prompt" && !isAutomated(text) ? "user" : "notice", text];
    return;
  }
  if (event.type !== "user" && event.type !== "assistant") return;
  const content = event.message?.content;
  const blocks: Json[] = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
  for (const b of blocks) {
    if (b.type === "text") {
      if (event.type === "assistant") { yield ["assistant", String(b.text ?? "")]; continue; }
      const text = String(b.text ?? "").replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "");
      const origin = event.origin?.kind;
      const typed = !event.isMeta && !event.isCompactSummary &&
        (origin === "human" ? !/^\s*<(?:local-)?command-/.test(text) : !origin && !isAutomated(text));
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

/** A file that Codex wrote in a form this can read. Older versions have no `item_completed`. */
export const isCodexSession = (jsonl: string): boolean => /^\{[^\n]*"type":"session_meta"/.test(jsonl) && jsonl.includes('"type":"item_completed"');

/**
 * The same from a session file of Codex, seen in 0.180. The rest of the file repeats this for the
 * model, together with texts that Codex itself puts in the user's place.
 */
function* codexText({ type, payload }: Json, session: { typed: boolean }): Generator<[Speaker, string]> {
  // What a script or another agent asked isn't the word of a person.
  if (type === "session_meta") session.typed = payload.thread_source === "user" && payload.source !== "exec" && typeof payload.source === "string";
  if (type !== "event_msg" || payload.type !== "item_completed") return;
  const item: Json = payload.item ?? {};
  if (item.type === "UserMessage") {
    const text = joinText(item.content);
    yield [session.typed && !isAutomated(text) ? "user" : "notice", text];
  } else if (item.type === "AgentMessage") yield ["assistant", joinText(item.content)];
  else if (item.type === "CommandExecution") {
    yield ["command", `Bash command: ${Array.isArray(item.command) ? item.command.at(-1) : item.command ?? ""}`];
    yield [item.exit_code ? "error" : "result", String(item.aggregated_output ?? "")];
  } else if (item.type === "FileChange") {
    yield ["command", `apply_patch ${toolInput(Object.fromEntries(Object.entries<Json>(item.changes ?? {}).map(([file, c]) => [file, c?.unified_diff ?? c?.content ?? c?.type ?? ""])))}`];
    if (item.stderr) yield ["error", String(item.stderr)];
  } else if (item.type === "McpToolCall") {
    yield ["command", `mcp__${item.server}__${item.tool} ${toolInput(item.arguments)}`];
    const failed = item.status === "failed" || item.result?.isError;
    yield [failed ? "error" : "result", joinText(item.result?.content) || (item.error?.message ?? "")];
  }
}

const joinText = (content: unknown): string =>
  Array.isArray(content) ? content.map((c) => (typeof c?.text === "string" ? c.text : "")).filter(Boolean).join("\n") : "";

/** Text the app or another agent put in the user's slot. */
function isAutomated(text: string): boolean {
  return /^\s*(?:<[a-z][\w-]*>|\[(?:SYSTEM NOTIFICATION|Request interrupted|Cross-session)|Caveat:|This session is being continued from|Another Claude session sent)/i.test(text);
}

function toolInput(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  return Object.entries(input).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n");
}

/** Text without secrets and without what was marked as private. */
export const cleanText = (text: string): string => redactSecrets(removePrivate(text)).trim();

/** Removes `<private>` text. An unclosed tag hides the rest of the message. */
function removePrivate(text: string): string {
  return text.replace(/<private>[\s\S]*?(?:<\/private>|$)/gi, "[PRIVATE]");
}

function trim(speaker: Speaker, text: string): string {
  if (speaker === "command") return text.length > COMMAND_MAX ? `${text.slice(0, COMMAND_MAX)} [cut]` : text;
  if (speaker === "error") return middleCut(text, ERROR_MAX - RESULT_TAIL, RESULT_TAIL);
  if (speaker === "result" || speaker === "notice") return middleCut(text, RESULT_HEAD, RESULT_TAIL);
  return text;
}

function middleCut(text: string, head: number, tail: number): string {
  if (text.length <= head + tail) return text;
  return `${text.slice(0, head)}\n[... ${text.length - head - tail} characters cut ...]\n${text.slice(-tail)}`;
}

/**
 * How a block is named to the auditor. Not a bare number: the Read tool prints
 * its own line numbers next to the text, and the auditor cited those instead.
 */
export const blockId = (line: number): string => `B${line}`;

/** The copy as files the auditor reads in order. */
export function renderParts(blocks: CopyBlock[]): string[] {
  const parts: string[] = [];
  let part = "";
  for (const b of blocks) {
    const text = `[${blockId(b.line)}] ${b.speaker.toUpperCase()}: ${b.text}\n\n`.replace(new RegExp(`[^\\n]{${LINE_MAX}}`, "g"), "$&\n");
    for (let at = 0; at < text.length; at += PART_MAX) {
      const piece = text.slice(at, at + PART_MAX);
      if (part && part.length + piece.length > PART_MAX) { parts.push(part); part = ""; }
      part += piece;
    }
  }
  if (part) parts.push(part);
  return parts;
}
