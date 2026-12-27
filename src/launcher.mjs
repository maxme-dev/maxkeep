/**
 * What the hooks in the user's settings start. Those run in every project, so
 * this file leaves at once where the app isn't turned on, before it loads
 * anything. `init` copies it into the user's own storage folder, so it is still
 * there after the app was moved or removed. Without it, every tool call in every
 * project would be blocked then.
 *
 * Plain JavaScript, because the copy runs as it is. It can't import the names:
 * the folder and the file it is in are called after them.
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The file that says the app was turned off in a project. */
export const OFF_FILE = "turned-off";

/** In the user's own storage folder: the projects whose storage counts, one JSON string per line. */
export const TRUST_FILE = "trusted";

/** What identifies a folder there: its real path, with the letter case it has on disk. */
export function trustKey(dir) {
  let path = resolve(dir);
  try { path = realpathSync.native(path); } catch { /* it doesn't exist */ }
  return JSON.stringify(path);
}

/**
 * Whether the user trusts this project on this machine. A cloned repo can bring a
 * storage folder along, with its own gate rules, so having one is not enough. A
 * git worktree is trusted with its main checkout.
 */
export function isTrusted(dir, storage, home = homedir()) {
  const file = join(home, storage, TRUST_FILE);
  if (!existsSync(file)) return false;
  // If it can't be read, this throws, and the gate blocks: better than being off unnoticed.
  const trusted = readFileSync(file, "utf-8").split("\n");
  const main = mainCheckout(dir);
  return trusted.includes(trustKey(dir)) || (main !== null && trusted.includes(trustKey(main)));
}

/**
 * The project that a folder belongs to, if the app is on there, or null. Storage
 * that isn't trusted counts as none. It looks
 * further up too, but not past the top of a git repo: a repo inside a project that
 * is turned on isn't turned on by that. A git worktree follows its main checkout.
 * The home folder's own storage holds the user's settings, and is no project.
 */
export function projectOf(start, storage, home = homedir()) {
  const has = (dir) => existsSync(join(dir, storage)) && real(dir) !== real(home) && isTrusted(dir, storage, home);
  const off = (dir) => existsSync(join(dir, storage, OFF_FILE));
  for (let dir = resolve(start); ; dir = dirname(dir)) {
    const main = mainCheckout(dir);
    if (main && has(main)) {
      if (off(main)) return null;
      if (!has(dir)) return main;
    }
    if (has(dir)) return off(dir) ? null : dir;
    if (existsSync(join(dir, ".git")) || dirname(dir) === dir) return null;
  }
}

function real(dir) {
  try { return realpathSync(dir); } catch { return resolve(dir); }
}

/**
 * In a worktree, .git is a file that points into the main checkout's .git folder,
 * which points back. Without that second half, any folder could name a trusted one.
 */
function mainCheckout(dir) {
  try {
    const to = /^gitdir: (.+)$/m.exec(readFileSync(join(dir, ".git"), "utf-8"))?.[1].trim();
    const main = to ? /^(.+)[/\\]\.git[/\\]worktrees[/\\][^/\\]+$/.exec(resolve(dir, to))?.[1] : undefined;
    if (!main) return null;
    const back = resolve(dir, to, readFileSync(join(resolve(dir, to), "gitdir"), "utf-8").trim());
    return trustKey(dirname(back)) === trustKey(dir) ? main : null;
  } catch { return null; }
}

/** `node <this file> hook <name> --app <the app's own file>` */
async function launch(args, at) {
  const [, app] = args.splice(at, 2);
  if (args[0] !== "hook" || !app) return;
  const self = fileURLToPath(import.meta.url);
  const project = projectOf(process.env.CLAUDE_PROJECT_DIR || process.cwd(), basename(dirname(self)));
  if (!project) {
    process.stdin.resume(); // read what was sent, so that the sender sees no broken pipe
    return;
  }
  if (existsSync(app)) {
    process.argv = [process.argv[0], app, ...args, "--workspace", project];
    await import(pathToFileURL(app).href);
    return;
  }
  process.stdin.resume();
  if (args[1] !== "pre-tool-use") return;
  const name = basename(self, ".mjs");
  process.stdout.write(JSON.stringify({ hookSpecificOutput: {
    hookEventName: "PreToolUse", permissionDecision: "deny",
    permissionDecisionReason: `The safety gate is turned on here, but ${name} is no longer at ${app}, so this was not run. Do not look for a way around it. ` +
      `Ask the user to install ${name} again and run \`${name} init\` here, or to remove its hooks from their Claude Code settings.`,
  } }));
}

const at = process.argv.indexOf("--app", 2);
if (at > 0) {
  launch(process.argv.slice(2), at - 2).catch((err) => {
    console.error(err);
    process.exit(2); // the code that blocks
  });
}
