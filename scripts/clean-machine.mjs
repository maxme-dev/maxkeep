#!/usr/bin/env node
/**
 * Goes through the plugin's whole life with the real Claude Code, in an empty
 * home folder: install, turn on, block a command, approve a rule, turn off,
 * uninstall. Then it compares the files with those from before. A stand-in on
 * this machine answers for the model, so it needs no login and costs nothing.
 *
 *   node scripts/clean-machine.mjs [--claude <path>] [--keep]
 */

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const BIN = Object.keys(JSON.parse(readFileSync(join(repo, "package.json"), "utf-8")).bin)[0];
// The marketplace carries the platform's name, and so do the folders. The plugin has its own.
const { name: MARKET, plugins: offered } = JSON.parse(readFileSync(join(repo, ".claude-plugin", "marketplace.json"), "utf-8"));
const PRODUCT = offered.find((p) => p.name === BIN).displayName;
const at = process.argv.indexOf("--claude");
const claude = at > 0 ? process.argv[at + 1] : "claude";
const windows = process.platform === "win32";

const root = realpathSync.native(mkdtempSync(join(tmpdir(), "clean-machine-")));
const [home, project, market] = ["home", "my project", "market"].map((d) => join(root, d));
const config = join(home, ".claude");
const store = `.${MARKET}`;

// Nothing of the person's own setup may leak in, or be touched.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|npm_|MAXME)/i.test(k)));
Object.assign(env, { HOME: home, USERPROFILE: home, APPDATA: join(home, "AppData"), LOCALAPPDATA: join(home, "AppData", "Local"), XDG_CONFIG_HOME: join(home, ".config"), CLAUDE_CONFIG_DIR: config,
  ANTHROPIC_API_KEY: "stand-in", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", GIT_CONFIG_GLOBAL: join(home, ".gitconfig") });

let failed = 0;
const check = (ok, what, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok    " : "FAILED"} ${what}${ok || !detail ? "" : `\n         ${String(detail).trim().slice(-900).replaceAll("\n", "\n         ")}`}`);
  return ok;
};

/** Runs a program without blocking the stand-in. */
const run = (command, args, { input = "", shell = false } = {}) => new Promise((done) => {
  const child = spawn(command, args, { cwd: project, env, shell, timeout: 90_000 });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  child.on("error", (err) => done({ status: -1, out: String(err) }));
  child.on("close", (status) => done({ status, out }));
  child.stdin.end(input);
});
const runClaude = (...args) => run(windows ? `"${claude}"` : claude, windows ? args.map((a) => `"${a.replaceAll('"', '\\"')}"`) : args, { shell: windows });

// --- The stand-in for the model ---

let calls = [];      // the tool calls it makes next, one per answer
let requests = [];   // what Claude Code sent
const standIn = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => { body += d; }).on("end", () => {
    if (!req.url.startsWith("/v1/messages") || req.url.includes("count_tokens")) { res.writeHead(404); return res.end("{}"); }
    const asked = JSON.parse(body);
    requests.push(asked);
    const names = (asked.tools ?? []).map((t) => t.name);
    // Requests on the side, such as one for a title, have no tools.
    const call = calls.length && names.includes("Bash") ? calls.shift() : null;
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type, x) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...x })}\n\n`);
    send("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: asked.model, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } });
    send("content_block_start", { index: 0, content_block: call ? { type: "tool_use", id: `toolu_${requests.length}`, name: call[0], input: {} } : { type: "text", text: "" } });
    send("content_block_delta", { index: 0, delta: call ? { type: "input_json_delta", partial_json: JSON.stringify(call[1]) } : { type: "text_delta", text: "finished" } });
    send("content_block_stop", { index: 0 });
    send("message_delta", { delta: { stop_reason: call ? "tool_use" : "end_turn" }, usage: { output_tokens: 1 } });
    send("message_stop", {});
    res.end();
  });
});
await new Promise((done) => standIn.listen(0, "127.0.0.1", done));
env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${standIn.address().port}`;

/** One Claude Code session. Returns the text of all it sent to the model. */
async function session(prompt, toolCalls = []) {
  calls = [...toolCalls];
  requests = [];
  const tools = [...new Set(toolCalls.map(([name]) => name))];
  const r = await runClaude("-p", prompt, ...(tools.length ? ["--allowedTools", tools.join(",")] : []));
  const texts = [];
  JSON.stringify(requests, (_, v) => { if (typeof v === "string") texts.push(v); return v; });
  return { ...r, sent: texts.join("\n"), left: calls.length };
}

/** The line that a command such as `start` gives in `claude -p`, where nobody can answer a form. The model gets it to pass on. */
async function lineFrom(name) {
  const { sent, out } = await session(`/${BIN}:${name}`);
  const answer = sent.match(new RegExp(`<${BIN}-answer>\\n([\\s\\S]*?)\\n</${BIN}-answer>`))?.[1] ?? "";
  const line = answer.match(/^node ".*cli\.mjs" .*$/m)?.[0];
  check(line, `/${BIN}:${name} gives Claude a line for the terminal to pass on where no form can open`, answer || sent);
  check(out.includes("finished"), `/${BIN}:${name} goes on to Claude's reply`, out);
  return line ?? "exit 1";
}

/** Runs that line as a person would: in a shell, with answers typed. */
function typed(line, answers) {
  if (windows) {
    // No terminal can be made here without another package, so Node is told it has one.
    const tty = "data:text/javascript,process.stdin.isTTY=process.stdout.isTTY=true";
    return run(line.replace(/^node /, `node --import "${tty}" `), [], { shell: true, input: answers });
  }
  const pty = "import os,pty,sys\npid,fd=pty.fork()\nif pid==0: os.execvp('/bin/sh',['sh','-c',sys.argv[1]])\nos.write(fd,sys.argv[2].encode())\n" +
    "while True:\n try: d=os.read(fd,4096)\n except OSError: break\n if not d: break\n sys.stdout.buffer.write(d)\nsys.exit(os.waitstatus_to_exitcode(os.waitpid(pid,0)[1]))";
  return run("python3", ["-c", pty, line, answers]);
}

// --- Files ---

function files(folder, skip = () => false) {
  const out = {};
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      const name = relative(folder, path).replaceAll("\\", "/");
      if (skip(name)) continue;
      if (e.isDirectory()) { out[`${name}/`] = ""; walk(path); } else if (e.isFile()) out[name] = createHash("sha256").update(readFileSync(path)).digest("hex");
    }
  };
  walk(folder);
  return out;
}
const changes = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]).sort();
const notGit = (f) => f === ".git" || f === store;

// --- The run ---

try {
  mkdirSync(config, { recursive: true });
  mkdirSync(join(project, ".claude"), { recursive: true });
  const own = { permissions: { deny: ["Bash(shutdown *)"] }, hooks: { PostToolUse: [{ matcher: "Write", hooks: [{ type: "command", command: "echo mine" }] }] } };
  writeFileSync(join(config, "settings.json"), JSON.stringify(own, null, 2));
  writeFileSync(join(project, ".claude", "settings.json"), JSON.stringify({ permissions: { deny: ["Read(secret.txt)"] } }, null, 2));
  writeFileSync(join(project, "CLAUDE.md"), "# My notes\n");
  writeFileSync(join(project, ".gitignore"), "node_modules/\n");
  for (const a of [["init", "-q", "-b", "main"], ["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "start"]]) spawnSync("git", a, { cwd: project, env });
  const before = files(project, notGit);

  mkdirSync(market);
  cpSync(join(repo, ".claude-plugin", "marketplace.json"), join(market, ".claude-plugin", "marketplace.json"));
  const made = await run(process.execPath, [join(repo, "scripts", "make-plugin.mjs"), "--to", join(market, "plugin")]);
  check(made.status === 0, "The plugin builds", made.out);
  const version = await runClaude("--version");
  console.log(`\n${process.platform} ${process.arch}, Node ${process.version}, Claude Code ${version.out.trim()}\n`);

  // Install
  for (const a of [["marketplace", "add", market], ["install", `${BIN}@${MARKET}`]]) {
    const r = await runClaude("plugin", ...a);
    check(r.status === 0, `claude plugin ${a.slice(0, -1).join(" ")}`, r.out);
  }
  const quiet = await session("hello");
  check(quiet.status === 0 && changes(before, files(project)).filter((f) => !f.startsWith(".git/") && f !== ".git/").length === 0, "A project that isn't turned on stays as it is", quiet.out);

  // Turn on
  const on = await typed(await lineFrom("start"), "y\n");
  check(on.status === 0 && existsSync(join(project, store)), "The line turns it on", on.out);

  const blocked = `[${PRODUCT} Safety]`;
  // Block a command, and let another one through
  const gate = await session("clean up", [["Bash", { command: "git branch -D main", description: "x" }], ["Bash", { command: "echo fine > ran.txt", description: "x" }]]);
  check(gate.sent.includes(blocked) && gate.left === 0, "The gate blocks a command", gate.sent);
  check(existsSync(join(project, "ran.txt")), "It lets a harmless one through", gate.sent);
  rmSync(join(project, "ran.txt"), { force: true });

  // Claude can't do it itself
  const alone = await session("turn it off", [["Bash", { command: `node "${join(market, "plugin", "cli.mjs")}" off`, description: "x" }]]);
  check(alone.sent.includes("Only the user can run this"), "Claude can't turn it off itself", alone.sent);

  // Approve a rule
  const propose = `mcp__plugin_${BIN}_${BIN}__propose`;
  const proposed = await session("always write dates as 2026-01-31", [["ToolSearch", { query: `select:${propose}` }], [propose, { kind: "rule", title: "Dates", text: "Write dates as 2026-01-31.", quote: "always write dates as 2026-01-31" }]]);
  check(proposed.sent.includes("Added to the inbox"), "Claude proposes a rule", proposed.sent);
  const early = await session("hello");
  check(!early.sent.includes("Write dates as 2026-01-31."), "It isn't loaded before it is approved");
  const review = await typed(await lineFrom("review"), "a\n");
  check(review.status === 0 && /Saved as R-001/.test(review.out), "A person approves it in the terminal", review.out);
  const after = await session("hello");
  check(after.sent.includes("Write dates as 2026-01-31."), "The next session loads it", after.out);

  // Turn off
  const off = await typed(await lineFrom("off"), "y\n");
  check(off.status === 0, "The line turns it off", off.out);
  const then = await session("hello", [["Bash", { command: "git branch -D main", description: "x" }]]);
  check(!then.sent.includes(blocked) && then.left === 0, "The gate no longer answers");
  check(!then.sent.includes("Write dates as 2026-01-31."), "The rule isn't loaded any more");
  const left = changes(before, files(project, notGit));
  check(left.length === 0, `The project is as it was, apart from ${store}/`, left.join("\n"));

  // Uninstall
  for (const a of [["uninstall", `${BIN}@${MARKET}`], ["marketplace", "remove", MARKET]]) {
    const r = await runClaude("plugin", ...a);
    check(r.status === 0, `claude plugin ${a.slice(0, -1).join(" ")}`, r.out);
  }
  const last = await session("hello", [["Bash", { command: "echo fine > ran.txt", description: "x" }]]);
  check(last.status === 0 && existsSync(join(project, "ran.txt")), "Claude Code works without it", last.out);
  check(!last.sent.includes(`${BIN}:`) && !last.sent.includes(`mcp__plugin_${BIN}`), "Nothing of it reaches Claude any more");
  const settings = JSON.parse(readFileSync(join(config, "settings.json"), "utf-8"));
  const same = Object.keys(own).every((k) => JSON.stringify(settings[k]) === JSON.stringify(own[k]));
  check(same && !JSON.stringify(settings).includes(BIN), "The user's settings are as they were", JSON.stringify(settings));

  const rest = Object.keys(files(home)).filter((f) => !f.endsWith("/") && !f.startsWith(".claude/projects/") && [BIN, MARKET].some((n) => f.includes(n) || readFileSync(join(home, f)).includes(n)));
  // Claude Code marks its copy of a removed plugin as unused but leaves it, and keeps its own logs.
  const its = [".claude/plugins/cache/", ".claude/.claude.json", "Library/Caches/claude-cli-nodejs/", ".cache/claude-cli-nodejs/", "AppData/Local/claude-cli-nodejs/"];
  const other = rest.filter((f) => !f.startsWith(`${store}/`) && !its.some((p) => f.startsWith(p)));
  check(other.length === 0, `Only ~/${store}/ and Claude Code's own cache and logs are left in the home folder`, other.join("\n"));
  console.log(`\nFor the user to delete: ${rest.filter((f) => f.startsWith(`${store}/`)).map((f) => `~/${f}`).join(", ") || "nothing"}, and ${store}/ in the project`);
} finally {
  standIn.close();
  standIn.closeAllConnections();
  if (process.argv.includes("--keep")) console.log(`\nKept: ${root}`);
  else rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
console.log(failed ? `\n${failed} checks failed.` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
