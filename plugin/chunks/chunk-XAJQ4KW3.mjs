import {
  hookInput
} from "./chunk-TCIXXWHL.mjs";
import {
  logLoad,
  logPersonalLoad
} from "./chunk-JQ3R7ONK.mjs";
import {
  personalRulesDir
} from "./chunk-WNF3V5W2.mjs";
import {
  ENV,
  FILES
} from "./chunk-YAFGQ22W.mjs";

// src/hooks/instructions-loaded.ts
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
var RULE_FILE = new RegExp(String.raw`^(.+)[/\\]\.claude[/\\]rules[/\\]${FILES}[/\\]([RDGA]-\d{3,})\.md$`);
function ownRule(file) {
  const own = /^([PL]-\d{3,})\.md$/.exec(basename(file));
  if (own && resolve(dirname(file)) === resolve(personalRulesDir())) return { id: own[1] };
  const m = RULE_FILE.exec(file);
  return m && { id: m[2], project: m[1] };
}
function handleInstructionsLoaded(event, at = (/* @__PURE__ */ new Date()).toISOString()) {
  const e = typeof event === "object" && event !== null ? event : {};
  const text = (key) => typeof e[key] === "string" && e[key] ? e[key] : void 0;
  const opened = text("trigger_file_path");
  const why = text("load_reason") ?? "unknown";
  const session = text("session_id") ? { session: text("session_id") } : {};
  const file = text("file_path") ?? "";
  const rule = ownRule(file);
  if (!rule) return;
  const { id, project } = rule;
  if (!project) {
    logPersonalLoad({ at, id, why, ...opened ? { file: opened } : {}, ...session });
    return;
  }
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
    handleInstructionsLoaded(JSON.parse(await hookInput()));
  } catch {
  }
}

export {
  ownRule,
  handleInstructionsLoaded,
  runInstructionsLoadedHook
};
