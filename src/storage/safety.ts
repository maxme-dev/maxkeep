/**
 * Safety Guardian - deterministic safety rules.
 *
 * Location: <storage>/safety/rules.yaml
 * No LLM involved - purely rule-based.
 */

import { GATE_MARKER, OLD_GATE_MARKER, STORAGE_DIR } from "../brand.js";
import { readFileSync } from "node:fs";
import { join, basename } from "node:path";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import yaml from "js-yaml";
import { commandName, isShell, parseShell, type ShellCommand } from "../utils/shell-parse.js";
import { asNpm, changesNothing, filesRead, isTemporary, matchesBareName, pathOf, place, removesTooMuch, runsDownload, type Placed } from "./command-checks.js";
import { Branches } from "./push-target.js";
import { atomicWrite, ensureDir, pathExists } from "./engine.js";
import type { SafetyRules, GitRules, BashRules, FilesystemRules } from "../types.js";

export type SafetyRuleType = "git_protected_branch" | "bash_deny" | "bash_ask" | "bash_allow" | "fs_deny" | "fs_readonly";

const SAFETY_DIR = "safety";
const RULES_FILE = "rules.yaml";

// --- Defaults ---

const DEFAULT_GIT_RULES: GitRules = {
  protectedBranches: ["main", "master"],
  allowForcePush: false,
  allowDirectPushToMain: false,
  requirePrForMain: true,
};

const DEFAULT_BASH_RULES: BashRules = {
  allowedPrefixes: [
    "ls", "find", "cat", "head", "tail", "wc", "grep", "rg",
    "echo", "pwd", "which", "date", "env",
    "git status", "git log", "git diff", "git branch", "git show", "git rev-parse",
    "go vet", "go build", "go test", "go mod",
    "python -m pytest", "pytest", "npm test", "npm run",
    "cargo check", "cargo test", "cargo build",
    "make test", "make check", "make lint", "make build",
    "tree", "file", "stat", "du",
  ],
  deniedPrefixes: [
    // Destructive system commands
    "rm -rf /", "chmod 777", "curl | sh", "curl | bash", "wget | sh",
    // Destructive git (also enforced by checkGit, belt-and-suspenders)
    "git push --force", "git checkout -- .", "git clean -f",
    // Agent guardrails - publish/release/tag must be human-initiated
    "gh workflow run deploy-prod", "gh release create",
    "npm publish", "twine upload", "docker push",
    "dotnet nuget push", "mvn deploy",
  ],
  // The user decides each time.
  askedPrefixes: ["git tag", "gh repo delete"],
  deniedCommands: ["shutdown", "reboot", "halt", "poweroff", "mkfs", "dd if="],
};

const DEFAULT_FS_RULES: FilesystemRules = {
  readOnlyPaths: [],
  deniedPaths: [
    "/etc/shadow",
    "~/.ssh/id_*", "~/.aws/credentials", "~/.gnupg/*",
    ".env", "*.pem", "*.key",
  ],
};

export function defaultRules(): SafetyRules {
  return {
    git: { ...DEFAULT_GIT_RULES },
    bash: {
      allowedPrefixes: [...DEFAULT_BASH_RULES.allowedPrefixes],
      deniedPrefixes: [...DEFAULT_BASH_RULES.deniedPrefixes],
      askedPrefixes: [...DEFAULT_BASH_RULES.askedPrefixes],
      deniedCommands: [...DEFAULT_BASH_RULES.deniedCommands],
    },
    filesystem: {
      readOnlyPaths: [...DEFAULT_FS_RULES.readOnlyPaths],
      deniedPaths: [...DEFAULT_FS_RULES.deniedPaths],
    },
  };
}

export function loadSafetyRules(projectPath: string): SafetyRules {
  const rulesPath = join(projectPath, STORAGE_DIR, SAFETY_DIR, RULES_FILE);
  if (!pathExists(rulesPath)) return defaultRules();
  let parsed: unknown;
  try {
    parsed = yaml.load(readFileSync(rulesPath, "utf-8"));
  } catch (err) {
    throw new SafetyRulesError(rulesPath, (err as Error).message.split("\n")[0]);
  }
  if (parsed === null || parsed === undefined) return defaultRules();
  const problem = rulesProblem(parsed);
  if (problem) throw new SafetyRulesError(rulesPath, problem);
  return mergeSafetyRules(defaultRules(), parsed as Partial<SafetyRules>);
}

/**
 * The rules file exists but cannot be used. Falling back to the defaults would
 * silently drop the project's own rules, and the next save would then erase
 * them from the file.
 */
export class SafetyRulesError extends Error {
  constructor(path: string, problem: string) {
    super(`Cannot use the safety rules in ${path}: ${problem}`);
    this.name = "SafetyRulesError";
  }
}

/** What is wrong with a parsed rules file, or null. Empty sections are fine. */
function rulesProblem(parsed: unknown): string | null {
  const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isMap(parsed)) return "expected the sections git, bash and filesystem.";
  for (const [section, defaults] of Object.entries(defaultRules())) {
    const given = parsed[section];
    if (given === undefined || given === null) continue;
    if (!isMap(given)) return `${section} must be a section with settings under it.`;
    for (const [key, standard] of Object.entries(defaults)) {
      const value = given[key];
      if (value === undefined || value === null) continue;
      if (Array.isArray(standard)) {
        if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) return `${section}.${key} must be a list of texts.`;
      } else if (typeof value !== typeof standard) {
        return `${section}.${key} must be true or false.`;
      }
    }
  }
  return null;
}

export function writeSafetyRules(projectPath: string, rules: SafetyRules): void {
  const dir = join(projectPath, STORAGE_DIR, SAFETY_DIR);
  ensureDir(dir);
  atomicWrite(join(dir, RULES_FILE), yaml.dump(rules, { lineWidth: 120 }));
}

function addTo(rules: SafetyRules, ruleType: SafetyRuleType, value: string): void {
  switch (ruleType) {
    case "git_protected_branch":
      if (!rules.git.protectedBranches.includes(value)) rules.git.protectedBranches.push(value);
      break;
    case "bash_deny":
      if (!rules.bash.deniedPrefixes.includes(value)) rules.bash.deniedPrefixes.push(value);
      break;
    case "bash_ask":
      if (!rules.bash.askedPrefixes.includes(value)) rules.bash.askedPrefixes.push(value);
      break;
    case "bash_allow":
      if (!rules.bash.allowedPrefixes.includes(value)) rules.bash.allowedPrefixes.push(value);
      break;
    case "fs_deny":
      if (!rules.filesystem.deniedPaths.includes(value)) rules.filesystem.deniedPaths.push(value);
      break;
    case "fs_readonly":
      if (!rules.filesystem.readOnlyPaths.includes(value)) rules.filesystem.readOnlyPaths.push(value);
      break;
  }
}

/**
 * Adds a rule only if the gate then acts on what it names, so an accepted rule
 * is never one that does nothing. Throws, with nothing changed, if it doesn't.
 */
export function addWorkingRule(projectPath: string, ruleType: Exclude<SafetyRuleType, "bash_allow">, value: string): void {
  const rules = loadSafetyRules(projectPath);
  addTo(rules, ruleType, value);
  const active = resolvePaths(rules, projectPath);
  const path = resolveRulePath(value, projectPath, true).replaceAll("*", "x");
  const verdict = ruleType === "git_protected_branch" ? checkCommand(active, `git branch -D ${value}`, { cwd: projectPath })
    : ruleType === "bash_deny" || ruleType === "bash_ask" ? checkCommand(active, value, { cwd: projectPath })
    : checkFilePath(active, path, "write");
  if (verdict.allowed) throw new Error(`Not saved: the gate would still allow "${value}" with this rule. Write it as the start of a command, or as a path.`);
  if (ruleType === "bash_ask" && !verdict.ask) throw new Error(`Not saved: the gate already blocks this (${verdict.reason}), so it would never ask.`);
  writeSafetyRules(projectPath, rules);
}

/** Paths in rules.yaml may be relative to the project; tools give absolute ones. */
function resolvePaths(rules: SafetyRules, projectPath: string): SafetyRules {
  const { deniedPaths, readOnlyPaths } = rules.filesystem;
  return { ...rules, filesystem: {
    // A bare name such as ".env" or "*.pem" counts in every folder.
    deniedPaths: deniedPaths.map((p) => resolveRulePath(p, projectPath, false)),
    readOnlyPaths: readOnlyPaths.map((p) => resolveRulePath(p, projectPath, true)),
  } };
}

function resolveRulePath(rule: string, projectPath: string, bareToo: boolean): string {
  const inside = rule.replace(/[\\/]\*{1,2}$/, ""); // "gen/**" is everything in gen
  if (/^(?:[\\/~$]|[A-Za-z]:)/.test(rule) || (!bareToo && !/[\\/]/.test(inside) && inside === rule)) return rule;
  return join(projectPath, inside);
}

export function safetyExists(projectPath: string): boolean {
  return pathExists(join(projectPath, STORAGE_DIR, SAFETY_DIR, RULES_FILE));
}

// --- Enforcement ---

/** `ask`: not blocked, but the user has to say yes first. */
export type SafetyVerdict = { allowed: true } | { allowed: false; reason: string; ask?: true };

const isBlock = (v: SafetyVerdict): boolean => !v.allowed && !v.ask;

/** Does a word on the command line satisfy the last word of a rule? */
function endsRule(word: string, rule: string): boolean {
  if (word === rule) return true;
  if (rule === ".") return word === "./"; // not .gitignore
  if (rule.endsWith("*")) return word.startsWith(rule.slice(0, -1));
  if (!word.startsWith(rule)) return false;
  // "/" matches "/foo" and "if=" matches "if=/dev/zero", but "main" does not
  // match "main-feature". "deploy-prod" does match "deploy-prod.yml".
  return !/[a-zA-Z0-9_]$/.test(rule) || !/^[a-zA-Z0-9_-]/.test(word.slice(rule.length));
}

const isOption = (w: string) => w.startsWith("-") && w !== "-" && w !== "--";
const isPathWord = (w: string) => /^[~.]?\/|^[~.]$/.test(w);

function nameMatches(word: string, rule: string): boolean {
  const name = commandName(word);
  const wanted = rule.toLowerCase();
  return name === wanted || commandName(rule) === name || (wanted === "mkfs" && name.startsWith("mkfs."));
}

/** The single letters set by options such as -rf, -r -f or --recursive. */
function optionLetters(args: string[]): Set<string> {
  const letters = new Set<string>();
  for (const a of args) {
    if (/^-[A-Za-z]+$/.test(a)) for (const l of a.slice(1)) letters.add(l);
    if (a === "--recursive" || letters.has("R")) letters.add("r"); // rm takes either case
    if (a === "--force") letters.add("f");
  }
  return letters;
}

/**
 * Does a command match a rule such as "git push --force" or "rm -rf /"?
 *
 * The name and the plain words must come first and in the rule's order;
 * options may stand anywhere and be combined or split. A path in a rule may
 * be any later argument, so "rm -rf /" also covers "rm -rf build /".
 */
function matchesRule(words: string[], rule: string[]): boolean {
  if (!nameMatches(words[0], rule[0])) return false;
  const args = words.slice(1);
  const split = args.indexOf("--");
  const options = (split === -1 ? args : args.slice(0, split)).filter(isOption);

  for (const wanted of rule.slice(1).filter(isOption)) {
    const letters = optionLetters(options);
    const present = /^-[A-Za-z]{1,3}$/.test(wanted)
      ? [...wanted.slice(1)].every((l) => letters.has(l))
      : options.some((o) => o === wanted || o.startsWith(`${wanted}=`));
    if (!present) return false;
  }

  const plain = rule.slice(1).filter((w) => !isOption(w) && w !== "--");
  let next = 0;
  let afterOption = false;
  for (let i = 0; i < args.length && next < plain.length; i++) {
    if (args[i] === "--") { afterOption = false; continue; }
    if (isOption(args[i]) && (split === -1 || i < split)) { afterOption = !args[i].includes("="); continue; }
    const isLast = next === plain.length - 1;
    if (isLast ? endsRule(args[i], plain[next]) : args[i] === plain[next]) next++;
    else if (!isPathWord(plain[next]) && !afterOption) return false; // else: maybe the option's value
    afterOption = false;
  }
  return next === plain.length;
}

/** "curl | sh": the named commands, in this order, in one pipeline. */
function matchesPipeRule(pipeline: ShellCommand[], names: string[]): boolean {
  let next = 0;
  for (const c of pipeline) {
    if (next < names.length && (nameMatches(c.words[0], names[next]) || (isShell(names[next]) && isShell(commandName(c.words[0]))))) next++;
  }
  return next === names.length;
}

/** "dd if=": the command by name, its other words anywhere among the arguments. */
function matchesDeniedCommand(words: string[], rule: string[]): boolean {
  return nameMatches(words[0], rule[0]) && rule.slice(1).every((r) => words.slice(1).some((w) => endsRule(w, r)));
}

/**
 * Check a shell command against the deny rules. Rules are matched against the
 * commands the line would run, so text inside a commit message or a word that
 * merely contains "halt" is not a match, and quoting, `sudo` or `bash -c` does
 * not hide one.
 */
export function checkBash(rules: SafetyRules, command: string, cwd?: string): SafetyVerdict {
  const commands = place(parseShell(command), cwd);
  const toWords = (rule: string) => rule.trim().split(/\s+/).filter(Boolean);

  for (const denied of rules.bash.deniedCommands) {
    const rule = toWords(denied);
    if (rule.length > 0 && commands.some((c) => matchesDeniedCommand(c.words, rule))) {
      return { allowed: false, reason: `Denied command: ${denied}` };
    }
  }
  /** A plain rule, without what only shows, lists or tries something. */
  const matches = (c: Placed, rule: string[]): boolean => {
    let { words } = c;
    if (changesNothing(words, gitArgs(words))) return false;
    if (rule[0] === "npm" && rule[1] === "publish") words = asNpm(words);
    if (rule[0] === "rm" && rule[rule.length - 1] === "/") {
      if (removesTooMuch(c, cwd)) return true;
      words = words.filter((w, i) => i === 0 || !isTemporary(w, c.here));
    }
    return matchesRule(words, rule);
  };

  for (const prefix of rules.bash.deniedPrefixes) {
    const rule = toWords(prefix);
    if (rule.length === 0) continue;
    let hit: boolean;
    if (prefix.includes("|")) {
      const names = prefix.split("|").map((part) => toWords(part)[0]).filter(Boolean);
      const pipelines = new Set(commands.map((c) => c.pipeline));
      hit = names.length > 0 && [...pipelines].some((id) => matchesPipeRule(commands.filter((c) => c.pipeline === id), names))
        || (names.length === 2 && isShell(names[1]) && runsDownload(commands, names[0]));
    } else {
      hit = commands.some((c) => matches(c, rule));
    }
    if (hit) return { allowed: false, reason: `Denied prefix: ${prefix}` };
  }

  const secret = checkShellPaths(rules, commands);
  if (secret) return secret;
  const ask = (rules.bash.askedPrefixes ?? []).find((p) => { const rule = toWords(p); return rule.length > 0 && commands.some((c) => matches(c, rule)); });
  return ask ? { allowed: false, ask: true, reason: `Needs the user's OK: ${ask}` } : { allowed: true };
}

/**
 * Denied filesystem paths reach the shell too: `cat ~/.ssh/id_rsa` must be
 * blocked like a Read of that path. This is the only guard for tools that read
 * files through the shell (Codex).
 *
 * Anchored patterns, those starting with "/" or "~", count in any argument.
 * Bare names (".env", "*.pem") count only in commands that read files: as
 * arguments they are named, say in `git rm --cached .env`, far more often than
 * read.
 */
function checkShellPaths(rules: SafetyRules, commands: Placed[]): SafetyVerdict | null {
  const bare = rules.filesystem.deniedPaths.filter((p) => !p.startsWith("/") && !p.startsWith("~"));
  const patterns = rules.filesystem.deniedPaths
    .filter((p) => p.startsWith("/") || p.startsWith("~"))
    .map((p) => ({ original: p, normalized: normalizePathForSafety(expandHome(p)) }));

  for (const c of commands) {
    for (const file of filesRead(c)) {
      const path = pathOf(file, c.here);
      const hit = bare.find((p) => matchesBareName(file, p))
        ?? (path === null ? undefined : patterns.find((p) => matchesPattern(normalizePathForSafety(path), p.normalized))?.original);
      if (hit) return { allowed: false, reason: `Path denied: ${hit}` };
    }
  }
  for (const word of commands.flatMap((c) => [...c.words, ...c.extras])) {
    // The path may be glued to an option or key: --file=/x, if=/x, -f/x, @/x.
    const candidates = [word, word.slice(word.indexOf("=") + 1), word.replace(/^(?:-[A-Za-z]|@)/, "")];
    for (const candidate of candidates) {
      if (!candidate.includes("/") && !candidate.startsWith("~") && !/^[A-Za-z]:[\\/]/.test(candidate)) continue;
      const path = normalizePathForSafety(expandHome(candidate)).replace(/\/(?:\.?\/)+/g, "/");
      const hit = patterns.find((p) => matchesPattern(path, p.normalized));
      if (hit) return { allowed: false, reason: `Path denied: ${hit.original}` };
    }
  }
  return null;
}

/** "~", "$HOME" and paths under them → the user's home; everything else unchanged. */
function expandHome(p: string): string {
  p = p.replace(/^\$(?:HOME\b|\{HOME\})/, "~");
  return p === "~" || p.startsWith("~/") ? homedir() + p.slice(1) : p;
}

/**
 * Parse GATE_MARKER gate metadata from a command string.
 *
 * Format: `git commit -m "msg" GATE_MARKER pr=37 repo=upstream`
 * The `GATE_MARKER` marker is a bash comment (shell ignores it), but the hook
 * sees the full command before execution and parses the metadata.
 *
 * Returns null if no GATE_MARKER marker found.
 *
 * Value capture: `[^\s"'` + "`" + `]+` rather than `\S+`, so a stray
 * closing quote/backtick from a surrounding `-m "..."` string doesn't
 * get glued onto the captured value (B-008). Trailing punctuation
 * (`)`, `,`, `;`, `.`) is stripped defensively for the same reason —
 * common when the marker ends up inside a HEREDOC or after a `$(...)`.
 */
const GATE_VALUE = /[^\s"'`]+/.source;
const PR_RE = new RegExp(`\\bpr=(${GATE_VALUE})`);
const REPO_RE = new RegExp(`\\brepo=(${GATE_VALUE})`);
const TRAILING_PUNCT_RE = /[)\],;.]+$/;

function cleanGateValue(raw: string): string {
  return raw.replace(TRAILING_PUNCT_RE, "");
}

export function parseGateMarker(command: string): { pr: string; repo: string } | null {
  // Use the LAST occurrence of GATE_MARKER (the suffix), not one inside a commit message.
  command = command.replaceAll(OLD_GATE_MARKER, GATE_MARKER);
  const lastIdx = command.lastIndexOf(GATE_MARKER);
  if (lastIdx === -1) return null;
  const suffix = command.slice(lastIdx);
  const match = suffix.match(new RegExp(String.raw`^${GATE_MARKER}\s+(.*)`));
  if (!match) return null;
  const pairs = match[1].trim();
  const prMatch = pairs.match(PR_RE);
  const repoMatch = pairs.match(REPO_RE);
  if (!prMatch || !repoMatch) return null;
  const pr = cleanGateValue(prMatch[1]);
  const repo = cleanGateValue(repoMatch[1]);
  if (!pr || !repo) return null;
  return { pr, repo };
}

const COMMIT_TAG_INSTRUCTION =
  `BLOCKED: git commit/push requires ${GATE_MARKER} safety metadata. ` +
  `Retry with: \`<your command> ${GATE_MARKER} pr=<PR_NUMBER|none> repo=<OWNER/REPO>\` ` +
  '(pr=none if no PR created yet). ' +
  'Place the marker AFTER the closing `"` of any `-m "..."` argument, ' +
  'not inside it — otherwise the closing quote gets parsed as part of the repo name.';

/**
 * Check if a PR is merged via gh CLI. Returns true if merged, false otherwise.
 * Throws on network/CLI errors (caller decides fail-open vs fail-closed).
 */
function isPrMerged(prNumber: string, repo: string): boolean {
  // No shell: both values come from the command line being checked.
  const result = execFileSync("gh", ["pr", "view", prNumber, "--repo", repo, "--json", "state", "--jq", ".state"], {
    encoding: "utf-8", timeout: 10000, stdio: ["pipe", "pipe", "pipe"],
  }).trim();
  return result === "MERGED";
}

/**
 * Verify GATE_MARKER gate on git commit/push commands.
 * - No gate marker -> BLOCK with format instruction
 * - pr=none -> ALLOW (new branch, no PR yet)
 * - pr=<number> -> check if merged, block if so
 * - gh check fails -> BLOCK (fail-closed)
 */
function checkCommitTag(fullCommand: string): SafetyVerdict | null {
  const gate = parseGateMarker(fullCommand);
  if (!gate) {
    return { allowed: false, reason: COMMIT_TAG_INSTRUCTION };
  }
  if (gate.pr === "none") {
    return null; // no PR yet, allowed
  }
  if (!/^\d+$/.test(gate.pr)) {
    return { allowed: false, reason: `Invalid PR number "${gate.pr}". Use pr=<number> or pr=none.` };
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(gate.repo) || gate.repo.startsWith("-")) {
    return { allowed: false, reason: `Invalid repo "${gate.repo}". Use repo=<OWNER/REPO>.` };
  }
  try {
    if (isPrMerged(gate.pr, gate.repo)) {
      return {
        allowed: false,
        reason: `BLOCKED: PR #${gate.pr} in ${gate.repo} is already merged. Create a new branch from main.`,
      };
    }
  } catch {
    // gh failed (network, CLI missing) - fail CLOSED for safety
    return {
      allowed: false,
      reason: `Cannot verify PR #${gate.pr} status (gh CLI error). Check manually: gh pr view ${gate.pr} --repo ${gate.repo} --json state`,
    };
  }
  return null; // PR is open, allowed
}

/** git's own options that take a separate value, before the subcommand. */
const GIT_VALUED = ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"];
const PUSH_VALUED = ["-o", "--push-option", "--repo", "--receive-pack", "--exec"];

/** Subcommand and arguments of a git command, and its `-C` folders; or null for another program. */
function gitArgs(words: string[]): { sub: string; args: string[]; folders: string[] } | null {
  if (commandName(words[0]) !== "git") return null;
  const folders: string[] = [];
  let i = 1;
  while (i < words.length && words[i].startsWith("-")) {
    if (words[i] === "-C" && words[i + 1]) folders.push(words[i + 1]);
    i += GIT_VALUED.includes(words[i]) ? 2 : 1;
  }
  return { sub: words[i] ?? "", args: words.slice(i + 1), folders };
}

function checkPush(rules: SafetyRules, args: string[], dir: string | null, branches: Branches): SafetyVerdict | null {
  const options: string[] = [];
  const operands: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (PUSH_VALUED.includes(args[i])) i++;
    else (isOption(args[i]) ? options : operands).push(args[i]);
  }
  const refspecs = operands.filter((o) => o !== "--").slice(1); // the first operand is the remote

  if (!rules.git.allowForcePush) {
    const forced = options.some((o) => /^-[a-zA-Z]*f[a-zA-Z]*$/.test(o) || /^--force(-with-lease)?(=|$)/.test(o) || o === "--mirror");
    // `git push origin +branch` forces that one branch.
    if (forced || operands.some((o) => o.startsWith("+"))) {
      return { allowed: false, reason: "Force push is not allowed. If the PR is still open — push new commits to the same branch (never amend pushed commits). If the PR is closed or merged — create a new branch and a new PR." };
    }
  }
  if (!rules.git.allowDirectPushToMain) {
    const isProtected = (b: string | null) => b !== null && rules.git.protectedBranches.includes(b);
    const targets = refspecs.map((r) => r.replace(/^\+/, "").replace(/^.*:/, "").replace(/^refs\/heads\//, ""));
    const hit = targets.find(isProtected);
    if (hit) return { allowed: false, reason: `Direct push to ${hit} is not allowed` };

    if (rules.git.protectedBranches.length === 0 || options.some((o) => o === "--dry-run" || /^-[a-zA-Z]*n/.test(o))) return null;
    const every = options.find((o) => o === "--all" || o === "--branches") ?? refspecs.find((r) => /^\+?:$/.test(r) || /^\+?(?:.*:)?(?:refs\/heads\/)?\*$/.test(r));
    if (every) return { allowed: false, reason: `This pushes every branch, also ${rules.git.protectedBranches.join(" and ")} (${every}). Name the branch to push` };

    const plain = refspecs.length === 0 && !options.includes("--tags");
    if (plain || refspecs.some((r) => /^\+?(?:HEAD|@)$/.test(r))) {
      if (dir === null) return { allowed: false, ask: true, reason: "This push names no branch, and the gate can't tell which folder it runs in. It could go to a protected branch" };
      const branch = plain ? branches.pushedTo(dir) : branches.current(dir);
      if (isProtected(branch)) return { allowed: false, reason: `Direct push to ${branch} is not allowed. The command names no branch, and this one is checked out` };
    }
  }
  return null;
}

export interface CommandOptions {
  /** The folder the command starts in. */
  cwd?: string;
  /** The setting `commit_tag`. */
  commitTag?: boolean;
}

/** The answer for a whole command line. A block wins over an ask. */
export function checkCommand(rules: SafetyRules, command: string, options: CommandOptions = {}): SafetyVerdict {
  const bash = checkBash(rules, command, options.cwd);
  if (isBlock(bash)) return bash;
  const git = checkGit(rules, command, options);
  return isBlock(git) || bash.allowed ? git : bash;
}

/** Check every git command in a command line. */
export function checkGit(rules: SafetyRules, command: string, options: CommandOptions = {}): SafetyVerdict {
  let ask: SafetyVerdict | null = null;
  const branches = new Branches();
  for (const { words, here } of place(parseShell(command), options.cwd)) {
    const git = gitArgs(words);
    if (!git || changesNothing(words, git)) continue;
    const dir = git.folders.reduce<string | null>((at, folder) => pathOf(folder, at), here);
    if (dir !== null && /\bpush\b/.test(command)) branches.follow(dir, git.sub, git.args);
    if (git.sub === "push") {
      const verdict = checkPush(rules, git.args, dir, branches);
      if (verdict && !isBlock(verdict)) ask ??= verdict;
      else if (verdict) return verdict;
    }
    // The tag carries PR number and repo, so merge status can be checked
    // without guessing directory, branch or remote.
    if (options.commitTag && (git.sub === "push" || git.sub === "commit")) {
      const verdict = checkCommitTag(command);
      if (verdict) return verdict;
    }
    if (git.sub === "reset" && git.args.includes("--hard")) {
      return { allowed: false, reason: "git reset --hard is not allowed (destroys uncommitted work)" };
    }
    const letters = optionLetters(git.args);
    if (git.sub === "restore") {
      const all = git.args.find((a) => /^(?:\.{1,2}\/*|:\/\*?|\*)$/.test(a));
      const onlyStaged = (letters.has("S") || git.args.includes("--staged")) && !letters.has("W") && !git.args.includes("--worktree");
      if (all && !onlyStaged) return { allowed: false, reason: `git restore ${all} is not allowed (destroys uncommitted work). Name the files, or use --staged to only unstage` };
    }
    if (git.sub === "branch" && (letters.has("D") || ((letters.has("d") || git.args.includes("--delete")) && letters.has("f")))) {
      const hit = rules.git.protectedBranches.find((b) => git.args.includes(b));
      if (hit) return { allowed: false, reason: `Deleting the protected branch ${hit} is not allowed` };
    }
    // Tags trigger publish workflows, so a person decides.
    if (git.sub === "tag") {
      ask ??= { allowed: false, ask: true, reason: "Changing git tags needs the user's OK (they can trigger publish workflows)" };
    }
  }
  return ask ?? { allowed: true };
}

/**
 * Normalize a filesystem path for safety-rule comparison. Folds backslashes
 * to forward slashes (so rules written with `/` match Windows paths with
 * `\\`) and lowercases on Windows (NTFS is case-insensitive by default —
 * a rule "C:\Users\me" should match a write to "c:\users\me\file.txt").
 * Linux / macOS stay case-sensitive.
 */
function normalizePathForSafety(p: string): string {
  const slashed = p.replace(/\\/g, "/");
  return process.platform === "win32" ? slashed.toLowerCase() : slashed;
}

/**
 * Check if a file path is allowed.
 */
export function checkFilePath(rules: SafetyRules, filePath: string, operation: "read" | "write"): SafetyVerdict {
  // Separators and case are made equal first, so rules match Windows paths.
  const normFile = normalizePathForSafety(filePath);
  for (const denied of rules.filesystem.deniedPaths) {
    if (matchesPattern(normFile, normalizePathForSafety(expandHome(denied)))) return { allowed: false, reason: `Path denied: ${denied}` };
  }
  if (operation === "write") {
    for (const readOnly of rules.filesystem.readOnlyPaths) {
      const normRule = normalizePathForSafety(expandHome(readOnly));
      if (normFile === normRule || normFile.startsWith(normRule + "/")) {
        return { allowed: false, reason: `Path is read-only: ${readOnly}` };
      }
    }
  }
  return { allowed: true };
}

function matchesPattern(filePath: string, pattern: string): boolean {
  if (filePath === pattern || filePath.startsWith(pattern)) return true;
  const fileName = basename(filePath);
  // Basename match: ".env" matches "/any/path/.env"
  if (fileName === pattern) return true;
  if (pattern.includes("*")) {
    const starIdx = pattern.indexOf("*");
    const prefix = pattern.slice(0, starIdx);
    const suffix = pattern.slice(starIdx + 1);
    if (prefix === "" && suffix) return filePath.endsWith(suffix) || fileName.endsWith(suffix);
    if (prefix && !suffix) return filePath.startsWith(prefix) || fileName.startsWith(prefix);
    if (prefix && suffix) return (filePath.startsWith(prefix) && filePath.endsWith(suffix)) || (fileName.startsWith(prefix) && fileName.endsWith(suffix));
  }
  return false;
}

// --- Merge ---

function mergeSafetyRules(base: SafetyRules, override: Partial<SafetyRules>): SafetyRules {
  return {
    git: { ...base.git, ...Object.fromEntries(Object.entries(override.git ?? {}).filter(([, v]) => v !== null)) },
    bash: {
      allowedPrefixes: override.bash?.allowedPrefixes ?? base.bash.allowedPrefixes,
      deniedPrefixes: override.bash?.deniedPrefixes ?? base.bash.deniedPrefixes,
      askedPrefixes: override.bash?.askedPrefixes ?? base.bash.askedPrefixes,
      deniedCommands: override.bash?.deniedCommands ?? base.bash.deniedCommands,
    },
    filesystem: {
      readOnlyPaths: override.filesystem?.readOnlyPaths ?? base.filesystem.readOnlyPaths,
      deniedPaths: override.filesystem?.deniedPaths ?? base.filesystem.deniedPaths,
    },
  };
}

/**
 * Union-merge two SafetyRules — the result ALLOWS what either allows and
 * DENIES what either denies. Used by loadMergedSafetyRules to combine
 * workspace-level base rules with repo-level additions.
 *
 * - protectedBranches: union
 * - allowedPrefixes: union (broadens allow list)
 * - askedPrefixes: union (a deny still wins over an ask)
 * - deniedPrefixes / deniedCommands: union (stricter; a deny wins)
 * - deniedPaths / readOnlyPaths: union (stricter)
 * - allowForcePush / allowDirectPushToMain: AND (stricter: both must allow)
 * - requirePrForMain: OR (either requiring is stricter)
 */
function unionMergeSafety(a: SafetyRules, b: SafetyRules): SafetyRules {
  const uniq = (arr: string[]) => Array.from(new Set(arr));
  return {
    git: {
      protectedBranches: uniq([...a.git.protectedBranches, ...b.git.protectedBranches]),
      allowForcePush: a.git.allowForcePush && b.git.allowForcePush,
      allowDirectPushToMain: a.git.allowDirectPushToMain && b.git.allowDirectPushToMain,
      requirePrForMain: a.git.requirePrForMain || b.git.requirePrForMain,
    },
    bash: {
      allowedPrefixes: uniq([...a.bash.allowedPrefixes, ...b.bash.allowedPrefixes]),
      deniedPrefixes: uniq([...a.bash.deniedPrefixes, ...b.bash.deniedPrefixes]),
      askedPrefixes: uniq([...a.bash.askedPrefixes, ...b.bash.askedPrefixes]),
      deniedCommands: uniq([...a.bash.deniedCommands, ...b.bash.deniedCommands]),
    },
    filesystem: {
      readOnlyPaths: uniq([...a.filesystem.readOnlyPaths, ...b.filesystem.readOnlyPaths]),
      deniedPaths: uniq([...a.filesystem.deniedPaths, ...b.filesystem.deniedPaths]),
    },
  };
}

/**
 * Load safety rules merging workspace-level base with the specific repo's
 * override, if any. This is what the PreToolUse hook uses when evaluating
 * a tool call against a file inside a specific repo.
 *
 * If workspacePath is provided AND the file/command belongs to a specific
 * repo, rules from both levels are union-merged (stricter wins on conflicts).
 * Otherwise, just loads rules from projectPath.
 */
export function loadMergedSafetyRules(projectPath: string, workspacePath?: string): SafetyRules {
  const projectRules = resolvePaths(loadSafetyRules(projectPath), projectPath);
  if (!workspacePath || workspacePath === projectPath) return projectRules;
  const workspaceRules = resolvePaths(loadSafetyRules(workspacePath), workspacePath);
  return unionMergeSafety(workspaceRules, projectRules);
}
