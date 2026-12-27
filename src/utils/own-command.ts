/** Recognizes the app's own commands that only a person may run. */

import { BIN } from "../brand.js";
import { commandName, parseShell } from "./shell-parse.js";

/** They approve entries, or change the rules, the settings or the hooks. */
const PERSON_ONLY = new Set(["review", "setup", "init", "retire", "off", "trust", "audit-kb"]);

/** Programs that can hand a command line a terminal of its own. */
const TERMINALS = new Set(["script", "expect", "unbuffer", "tmux", "screen", "osascript"]);
const IN_TEXT = new RegExp(String.raw`\b${BIN}(?:\.js)?["']?\s+((?:${[...PERSON_ONLY].join("|")}|config\s+(?:--user\s+)?set|personal\s+(?:on|off|review))\b[^"';&|]*)`);

/**
 * The person-only command that this command line starts, written as a person
 * would type it, or null. Directly, through node or npx, or in another terminal.
 */
export function runsOwnCommand(command: string): string | null {
  for (const { words } of parseShell(command)) {
    for (let i = 0; i < words.length; i++) {
      if (isApp(words[i], words[i - 1]) && isPersonOnly(words.slice(i + 1))) return [BIN, ...words.slice(i + 1)].join(" ");
    }
    const inText = TERMINALS.has(commandName(words[0])) && IN_TEXT.exec(words.join(" "));
    if (inText) return `${BIN} ${inText[1].trim()}`;
  }
  return null;
}

const isPersonOnly = ([sub, ...rest]: string[]): boolean =>
  PERSON_ONLY.has(sub) || (sub === "config" && rest.find((w) => !w.startsWith("-")) === "set") || (sub === "personal" && rest.length > 0);

export function isApp(word: string, before = ""): boolean {
  const name = commandName(word);
  return name === BIN || name === `${BIN}.js` || name === `${BIN}.mjs`
    || (/(?:^|[\\/])src[\\/]cli\.ts$/.test(word) && /^(?:tsx|node|.*\/tsx)$/.test(before))
    // The plugin's build, which has a general name.
    || (name === "cli.mjs" && (word.includes(BIN) || /(?:^|[\\/])plugin[\\/]cli\.mjs$/.test(word)));
}
