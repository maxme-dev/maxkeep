import {
  yaml
} from "./chunk-LNTKUHOU.mjs";
import {
  atomicWrite,
  ensureDir,
  pathExists
} from "./chunk-LR3JQIFO.mjs";
import {
  GATE_MARKER,
  OLD_GATE_MARKER,
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/storage/safety.ts
import { readFileSync } from "node:fs";
import { join, basename } from "node:path";
import { execFileSync as execFileSync2 } from "node:child_process";
import { homedir as homedir2 } from "node:os";

// src/utils/shell-parse.ts
var MAX_DEPTH = 12;
var RESERVED = /* @__PURE__ */ new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "{", "}", "!"]);
var ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/;
var SHELLS = /* @__PURE__ */ new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);
var isShell = (name) => SHELLS.has(name);
function commandName(word) {
  return word.slice(Math.max(word.lastIndexOf("/"), word.lastIndexOf("\\")) + 1).replace(/\.exe$/i, "").toLowerCase();
}
function parseShell(source) {
  const state = { out: [], nextPipeline: 0 };
  new Parser(source, state, 0).list(null);
  return state.out;
}
var Parser = class _Parser {
  constructor(src, state, depth) {
    this.src = src;
    this.state = state;
    this.depth = depth;
    if (depth > MAX_DEPTH) throw new Error("command is nested too deeply to check");
    this.pipeline = state.nextPipeline++;
  }
  i = 0;
  words = [];
  extras = [];
  writes = [];
  assigns = [];
  subs = [];
  redirectWrites = false;
  word = null;
  wordQuoted = false;
  /** What the word being read is for. */
  role = "argument";
  hereDocs = [];
  pipeline;
  startNewPipeline = false;
  /** Read commands up to `close` (")" of a subshell) or the end. */
  list(close) {
    const { src } = this;
    while (this.i < src.length) {
      const c = src[this.i];
      const two = src.slice(this.i, this.i + 2);
      if (c === "\\") {
        if (src[this.i + 1] === "\n") {
          this.i += 2;
          continue;
        }
        this.add(src[this.i + 1] ?? "", true);
        this.i += 2;
      } else if (c === "'") {
        const end = this.find("'", this.i + 1);
        this.add(src.slice(this.i + 1, end), true);
        this.i = end + 1;
      } else if (two === "$'") {
        this.ansiQuote();
      } else if (c === '"' || two === '$"') {
        this.i += c === '"' ? 1 : 2;
        this.doubleQuote();
      } else if (this.expansion()) {
      } else if (c === "#" && this.word === null) {
        while (this.i < src.length && src[this.i] !== "\n") this.i++;
      } else if (c === "\n") {
        this.endCommand();
        this.i++;
        this.readHereDocs();
        this.startNewPipeline = true;
      } else if (/\s/.test(c)) {
        this.endWord();
        this.i++;
      } else if (two === "&>" || c === ">" || c === "<") {
        this.redirect();
      } else if (two === "((" && this.word === null && this.words.length === 0) {
        this.i = this.find("))", this.i + 2) + 2;
      } else if (two === "||" || two === "&&") {
        this.endCommand();
        this.i += 2;
        this.startNewPipeline = true;
      } else if (c === "|") {
        this.endCommand();
        this.i += two === "|&" ? 2 : 1;
        this.startNewPipeline = false;
      } else if (c === ";" || c === "&") {
        this.endCommand();
        this.i++;
        this.startNewPipeline = true;
      } else if (c === "(") {
        this.endCommand();
        this.i++;
      } else if (c === ")") {
        this.endCommand();
        this.i++;
        if (close === ")") return;
      } else {
        this.add(c, false);
        this.i++;
      }
    }
    this.endCommand();
    this.readHereDocs();
  }
  add(text, quoted) {
    this.word = (this.word ?? "") + text;
    if (quoted) this.wordQuoted = true;
  }
  find(needle, from) {
    const at = this.src.indexOf(needle, from);
    return at === -1 ? this.src.length : at;
  }
  endWord() {
    if (this.word === null) return;
    const { word, wordQuoted, role } = this;
    this.word = null;
    this.wordQuoted = false;
    this.role = "argument";
    if (role === "redirect") {
      this.extras.push(word);
      if (this.redirectWrites) this.writes.push(word);
    } else if (role !== "argument") {
      this.hereDocs.push({ delimiter: word, stripTabs: role === "heredoc-tabs", literal: wordQuoted, pipeline: this.pipeline });
    } else if (this.words.length === 0 && !wordQuoted && RESERVED.has(word)) {
    } else if (this.words.length === 0 && ASSIGNMENT.test(word)) {
      const at = word.indexOf("=");
      this.extras.push(word.slice(at + 1));
      this.assigns.push([word.slice(0, at).replace(/\+$/, ""), word.slice(at + 1)]);
    } else {
      if (this.words.length === 0 && this.startNewPipeline) {
        this.pipeline = this.state.nextPipeline++;
        this.startNewPipeline = false;
      }
      this.words.push(word);
    }
  }
  endCommand() {
    this.endWord();
    const { words, extras, writes, assigns, subs } = this;
    this.words = [];
    this.extras = [];
    this.writes = [];
    this.assigns = [];
    this.subs = [];
    if (words.length === 0 && extras.length === 0) return;
    this.emit(words.length > 0 ? words : [":"], { extras, writes, assigns, subs });
  }
  /** Record a command, then whatever command it would run in turn. */
  emit(words, rest, depth = this.depth) {
    if (depth > MAX_DEPTH) throw new Error("command is nested too deeply to check");
    this.state.out.push({ words, ...rest, input: [], pipeline: this.pipeline });
    const inner = innerCommand(words);
    if (inner?.words?.length) this.emit(inner.words, { extras: rest.extras.filter((e) => e === "$()"), writes: [], assigns: [], subs: rest.subs }, depth + 1);
    if (inner?.script !== void 0) this.nested(inner.script, depth);
  }
  nested(source, depth = this.depth) {
    new _Parser(source, this.state, depth + 1).list(null);
  }
  doubleQuote() {
    const { src } = this;
    this.add("", true);
    while (this.i < src.length && src[this.i] !== '"') {
      if (src[this.i] === "\\") {
        const next = src[this.i + 1] ?? "";
        if (next !== "\n") this.add('"\\$`'.includes(next) ? next : `\\${next}`, true);
        this.i += 2;
      } else if (!this.expansion()) {
        this.add(src[this.i++], true);
      }
    }
    this.i++;
  }
  /** $'...' with C-style escapes. */
  ansiQuote() {
    const { src } = this;
    this.add("", true);
    this.i += 2;
    while (this.i < src.length && src[this.i] !== "'") {
      const m = /^\\(?:x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{1,4})|([0-7]{1,3})|([\s\S]))/.exec(src.slice(this.i, this.i + 8));
      if (!m) {
        this.add(src[this.i++], true);
        continue;
      }
      const code = m[1] ?? m[2];
      if (code) this.add(String.fromCharCode(parseInt(code, 16)), true);
      else if (m[3]) this.add(String.fromCharCode(parseInt(m[3], 8)), true);
      else this.add({ n: "\n", t: "	", r: "\r" }[m[4]] ?? m[4], true);
      this.i += m[0].length;
    }
    this.i++;
  }
  /** Handles $(...), `...`, $((...)) and ${...} at the cursor. */
  expansion() {
    const { src } = this;
    if (src.startsWith("$((", this.i)) {
      const end = this.find("))", this.i + 3);
      this.scanForSubstitutions(src.slice(this.i + 3, end));
      this.add("$(())", false);
      this.i = end + 2;
      return true;
    }
    if (src.startsWith("$(", this.i)) {
      this.substitution(this.i + 2);
      return true;
    }
    if (src.startsWith("${", this.i)) {
      let level = 0;
      let end = this.i + 1;
      for (; end < src.length; end++) {
        if (src[end] === "\\") end++;
        else if (src[end] === "{") level++;
        else if (src[end] === "}" && --level === 0) break;
      }
      const text = src.slice(this.i, end + 1);
      this.scanForSubstitutions(text.slice(2));
      this.add(text, false);
      this.i = end + 1;
      return true;
    }
    if (src[this.i] === "`") {
      let end = this.i + 1;
      while (end < src.length && src[end] !== "`") end += src[end] === "\\" ? 2 : 1;
      const from = this.state.out.length;
      this.nested(src.slice(this.i + 1, end).replace(/\\([\\`$])/g, "$1"));
      this.subs.push(...this.state.out.slice(from));
      this.add("$()", false);
      this.i = end + 1;
      return true;
    }
    return false;
  }
  /** Read a nested command list starting at `from`, up to its ")". */
  substitution(from) {
    const inner = new _Parser(this.src, this.state, this.depth + 1);
    inner.i = from;
    const first = this.state.out.length;
    inner.list(")");
    this.subs.push(...this.state.out.slice(first));
    this.add("$()", false);
    this.i = inner.i;
  }
  /** Text that is data, but in which the shell still runs $(...) and `...`. */
  scanForSubstitutions(text) {
    if (!/\$\(|`/.test(text)) return;
    const p = new _Parser(text, this.state, this.depth + 1);
    while (p.i < text.length) {
      if (text[p.i] === "\\") p.i += 2;
      else if (!p.expansion()) p.i++;
    }
  }
  redirect() {
    const { src } = this;
    if (this.word !== null && !this.wordQuoted && /^\d+$/.test(this.word)) this.word = null;
    else this.endWord();
    const op = /^(?:&>>?|<<<|<<-?|<>|<&|>>|>&|>\||[<>])/.exec(src.slice(this.i, this.i + 3))[0];
    this.i += op.length;
    if ((op === "<" || op === ">") && src[this.i] === "(") {
      this.substitution(this.i + 1);
      return;
    }
    while (src[this.i] === " " || src[this.i] === "	") this.i++;
    this.redirectWrites = op.includes(">");
    this.role = op === "<<" ? "heredoc" : op === "<<-" ? "heredoc-tabs" : "redirect";
  }
  readHereDocs() {
    const docs = this.hereDocs;
    this.hereDocs = [];
    for (const { delimiter, stripTabs, literal, pipeline } of docs) {
      const body = [];
      while (this.i < this.src.length) {
        const end = this.find("\n", this.i);
        const line = this.src.slice(this.i, end);
        this.i = end + 1;
        if ((stripTabs ? line.replace(/^\t+/, "") : line) === delimiter) break;
        body.push(line);
      }
      const text = body.join("\n");
      const readers = this.state.out.filter((c) => c.pipeline === pipeline);
      for (const c of readers) c.input.push(text);
      const fedToShell = readers.some((c) => isShell(commandName(c.words[0])));
      if (fedToShell) this.nested(text);
      else if (!literal) this.scanForSubstitutions(text);
    }
  }
};
var WRAPPERS = {
  sudo: { valued: ["-u", "-g", "-h", "-p", "-C", "-T", "-U", "-r", "-t", "-D", "-R", "--user", "--group"] },
  doas: { valued: ["-u", "-C"] },
  env: { valued: ["-u", "-C", "--unset", "--chdir"] },
  command: { valued: [] },
  builtin: { valued: [] },
  exec: { valued: ["-a"] },
  nohup: { valued: [] },
  setsid: { valued: [] },
  noglob: { valued: [] },
  busybox: { valued: [] },
  nice: { valued: ["-n", "--adjustment"] },
  ionice: { valued: ["-c", "-n"] },
  stdbuf: { valued: ["-i", "-o", "-e"] },
  time: { valued: ["-f", "-o"] },
  timeout: { valued: ["-s", "-k", "--signal", "--kill-after"], skip: 1 },
  caffeinate: { valued: ["-t", "-w"] },
  watch: { valued: ["-n", "--interval"] },
  xargs: { valued: ["-I", "-n", "-P", "-L", "-d", "-a", "-E", "-s", "-J", "-R"] },
  systemctl: { valued: [] }
};
var SSH_VALUED = ["-B", "-b", "-c", "-D", "-E", "-e", "-F", "-I", "-i", "-J", "-L", "-l", "-m", "-O", "-o", "-p", "-Q", "-R", "-S", "-W", "-w"];
function firstOperand(words, from, valued) {
  let i = from;
  while (i < words.length && words[i].startsWith("-") && words[i] !== "-") {
    if (words[i] === "--") return i + 1;
    i += valued.includes(words[i]) ? 2 : 1;
  }
  return i;
}
var runsAnother = (words) => innerCommand(words) !== null;
function innerCommand(words) {
  const name = commandName(words[0]);
  if (isShell(name) || name === "su") {
    for (let i2 = 1; i2 < words.length; i2++) {
      if (/^-[a-zA-Z]*c$/.test(words[i2]) || words[i2] === "--command") return { script: words[i2 + 1] ?? "" };
      if (!/^[-+]/.test(words[i2]) && name !== "su") return null;
    }
    return null;
  }
  if (name === "eval") return { script: words.slice(1).join(" ") };
  if (name === "ssh") {
    const host = firstOperand(words, 1, SSH_VALUED);
    const command = words.slice(firstOperand(words, host + 1, SSH_VALUED));
    return command.length > 0 ? { script: command.join(" ") } : null;
  }
  if (name === "find") {
    const at = words.findIndex((w) => /^-(exec|execdir|ok|okdir)$/.test(w));
    if (at === -1) return null;
    const rest = words.slice(at + 1);
    const end = rest.findIndex((w) => w === ";" || w === "+");
    return { words: end === -1 ? rest : rest.slice(0, end), script: end === -1 ? void 0 : findRest(rest.slice(end + 1)) };
  }
  const runner = packageRunner(name, words);
  if (runner) return runner;
  const wrapper = Object.hasOwn(WRAPPERS, name) ? WRAPPERS[name] : void 0;
  if (!wrapper) return null;
  if (name === "command" && /^-[pvV]*[vV]/.test(words[1] ?? "")) return null;
  if (name === "env") {
    const split = words.findIndex((w) => w === "-S" || w === "--split-string");
    if (split !== -1) return { script: words.slice(split + 1).join(" ") };
  }
  let i = firstOperand(words, 1, wrapper.valued) + (wrapper.skip ?? 0);
  while (i < words.length && ASSIGNMENT.test(words[i])) i++;
  return { words: words.slice(i) };
}
function packageRunner(name, words) {
  const RUNS = { npm: ["exec", "x"], pnpm: ["exec", "dlx", "x"], yarn: ["exec", "dlx"], bun: ["x"] };
  const from = /^(?:npx|pnpx|bunx)$/.test(name) ? 1 : Object.hasOwn(RUNS, name) && RUNS[name].includes(words[1]) ? 2 : 0;
  if (from === 0) return null;
  const at = firstOperand(words, from, ["-p", "--package", "-w", "--workspace"]);
  const call = words.findIndex((w, i) => i < at && (w === "-c" || w === "--call"));
  if (call !== -1) return { script: words[call + 1] ?? "" };
  const [command, ...args] = words.slice(at);
  return command === void 0 ? { words: [] } : { words: [command.replace(/(.)@[^@/]*$/, "$1"), ...args] };
}
function findRest(words) {
  if (!words.some((w) => /^-(exec|execdir|ok|okdir)$/.test(w))) return void 0;
  return ["find", ...words].map((w) => `'${w.replace(/'/g, "'\\''")}'`).join(" ");
}

// src/storage/command-checks.ts
import { homedir, tmpdir } from "node:os";
import { isAbsolute, posix, resolve } from "node:path";
var slash = (p) => p.replace(/\\/g, "/");
var fold = (p) => process.platform === "win32" ? slash(p).toLowerCase() : p;
var isOption = (w) => w.startsWith("-") && w !== "-" && w !== "--";
var operandsOf = (words) => words.slice(1).filter((w) => !isOption(w) && w !== "--");
function expand(word, here) {
  const w = word.replace(/^\$(?:\{(HOME|TMPDIR|PWD)\}|(HOME|TMPDIR|PWD)\b)/, (all, a, b) => {
    const name = a ?? b;
    return name === "HOME" ? homedir() : name === "TMPDIR" ? tmpdir() : here ?? all;
  });
  return w === "~" || w.startsWith("~/") ? homedir() + w.slice(1) : w;
}
function pathOf(word, here) {
  const w = expand(word, here);
  if (w === "" || w.startsWith("$")) return null;
  return isAbsolute(w) ? resolve(w) : here === null ? null : resolve(here, w);
}
function place(commands, cwd) {
  let here = cwd ?? null;
  return commands.map((c) => {
    const placed = { ...c, here };
    if (/^(?:cd|pushd)$/.test(commandName(c.words[0]))) here = pathOf(operandsOf(c.words)[0] ?? "~", here);
    return placed;
  });
}
var TEMP = ["/tmp", "/private/tmp", "/var/tmp", "/private/var/tmp", slash(tmpdir()), `/private${slash(tmpdir())}`].map((d) => `${d.replace(/\/+$/, "")}/`);
function isTemporary(word, here) {
  const path = posix.normalize(slash(expand(word, here)));
  return TEMP.some((t) => path.startsWith(t) && /^[^/]*[\w]/.test(path.slice(t.length)));
}
function removesTooMuch(c, cwd) {
  if (commandName(c.words[0]) !== "rm") return null;
  if (!c.words.some((w) => w === "--recursive" || /^-[A-Za-z]*[rR]/.test(w))) return null;
  for (const word of operandsOf(c.words)) {
    if (/^(?:\.{1,2}\/*)+$/.test(word)) return word;
    const path = pathOf(word.replace(/\/\*$/, ""), c.here);
    if (path === null) continue;
    const around = (dir) => fold(dir) === fold(path) || fold(dir).startsWith(fold(path).replace(/[\\/]*$/, "/"));
    if (word.endsWith("/*") ? fold(path) === fold(homedir()) : around(homedir()) || cwd !== void 0 && around(cwd)) return word;
  }
  return null;
}
var READERS = new Set("cat head tail less more bat nl tac base64 xxd od hexdump strings sort cut diff source .".split(" "));
var PATTERN_FIRST = /^(?:[ef]?grep|rg|sed|[gmn]?awk)$/;
function filesRead(c) {
  const name = commandName(c.words[0]);
  const values = new Set(c.assigns.map(([, v]) => v));
  const files = c.extras.filter((e) => !c.writes.includes(e) && !values.has(e));
  if (READERS.has(name)) files.push(...operandsOf(c.words));
  if (name === "cp") {
    const all = operandsOf(c.words);
    files.push(...c.words.some((w) => w === "-t" || w.startsWith("--target-directory")) ? all : all.slice(0, -1));
  }
  if (PATTERN_FIRST.test(name)) {
    const given = c.words.some((w) => /^(?:-e|-f|--regexp|--expression|--file)(?:=|$)/.test(w));
    const rest = c.words.filter((_, i) => !/^(?:-e|--regexp|--expression)$/.test(c.words[i - 1] ?? ""));
    files.push(...operandsOf(rest).slice(given ? 0 : 1));
  }
  return files;
}
var glob = (pattern) => new RegExp(`^${/^[*?]/.test(pattern) ? "(?!\\.)" : ""}${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, process.platform === "win32" ? "i" : "");
function matchesBareName(word, rule) {
  const path = slash(word).replace(/\/+$/, "");
  const name = rule.includes("/") ? path : path.slice(path.lastIndexOf("/") + 1);
  if (rule.includes("/")) return path === rule || path.endsWith(`/${rule}`);
  return glob(rule).test(name) || /[*?]/.test(name) && !/[*?]/.test(rule) && glob(name).test(rule);
}
function scriptOf(words) {
  if (!isShell(commandName(words[0]))) return words[1];
  for (let i = 1; i < words.length; i++) {
    if (/^-[a-zA-Z]*c$/.test(words[i])) return words[i + 1];
    if (/^[-+]o$/.test(words[i])) i++;
    else if (!/^[-+]/.test(words[i])) return words[i];
  }
  return void 0;
}
var runsScript = (words) => isShell(commandName(words[0])) || /^(?:source|\.|eval)$/.test(words[0]);
function savedTo({ words, writes }) {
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
function runsDownload(commands, downloader) {
  const saved = /* @__PURE__ */ new Set();
  const key = (word, here) => pathOf(word, here) ?? posix.normalize(word);
  for (const c of commands) {
    if (runsScript(c.words)) {
      const script = scriptOf(c.words);
      const generated = script === void 0 ? c.extras.includes("$()") : script.startsWith("$()");
      if (generated && c.subs.some((s) => commandName(s.words[0]) === downloader)) return true;
      if (script !== void 0 && saved.has(key(script, c.here))) return true;
    } else if (c.words[0].includes("/") && saved.has(key(c.words[0], c.here))) {
      return true;
    }
    if (commandName(c.words[0]) === downloader) for (const f of savedTo(c)) saved.add(key(f, c.here));
  }
  return false;
}
function asNpm(words) {
  const name = commandName(words[0]);
  let rest = words.slice(1);
  if (name === "pnpm" || name === "bun") return ["npm", ...rest];
  if (name !== "yarn") return words;
  if (rest[0] === "workspace") rest = rest.slice(2);
  if (rest[0] === "workspaces") rest = rest.slice(Math.max(rest.indexOf("npm"), 0));
  return ["npm", ...rest[0] === "npm" ? rest.slice(1) : rest];
}
var HAS_HELP = new Set("npm pnpm yarn bun docker podman gh git twine mvn dotnet cargo terraform tofu kubectl helm aws gcloud pip poetry uv".split(" "));
var NPM_FLAGS = /* @__PURE__ */ new Set(["--provenance", "--json", "--silent", "--no-git-checks", "-r", "--recursive", "--workspaces", "-ws", "--verbose"]);
function changesNothing(words, git2) {
  const name = commandName(words[0]);
  const end = words.indexOf("--");
  const before = end === -1 ? words : words.slice(0, end);
  const help = before.indexOf("--help");
  if (help > 1 && HAS_HELP.has(name) && !isOption(before[help - 1])) return true;
  if (git2?.sub === "tag") return listsTags(git2.args);
  if (git2?.sub === "clean") {
    return git2.args.some((a, i) => (a === "--dry-run" || /^-[a-df-zA-Z]*n/.test(a)) && !/^(?:-[a-zA-Z]*e|--exclude)$/.test(git2.args[i - 1] ?? ""));
  }
  if ((name === "npm" || name === "pnpm" || name === "bun") && before.includes("publish")) {
    const trial = before.flatMap((w, i2) => /^--(?:no-)?dry-run(?:=|$)/.test(w) ? [i2] : []);
    if (trial.length !== 1) return false;
    const [i] = trial;
    return /^--dry-run(?:=true)?$/.test(before[i]) && before[i + 1] !== "false" && (!isOption(before[i - 1]) || NPM_FLAGS.has(before[i - 1]));
  }
  return false;
}
function listsTags(args) {
  if (args.some((a) => /^-[asufdmFe]|^--(?:annotate|sign|local-user|force|delete|message|file|edit|cleanup|create-reflog|trailer)/.test(a))) return false;
  return args.every(isOption) || args.some((a) => /^(?:-l|-v|-n\d*|--(?:list|verify|contains|no-contains|merged|no-merged|points-at)(?:=.*)?)$/.test(a));
}

// src/storage/push-target.ts
import { execFileSync } from "node:child_process";
function git(dir, args) {
  try {
    return execFileSync("git", ["-C", dir, ...args], { encoding: "utf-8", timeout: 3e3, stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch (err) {
    if (typeof err.status === "number") return null;
    throw new Error("git didn't say which branch is the current one, so this push can't be checked");
  }
}
var Branches = class {
  switched = /* @__PURE__ */ new Map();
  /** Call this for every git command, in order. */
  follow(dir, sub, args) {
    if (sub !== "checkout" && sub !== "switch") return;
    const made = args.findIndex((a) => /^-[bBcC]$|^--(?:create|force-create|orphan)$/.test(a));
    const inOne = args.map((a) => /^--(?:create|force-create|orphan)=(.+)$/.exec(a)?.[1]).find(Boolean);
    if (made >= 0 || inOne) {
      this.switched.set(dir, inOne ?? args[made + 1] ?? null);
      return;
    }
    if (args.includes("--")) return;
    const names = args.filter((a) => a === "-" || !a.startsWith("-"));
    if (names.length !== 1) return;
    const name = names[0] === "-" ? git(dir, ["rev-parse", "--abbrev-ref", "@{-1}"]) : names[0];
    if (args.includes("--detach") || args.includes("-d")) this.switched.set(dir, null);
    else if (name && (sub === "switch" || git(dir, ["for-each-ref", "--format=%(refname)", `refs/heads/${name}`, `refs/remotes/*/${name}`]))) this.switched.set(dir, name);
  }
  /** The branch that is checked out, or null for none. */
  current(dir) {
    return this.switched.has(dir) ? this.switched.get(dir) : git(dir, ["symbolic-ref", "--short", "-q", "HEAD"]);
  }
  /** Where a push without a branch name goes: git's settings can send it to one with another name. */
  pushedTo(dir) {
    const branch = this.current(dir);
    if (!branch) return null;
    const ref = git(dir, ["rev-parse", "--symbolic-full-name", `${branch}@{push}`]);
    return /^refs\/remotes\/[^/]+\/(.+)$/.exec(ref ?? "")?.[1] ?? branch;
  }
};

// src/storage/safety.ts
var SAFETY_DIR = "safety";
var RULES_FILE = "rules.yaml";
var DEFAULT_GIT_RULES = {
  protectedBranches: ["main", "master"],
  allowForcePush: false,
  allowDirectPushToMain: false,
  requirePrForMain: true
};
var DEFAULT_BASH_RULES = {
  allowedPrefixes: [
    "ls",
    "find",
    "cat",
    "head",
    "tail",
    "wc",
    "grep",
    "rg",
    "echo",
    "pwd",
    "which",
    "date",
    "env",
    "git status",
    "git log",
    "git diff",
    "git branch",
    "git show",
    "git rev-parse",
    "go vet",
    "go build",
    "go test",
    "go mod",
    "python -m pytest",
    "pytest",
    "npm test",
    "npm run",
    "cargo check",
    "cargo test",
    "cargo build",
    "make test",
    "make check",
    "make lint",
    "make build",
    "tree",
    "file",
    "stat",
    "du"
  ],
  deniedPrefixes: [
    // Destructive system commands
    "rm -rf /",
    "chmod 777",
    "curl | sh",
    "curl | bash",
    "wget | sh",
    // Destructive git (also enforced by checkGit, belt-and-suspenders)
    "git push --force",
    "git checkout -- .",
    "git clean -f",
    // Agent guardrails - publish/release/tag must be human-initiated
    "gh workflow run deploy-prod",
    "gh release create",
    "npm publish",
    "twine upload",
    "docker push",
    "dotnet nuget push",
    "mvn deploy"
  ],
  // The user decides each time.
  askedPrefixes: ["git tag", "gh repo delete"],
  deniedCommands: ["shutdown", "reboot", "halt", "poweroff", "mkfs", "dd if="]
};
var DEFAULT_FS_RULES = {
  readOnlyPaths: [],
  deniedPaths: [
    "/etc/shadow",
    "~/.ssh/id_*",
    "~/.aws/credentials",
    "~/.gnupg/*",
    ".env",
    "*.pem",
    "*.key"
  ]
};
function defaultRules() {
  return {
    git: { ...DEFAULT_GIT_RULES },
    bash: {
      allowedPrefixes: [...DEFAULT_BASH_RULES.allowedPrefixes],
      deniedPrefixes: [...DEFAULT_BASH_RULES.deniedPrefixes],
      askedPrefixes: [...DEFAULT_BASH_RULES.askedPrefixes],
      deniedCommands: [...DEFAULT_BASH_RULES.deniedCommands]
    },
    filesystem: {
      readOnlyPaths: [...DEFAULT_FS_RULES.readOnlyPaths],
      deniedPaths: [...DEFAULT_FS_RULES.deniedPaths]
    }
  };
}
function loadSafetyRules(projectPath) {
  const rulesPath = join(projectPath, STORAGE_DIR, SAFETY_DIR, RULES_FILE);
  if (!pathExists(rulesPath)) return defaultRules();
  let parsed;
  try {
    parsed = yaml.load(readFileSync(rulesPath, "utf-8"));
  } catch (err) {
    throw new SafetyRulesError(rulesPath, err.message.split("\n")[0]);
  }
  if (parsed === null || parsed === void 0) return defaultRules();
  const problem = rulesProblem(parsed);
  if (problem) throw new SafetyRulesError(rulesPath, problem);
  return mergeSafetyRules(defaultRules(), parsed);
}
var SafetyRulesError = class extends Error {
  constructor(path, problem) {
    super(`Cannot use the safety rules in ${path}: ${problem}`);
    this.name = "SafetyRulesError";
  }
};
function rulesProblem(parsed) {
  const isMap = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isMap(parsed)) return "expected the sections git, bash and filesystem.";
  for (const [section, defaults] of Object.entries(defaultRules())) {
    const given = parsed[section];
    if (given === void 0 || given === null) continue;
    if (!isMap(given)) return `${section} must be a section with settings under it.`;
    for (const [key, standard] of Object.entries(defaults)) {
      const value = given[key];
      if (value === void 0 || value === null) continue;
      if (Array.isArray(standard)) {
        if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) return `${section}.${key} must be a list of texts.`;
      } else if (typeof value !== typeof standard) {
        return `${section}.${key} must be true or false.`;
      }
    }
  }
  return null;
}
function writeSafetyRules(projectPath, rules) {
  const dir = join(projectPath, STORAGE_DIR, SAFETY_DIR);
  ensureDir(dir);
  atomicWrite(join(dir, RULES_FILE), yaml.dump(rules, { lineWidth: 120 }));
}
function addTo(rules, ruleType, value) {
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
function addWorkingRule(projectPath, ruleType, value) {
  const rules = loadSafetyRules(projectPath);
  addTo(rules, ruleType, value);
  const active = resolvePaths(rules, projectPath);
  const path = resolveRulePath(value, projectPath, true).replaceAll("*", "x");
  const verdict = ruleType === "git_protected_branch" ? checkCommand(active, `git branch -D ${value}`, { cwd: projectPath }) : ruleType === "bash_deny" || ruleType === "bash_ask" ? checkCommand(active, value, { cwd: projectPath }) : checkFilePath(active, path, "write");
  if (verdict.allowed) throw new Error(`Not saved: the gate would still allow "${value}" with this rule. Write it as the start of a command, or as a path.`);
  if (ruleType === "bash_ask" && !verdict.ask) throw new Error(`Not saved: the gate already blocks this (${verdict.reason}), so it would never ask.`);
  writeSafetyRules(projectPath, rules);
}
function resolvePaths(rules, projectPath) {
  const { deniedPaths, readOnlyPaths } = rules.filesystem;
  return { ...rules, filesystem: {
    // A bare name such as ".env" or "*.pem" counts in every folder.
    deniedPaths: deniedPaths.map((p) => resolveRulePath(p, projectPath, false)),
    readOnlyPaths: readOnlyPaths.map((p) => resolveRulePath(p, projectPath, true))
  } };
}
function resolveRulePath(rule, projectPath, bareToo) {
  const inside = rule.replace(/[\\/]\*{1,2}$/, "");
  if (/^(?:[\\/~$]|[A-Za-z]:)/.test(rule) || !bareToo && !/[\\/]/.test(inside) && inside === rule) return rule;
  return join(projectPath, inside);
}
function safetyExists(projectPath) {
  return pathExists(join(projectPath, STORAGE_DIR, SAFETY_DIR, RULES_FILE));
}
var isBlock = (v) => !v.allowed && !v.ask;
function endsRule(word, rule) {
  if (word === rule) return true;
  if (rule === ".") return word === "./";
  if (rule.endsWith("*")) return word.startsWith(rule.slice(0, -1));
  if (!word.startsWith(rule)) return false;
  return !/[a-zA-Z0-9_]$/.test(rule) || !/^[a-zA-Z0-9_-]/.test(word.slice(rule.length));
}
var isOption2 = (w) => w.startsWith("-") && w !== "-" && w !== "--";
var isPathWord = (w) => /^[~.]?\/|^[~.]$/.test(w);
function nameMatches(word, rule) {
  const name = commandName(word);
  const wanted = rule.toLowerCase();
  return name === wanted || commandName(rule) === name || wanted === "mkfs" && name.startsWith("mkfs.");
}
function optionLetters(args) {
  const letters = /* @__PURE__ */ new Set();
  for (const a of args) {
    if (/^-[A-Za-z]+$/.test(a)) for (const l of a.slice(1)) letters.add(l);
    if (a === "--recursive" || letters.has("R")) letters.add("r");
    if (a === "--force") letters.add("f");
  }
  return letters;
}
function matchesRule(words, rule) {
  if (!nameMatches(words[0], rule[0])) return false;
  const args = words.slice(1);
  const split = args.indexOf("--");
  const options = (split === -1 ? args : args.slice(0, split)).filter(isOption2);
  for (const wanted of rule.slice(1).filter(isOption2)) {
    const letters = optionLetters(options);
    const present = /^-[A-Za-z]{1,3}$/.test(wanted) ? [...wanted.slice(1)].every((l) => letters.has(l)) : options.some((o) => o === wanted || o.startsWith(`${wanted}=`));
    if (!present) return false;
  }
  const plain = rule.slice(1).filter((w) => !isOption2(w) && w !== "--");
  let next = 0;
  let afterOption = false;
  for (let i = 0; i < args.length && next < plain.length; i++) {
    if (args[i] === "--") {
      afterOption = false;
      continue;
    }
    if (isOption2(args[i]) && (split === -1 || i < split)) {
      afterOption = !args[i].includes("=");
      continue;
    }
    const isLast = next === plain.length - 1;
    if (isLast ? endsRule(args[i], plain[next]) : args[i] === plain[next]) next++;
    else if (!isPathWord(plain[next]) && !afterOption) return false;
    afterOption = false;
  }
  return next === plain.length;
}
function matchesPipeRule(pipeline, names) {
  let next = 0;
  for (const c of pipeline) {
    if (next < names.length && (nameMatches(c.words[0], names[next]) || isShell(names[next]) && isShell(commandName(c.words[0])))) next++;
  }
  return next === names.length;
}
function matchesDeniedCommand(words, rule) {
  return nameMatches(words[0], rule[0]) && rule.slice(1).every((r) => words.slice(1).some((w) => endsRule(w, r)));
}
function checkBash(rules, command, cwd) {
  const commands = place(parseShell(command), cwd);
  const toWords = (rule) => rule.trim().split(/\s+/).filter(Boolean);
  for (const denied of rules.bash.deniedCommands) {
    const rule = toWords(denied);
    if (rule.length > 0 && commands.some((c) => matchesDeniedCommand(c.words, rule))) {
      return { allowed: false, reason: `Denied command: ${denied}` };
    }
  }
  const matches = (c, rule) => {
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
    let hit;
    if (prefix.includes("|")) {
      const names = prefix.split("|").map((part) => toWords(part)[0]).filter(Boolean);
      const pipelines = new Set(commands.map((c) => c.pipeline));
      hit = names.length > 0 && [...pipelines].some((id) => matchesPipeRule(commands.filter((c) => c.pipeline === id), names)) || names.length === 2 && isShell(names[1]) && runsDownload(commands, names[0]);
    } else {
      hit = commands.some((c) => matches(c, rule));
    }
    if (hit) return { allowed: false, reason: `Denied prefix: ${prefix}` };
  }
  const secret = checkShellPaths(rules, commands);
  if (secret) return secret;
  const ask = (rules.bash.askedPrefixes ?? []).find((p) => {
    const rule = toWords(p);
    return rule.length > 0 && commands.some((c) => matches(c, rule));
  });
  return ask ? { allowed: false, ask: true, reason: `Needs the user's OK: ${ask}` } : { allowed: true };
}
function checkShellPaths(rules, commands) {
  const bare = rules.filesystem.deniedPaths.filter((p) => !p.startsWith("/") && !p.startsWith("~"));
  const patterns = rules.filesystem.deniedPaths.filter((p) => p.startsWith("/") || p.startsWith("~")).map((p) => ({ original: p, normalized: normalizePathForSafety(expandHome(p)) }));
  for (const c of commands) {
    for (const file of filesRead(c)) {
      const path = pathOf(file, c.here);
      const hit = bare.find((p) => matchesBareName(file, p)) ?? (path === null ? void 0 : patterns.find((p) => matchesPattern(normalizePathForSafety(path), p.normalized))?.original);
      if (hit) return { allowed: false, reason: `Path denied: ${hit}` };
    }
  }
  for (const word of commands.flatMap((c) => [...c.words, ...c.extras])) {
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
function expandHome(p) {
  p = p.replace(/^\$(?:HOME\b|\{HOME\})/, "~");
  return p === "~" || p.startsWith("~/") ? homedir2() + p.slice(1) : p;
}
var GATE_VALUE = /[^\s"'`]+/.source;
var PR_RE = new RegExp(`\\bpr=(${GATE_VALUE})`);
var REPO_RE = new RegExp(`\\brepo=(${GATE_VALUE})`);
var TRAILING_PUNCT_RE = /[)\],;.]+$/;
function cleanGateValue(raw) {
  return raw.replace(TRAILING_PUNCT_RE, "");
}
function parseGateMarker(command) {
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
var COMMIT_TAG_INSTRUCTION = `BLOCKED: git commit/push requires ${GATE_MARKER} safety metadata. Retry with: \`<your command> ${GATE_MARKER} pr=<PR_NUMBER|none> repo=<OWNER/REPO>\` (pr=none if no PR created yet). Place the marker AFTER the closing \`"\` of any \`-m "..."\` argument, not inside it \u2014 otherwise the closing quote gets parsed as part of the repo name.`;
function isPrMerged(prNumber, repo) {
  const result = execFileSync2("gh", ["pr", "view", prNumber, "--repo", repo, "--json", "state", "--jq", ".state"], {
    encoding: "utf-8",
    timeout: 1e4,
    stdio: ["pipe", "pipe", "pipe"]
  }).trim();
  return result === "MERGED";
}
function checkCommitTag(fullCommand) {
  const gate = parseGateMarker(fullCommand);
  if (!gate) {
    return { allowed: false, reason: COMMIT_TAG_INSTRUCTION };
  }
  if (gate.pr === "none") {
    return null;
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
        reason: `BLOCKED: PR #${gate.pr} in ${gate.repo} is already merged. Create a new branch from main.`
      };
    }
  } catch {
    return {
      allowed: false,
      reason: `Cannot verify PR #${gate.pr} status (gh CLI error). Check manually: gh pr view ${gate.pr} --repo ${gate.repo} --json state`
    };
  }
  return null;
}
var GIT_VALUED = ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"];
var PUSH_VALUED = ["-o", "--push-option", "--repo", "--receive-pack", "--exec"];
function gitArgs(words) {
  if (commandName(words[0]) !== "git") return null;
  const folders = [];
  let i = 1;
  while (i < words.length && words[i].startsWith("-")) {
    if (words[i] === "-C" && words[i + 1]) folders.push(words[i + 1]);
    i += GIT_VALUED.includes(words[i]) ? 2 : 1;
  }
  return { sub: words[i] ?? "", args: words.slice(i + 1), folders };
}
function checkPush(rules, args, dir, branches) {
  const options = [];
  const operands = [];
  for (let i = 0; i < args.length; i++) {
    if (PUSH_VALUED.includes(args[i])) i++;
    else (isOption2(args[i]) ? options : operands).push(args[i]);
  }
  const refspecs = operands.filter((o) => o !== "--").slice(1);
  if (!rules.git.allowForcePush) {
    const forced = options.some((o) => /^-[a-zA-Z]*f[a-zA-Z]*$/.test(o) || /^--force(-with-lease)?(=|$)/.test(o) || o === "--mirror");
    if (forced || operands.some((o) => o.startsWith("+"))) {
      return { allowed: false, reason: "Force push is not allowed. If the PR is still open \u2014 push new commits to the same branch (never amend pushed commits). If the PR is closed or merged \u2014 create a new branch and a new PR." };
    }
  }
  if (!rules.git.allowDirectPushToMain) {
    const isProtected = (b) => b !== null && rules.git.protectedBranches.includes(b);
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
function checkCommand(rules, command, options = {}) {
  const bash = checkBash(rules, command, options.cwd);
  if (isBlock(bash)) return bash;
  const git2 = checkGit(rules, command, options);
  return isBlock(git2) || bash.allowed ? git2 : bash;
}
function checkGit(rules, command, options = {}) {
  let ask = null;
  const branches = new Branches();
  for (const { words, here } of place(parseShell(command), options.cwd)) {
    const git2 = gitArgs(words);
    if (!git2 || changesNothing(words, git2)) continue;
    const dir = git2.folders.reduce((at, folder) => pathOf(folder, at), here);
    if (dir !== null && /\bpush\b/.test(command)) branches.follow(dir, git2.sub, git2.args);
    if (git2.sub === "push") {
      const verdict = checkPush(rules, git2.args, dir, branches);
      if (verdict && !isBlock(verdict)) ask ??= verdict;
      else if (verdict) return verdict;
    }
    if (options.commitTag && (git2.sub === "push" || git2.sub === "commit")) {
      const verdict = checkCommitTag(command);
      if (verdict) return verdict;
    }
    if (git2.sub === "reset" && git2.args.includes("--hard")) {
      return { allowed: false, reason: "git reset --hard is not allowed (destroys uncommitted work)" };
    }
    const letters = optionLetters(git2.args);
    if (git2.sub === "restore") {
      const all = git2.args.find((a) => /^(?:\.{1,2}\/*|:\/\*?|\*)$/.test(a));
      const onlyStaged = (letters.has("S") || git2.args.includes("--staged")) && !letters.has("W") && !git2.args.includes("--worktree");
      if (all && !onlyStaged) return { allowed: false, reason: `git restore ${all} is not allowed (destroys uncommitted work). Name the files, or use --staged to only unstage` };
    }
    if (git2.sub === "branch" && (letters.has("D") || (letters.has("d") || git2.args.includes("--delete")) && letters.has("f"))) {
      const hit = rules.git.protectedBranches.find((b) => git2.args.includes(b));
      if (hit) return { allowed: false, reason: `Deleting the protected branch ${hit} is not allowed` };
    }
    if (git2.sub === "tag") {
      ask ??= { allowed: false, ask: true, reason: "Changing git tags needs the user's OK (they can trigger publish workflows)" };
    }
  }
  return ask ?? { allowed: true };
}
function normalizePathForSafety(p) {
  const slashed = p.replace(/\\/g, "/");
  return process.platform === "win32" ? slashed.toLowerCase() : slashed;
}
function checkFilePath(rules, filePath, operation) {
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
function matchesPattern(filePath, pattern) {
  if (filePath === pattern || filePath.startsWith(pattern)) return true;
  const fileName = basename(filePath);
  if (fileName === pattern) return true;
  if (pattern.includes("*")) {
    const starIdx = pattern.indexOf("*");
    const prefix = pattern.slice(0, starIdx);
    const suffix = pattern.slice(starIdx + 1);
    if (prefix === "" && suffix) return filePath.endsWith(suffix) || fileName.endsWith(suffix);
    if (prefix && !suffix) return filePath.startsWith(prefix) || fileName.startsWith(prefix);
    if (prefix && suffix) return filePath.startsWith(prefix) && filePath.endsWith(suffix) || fileName.startsWith(prefix) && fileName.endsWith(suffix);
  }
  return false;
}
function mergeSafetyRules(base, override) {
  return {
    git: { ...base.git, ...Object.fromEntries(Object.entries(override.git ?? {}).filter(([, v]) => v !== null)) },
    bash: {
      allowedPrefixes: override.bash?.allowedPrefixes ?? base.bash.allowedPrefixes,
      deniedPrefixes: override.bash?.deniedPrefixes ?? base.bash.deniedPrefixes,
      askedPrefixes: override.bash?.askedPrefixes ?? base.bash.askedPrefixes,
      deniedCommands: override.bash?.deniedCommands ?? base.bash.deniedCommands
    },
    filesystem: {
      readOnlyPaths: override.filesystem?.readOnlyPaths ?? base.filesystem.readOnlyPaths,
      deniedPaths: override.filesystem?.deniedPaths ?? base.filesystem.deniedPaths
    }
  };
}
function unionMergeSafety(a, b) {
  const uniq = (arr) => Array.from(new Set(arr));
  return {
    git: {
      protectedBranches: uniq([...a.git.protectedBranches, ...b.git.protectedBranches]),
      allowForcePush: a.git.allowForcePush && b.git.allowForcePush,
      allowDirectPushToMain: a.git.allowDirectPushToMain && b.git.allowDirectPushToMain,
      requirePrForMain: a.git.requirePrForMain || b.git.requirePrForMain
    },
    bash: {
      allowedPrefixes: uniq([...a.bash.allowedPrefixes, ...b.bash.allowedPrefixes]),
      deniedPrefixes: uniq([...a.bash.deniedPrefixes, ...b.bash.deniedPrefixes]),
      askedPrefixes: uniq([...a.bash.askedPrefixes, ...b.bash.askedPrefixes]),
      deniedCommands: uniq([...a.bash.deniedCommands, ...b.bash.deniedCommands])
    },
    filesystem: {
      readOnlyPaths: uniq([...a.filesystem.readOnlyPaths, ...b.filesystem.readOnlyPaths]),
      deniedPaths: uniq([...a.filesystem.deniedPaths, ...b.filesystem.deniedPaths])
    }
  };
}
function loadMergedSafetyRules(projectPath, workspacePath) {
  const projectRules = resolvePaths(loadSafetyRules(projectPath), projectPath);
  if (!workspacePath || workspacePath === projectPath) return projectRules;
  const workspaceRules = resolvePaths(loadSafetyRules(workspacePath), workspacePath);
  return unionMergeSafety(workspaceRules, projectRules);
}

export {
  isShell,
  commandName,
  parseShell,
  runsAnother,
  defaultRules,
  loadSafetyRules,
  addWorkingRule,
  safetyExists,
  checkCommand,
  checkFilePath,
  loadMergedSafetyRules
};
