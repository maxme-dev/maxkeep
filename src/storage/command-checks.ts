/**
 * What a shell command would do, for the safety rules that a list of command
 * names can't express: how much `rm` removes, which files are read, whether a
 * download is run, and whether the command only shows or tries something.
 */

import { homedir, tmpdir } from "node:os";
import { isAbsolute, posix, resolve } from "node:path";
import { commandName, isShell, type ShellCommand } from "../utils/shell-parse.js";

/** A command, and the folder it runs in. Null when that can't be told. */
export interface Placed extends ShellCommand { here: string | null }

const slash = (p: string): string => p.replace(/\\/g, "/");
const fold = (p: string): string => (process.platform === "win32" ? slash(p).toLowerCase() : p);
const isOption = (w: string): boolean => w.startsWith("-") && w !== "-" && w !== "--";
const operandsOf = (words: string[]): string[] => words.slice(1).filter((w) => !isOption(w) && w !== "--");

function expand(word: string, here: string | null): string {
  const w = word.replace(/^\$(?:\{(HOME|TMPDIR|PWD)\}|(HOME|TMPDIR|PWD)\b)/, (all, a, b) => {
    const name = a ?? b;
    return name === "HOME" ? homedir() : name === "TMPDIR" ? tmpdir() : here ?? all;
  });
  return w === "~" || w.startsWith("~/") ? homedir() + w.slice(1) : w;
}

/** The full path a word stands for, or null when it depends on something unknown. */
export function pathOf(word: string, here: string | null): string | null {
  const w = expand(word, here);
  if (w === "" || w.startsWith("$")) return null;
  return isAbsolute(w) ? resolve(w) : here === null ? null : resolve(here, w);
}

/** Follows `cd` through a command line. */
export function place(commands: ShellCommand[], cwd?: string): Placed[] {
  let here = cwd ?? null;
  return commands.map((c) => {
    const placed = { ...c, here };
    if (/^(?:cd|pushd)$/.test(commandName(c.words[0]))) here = pathOf(operandsOf(c.words)[0] ?? "~", here);
    return placed;
  });
}

// --- Removing ---

const TEMP = ["/tmp", "/private/tmp", "/var/tmp", "/private/var/tmp", slash(tmpdir()), `/private${slash(tmpdir())}`].map((d) => `${d.replace(/\/+$/, "")}/`);

/** Something inside a temporary folder. Not the folder itself, or everything in it. */
export function isTemporary(word: string, here: string | null): boolean {
  const path = posix.normalize(slash(expand(word, here)));
  return TEMP.some((t) => path.startsWith(t) && /^[^/]*[\w]/.test(path.slice(t.length)));
}

/** The operand with which a recursive `rm` removes the home folder, the project, or a folder around them. */
export function removesTooMuch(c: Placed, cwd?: string): string | null {
  if (commandName(c.words[0]) !== "rm") return null;
  if (!c.words.some((w) => w === "--recursive" || /^-[A-Za-z]*[rR]/.test(w))) return null;
  for (const word of operandsOf(c.words)) {
    if (/^(?:\.{1,2}\/*)+$/.test(word)) return word;
    const path = pathOf(word.replace(/\/\*$/, ""), c.here);
    if (path === null) continue;
    const around = (dir: string) => fold(dir) === fold(path) || fold(dir).startsWith(fold(path).replace(/[\\/]*$/, "/"));
    if (word.endsWith("/*") ? fold(path) === fold(homedir()) : around(homedir()) || (cwd !== undefined && around(cwd))) return word;
  }
  return null;
}

// --- Reading ---

const READERS = new Set("cat head tail less more bat nl tac base64 xxd od hexdump strings sort cut diff source .".split(" "));
const PATTERN_FIRST = /^(?:[ef]?grep|rg|sed|[gmn]?awk)$/;

/** The files this command reads, as far as its arguments and redirects tell. */
export function filesRead(c: ShellCommand): string[] {
  const name = commandName(c.words[0]);
  const values = new Set(c.assigns.map(([, v]) => v));
  const files = c.extras.filter((e) => !c.writes.includes(e) && !values.has(e));
  if (READERS.has(name)) files.push(...operandsOf(c.words));
  if (name === "cp") {
    const all = operandsOf(c.words);
    files.push(...(c.words.some((w) => w === "-t" || w.startsWith("--target-directory")) ? all : all.slice(0, -1)));
  }
  if (PATTERN_FIRST.test(name)) {
    // The first operand is the pattern or script, unless an option gave it.
    const given = c.words.some((w) => /^(?:-e|-f|--regexp|--expression|--file)(?:=|$)/.test(w));
    const rest = c.words.filter((_, i) => !/^(?:-e|--regexp|--expression)$/.test(c.words[i - 1] ?? ""));
    files.push(...operandsOf(rest).slice(given ? 0 : 1));
  }
  return files;
}

const glob = (pattern: string): RegExp =>
  new RegExp(`^${/^[*?]/.test(pattern) ? "(?!\\.)" : ""}${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, process.platform === "win32" ? "i" : "");

/** Does this word name a file that a bare rule such as ".env" or "*.pem" covers? */
export function matchesBareName(word: string, rule: string): boolean {
  const path = slash(word).replace(/\/+$/, "");
  const name = rule.includes("/") ? path : path.slice(path.lastIndexOf("/") + 1);
  if (rule.includes("/")) return path === rule || path.endsWith(`/${rule}`);
  return glob(rule).test(name) || (/[*?]/.test(name) && !/[*?]/.test(rule) && glob(name).test(rule));
}

// --- Running a download ---

/** What a shell, `source` or `eval` is told to run. Undefined means its input. */
function scriptOf(words: string[]): string | undefined {
  if (!isShell(commandName(words[0]))) return words[1];
  for (let i = 1; i < words.length; i++) {
    if (/^-[a-zA-Z]*c$/.test(words[i])) return words[i + 1];
    if (/^[-+]o$/.test(words[i])) i++;
    else if (!/^[-+]/.test(words[i])) return words[i];
  }
  return undefined;
}
const runsScript = (words: string[]): boolean => isShell(commandName(words[0])) || /^(?:source|\.|eval)$/.test(words[0]);

/** The files that a curl or wget command saves to. */
function savedTo({ words, writes }: ShellCommand): string[] {
  const wget = commandName(words[0]) === "wget";
  const letter = wget ? "O" : "o";
  const files = [...writes];
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (new RegExp(`^-[a-zA-Z]*${letter}$`).test(w) || w === (wget ? "--output-document" : "--output")) files.push(words[++i] ?? "");
    else if (w.startsWith(`-${letter}`)) files.push(w.slice(2));
    else if (/^--output(?:-document)?=/.test(w)) files.push(w.slice(w.indexOf("=") + 1));
  }
  const byName = wget ? files.length === 0 : words.some((w) => w === "--remote-name" || /^-[a-zA-Z]*O/.test(w));
  if (byName) files.push(...operandsOf(words).map((u) => u.replace(/[?#].*$/, "")).filter((u) => /[^/]\/[^/]+$/.test(u)).map((u) => u.slice(u.lastIndexOf("/") + 1)));
  return files.filter((f) => f !== "" && f !== "-" && f !== "/dev/null");
}

/** Does the line run what `downloader` fetches: `bash <(curl x)`, `sh -c "$(curl x)"`, or `curl -o a x && sh a`? */
export function runsDownload(commands: Placed[], downloader: string): boolean {
  const saved = new Set<string>();
  const key = (word: string, here: string | null) => pathOf(word, here) ?? posix.normalize(word);
  for (const c of commands) {
    if (runsScript(c.words)) {
      const script = scriptOf(c.words);
      const generated = script === undefined ? c.extras.includes("$()") : script.startsWith("$()");
      if (generated && c.subs.some((s) => commandName(s.words[0]) === downloader)) return true;
      if (script !== undefined && saved.has(key(script, c.here))) return true;
    } else if (c.words[0].includes("/") && saved.has(key(c.words[0], c.here))) {
      return true;
    }
    if (commandName(c.words[0]) === downloader) for (const f of savedTo(c)) saved.add(key(f, c.here));
  }
  return false;
}

// --- Commands that change nothing ---

/** `pnpm publish`, `yarn npm publish` and the like, written as npm. */
export function asNpm(words: string[]): string[] {
  const name = commandName(words[0]);
  let rest = words.slice(1);
  if (name === "pnpm" || name === "bun") return ["npm", ...rest];
  if (name !== "yarn") return words;
  if (rest[0] === "workspace") rest = rest.slice(2);
  if (rest[0] === "workspaces") rest = rest.slice(Math.max(rest.indexOf("npm"), 0));
  return ["npm", ...(rest[0] === "npm" ? rest.slice(1) : rest)];
}

const HAS_HELP = new Set("npm pnpm yarn bun docker podman gh git twine mvn dotnet cargo terraform tofu kubectl helm aws gcloud pip poetry uv".split(" "));
/** npm options without a value. After any other, the next word may be its value: `--tag --dry-run` publishes. */
const NPM_FLAGS = new Set(["--provenance", "--json", "--silent", "--no-git-checks", "-r", "--recursive", "--workspaces", "-ws", "--verbose"]);

/** True when the command only prints help, lists, or does a trial run. */
export function changesNothing(words: string[], git: { sub: string; args: string[] } | null): boolean {
  const name = commandName(words[0]);
  const end = words.indexOf("--");
  const before = end === -1 ? words : words.slice(0, end);

  const help = before.indexOf("--help");
  if (help > 1 && HAS_HELP.has(name) && !isOption(before[help - 1])) return true;

  if (git?.sub === "tag") return listsTags(git.args);
  if (git?.sub === "clean") {
    return git.args.some((a, i) => (a === "--dry-run" || /^-[a-df-zA-Z]*n/.test(a)) && !/^(?:-[a-zA-Z]*e|--exclude)$/.test(git.args[i - 1] ?? ""));
  }
  if ((name === "npm" || name === "pnpm" || name === "bun") && before.includes("publish")) {
    const trial = before.flatMap((w, i) => (/^--(?:no-)?dry-run(?:=|$)/.test(w) ? [i] : []));
    if (trial.length !== 1) return false; // the last one wins, so don't guess
    const [i] = trial;
    return /^--dry-run(?:=true)?$/.test(before[i]) && before[i + 1] !== "false" && (!isOption(before[i - 1]) || NPM_FLAGS.has(before[i - 1]));
  }
  return false;
}

function listsTags(args: string[]): boolean {
  if (args.some((a) => /^-[asufdmFe]|^--(?:annotate|sign|local-user|force|delete|message|file|edit|cleanup|create-reflog|trailer)/.test(a))) return false;
  return args.every(isOption) || args.some((a) => /^(?:-l|-v|-n\d*|--(?:list|verify|contains|no-contains|merged|no-merged|points-at)(?:=.*)?)$/.test(a));
}
