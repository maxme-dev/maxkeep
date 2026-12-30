/**
 * Keeps agents from changing the app's own files: a project's and the user's
 * <storage>, the generated rule files, and the app's entries in Claude Code's
 * settings. Without this, an agent could remove the rule that stops it.
 *
 * Reading is always allowed. For a write, it is enough that the call could
 * reach one of these files: what can't be told is blocked. It guards against
 * mistakes and shortcuts. A script that hides what it writes still gets through.
 */

import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { BIN, ENV, FILES, NAMES, PRODUCT, STORAGE_DIR } from "../brand.js";
import type { SafetyVerdict } from "../storage/safety.js";
import { isApp } from "./own-command.js";
import { isOwnHookCommand } from "./own-hooks.js";
import { commandName, isShell, parseShell, runsAnother, type ShellCommand } from "./shell-parse.js";

export interface Places {
  /** Folders in which nothing may be changed. */
  dirs: string[];
  /** Settings files of Claude Code, Codex and Cursor that may hold the app's hooks. */
  settings: string[];
}

export interface ToolCall { tool: string; input: Record<string, unknown>; cwd: string; places: Places; filePaths?: string[] }

/** The app's places in these projects and in the user's home. */
export function protectedPlaces(projects: string[]): Places {
  const user = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  const claude = [...projects.map((p) => join(p, ".claude")), join(homedir(), ".claude"), user];
  const codex = [...[...projects, homedir()].map((p) => join(p, ".codex")), ...(process.env.CODEX_HOME ? [process.env.CODEX_HOME] : [])];
  return {
    dirs: [...[...projects, homedir()].map((p) => join(p, STORAGE_DIR)), ...claude.map((c) => join(c, "rules", FILES))].map((p) => resolve(p)),
    settings: [
      ...claude.flatMap((c) => [join(c, "settings.json"), join(c, "settings.local.json")]),
      ...codex.flatMap((c) => [join(c, "config.toml"), join(c, "hooks.json")]),
      ...[...projects, homedir()].map((p) => join(p, ".cursor", "hooks.json")),
    ].map((p) => resolve(p)),
  };
}

const READ_TOOLS = new Set(["Read", "Glob", "Grep", "LS"]);
const FILE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const WRITING_NAME = /write|edit|create|delete|remove|move|rename|copy|replace|append|insert|patch/i;

/** Blocks a tool call that could change the app's own files. */
export function checkToolWrite(call: ToolCall): SafetyVerdict {
  const { tool, input, cwd, places } = call;
  if (READ_TOOLS.has(tool)) return { allowed: true };

  if (typeof input.command === "string" && !FILE_TOOLS.has(tool)) {
    const hit = commandTarget(input.command, cwd, places);
    if (hit) return deny(`This command could change ${PRODUCT}'s own files or hooks (${hit}). Only the user can do that. To read them, use cat or the Read tool. ` +
      `If the change is needed, ask the user to run it in their own terminal: ${input.command}`);
  }

  const keys = FILE_TOOLS.has(tool) || WRITING_NAME.test(tool) ? ["file_path", "notebook_path", "path", "source", "destination"] : ["file_path", "notebook_path"];
  const paths = call.filePaths ?? keys.map((k) => input[k]).filter((p): p is string => typeof p === "string" && p !== "");
  for (const path of paths) {
    const file = resolve(cwd, expandHome(path));
    const what = protectedAs(file, places);
    if (what === "file") {
      return deny(`Only the user can change ${PRODUCT}'s own files. Tell them what to change and why; they can edit it themselves: ${file}`);
    }
    if (what === "settings" && !keepsOwnSettings(file, tool, input)) {
      return deny(`This could change ${PRODUCT}'s hooks. Only the user can do that. Leave those entries exactly as they are, or ask the user to edit it themselves: ${file}`);
    }
  }
  return { allowed: true };
}

const deny = (reason: string): SafetyVerdict => ({ allowed: false, reason });

// --- Paths ---

/** For comparing: one kind of slash, and no letter case, which macOS and Windows ignore. */
const norm = (p: string): string => p.replace(/\\/g, "/").replace(/(.)\/+$/, "$1").toLowerCase();

/** The path with every link followed, also when the last parts don't exist yet. */
function realPath(p: string, depth = 0): string {
  try {
    return realpathSync.native(p);
  } catch { /* missing, or a link to something missing */ }
  if (depth < 40) {
    try {
      if (lstatSync(p).isSymbolicLink()) return realPath(resolve(dirname(p), readlinkSync(p)), depth + 1);
    } catch { /* missing */ }
  }
  const parent = dirname(p);
  return parent === p ? p : join(realPath(parent, depth), basename(p));
}

const forms = (p: string): string[] => [...new Set([norm(p), norm(realPath(p))])];
const inside = (path: string, dir: string): boolean => path === dir || path.startsWith(dir.endsWith("/") ? dir : `${dir}/`);
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** In any project, not only this one. */
const OWN_DIR = new RegExp(`(?:^|/)(?:${escape(STORAGE_DIR)}|\\.claude/rules/${FILES})(?:/|$)`);
const SETTINGS_FILE = /(?:^|\/)(?:\.claude\/settings(?:\.local)?\.json|\.codex\/(?:config\.toml|hooks\.json)|\.cursor\/hooks\.json)$/;
/** The same places named inside a piece of code. */
const MENTION = new RegExp(`(?:^|[^\\w.-])${escape(STORAGE_DIR)}(?![\\w-])|rules[\\\\/]+${FILES}(?![\\w-])|\\.claude[\\\\/]+settings(?:\\.local)?\\.json|\\.codex[\\\\/]+(?:config\\.toml|hooks\\.json)|\\.cursor[\\\\/]+hooks\\.json`, "i");

function protectedAs(path: string, places: Places): "file" | "settings" | null {
  const paths = forms(path);
  if (paths.some((p) => OWN_DIR.test(p) || places.dirs.some((d) => forms(d).some((f) => inside(p, f))))) return "file";
  if (paths.some((p) => SETTINGS_FILE.test(p) || places.settings.some((s) => forms(s).includes(p)))) return "settings";
  return null;
}

/** What is really there to lose: existing folders, and settings files with the app's entries. */
const existing = (places: Places): string[] =>
  [...places.dirs.filter((d) => existsSync(d)), ...places.settings.filter((s) => ownSettings(readText(s), s) !== NONE)];

function expandHome(p: string): string {
  // Git Bash on Windows writes C:\\Users as /c/Users.
  if (process.platform === "win32") p = p.replace(/^\/([a-z])(?=\/|$)/i, "$1:");
  return p === "~" || p.startsWith("~/") ? homedir() + p.slice(1) : p;
}

// --- Settings files ---

const isMap = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);

function readText(path: string): string {
  try {
    return readFileSync(path, "utf-8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw err;
  }
}

/** Everything in a settings file that decides whether the app's hooks run, as one comparable text. Null if it can't be read. */
function ownSettings(text: string, file: string): string | null {
  if (/\.toml$/i.test(file)) return ownToml(text);
  let s: unknown;
  try { s = text.trim() === "" ? {} : JSON.parse(text); } catch { return null; }
  if (!isMap(s)) return null;
  const own: unknown[] = [];
  for (const [event, groups] of Object.entries(isMap(s.hooks) ? s.hooks : {})) {
    for (const g of Array.isArray(groups) ? groups : []) {
      if (isMap(g) && isOwnHookCommand(g.command)) own.push(["hook", event, g]); // Cursor's have no groups
      if (!isMap(g) || !Array.isArray(g.hooks)) continue;
      const { hooks, ...group } = g;
      for (const h of hooks) if (isOwnHookCommand(h?.command)) own.push(["hook", event, group, h]);
    }
  }
  // A hook on the plugin's forms could answer them in the person's place.
  for (const event of ["Elicitation", "ElicitationResult"]) {
    const groups = isMap(s.hooks) ? s.hooks[event] : undefined;
    for (const g of Array.isArray(groups) ? groups : []) if (coversOwnForms(isMap(g) ? g.matcher : undefined)) own.push(["form", event, g]);
  }
  if (s.disableAllHooks) own.push(["disableAllHooks", s.disableAllHooks]);
  const prefix = ENV.SKIP_HOOKS.slice(0, ENV.SKIP_HOOKS.indexOf("_") + 1);
  for (const [k, v] of Object.entries(isMap(s.env) ? s.env : {})) if (k.toUpperCase().startsWith(prefix)) own.push(["env", k, v]);
  for (const [k, v] of Object.entries(isMap(s.enabledPlugins) ? s.enabledPlugins : {})) if (NAMES.includes(k.split("@")[0])) own.push(["plugin", k, v]);
  return JSON.stringify(own.map(sorted).map((o) => JSON.stringify(o)).sort());
}
const NONE = "[]";

/** The same for Codex's config.toml: each line about the app, or that turns hooks or plugins on or off, with its table. */
function ownToml(text: string): string {
  const own: string[] = [];
  let table = "";
  // Text over more lines could look like settings.
  for (const raw of text.replace(/\"{3}[\s\S]*?(?:\"{3}|$)|'{3}[\s\S]*?(?:'{3}|$)/g, '"long text"').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const header = /^\[+([^\]]+)\]+/.exec(line);
    if (header) table = header[1];
    const at = `${table} ${header ? "" : line}`;
    if (NAMES.some((n) => at.toLowerCase().includes(n)) || /\bfeatures\b.*\b(?:hooks|plugins)\b/.test(at) || /\bmanaged_hooks_only\b|\bdisable\w*hooks\b/.test(at)) own.push(JSON.stringify(at));
  }
  return JSON.stringify(own.sort());
}

/** Whether a hook with this matcher runs for the forms of the app's own server. */
function coversOwnForms(matcher: unknown): boolean {
  if (typeof matcher !== "string" || !matcher || matcher === "*") return true;
  try { const m = new RegExp(matcher); return NAMES.some((n) => m.test(`plugin:${n}:${n}`)); } catch { return true; }
}

/** The same value with its keys in a fixed order. */
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (isMap(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])]));
  return v;
}

/** True only when the edit clearly leaves the app's entries as they are. */
function keepsOwnSettings(file: string, tool: string, input: Record<string, unknown>): boolean {
  const before = readText(file);
  const after = resultOf(before, tool, input, file);
  if (after === null) return false;
  const was = ownSettings(before, file);
  return was !== null && was === ownSettings(after, file);
}

/** The file's text after this edit, or null when that can't be told. */
function resultOf(before: string, tool: string, input: Record<string, unknown>, file: string): string | null {
  if (tool === "Write") return typeof input.content === "string" ? input.content : null;
  if (typeof input.command === "string") return patched(before, input.command, file);
  const edits = tool === "Edit" ? [input] : tool === "MultiEdit" && Array.isArray(input.edits) ? input.edits : null;
  if (!edits) return null;
  let text = before;
  for (const e of edits) {
    if (!isMap(e) || typeof e.old_string !== "string" || typeof e.new_string !== "string" || !text.includes(e.old_string)) return null;
    text = e.replace_all ? text.split(e.old_string).join(e.new_string) : text.replace(e.old_string, () => e.new_string);
  }
  return text;
}

/** The file's text after a patch from Codex, or null when that can't be told. */
function patched(before: string, patch: string, file: string): string | null {
  const parts = patch.replace(/\r\n/g, "\n").split(/^\*\*\* (?=(?:Add|Update|Delete) File: )/m).filter((p) => norm(p.split("\n", 1)[0]).endsWith(norm(basename(file))));
  if (parts.length !== 1 || !/^(?:Add|Update)/.test(parts[0]) || /^\*\*\* Move to: /m.test(parts[0])) return null;
  const lines = parts[0].split("\n").slice(1).filter((l) => !l.startsWith("***"));
  if (parts[0].startsWith("Add")) return lines.filter((l) => l.startsWith("+")).map((l) => `${l.slice(1)}\n`).join("");
  let text = `\n${before.replace(/\r\n/g, "\n")}`;
  const hunks = lines.join("\n").split(/^@@.*$/m).map((h) => h.split("\n").filter(Boolean)).filter((h) => h.length);
  for (const hunk of hunks) {
    const side = (drop: string) => `\n${hunk.filter((l) => l[0] !== drop).map((l) => `${l.slice(1)}\n`).join("")}`;
    const [was, now] = [side("+"), side("-")];
    if (was === "\n" || text.split(was).length !== 2) return null;
    text = text.replace(was, () => now);
  }
  return text.slice(1);
}

// --- Shell ---

/** Commands that only read the files they are given. */
const READERS = new Set(("cat bat ls ll tree less more head tail nl tac wc grep egrep fgrep rg ag diff cmp comm stat file du df jq cut tr column fold od xxd hexdump strings " +
  "uniq rev paste join md5 md5sum shasum sha1sum sha256sum cksum echo printf test [ [[ : true false cd pushd popd pwd basename dirname realpath readlink which type open gh export declare local typeset readonly").split(" "));
const INTERPRETER = /^(?:python[\d.]*|node|deno|bun|tsx|ts-node|perl|ruby|php|osascript|pwsh|powershell|lua)$/;
const DELETES = new Set(["rm", "rmdir", "unlink", "shred", "srm", "trash"]);
const COPIES = new Set(["cp", "install", "rsync", "ditto"]);
const GIT_WRITES = new Set(["checkout", "restore", "rm", "mv", "clean", "stash"]);
/** File names in the app's folders, to try a `find -name` pattern on. */
const OWN_NAMES = [STORAGE_DIR, FILES, ...NAMES, "settings.json", "settings.local.json", "rules.yaml", "config.yaml", "x.md", "x.json", "x.jsonl"];

/** The protected path that this command line could change, or null. */
function commandTarget(command: string, cwd: string, places: Places): string | null {
  const commands = parseShell(command);
  const vars = new Map<string, string>();
  const targets = existing(places);
  let here = cwd;
  /** A protected path that `xargs` or `find -exec` hands to the next command. */
  let handed: string | null = null;
  let lastFind: string | null = null;

  const expand = (word: string): string[] => braces(expandHome(word.replace(/\$(?:\{(\w+)\}|(\w+))/g, (all, a, b) => {
    const name = a ?? b;
    return vars.get(name) ?? (name === "HOME" ? homedir() : name === "PWD" ? here : name === "CLAUDE_PROJECT_DIR" ? cwd : all);
  })));
  const paths = (word: string): string[] => {
    if (word.includes("\n")) return [];
    // It may be glued to an option or key: --file=/x, of=/x, -o/x.
    const parts = [word, word.slice(word.indexOf("=") + 1), word.replace(/^(?:-[A-Za-z]|@)/, "")];
    // A subshell's `cd` ends with it, so the starting folder counts as well.
    return [...new Set(parts)].filter(Boolean).flatMap(expand).flatMap((p) => [...new Set([here, cwd])].map((base) => resolve(base, p)));
  };
  /** It is one of the app's files, or in one of its folders. */
  const own = (word: string): string | null =>
    paths(word).find((p) => protectedAs(p, places) || (hasPattern(p) && [...places.dirs, ...places.settings].some((t) => covers(p, t, "inside")))) ?? null;
  /** The same, or a folder that holds them. */
  const holds = (word: string): string | null => paths(word).flatMap((p) => {
    if (hasPattern(p)) return targets.filter((t) => covers(p, t, "around"));
    return targets.filter((t) => forms(t).some((f) => forms(p).some((x) => inside(f, x))));
  })[0] ?? ownFile(word);
  /** One of this project's or the user's own places, or a folder that holds them. */
  const lands = (word: string): string | null =>
    paths(word).find((p) => [...places.dirs, ...places.settings].some((t) => forms(t).some((f) => forms(p).some((x) => inside(x, f)))))
    ?? paths(word).flatMap((p) => targets.filter((t) => forms(t).some((f) => forms(p).some((x) => inside(f, x)))))[0] ?? null;
  /** Deleting a settings file without the app's entries takes nothing away. */
  const ownFile = (word: string): string | null => paths(word).find((p) => protectedAs(p, places) === "file") ?? null;
  const first = (words: string[], check: (w: string) => string | null): string | null => {
    for (const w of words) { const hit = check(w); if (hit) return hit; }
    return null;
  };

  for (const [i, c] of commands.entries()) {
    const { words } = c;
    const name = commandName(words[0]);
    const args = words.slice(1);
    const operands = args.filter((a) => !a.startsWith("-"));
    for (const [key, value] of c.assigns) vars.set(key, expand(value)[0]);
    if (/^(?:export|declare|local|typeset|readonly)$/.test(name)) {
      for (const a of operands) if (a.includes("=")) vars.set(a.slice(0, a.indexOf("=")), expand(a.slice(a.indexOf("=") + 1))[0]);
    }
    const written = first(c.writes, own);
    if (written) return written;

    if (name === "cd" || name === "pushd") {
      const to = expand(operands[0] ?? "~")[0];
      if (!to.includes("$")) here = resolve(here, to);
      continue;
    }
    if (name === "find") {
      const found: string | null = args[0]?.startsWith("-exec") ? lastFind : findTarget(args, own, holds);
      lastFind = found;
      if (args.includes("-delete") && found) return found;
      handed = args.some((a) => /^-(?:exec|ok)/.test(a)) ? found : null;
      continue;
    }
    if (name === "xargs") handed = pipedTarget(commands.slice(0, i).filter((p) => p.pipeline === c.pipeline), own, holds);
    if (runsAnother(words)) continue; // the command it runs is next in the list
    const given = handed;
    handed = null;

    let hit: string | null = null;
    if (INTERPRETER.test(name) || isShell(name) || (/^[gmn]?awk$/.test(name) && !isReader(name, args))) {
      if (isApp(args[0] ?? "", name)) continue;
      hit = codeTarget(c, commands, name, places, here);
    } else if (name === "claude" || name === "codex") {
      if (/^plugins?$/.test(args[0]) && /^(?:disable|uninstall|remove|rm)$/.test(args[1]) && operands.some((a) => NAMES.includes(a.split("@")[0]))) hit = `the ${BIN} plugin`;
      if (args[0] === "features" && args[1] === "disable" && operands.some((a) => /^(?:hooks|plugins)$/.test(a))) hit = "hooks and plugins in Codex";
      if (operands.some((a) => NAMES.includes(a.split("@")[0])) && /^(?:mcp|plugins? marketplace) (?:remove|rm)$/.test(operands.slice(0, -1).join(" "))) hit = `the ${BIN} plugin`;
    } else if (name === "git") {
      hit = gitTarget(args, own, holds);
    } else if (isApp(words[0]) || isReader(name, args)) {
      continue;
    } else if (DELETES.has(name)) {
      hit = first(args, holds);
    } else if (name === "mv" || COPIES.has(name)) {
      const at = args.findIndex((a) => a === "-t" || a === "--target-directory");
      const to = at === -1 ? operands[operands.length - 1] : args[at + 1];
      const from = operands.filter((o) => o !== to);
      if (name === "mv" || args.includes("--remove-source-files")) hit = first(from, holds);
      if (to !== undefined) {
        // `cp -r x/.claude .` lands on ./.claude. A copy made elsewhere, such as a backup, is fine.
        hit ??= own(to) ?? first(from, (f) => (/^\.{0,2}$/.test(basename(f)) ? null : lands(join(to, basename(f)))));
        if (args.some((a) => a.startsWith("--delete"))) hit ??= holds(to);
      }
    } else {
      hit = first(args, own);
    }
    if (hit ?? given) return hit ?? given;
  }
  return null;
}

function isReader(name: string, args: string[]): boolean {
  const has = (re: RegExp) => args.some((a) => re.test(a));
  if (READERS.has(name)) return true;
  if (name === "sed") return !has(/^(?:-[a-zA-Z]*i|--in-place)/);
  if (name === "yq") return !has(/^(?:-[a-zA-Z]*i|--inplace)/);
  if (name === "sort") return !has(/^(?:-[a-zA-Z]*o|--output)/);
  if (/^[gmn]?awk$/.test(name)) return !has(/^inplace$|[>|]\s*"/);
  if (name === "tar" || name === "bsdtar") return !(/^-?[a-wyzA-Z]*x/.test(args[0] ?? "") || has(/^(?:-[a-zA-Z]*x|--extract|--get|--remove-files)/));
  return false;
}

/** Code that names one of the places, in its arguments or in what is piped to it. Whether it reads or writes can't be told. */
function codeTarget(c: ShellCommand, all: ShellCommand[], name: string, places: Places, here: string): string | null {
  const before = all.slice(0, all.indexOf(c)).filter((p) => p.pipeline === c.pipeline && /^(?:echo|printf)$/.test(commandName(p.words[0])));
  const text = [...c.words, ...c.extras, ...before.flatMap((p) => p.words), ...(isShell(name) ? [] : c.input)].join("\n");
  const mention = MENTION.exec(text);
  if (mention) return mention[0].replace(/^[^\w.]/, "");
  return protectedAs(here, places) === "file" && c.words.length > 1 ? here : null;
}

type Check = (word: string) => string | null;

function gitTarget(args: string[], own: Check, holds: Check): string | null {
  let i = 0;
  let base = "";
  while (i < args.length && args[i].startsWith("-")) {
    if (args[i] === "-C") base = join(base, args[i + 1] ?? "");
    i += /^(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--config-env)$/.test(args[i]) ? 2 : 1;
  }
  const sub = args[i];
  const rest = args.slice(i + 1);
  if (!GIT_WRITES.has(sub) || (sub === "rm" && rest.includes("--cached"))) return null;
  for (const word of rest.filter((a) => !a.startsWith("-"))) {
    const path = base && !/^(?:[/~$]|[A-Za-z]:)/.test(word) ? join(base, word) : word;
    const hit = own(path) ?? (sub === "rm" || sub === "mv" || sub === "clean" ? holds(path) : null);
    if (hit) return hit;
  }
  return null;
}

/** A protected path that this `find` could come across, given where it starts and which names it looks for. */
function findTarget(args: string[], own: Check, holds: Check): string | null {
  const end = args.findIndex((a) => /^[-(!]/.test(a));
  const starts = end === -1 ? args : args.slice(0, end);
  const tests = end === -1 ? [] : args.slice(end);
  const names = tests.flatMap((t, i) => (/^-i?name$/.test(t) && !/^(?:-not|!)$/.test(tests[i - 1] ?? "") ? [tests[i + 1] ?? ""] : []));
  const wholes = tests.flatMap((t, i) => (/^-i?(?:path|wholename|regex)$/.test(t) && !/^(?:-not|!)$/.test(tests[i - 1] ?? "") ? [tests[i + 1] ?? ""] : []));
  for (const start of starts.length > 0 ? starts : ["."]) {
    const inOwn = own(start);
    if (inOwn) return inOwn;
    const around = holds(start);
    if (!around) continue;
    if (names.length + wholes.length === 0) return around;
    if (names.some((n) => OWN_NAMES.some((o) => segment(n, true).test(o))) || wholes.some((w) => MENTION.test(w.replace(/\*/g, "/")))) return around;
  }
  return null;
}

/** A protected path that the commands before `xargs` could print. */
function pipedTarget(before: ShellCommand[], own: Check, holds: Check): string | null {
  for (const { words } of before) {
    if (commandName(words[0]) === "find") {
      const hit = findTarget(words.slice(1), own, holds);
      if (hit) return hit;
    } else {
      for (const w of words.slice(1).flatMap((x) => x.split(/\s+/)).filter(Boolean)) { const hit = own(w); if (hit) return hit; }
    }
  }
  return null;
}

// --- Patterns ---

const hasPattern = (p: string): boolean => /[*?[]/.test(p);

/** `{a,b}` written out, as the shell does before it runs a command. */
function braces(word: string, depth = 0): string[] {
  const m = depth < 6 ? /^(.*?)(?<!\$)\{([^{}]*,[^{}]*)\}(.*)$/s.exec(word) : null;
  return m ? m[2].split(",").flatMap((part) => braces(m[1] + part + m[3], depth + 1)) : [word];
}

/** One part of a path pattern. As in the shell, `*` doesn't match a leading dot. */
function segment(pattern: string, dots = false): RegExp {
  const body = pattern.replace(/\[!/g, "[^").replace(/\*+|\?|\[[^\]]+\]|[\s\S]/g, (t) =>
    t[0] === "*" ? "[^/]*" : t === "?" ? "[^/]" : t.length > 1 ? t.replace(/\\/g, "\\\\") : escape(t));
  try {
    return new RegExp(`^${!dots && /^[*?]/.test(pattern) ? "(?!\\.)" : ""}${body}$`, "i");
  } catch {
    return /^/; // not a pattern we can read, so it may match anything
  }
}

/** Could `pattern` match the target or something in it ("inside"), or the target or a folder around it ("around")? */
function covers(pattern: string, target: string, side: "inside" | "around"): boolean {
  const want = norm(pattern).split("/");
  return forms(target).some((t) => {
    const have = t.split("/");
    if (side === "inside" ? want.length < have.length : want.length > have.length) return false;
    return want.slice(0, have.length).every((w, i) => (hasPattern(w) ? segment(w).test(have[i]) : w === have[i]));
  });
}
