/**
 * How a person runs one of the app's commands, for messages. The npm package puts
 * a command on the PATH. The plugin doesn't, so there it is a command in Claude
 * Code where one exists, and else the full line for a terminal.
 */

import { dirname, join, resolve } from "node:path";
import { BIN } from "../brand.js";
import { isPluginCopy } from "../setup/one-install.js";

const IN_CLAUDE: Record<string, string> = { init: "start", review: "review", off: "off" };

/** The line for a terminal. */
export function terminalLine(args: string): string {
  if (!isPluginCopy()) return `${BIN} ${args}`;
  const root = process.env.CLAUDE_PLUGIN_ROOT || dirname(resolve(process.argv[1] ?? ""));
  return `node "${join(root, "cli.mjs")}" ${args}`;
}

/** The shortest way that works. */
export const howTo = (args: string): string => isPluginCopy() && IN_CLAUDE[args] ? `/${BIN}:${IN_CLAUDE[args]}` : terminalLine(args);

/** The same with the place to type it: `where` is said of a terminal. */
export function howToIn(args: string, where: "in a terminal" | "in their own terminal"): string {
  const how = howTo(args);
  return `\`${how}\` ${how.startsWith("/") ? "in Claude Code" : where}`;
}

/** For a command that was run without a person at a terminal. */
export function needsPerson(args: string): string {
  const how = howTo(args);
  if (how.startsWith("/")) return `This needs a person at a terminal. Type ${how} in Claude Code to get the line to paste there.`;
  return `\`${how}\` needs a person at a terminal.`;
}
