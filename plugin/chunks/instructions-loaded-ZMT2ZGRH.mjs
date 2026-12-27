import {
  logLoad,
  logPersonalLoad
} from "./chunk-P6RO5OHF.mjs";
import {
  personalRulesDir
} from "./chunk-ZJJAU63M.mjs";
import "./chunk-MTXSS2MU.mjs";
import "./chunk-UJZ5ELMS.mjs";
import "./chunk-B5HZIK3A.mjs";
import "./chunk-LEXWVZLY.mjs";
import "./chunk-LNTKUHOU.mjs";
import "./chunk-LMGET7CT.mjs";
import "./chunk-WRAB3NTU.mjs";
import {
  BIN,
  ENV
} from "./chunk-SPPRDQP3.mjs";
import "./chunk-LR3JQIFO.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/hooks/instructions-loaded.ts
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
var RULE_FILE = new RegExp(String.raw`^(.+)[/\\]\.claude[/\\]rules[/\\]${BIN}[/\\]([RDG]-\d{3,})\.md$`);
function handleInstructionsLoaded(event, at = (/* @__PURE__ */ new Date()).toISOString()) {
  const e = typeof event === "object" && event !== null ? event : {};
  const text = (key) => typeof e[key] === "string" && e[key] ? e[key] : void 0;
  const opened = text("trigger_file_path");
  const why = text("load_reason") ?? "unknown";
  const session = text("session_id") ? { session: text("session_id") } : {};
  const file = text("file_path") ?? "";
  const own = /^([PL]-\d{3,})\.md$/.exec(basename(file));
  if (own && resolve(dirname(file)) === resolve(personalRulesDir())) {
    logPersonalLoad({ at, id: own[1], why, ...opened ? { file: opened } : {}, ...session });
    return;
  }
  const m = RULE_FILE.exec(file);
  if (!m) return;
  const [, project, id] = m;
  const inside = opened && relative(project, opened);
  logLoad(project, {
    at,
    id,
    why,
    ...opened ? { file: inside && !inside.startsWith("..") && !isAbsolute(inside) ? inside.replaceAll("\\", "/") : opened } : {},
    ...session
  });
}
async function runInstructionsLoadedHook() {
  if (process.env[ENV.SKIP_HOOKS] === "1") return;
  try {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    handleInstructionsLoaded(JSON.parse(Buffer.concat(chunks).toString("utf-8")));
  } catch {
  }
}
export {
  handleInstructionsLoaded,
  runInstructionsLoadedHook
};
