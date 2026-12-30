/**
 * How a person runs one of the app's commands, for messages. The npm package puts
 * a command on the PATH. The plugin doesn't, so there it is a command in Claude
 * Code where one exists, and else the full line for a terminal.
 */

import { dirname, join, resolve } from "node:path";
import { BIN } from "../brand.js";
import { isPluginCopy } from "../setup/one-install.js";
import { hostApp } from "./ide-detect.js";

const IN_CLAUDE: Record<string, string> = { init: "start", trust: "start", review: "review", off: "off", retire: "retire", personal: "personal", "personal on": "personal", "personal off": "personal", "personal review": "review", automatic: "automatic", "automatic on": "automatic", "automatic off": "automatic", reminders: "reminders", "reminders on": "reminders", "reminders off": "reminders", dream: "dream", tidy: "tidy" };

/** The command in Claude Code for these arguments, without the project's path. */
function inClaude(args: string): string | undefined {
  if (Object.hasOwn(IN_CLAUDE, args)) return `/${BIN}:${IN_CLAUDE[args]}`;
  const id = /^retire (\S+)$/.exec(args)?.[1];
  return id && `/${BIN}:retire ${id}`;
}

/** The line for a terminal. */
export function terminalLine(args: string): string {
  if (!isPluginCopy()) return `${BIN} ${args}`;
  const root = process.env.CLAUDE_PLUGIN_ROOT || dirname(resolve(process.argv[1] ?? ""));
  return `node "${join(root, "cli.mjs")}" ${args}`;
}

/** The same command as a message in Codex, where a hook sees it. */
const inCodex = (args: string): string | undefined => inClaude(args)?.replace(/^\/(.*?):/, "$1 ");

/** What a person types in the app, if there is something. */
export function inApp(args: string): { how: string; app: string } | null {
  if (!isPluginCopy()) return null;
  const app = hostApp();
  const how = app === "claude-code" ? inClaude(args) : app === "codex" ? inCodex(args) : undefined;
  return how ? { how, app: app === "codex" ? "as a message in Codex" : "in Claude Code" } : null;
}

/** The shortest way that works. */
export const howTo = (args: string): string => inApp(args)?.how ?? terminalLine(args);

/** The same with the place to type it: `where` is said of a terminal. */
export function howToIn(args: string, where: "in a terminal" | "in their own terminal"): string {
  return `\`${howTo(args)}\` ${inApp(args)?.app ?? where}`;
}

/** For a command that was run without a person at a terminal. */
export function needsPerson(args: string): string {
  const typed = inApp(args);
  if (typed) return `This needs a person at a terminal. Or type ${typed.how} ${typed.app}, which asks you in a form.`;
  return `\`${howTo(args)}\` needs a person at a terminal.`;
}
