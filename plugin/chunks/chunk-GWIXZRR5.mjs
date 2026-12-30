import {
  ANY_BIN
} from "./chunk-YAFGQ22W.mjs";

// src/utils/own-hooks.ts
function isOwnHookCommand(command) {
  if (typeof command !== "string") return false;
  return OWN_HOOK.test(command);
}
var OWN_HOOK = new RegExp(
  String.raw`(?:^|[\s"'/\\])${ANY_BIN}(?:\.js|\.cmd|\.mjs)?["']? hook (?:session-start|pre-tool-use|post-tool-use|session-end|instructions-loaded)\b`
);
function withoutOwnHooks(groups) {
  return groups.flatMap((g) => {
    if (!Array.isArray(g?.hooks)) return [g];
    const hooks = g.hooks.filter((h) => !isOwnHookCommand(h?.command));
    if (hooks.length === g.hooks.length) return [g];
    return hooks.length > 0 ? [{ ...g, hooks }] : [];
  });
}

export {
  isOwnHookCommand,
  withoutOwnHooks
};
