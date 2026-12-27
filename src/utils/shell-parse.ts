/**
 * Reads a shell command line into the commands it would run, so safety rules
 * can look at command names and arguments instead of raw text.
 *
 * Not a full shell. It covers what decides which program runs: quoting,
 * chains, pipes, subshells, substitutions, here-documents, redirects, and
 * programs that run another command (sudo, env, xargs, `bash -c`, ssh, ...).
 * Variables and aliases are not expanded.
 */

export interface ShellCommand {
  /** The command and its arguments, unquoted. Never empty. */
  words: string[];
  /** Files named by redirects, and values of leading VAR=value assignments. */
  extras: string[];
  /** Of the files in `extras`, those a redirect writes to. */
  writes: string[];
  /** Leading VAR=value assignments. */
  assigns: Array<[string, string]>;
  /** Text of here-documents fed to this command's pipeline. */
  input: string[];
  /** Commands inside this one's $(...), `...` and <(...). */
  subs: ShellCommand[];
  /** Commands joined by pipes share a number, in order. */
  pipeline: number;
}

const MAX_DEPTH = 12;
const RESERVED = new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "{", "}", "!"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/;
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);

export const isShell = (name: string): boolean => SHELLS.has(name);

/** "/sbin/halt" and "halt.exe" both name "halt". */
export function commandName(word: string): string {
  return word.slice(Math.max(word.lastIndexOf("/"), word.lastIndexOf("\\")) + 1).replace(/\.exe$/i, "").toLowerCase();
}

/** Throws when the nesting is too deep to follow; callers must treat that as unsafe. */
export function parseShell(source: string): ShellCommand[] {
  const state: State = { out: [], nextPipeline: 0 };
  new Parser(source, state, 0).list(null);
  return state.out;
}

interface State { out: ShellCommand[]; nextPipeline: number }
interface HereDoc { delimiter: string; stripTabs: boolean; literal: boolean; pipeline: number }

class Parser {
  private i = 0;
  private words: string[] = [];
  private extras: string[] = [];
  private writes: string[] = [];
  private assigns: Array<[string, string]> = [];
  private subs: ShellCommand[] = [];
  private redirectWrites = false;
  private word: string | null = null;
  private wordQuoted = false;
  /** What the word being read is for. */
  private role: "argument" | "redirect" | "heredoc" | "heredoc-tabs" = "argument";
  private hereDocs: HereDoc[] = [];
  private pipeline: number;
  private startNewPipeline = false;

  constructor(private readonly src: string, private readonly state: State, private readonly depth: number) {
    if (depth > MAX_DEPTH) throw new Error("command is nested too deeply to check");
    this.pipeline = state.nextPipeline++;
  }

  /** Read commands up to `close` (")" of a subshell) or the end. */
  list(close: ")" | null): void {
    const { src } = this;
    while (this.i < src.length) {
      const c = src[this.i];
      const two = src.slice(this.i, this.i + 2);

      if (c === "\\") {
        if (src[this.i + 1] === "\n") { this.i += 2; continue; }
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
        // consumed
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

  private add(text: string, quoted: boolean): void {
    this.word = (this.word ?? "") + text;
    if (quoted) this.wordQuoted = true;
  }

  private find(needle: string, from: number): number {
    const at = this.src.indexOf(needle, from);
    return at === -1 ? this.src.length : at;
  }

  private endWord(): void {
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
      // `then rm x`: the command is rm.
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

  private endCommand(): void {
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
  private emit(words: string[], rest: Pick<ShellCommand, "extras" | "writes" | "assigns" | "subs">, depth = this.depth): void {
    if (depth > MAX_DEPTH) throw new Error("command is nested too deeply to check");
    this.state.out.push({ words, ...rest, input: [], pipeline: this.pipeline });
    const inner = innerCommand(words);
    if (inner?.words?.length) this.emit(inner.words, { extras: rest.extras.filter((e) => e === "$()"), writes: [], assigns: [], subs: rest.subs }, depth + 1);
    if (inner?.script !== undefined) this.nested(inner.script, depth);
  }

  private nested(source: string, depth = this.depth): void {
    new Parser(source, this.state, depth + 1).list(null);
  }

  private doubleQuote(): void {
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
  private ansiQuote(): void {
    const { src } = this;
    this.add("", true);
    this.i += 2;
    while (this.i < src.length && src[this.i] !== "'") {
      const m = /^\\(?:x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{1,4})|([0-7]{1,3})|([\s\S]))/.exec(src.slice(this.i, this.i + 8));
      if (!m) { this.add(src[this.i++], true); continue; }
      const code = m[1] ?? m[2];
      if (code) this.add(String.fromCharCode(parseInt(code, 16)), true);
      else if (m[3]) this.add(String.fromCharCode(parseInt(m[3], 8)), true);
      else this.add(({ n: "\n", t: "\t", r: "\r" } as Record<string, string>)[m[4]] ?? m[4], true);
      this.i += m[0].length;
    }
    this.i++;
  }

  /** Handles $(...), `...`, $((...)) and ${...} at the cursor. */
  private expansion(): boolean {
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
  private substitution(from: number): void {
    const inner = new Parser(this.src, this.state, this.depth + 1);
    inner.i = from;
    const first = this.state.out.length;
    inner.list(")");
    this.subs.push(...this.state.out.slice(first));
    this.add("$()", false);
    this.i = inner.i;
  }

  /** Text that is data, but in which the shell still runs $(...) and `...`. */
  private scanForSubstitutions(text: string): void {
    if (!/\$\(|`/.test(text)) return;
    const p = new Parser(text, this.state, this.depth + 1);
    while (p.i < text.length) {
      if (text[p.i] === "\\") p.i += 2;
      else if (!p.expansion()) p.i++;
    }
  }

  private redirect(): void {
    const { src } = this;
    // A number right before the arrow is a file descriptor, not an argument.
    if (this.word !== null && !this.wordQuoted && /^\d+$/.test(this.word)) this.word = null;
    else this.endWord();

    const op = /^(?:&>>?|<<<|<<-?|<>|<&|>>|>&|>\||[<>])/.exec(src.slice(this.i, this.i + 3))![0];
    this.i += op.length;
    if ((op === "<" || op === ">") && src[this.i] === "(") {
      this.substitution(this.i + 1); // <(cmd) is an argument
      return;
    }
    while (src[this.i] === " " || src[this.i] === "\t") this.i++;
    this.redirectWrites = op.includes(">");
    this.role = op === "<<" ? "heredoc" : op === "<<-" ? "heredoc-tabs" : "redirect";
  }

  private readHereDocs(): void {
    const docs = this.hereDocs;
    this.hereDocs = [];
    for (const { delimiter, stripTabs, literal, pipeline } of docs) {
      const body: string[] = [];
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
}

/** Options that take a separate value, for programs that run another command. */
const WRAPPERS: Record<string, { valued: string[]; skip?: number }> = {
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
  systemctl: { valued: [] },
};

const SSH_VALUED = ["-B", "-b", "-c", "-D", "-E", "-e", "-F", "-I", "-i", "-J", "-L", "-l", "-m", "-O", "-o", "-p", "-Q", "-R", "-S", "-W", "-w"];

/** Index of the first word that is neither an option nor an option's value. */
function firstOperand(words: string[], from: number, valued: string[]): number {
  let i = from;
  while (i < words.length && words[i].startsWith("-") && words[i] !== "-") {
    if (words[i] === "--") return i + 1;
    i += valued.includes(words[i]) ? 2 : 1;
  }
  return i;
}

/** True when parseShell also lists the command that this one runs. */
export const runsAnother = (words: string[]): boolean => innerCommand(words) !== null;

/** The command that `words` would run: as words, or as a script to parse. */
function innerCommand(words: string[]): { words?: string[]; script?: string } | null {
  const name = commandName(words[0]);

  if (isShell(name) || name === "su") {
    for (let i = 1; i < words.length; i++) {
      if (/^-[a-zA-Z]*c$/.test(words[i]) || words[i] === "--command") return { script: words[i + 1] ?? "" };
      if (!/^[-+]/.test(words[i]) && name !== "su") return null; // a script file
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
    return { words: end === -1 ? rest : rest.slice(0, end), script: end === -1 ? undefined : findRest(rest.slice(end + 1)) };
  }

  const runner = packageRunner(name, words);
  if (runner) return runner;

  const wrapper = Object.hasOwn(WRAPPERS, name) ? WRAPPERS[name] : undefined;
  if (!wrapper) return null;
  if (name === "command" && /^-[pvV]*[vV]/.test(words[1] ?? "")) return null; // only looks a command up
  if (name === "env") {
    const split = words.findIndex((w) => w === "-S" || w === "--split-string");
    if (split !== -1) return { script: words.slice(split + 1).join(" ") };
  }
  let i = firstOperand(words, 1, wrapper.valued) + (wrapper.skip ?? 0);
  while (i < words.length && ASSIGNMENT.test(words[i])) i++;
  return { words: words.slice(i) };
}

/** `npx x`, `pnpm dlx x`, `npm exec -- x`: runs a package's command. */
function packageRunner(name: string, words: string[]): { words?: string[]; script?: string } | null {
  const RUNS: Record<string, string[]> = { npm: ["exec", "x"], pnpm: ["exec", "dlx", "x"], yarn: ["exec", "dlx"], bun: ["x"] };
  const from = /^(?:npx|pnpx|bunx)$/.test(name) ? 1 : Object.hasOwn(RUNS, name) && RUNS[name].includes(words[1]) ? 2 : 0;
  if (from === 0) return null;
  const at = firstOperand(words, from, ["-p", "--package", "-w", "--workspace"]);
  const call = words.findIndex((w, i) => i < at && (w === "-c" || w === "--call"));
  if (call !== -1) return { script: words[call + 1] ?? "" };
  const [command, ...args] = words.slice(at);
  return command === undefined ? { words: [] } : { words: [command.replace(/(.)@[^@/]*$/, "$1"), ...args] };
}

/** A second -exec in the same find, as a script that finds it again. */
function findRest(words: string[]): string | undefined {
  if (!words.some((w) => /^-(exec|execdir|ok|okdir)$/.test(w))) return undefined;
  return ["find", ...words].map((w) => `'${w.replace(/'/g, "'\\''")}'`).join(" ");
}
