import {
  STORAGE_DIR
} from "./chunk-SPPRDQP3.mjs";
import {
  appendLine,
  readSafe
} from "./chunk-LR3JQIFO.mjs";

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
  answersPath,
  readInbox,
  readAnswers,
  addToInbox,
  proposalKey,
  isRejected,
  readLines
};
