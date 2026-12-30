/** Recognizes the app's own commands that only a person may run. */

import { ANY_BIN, BIN, NAMES } from "../brand.js";
import { commandName, parseShell } from "./shell-parse.js";

/** They approve entries, or change the rules, the settings or the hooks. */
const PERSON_ONLY = new Set(["review", "serve", "setup", "init", "retire", "off", "trust", "audit-kb"]);

/** The plugin's commands that open a form for a person. Claude Code runs what follows `-p` as if it was typed. */
const TYPED = new RegExp(String.raw`/${ANY_BIN}:(?:review|start|off|personal|retire|automatic)\b`);

/** Programs that can hand a command line a terminal of its own. */
const TERMINALS = new Set(["script", "expect", "unbuffer", "tmux", "screen", "osascript"]);
const IN_TEXT = new RegExp(String.raw`\b${ANY_BIN}(?:\.js)?["']?\s+((?:${[...PERSON_ONLY].join("|")}|config\s+(?:--user\s+)?set|personal\s+(?:on|off|review)|automatic\s+(?:on|off))\b[^"';&|]*)`);

/**
 * The person-only command that this command line starts, written as a person
 * would type it, or null. Directly, through node or npx, or in another terminal.
 */
export function runsOwnCommand(command: string): string | null {
  for (const { words } of parseShell(command)) {
    const typed = commandName(words[0]) === "claude" && TYPED.exec(command); // it can also be piped in
    if (typed) return typed[0];
    // Whoever starts the server can answer its forms.
    if (/^(?:node|bun|deno)$/.test(commandName(words[0])) && words.some((w) => commandName(w) === "server.mjs" && (NAMES.some((n) => w.includes(n)) || /(?:^|[\\/])plugin[\\/]server\.mjs$/.test(w)))) return `${BIN} serve`;
    for (let i = 0; i < words.length; i++) {
      if (isApp(words[i], words[i - 1]) && isPersonOnly(words.slice(i + 1))) return [BIN, ...words.slice(i + 1)].join(" ");
    }
    const inText = TERMINALS.has(commandName(words[0])) && IN_TEXT.exec(words.join(" "));
    if (inText) return `${BIN} ${inText[1].trim()}`;
  }
  return null;
}

const isPersonOnly = ([sub, ...rest]: string[]): boolean =>
  PERSON_ONLY.has(sub) || (sub === "config" && rest.find((w) => !w.startsWith("-")) === "set") || ((sub === "personal" || sub === "automatic" || sub === "reminders") && rest.length > 0);

export function isApp(word: string, before = ""): boolean {
  const name = commandName(word);
  return NAMES.some((n) => name === n || name === `${n}.js` || name === `${n}.mjs`)
    || (/(?:^|[\\/])src[\\/]cli\.ts$/.test(word) && /^(?:tsx|node|.*\/tsx)$/.test(before))
    // The plugin's build, which has a general name.
    || (name === "cli.mjs" && (NAMES.some((n) => word.includes(n)) || /(?:^|[\\/])plugin[\\/]cli\.mjs$/.test(word)));
}
