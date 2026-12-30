import { ANY_BIN } from "../brand.js";

/**
 * True when a hook command is one this app wrote, so that re-running setup can
 * replace it. Matches our entry file followed by a hook subcommand, rather
 * than the bare name: a user's own hook may mention the name in a path, and
 * dropping it would silently delete their hook.
 */
export function isOwnHookCommand(command: unknown): boolean {
  if (typeof command !== "string") return false;
  return OWN_HOOK.test(command);
}

const OWN_HOOK = new RegExp(
  String.raw`(?:^|[\s"'/\\])${ANY_BIN}(?:\.js|\.cmd|\.mjs)?["']? hook (?:session-start|pre-tool-use|post-tool-use|session-end|instructions-loaded)\b`,
);

/** Drop our hooks from a group, and the group itself once nothing is left in it. */
export function withoutOwnHooks<G extends { hooks?: Array<{ command?: unknown }> }>(groups: G[]): G[] {
  return groups.flatMap((g) => {
    if (!Array.isArray(g?.hooks)) return [g];
    const hooks = g.hooks.filter((h) => !isOwnHookCommand(h?.command));
    if (hooks.length === g.hooks.length) return [g];
    return hooks.length > 0 ? [{ ...g, hooks }] : [];
  });
}
