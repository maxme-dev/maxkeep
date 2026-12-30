import {
  ENV
} from "./chunk-YAFGQ22W.mjs";

// src/utils/ide-detect.ts
var IDE_VALUES = ["claude-code", "cursor", "codex"];
function parseIdeFlag(args) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--ide" && i + 1 < args.length) {
      const v = args[i + 1];
      if (IDE_VALUES.includes(v)) return v;
    } else if (a.startsWith("--ide=")) {
      const v = a.slice("--ide=".length);
      if (IDE_VALUES.includes(v)) return v;
    }
  }
  return void 0;
}
function detectIdeFromEnv(env = process.env) {
  const v = env[ENV.IDE];
  if (v && IDE_VALUES.includes(v)) return v;
  return void 0;
}
function detectIdeFromHookStdin(raw) {
  if (!raw || typeof raw !== "object") return void 0;
  const obj = raw;
  if (typeof obj.cursor_version === "string") return "cursor";
  if (Array.isArray(obj.workspace_roots)) return "cursor";
  if (typeof obj.turn_id === "string") return "codex";
  if (typeof obj.transcript_path === "string" && /[\\/]rollout-[^\\/]+\.jsonl$/.test(obj.transcript_path)) return "codex";
  return void 0;
}
function resolveIde(args, hookRaw, env = process.env) {
  return parseIdeFlag(args) ?? detectIdeFromEnv(env) ?? detectIdeFromHookStdin(hookRaw) ?? "claude-code";
}
function hostApp(env = process.env, app = process.argv[1] ?? "") {
  const at = /[\\/]\.(codex|cursor)[\\/]plugins[\\/]/.exec(app)?.[1];
  return detectIdeFromEnv(env) ?? at ?? "claude-code";
}

export {
  parseIdeFlag,
  detectIdeFromEnv,
  detectIdeFromHookStdin,
  resolveIde,
  hostApp
};
