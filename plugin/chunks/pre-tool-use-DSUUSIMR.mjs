import {
  codexInputAdapter,
  codexOutputAdapter
} from "./chunk-QEY2OQX2.mjs";
import {
  cursorInputAdapter,
  cursorOutputAdapter
} from "./chunk-2H4KNAHL.mjs";
import {
  claudeCodeInputAdapter,
  claudeCodeOutputAdapter
} from "./chunk-NWDVHT6H.mjs";
import {
  hookInput
} from "./chunk-TCIXXWHL.mjs";
import {
  detectWorkspace
} from "./chunk-CCQ3YCOE.mjs";
import {
  checkCommand,
  checkFilePath,
  commandName,
  defaultRules,
  isShell,
  loadMergedSafetyRules,
  parseShell,
  runsAnother
} from "./chunk-2WHR6MCM.mjs";
import {
  isOn,
  projectAt
} from "./chunk-2WDNZVLR.mjs";
import "./chunk-LEFYAKYC.mjs";
import {
  ensureAppSessionForClaude,
  readClaudeSessionMapping
} from "./chunk-DFOMS6PO.mjs";
import {
  logSafetyBlock
} from "./chunk-7JWD5WFV.mjs";
import {
  readConfig
} from "./chunk-JIV6GFMR.mjs";
import "./chunk-JZ26DZMD.mjs";
import "./chunk-LNTKUHOU.mjs";
import {
  inApp,
  terminalLine
} from "./chunk-QQWBCUXM.mjs";
import {
  isOwnHookCommand
} from "./chunk-GWIXZRR5.mjs";
import "./chunk-LR3JQIFO.mjs";
import {
  hostApp
} from "./chunk-W2VXCJCX.mjs";
import {
  ANY_BIN,
  BIN,
  ENV,
  FILES,
  NAMES,
  PRODUCT,
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/utils/own-command.ts
var PERSON_ONLY = /* @__PURE__ */ new Set(["review", "serve", "setup", "init", "retire", "off", "trust", "audit-kb"]);
var TYPED = new RegExp(String.raw`/${ANY_BIN}:(?:review|start|off|personal|retire|automatic)\b`);
var TERMINALS = /* @__PURE__ */ new Set(["script", "expect", "unbuffer", "tmux", "screen", "osascript"]);
var IN_TEXT = new RegExp(String.raw`\b${ANY_BIN}(?:\.js)?["']?\s+((?:${[...PERSON_ONLY].join("|")}|config\s+(?:--user\s+)?set|personal\s+(?:on|off|review)|automatic\s+(?:on|off))\b[^"';&|]*)`);
function runsOwnCommand(command) {
  for (const { words } of parseShell(command)) {
    const typed = commandName(words[0]) === "claude" && TYPED.exec(command);
    if (typed) return typed[0];
    if (/^(?:node|bun|deno)$/.test(commandName(words[0])) && words.some((w) => commandName(w) === "server.mjs" && (NAMES.some((n) => w.includes(n)) || /(?:^|[\\/])plugin[\\/]server\.mjs$/.test(w)))) return `${BIN} serve`;
    for (let i = 0; i < words.length; i++) {
      if (isApp(words[i], words[i - 1]) && isPersonOnly(words.slice(i + 1))) return [BIN, ...words.slice(i + 1)].join(" ");
    }
    const inText = TERMINALS.has(commandName(words[0])) && IN_TEXT.exec(words.join(" "));
    if (inText) return `${BIN} ${inText[1].trim()}`;
  }
  return null;
}
var isPersonOnly = ([sub, ...rest]) => PERSON_ONLY.has(sub) || sub === "config" && rest.find((w) => !w.startsWith("-")) === "set" || (sub === "personal" || sub === "automatic") && rest.length > 0;
function isApp(word, before = "") {
  const name = commandName(word);
  return NAMES.some((n) => name === n || name === `${n}.js` || name === `${n}.mjs`) || /(?:^|[\\/])src[\\/]cli\.ts$/.test(word) && /^(?:tsx|node|.*\/tsx)$/.test(before) || name === "cli.mjs" && (NAMES.some((n) => word.includes(n)) || /(?:^|[\\/])plugin[\\/]cli\.mjs$/.test(word));
}

// src/utils/self-protection.ts
import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
function protectedPlaces(projects) {
  const user = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  const claude = [...projects.map((p) => join(p, ".claude")), join(homedir(), ".claude"), user];
  const codex = [...[...projects, homedir()].map((p) => join(p, ".codex")), ...process.env.CODEX_HOME ? [process.env.CODEX_HOME] : []];
  return {
    dirs: [...[...projects, homedir()].map((p) => join(p, STORAGE_DIR)), ...claude.map((c) => join(c, "rules", FILES))].map((p) => resolve(p)),
    settings: [
      ...claude.flatMap((c) => [join(c, "settings.json"), join(c, "settings.local.json")]),
      ...codex.flatMap((c) => [join(c, "config.toml"), join(c, "hooks.json")]),
      ...[...projects, homedir()].map((p) => join(p, ".cursor", "hooks.json"))
    ].map((p) => resolve(p))
  };
}
var READ_TOOLS = /* @__PURE__ */ new Set(["Read", "Glob", "Grep", "LS"]);
var FILE_TOOLS = /* @__PURE__ */ new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
var WRITING_NAME = /write|edit|create|delete|remove|move|rename|copy|replace|append|insert|patch/i;
function checkToolWrite(call) {
  const { tool, input, cwd, places } = call;
  if (READ_TOOLS.has(tool)) return { allowed: true };
  if (typeof input.command === "string" && !FILE_TOOLS.has(tool)) {
    const hit = commandTarget(input.command, cwd, places);
    if (hit) return deny(`This command could change ${PRODUCT}'s own files or hooks (${hit}). Only the user can do that. To read them, use cat or the Read tool. If the change is needed, ask the user to run it in their own terminal: ${input.command}`);
  }
  const keys = FILE_TOOLS.has(tool) || WRITING_NAME.test(tool) ? ["file_path", "notebook_path", "path", "source", "destination"] : ["file_path", "notebook_path"];
  const paths = call.filePaths ?? keys.map((k) => input[k]).filter((p) => typeof p === "string" && p !== "");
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
var deny = (reason) => ({ allowed: false, reason });
var norm = (p) => p.replace(/\\/g, "/").replace(/(.)\/+$/, "$1").toLowerCase();
function realPath(p, depth = 0) {
  try {
    return realpathSync.native(p);
  } catch {
  }
  if (depth < 40) {
    try {
      if (lstatSync(p).isSymbolicLink()) return realPath(resolve(dirname(p), readlinkSync(p)), depth + 1);
    } catch {
    }
  }
  const parent = dirname(p);
  return parent === p ? p : join(realPath(parent, depth), basename(p));
}
var forms = (p) => [.../* @__PURE__ */ new Set([norm(p), norm(realPath(p))])];
var inside = (path, dir) => path === dir || path.startsWith(dir.endsWith("/") ? dir : `${dir}/`);
var escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var OWN_DIR = new RegExp(`(?:^|/)(?:${escape(STORAGE_DIR)}|\\.claude/rules/${FILES})(?:/|$)`);
var SETTINGS_FILE = /(?:^|\/)(?:\.claude\/settings(?:\.local)?\.json|\.codex\/(?:config\.toml|hooks\.json)|\.cursor\/hooks\.json)$/;
var MENTION = new RegExp(`(?:^|[^\\w.-])${escape(STORAGE_DIR)}(?![\\w-])|rules[\\\\/]+${FILES}(?![\\w-])|\\.claude[\\\\/]+settings(?:\\.local)?\\.json|\\.codex[\\\\/]+(?:config\\.toml|hooks\\.json)|\\.cursor[\\\\/]+hooks\\.json`, "i");
function protectedAs(path, places) {
  const paths = forms(path);
  if (paths.some((p) => OWN_DIR.test(p) || places.dirs.some((d) => forms(d).some((f) => inside(p, f))))) return "file";
  if (paths.some((p) => SETTINGS_FILE.test(p) || places.settings.some((s) => forms(s).includes(p)))) return "settings";
  return null;
}
var existing = (places) => [...places.dirs.filter((d) => existsSync(d)), ...places.settings.filter((s) => ownSettings(readText(s), s) !== NONE)];
function expandHome(p) {
  if (process.platform === "win32") p = p.replace(/^\/([a-z])(?=\/|$)/i, "$1:");
  return p === "~" || p.startsWith("~/") ? homedir() + p.slice(1) : p;
}
var isMap = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function readText(path) {
  try {
    return readFileSync(path, "utf-8");
  } catch (err) {
    if (err.code === "ENOENT") return "";
    throw err;
  }
}
function ownSettings(text, file) {
  if (/\.toml$/i.test(file)) return ownToml(text);
  let s;
  try {
    s = text.trim() === "" ? {} : JSON.parse(text);
  } catch {
    return null;
  }
  if (!isMap(s)) return null;
  const own = [];
  for (const [event, groups] of Object.entries(isMap(s.hooks) ? s.hooks : {})) {
    for (const g of Array.isArray(groups) ? groups : []) {
      if (isMap(g) && isOwnHookCommand(g.command)) own.push(["hook", event, g]);
      if (!isMap(g) || !Array.isArray(g.hooks)) continue;
      const { hooks, ...group } = g;
      for (const h of hooks) if (isOwnHookCommand(h?.command)) own.push(["hook", event, group, h]);
    }
  }
  for (const event of ["Elicitation", "ElicitationResult"]) {
    const groups = isMap(s.hooks) ? s.hooks[event] : void 0;
    for (const g of Array.isArray(groups) ? groups : []) if (coversOwnForms(isMap(g) ? g.matcher : void 0)) own.push(["form", event, g]);
  }
  if (s.disableAllHooks) own.push(["disableAllHooks", s.disableAllHooks]);
  const prefix = ENV.SKIP_HOOKS.slice(0, ENV.SKIP_HOOKS.indexOf("_") + 1);
  for (const [k, v] of Object.entries(isMap(s.env) ? s.env : {})) if (k.toUpperCase().startsWith(prefix)) own.push(["env", k, v]);
  for (const [k, v] of Object.entries(isMap(s.enabledPlugins) ? s.enabledPlugins : {})) if (NAMES.includes(k.split("@")[0])) own.push(["plugin", k, v]);
  return JSON.stringify(own.map(sorted).map((o) => JSON.stringify(o)).sort());
}
var NONE = "[]";
function ownToml(text) {
  const own = [];
  let table = "";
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
function coversOwnForms(matcher) {
  if (typeof matcher !== "string" || !matcher || matcher === "*") return true;
  try {
    const m = new RegExp(matcher);
    return NAMES.some((n) => m.test(`plugin:${n}:${n}`));
  } catch {
    return true;
  }
}
function sorted(v) {
  if (Array.isArray(v)) return v.map(sorted);
  if (isMap(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])]));
  return v;
}
function keepsOwnSettings(file, tool, input) {
  const before = readText(file);
  const after = resultOf(before, tool, input, file);
  if (after === null) return false;
  const was = ownSettings(before, file);
  return was !== null && was === ownSettings(after, file);
}
function resultOf(before, tool, input, file) {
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
function patched(before, patch, file) {
  const parts = patch.replace(/\r\n/g, "\n").split(/^\*\*\* (?=(?:Add|Update|Delete) File: )/m).filter((p) => norm(p.split("\n", 1)[0]).endsWith(norm(basename(file))));
  if (parts.length !== 1 || !/^(?:Add|Update)/.test(parts[0]) || /^\*\*\* Move to: /m.test(parts[0])) return null;
  const lines = parts[0].split("\n").slice(1).filter((l) => !l.startsWith("***"));
  if (parts[0].startsWith("Add")) return lines.filter((l) => l.startsWith("+")).map((l) => `${l.slice(1)}
`).join("");
  let text = `
${before.replace(/\r\n/g, "\n")}`;
  const hunks = lines.join("\n").split(/^@@.*$/m).map((h) => h.split("\n").filter(Boolean)).filter((h) => h.length);
  for (const hunk of hunks) {
    const side = (drop) => `
${hunk.filter((l) => l[0] !== drop).map((l) => `${l.slice(1)}
`).join("")}`;
    const [was, now] = [side("+"), side("-")];
    if (was === "\n" || text.split(was).length !== 2) return null;
    text = text.replace(was, () => now);
  }
  return text.slice(1);
}
var READERS = new Set("cat bat ls ll tree less more head tail nl tac wc grep egrep fgrep rg ag diff cmp comm stat file du df jq cut tr column fold od xxd hexdump strings uniq rev paste join md5 md5sum shasum sha1sum sha256sum cksum echo printf test [ [[ : true false cd pushd popd pwd basename dirname realpath readlink which type open gh export declare local typeset readonly".split(" "));
var INTERPRETER = /^(?:python[\d.]*|node|deno|bun|tsx|ts-node|perl|ruby|php|osascript|pwsh|powershell|lua)$/;
var DELETES = /* @__PURE__ */ new Set(["rm", "rmdir", "unlink", "shred", "srm", "trash"]);
var COPIES = /* @__PURE__ */ new Set(["cp", "install", "rsync", "ditto"]);
var GIT_WRITES = /* @__PURE__ */ new Set(["checkout", "restore", "rm", "mv", "clean", "stash"]);
var OWN_NAMES = [STORAGE_DIR, FILES, ...NAMES, "settings.json", "settings.local.json", "rules.yaml", "config.yaml", "x.md", "x.json", "x.jsonl"];
function commandTarget(command, cwd, places) {
  const commands = parseShell(command);
  const vars = /* @__PURE__ */ new Map();
  const targets = existing(places);
  let here = cwd;
  let handed = null;
  let lastFind = null;
  const expand = (word) => braces(expandHome(word.replace(/\$(?:\{(\w+)\}|(\w+))/g, (all, a, b) => {
    const name = a ?? b;
    return vars.get(name) ?? (name === "HOME" ? homedir() : name === "PWD" ? here : name === "CLAUDE_PROJECT_DIR" ? cwd : all);
  })));
  const paths = (word) => {
    if (word.includes("\n")) return [];
    const parts = [word, word.slice(word.indexOf("=") + 1), word.replace(/^(?:-[A-Za-z]|@)/, "")];
    return [...new Set(parts)].filter(Boolean).flatMap(expand).flatMap((p) => [.../* @__PURE__ */ new Set([here, cwd])].map((base) => resolve(base, p)));
  };
  const own = (word) => paths(word).find((p) => protectedAs(p, places) || hasPattern(p) && [...places.dirs, ...places.settings].some((t) => covers(p, t, "inside"))) ?? null;
  const holds = (word) => paths(word).flatMap((p) => {
    if (hasPattern(p)) return targets.filter((t) => covers(p, t, "around"));
    return targets.filter((t) => forms(t).some((f) => forms(p).some((x) => inside(f, x))));
  })[0] ?? ownFile(word);
  const lands = (word) => paths(word).find((p) => [...places.dirs, ...places.settings].some((t) => forms(t).some((f) => forms(p).some((x) => inside(x, f))))) ?? paths(word).flatMap((p) => targets.filter((t) => forms(t).some((f) => forms(p).some((x) => inside(f, x)))))[0] ?? null;
  const ownFile = (word) => paths(word).find((p) => protectedAs(p, places) === "file") ?? null;
  const first = (words, check) => {
    for (const w of words) {
      const hit = check(w);
      if (hit) return hit;
    }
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
      const found = args[0]?.startsWith("-exec") ? lastFind : findTarget(args, own, holds);
      lastFind = found;
      if (args.includes("-delete") && found) return found;
      handed = args.some((a) => /^-(?:exec|ok)/.test(a)) ? found : null;
      continue;
    }
    if (name === "xargs") handed = pipedTarget(commands.slice(0, i).filter((p) => p.pipeline === c.pipeline), own, holds);
    if (runsAnother(words)) continue;
    const given = handed;
    handed = null;
    let hit = null;
    if (INTERPRETER.test(name) || isShell(name) || /^[gmn]?awk$/.test(name) && !isReader(name, args)) {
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
      if (to !== void 0) {
        hit ??= own(to) ?? first(from, (f) => /^\.{0,2}$/.test(basename(f)) ? null : lands(join(to, basename(f))));
        if (args.some((a) => a.startsWith("--delete"))) hit ??= holds(to);
      }
    } else {
      hit = first(args, own);
    }
    if (hit ?? given) return hit ?? given;
  }
  return null;
}
function isReader(name, args) {
  const has = (re) => args.some((a) => re.test(a));
  if (READERS.has(name)) return true;
  if (name === "sed") return !has(/^(?:-[a-zA-Z]*i|--in-place)/);
  if (name === "yq") return !has(/^(?:-[a-zA-Z]*i|--inplace)/);
  if (name === "sort") return !has(/^(?:-[a-zA-Z]*o|--output)/);
  if (/^[gmn]?awk$/.test(name)) return !has(/^inplace$|[>|]\s*"/);
  if (name === "tar" || name === "bsdtar") return !(/^-?[a-wyzA-Z]*x/.test(args[0] ?? "") || has(/^(?:-[a-zA-Z]*x|--extract|--get|--remove-files)/));
  return false;
}
function codeTarget(c, all, name, places, here) {
  const before = all.slice(0, all.indexOf(c)).filter((p) => p.pipeline === c.pipeline && /^(?:echo|printf)$/.test(commandName(p.words[0])));
  const text = [...c.words, ...c.extras, ...before.flatMap((p) => p.words), ...isShell(name) ? [] : c.input].join("\n");
  const mention = MENTION.exec(text);
  if (mention) return mention[0].replace(/^[^\w.]/, "");
  return protectedAs(here, places) === "file" && c.words.length > 1 ? here : null;
}
function gitTarget(args, own, holds) {
  let i = 0;
  let base = "";
  while (i < args.length && args[i].startsWith("-")) {
    if (args[i] === "-C") base = join(base, args[i + 1] ?? "");
    i += /^(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--config-env)$/.test(args[i]) ? 2 : 1;
  }
  const sub = args[i];
  const rest = args.slice(i + 1);
  if (!GIT_WRITES.has(sub) || sub === "rm" && rest.includes("--cached")) return null;
  for (const word of rest.filter((a) => !a.startsWith("-"))) {
    const path = base && !/^(?:[/~$]|[A-Za-z]:)/.test(word) ? join(base, word) : word;
    const hit = own(path) ?? (sub === "rm" || sub === "mv" || sub === "clean" ? holds(path) : null);
    if (hit) return hit;
  }
  return null;
}
function findTarget(args, own, holds) {
  const end = args.findIndex((a) => /^[-(!]/.test(a));
  const starts = end === -1 ? args : args.slice(0, end);
  const tests = end === -1 ? [] : args.slice(end);
  const names = tests.flatMap((t, i) => /^-i?name$/.test(t) && !/^(?:-not|!)$/.test(tests[i - 1] ?? "") ? [tests[i + 1] ?? ""] : []);
  const wholes = tests.flatMap((t, i) => /^-i?(?:path|wholename|regex)$/.test(t) && !/^(?:-not|!)$/.test(tests[i - 1] ?? "") ? [tests[i + 1] ?? ""] : []);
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
function pipedTarget(before, own, holds) {
  for (const { words } of before) {
    if (commandName(words[0]) === "find") {
      const hit = findTarget(words.slice(1), own, holds);
      if (hit) return hit;
    } else {
      for (const w of words.slice(1).flatMap((x) => x.split(/\s+/)).filter(Boolean)) {
        const hit = own(w);
        if (hit) return hit;
      }
    }
  }
  return null;
}
var hasPattern = (p) => /[*?[]/.test(p);
function braces(word, depth = 0) {
  const m = depth < 6 ? /^(.*?)(?<!\$)\{([^{}]*,[^{}]*)\}(.*)$/s.exec(word) : null;
  return m ? m[2].split(",").flatMap((part) => braces(m[1] + part + m[3], depth + 1)) : [word];
}
function segment(pattern, dots = false) {
  const body = pattern.replace(/\[!/g, "[^").replace(/\*+|\?|\[[^\]]+\]|[\s\S]/g, (t) => t[0] === "*" ? "[^/]*" : t === "?" ? "[^/]" : t.length > 1 ? t.replace(/\\/g, "\\\\") : escape(t));
  try {
    return new RegExp(`^${!dots && /^[*?]/.test(pattern) ? "(?!\\.)" : ""}${body}$`, "i");
  } catch {
    return /^/;
  }
}
function covers(pattern, target, side) {
  const want = norm(pattern).split("/");
  return forms(target).some((t) => {
    const have = t.split("/");
    if (side === "inside" ? want.length < have.length : want.length > have.length) return false;
    return want.slice(0, have.length).every((w, i) => hasPattern(w) ? segment(w).test(have[i]) : w === have[i]);
  });
}

// src/hooks/pre-tool-use.ts
import { dirname as dirname2, join as join2, resolve as resolve2 } from "node:path";
import { existsSync as existsSync2 } from "node:fs";
import { homedir as homedir2 } from "node:os";
function adaptersFor(ide) {
  if (ide === "cursor") return { input: cursorInputAdapter, output: cursorOutputAdapter };
  if (ide === "codex") return { input: codexInputAdapter, output: codexOutputAdapter };
  return { input: claudeCodeInputAdapter, output: claudeCodeOutputAdapter };
}
function deny2(reason, output) {
  return emit(output.emitDeny(reason, "preToolUse"));
}
function emit(result) {
  process.stdout.write(result.stdout);
  return result.exitCode;
}
function findContainingRepo(filePath, workspaceRoot) {
  let dir = resolve2(filePath);
  try {
    const stat = existsSync2(dir);
    if (!stat) {
      dir = dirname2(dir);
    }
  } catch {
    dir = dirname2(dir);
  }
  const rootResolved = resolve2(workspaceRoot);
  while (dir.startsWith(rootResolved) && dir !== rootResolved) {
    if (existsSync2(join2(dir, ".git"))) return dir;
    const parent = dirname2(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return rootResolved;
}
var READER = "session-reader";
function onlyTheUser(command) {
  if (command.startsWith("/")) return `Only the user can run this, by typing ${command} in Claude Code.`;
  const args = command.slice(BIN.length + 1);
  if (args === "serve") return "Only the user can run this. Claude Code starts the server itself.";
  const typed = inApp(args.split(" ").slice(0, /^(?:personal|retire|automatic) /.test(args) ? 2 : 1).join(" "));
  return typed ? `Only the user can run this. Ask them to type ${typed.how} ${typed.app}.` : `Only the user can run this. Ask them to run it in their own terminal: ${terminalLine(args)}`;
}
function decide(sessionOrigin, event) {
  const tool_name = event.toolName ?? "";
  const tool_input = event.toolInput ?? {};
  const workspaceInfo = detectWorkspace(sessionOrigin);
  const isWorkspace = workspaceInfo.type !== "single";
  const workspaceRoot = isWorkspace ? sessionOrigin : void 0;
  const on = isOn(sessionOrigin);
  function loadRulesForFile(filePath) {
    if (!on) return defaultRules();
    if (!isWorkspace) return loadMergedSafetyRules(sessionOrigin);
    const repo = findContainingRepo(filePath, workspaceRoot);
    return loadMergedSafetyRules(isOn(repo) ? repo : sessionOrigin, workspaceRoot);
  }
  function loadRulesForBash() {
    return on ? loadMergedSafetyRules(sessionOrigin, workspaceRoot) : defaultRules();
  }
  const projects = [sessionOrigin, ...isWorkspace ? workspaceInfo.projects.map((p) => resolve2(sessionOrigin, p.path)) : []];
  const cwd = typeof event.raw.cwd === "string" && event.raw.cwd ? event.raw.cwd : sessionOrigin;
  const ownCommand = typeof tool_input.command === "string" && !event.filePaths ? runsOwnCommand(tool_input.command) : null;
  const own = ownCommand ? { allowed: false, reason: onlyTheUser(ownCommand) } : checkToolWrite({ tool: tool_name, input: tool_input, cwd, places: protectedPlaces(projects), filePaths: event.filePaths });
  if (!own.allowed) return own;
  const ownTool = NAMES.some((n) => tool_name.includes(n));
  const starts = (tool_name === "Agent" || tool_name === "Task") && new RegExp(`(?:^|:)${READER}$`).test(String(tool_input.subagent_type ?? ""));
  const reads = /^mcp__.*__(?:read_session|submit_proposals)$/.test(tool_name) && ownTool && !NAMES.some((n) => event.raw.agent_type === `${n}:${READER}`);
  if (/^mcp__.*__user_form$/.test(tool_name) && ownTool && event.ide !== "codex") return { allowed: false, reason: hostApp() !== "claude-code" ? `Only the user can open this form, and only in Claude Code. Here, ask them to run this in their own terminal: ${terminalLine("review")}` : `Only the user can open this form, by typing /${BIN}:review, /${BIN}:start, /${BIN}:off, /${BIN}:personal, /${BIN}:automatic or /${BIN}:retire.` };
  if (starts || reads) return { allowed: false, reason: `Only the user can start reading finished sessions, by typing /${BIN}:dream in Claude Code.` };
  switch (tool_name) {
    case "Bash": {
      const command = tool_input.command ?? "";
      const rules = loadRulesForBash();
      return checkCommand(rules, command, { cwd, commitTag: readConfig(on ? sessionOrigin : homedir2()).commitTag });
    }
    case "Read":
    case "Glob":
    case "Grep": {
      const filePath = tool_input.file_path || tool_input.path;
      if (filePath) {
        const rules = loadRulesForFile(filePath);
        return checkFilePath(rules, filePath, "read");
      }
      break;
    }
    case "Edit":
    case "Write":
    case "NotebookEdit": {
      const single = tool_input.file_path || tool_input.notebook_path || tool_input.path;
      const paths = event.filePaths ?? (single ? [single] : []);
      for (const filePath of paths) {
        const rules = loadRulesForFile(filePath);
        const verdict = checkFilePath(rules, filePath, "write");
        if (!verdict.allowed) return verdict;
      }
      break;
    }
  }
  return { allowed: true };
}
function handlePreToolUse(sessionOrigin, event, output) {
  const tool_name = event.toolName ?? "";
  const tool_input = event.toolInput ?? {};
  if (!isOn(sessionOrigin)) return 0;
  if (event.sessionId && event.transcriptPath) {
    try {
      ensureAppSessionForClaude(sessionOrigin, event.sessionId, event.transcriptPath, tool_name, event.ide);
    } catch (err) {
      process.stderr.write(`${PRODUCT}: could not record the session: ${err.message}
`);
    }
  }
  const verdict = decide(sessionOrigin, event);
  if (!verdict.allowed) {
    try {
      const mapping = event.sessionId ? readClaudeSessionMapping(sessionOrigin, event.sessionId) : null;
      const appSessionId = mapping ?? "unknown";
      const target = tool_name === "Bash" ? (tool_input.command ?? "").slice(0, 120) : (tool_input.file_path || tool_input.path) ?? (event.filePaths ?? []).join(",");
      logSafetyBlock(sessionOrigin, appSessionId, tool_name, target, verdict.ask ? "ask" : "safety_rule", verdict.reason);
    } catch {
    }
    return verdict.ask ? emit(output.emitAsk(verdict.reason, "preToolUse")) : deny2(verdict.reason, output);
  }
  return 0;
}
async function runPreToolUseHook(workspacePath, ide = "claude-code") {
  if (process.env[ENV.SKIP_HOOKS] === "1") return;
  const { input, output } = adaptersFor(ide);
  try {
    const raw = JSON.parse(await hookInput());
    if (!workspacePath) {
      const roots = raw?.workspace_roots;
      workspacePath = Array.isArray(roots) && typeof roots[0] === "string" ? roots[0] : process.cwd();
    }
    process.exitCode = handlePreToolUse(workspacePath, input.parse(raw, "preToolUse"), output);
  } catch (err) {
    process.exitCode = deny2(gateFailure(err), output);
  }
}
function explainCommand(command, cwd) {
  const project = projectAt(cwd);
  let verdict;
  try {
    verdict = decide(project ?? cwd, { kind: "preToolUse", ide: "claude-code", toolName: "Bash", toolInput: { command }, raw: { cwd } });
  } catch (err) {
    verdict = { allowed: false, reason: gateFailure(err) };
  }
  const answer = verdict.allowed ? "allow: no rule matches." : `${verdict.ask ? "ask" : "block"}: ${verdict.reason}`;
  return project ? answer : `${answer}
This is with the standard rules. The gate is not turned on in ${cwd}, so nothing is checked there.`;
}
function gateFailure(err) {
  return `The safety check failed, so this was not run. ${err?.message ?? err}
Do not look for a way around it. Ask the user to fix the cause, or to remove the ${PRODUCT} PreToolUse hook from the project's hook settings.`;
}
export {
  decide,
  explainCommand,
  gateFailure,
  runPreToolUseHook
};
