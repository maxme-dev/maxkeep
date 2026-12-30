/**
 * the app CLI - init, review and management commands.
 *
 * Commands:
 *   <bin> init [path]    - Turn the app on for a project
 *   <bin> serve           - Start MCP server (stdio, used by .mcp.json)
 *   <bin> status [path]   - Show project status
 *   <bin> hook <name> <json> - Run hook (session-start, pre-tool-use, post-tool-use, session-end,
 *                           instructions-loaded)
 */

import { isOn, projectAt, whyNotOn } from "./storage/turned-on.js";
import { stableNodePath } from "./utils/node-path.js";
import { checkLogin } from "./utils/login-check.js";
import { noModelRuns, USE_PLUGIN } from "./utils/no-model-runs.js";
import { BIN, FILES, MCP_SERVER, OLD_BIN, PRODUCT, STORAGE_DIR } from "./brand.js";
import { homedir } from "node:os";
import { resolve, join } from "node:path";
import { writeFileSync, existsSync, readFileSync, mkdirSync } from "node:fs";
import { statusTool } from "./tools/status.js";
import { detectWorkspace } from "./utils/workspace-detector.js";
import type { AuthMode, IdeKind } from "./types.js";
import { APP_VERSION } from "./types.js";
import { EventEmitter, setMaxListeners as setMaxEventTargetListeners } from "node:events";
import { howTo, howToIn, needsPerson, terminalLine } from "./utils/how-to-run.js";
import { isPluginCopy } from "./setup/one-install.js";

// Suppress Node's MaxListenersExceededWarning that occasionally fires when
// claude-agent-sdk attaches several abort-signal listeners during long LLM
// runs (an audit starts one per session). Default cap of 10 is too
// low for our usage. Three knobs to cover both EventTarget and EventEmitter
// limits across the SDK call paths:
process.setMaxListeners(50);
setMaxEventTargetListeners(50);              // EventTarget default for new instances
EventEmitter.defaultMaxListeners = 50;       // legacy EventEmitter default

const args = process.argv.slice(2);
const command = args[0];

if (command === "--version" || command === "-v") {
  console.log(APP_VERSION);
  process.exit(0);
}

/** Stop, saying how to fix it, unless model runs can sign in. */
async function requireLogin(): Promise<void> {
  const login = await checkLogin();
  if (login.state === "failed") {
    console.error(`\nError: ${login.detail}\n${login.fix}\n`);
    process.exit(1);
  }
  if (login.state === "unknown") console.error(`Warning: ${login.detail} Trying anyway.`);
  else console.log(`  Sign-in: ${login.detail}`);
}

/**
 * Build a shell-portable hook command: `"<node>" "<self>" hook <name>
 * --workspace "<project>"`. Using the absolute node binary and the
 * <bin> entry file makes the command independent of PATH, so hooks
 * fire reliably even when the `<bin>`/`<bin>.cmd` wrapper
 * is not on the session PATH (common on Windows). Quoting every segment
 * lets Claude Code hand the string to `sh -c` or `cmd.exe /c` without
 * word-splitting on spaces.
 */
function buildHookCommand(hookName: string, projectPath: string): string {
  const nodeExec = stableNodePath();
  const self = resolve(process.argv[1] ?? BIN);
  const q = (s: string) => `"${s}"`;
  return `${q(nodeExec)} ${q(self)} hook ${hookName} --workspace ${q(projectPath)}`;
}

/**
 * MCP server launch spec for config writers that need an absolute,
 * PATH-independent command (Codex's config.toml — Codex launched from the
 * IDE extension or the desktop app does not necessarily see the login
 * shell's PATH). Same ingredients as buildHookCommand(): the running node
 * binary plus the running <bin> entry file.
 */
function buildServeCommand(): { command: string; args: string[] } {
  return { command: stableNodePath(), args: [resolve(process.argv[1] ?? BIN), "serve"] };
}

/** Adds our server to the project's .mcp.json. The file's other servers stay. */
function writeMcpJson(projectPath: string): void {
  const path = join(projectPath, ".mcp.json");
  let config: Record<string, any> = {};
  const raw = existsSync(path) ? readFileSync(path, "utf-8") : "";
  if (raw.trim()) {
    try {
      config = JSON.parse(raw);
    } catch (err) {
      console.error(`  .mcp.json: SKIPPED, it is not valid JSON (${(err as Error).message}). Fix it, then run init again.`);
      return;
    }
  }
  if (config.mcpServers?.[OLD_BIN]?.command === OLD_BIN) delete config.mcpServers[OLD_BIN];
  config.mcpServers = { ...config.mcpServers, [MCP_SERVER]: { command: BIN, args: ["serve"] } };
  writeFileSync(path, JSON.stringify(config, null, 2) + "\n");
  console.log("  .mcp.json: server added");
}

function usage(): void {
  console.log(`${PRODUCT} - Persistent memory, decisions, and safety guardrails for Claude Code

Usage${isPluginCopy() ? `, with ${terminalLine("").trim()} in place of ${BIN}` : ""}:
  ${BIN} init [path] [--ide=<claude-code|cursor|codex>]
                                                Turn ${PRODUCT} on for a project. Starts with no
                                                rules and runs no model. (setup does the same)
  ${BIN} serve                               Start MCP server (stdio transport)
  ${BIN} self-test                           Run local healthcheck (storage write,
                                                hook parse, MCP boot). Exits 0 on
                                                pass, 1 on any failure. Use in CI or
                                                from terminal when debugging install.
  ${BIN} status [path]                       Show project status
  ${BIN} --version | -v                      Print the installed version

  ${BIN} config                              Show every setting and where it comes from
  ${BIN} config get <key>                    Show one setting
  ${BIN} config set [--user] <key> <value>   Change a setting for this project, or with
                                                --user for all projects (~/${STORAGE_DIR}/config.yaml).

${noModelRuns() ? "" : `  ${BIN} auth                                Re-detect and choose auth mode
                                                (subscription / api_key / cursor_sdk)
  ${BIN} auth status                         Show current auth mode + detected options
  ${BIN} auth use <subscription|api_key|cursor_sdk>
                                                Set auth mode non-interactively
`}  ${BIN} cleanup legacy-artifacts [--dry-run]   Remove pre-PR#7 sessions/logs
  ${BIN} cleanup decisions-normalize [--dry-run]   Add status:active to decisions
${noModelRuns() ? "" : `  ${BIN} propose <session.jsonl> --out <file> [--model <name>]
                                                Read one session and propose entries (saves nothing)
  ${BIN} dream [path] [--limit <n>] [--budget <usd>] [--model <name>]
                                                Read the queued sessions and add proposals to the inbox
  ${BIN} import echomem <export.json> [--model <name>]
                                                Propose the preferences and lessons in an EchoMem
                                                export, and keep the rest for searching
`}  ${BIN} review [path]                       Accept, edit or reject the proposals in the inbox
  ${BIN} rules [path]                        List the approved rules: where each applies, why it is
                                                there, and when Claude last loaded it
  ${BIN} rules <ID> [path]                   One rule: its quote, history, loads and files
  ${BIN} personal [on|off|review]             Your own preferences and lessons, for every project:
                                                show them, load them or stop loading them, or go
                                                through the proposals that belong to no project
  ${BIN} automatic [on|off] [path]           Add rules from what you say without asking, and
                                                show them at the start of the next session
  ${BIN} reminders [on|off]                  The line at the start of a session about what waits
                                                for you, at most once a day
  ${BIN} trust [path]                        Let a project's own ${STORAGE_DIR}/ count, for one that you
                                                cloned. Shows what is in it and asks first
  ${BIN} off [path]                          Turn ${PRODUCT} off for a project: removes the hooks
                                                and rule files, keeps the approved rules
  ${BIN} check [path]                        Check that the rule files still match the approved
                                                rules. Exits 1 if not. Needs no login, for CI
  ${BIN} log [path] [--limit <n>]            Which rules loaded, and what the safety gate
                                                blocked or asked about, newest first
  ${BIN} retire <ID> [path]                  Take out one rule. Shows it and asks why; the
                                                original stays in the archive
  ${BIN} hook test "<command>"                Show what the safety gate would answer. Runs nothing
${noModelRuns() ? "" : `  ${BIN} audit-kb [path] [--all-repos]       Look for outdated, double or unclear entries and
                                                propose changes. Changes nothing itself
`}  ${BIN} stats [path]                        Worklog statistics (sessions, costs, safety blocks)
  ${BIN} help                                Show this help

After init, run 'claude' as usual.`);
}

/** One event from the app. It writes nothing where the app isn't turned on, or where it has nothing to say. */
async function runHook(hookName: string, ide: IdeKind, workspacePath: string | undefined, sent: unknown): Promise<void> {
  if (hookName === "user-prompt") {
    const { runUserPromptHook } = await import("./hooks/user-prompt.js");
    runUserPromptHook(sent);
    return;
  }
  if (!workspacePath && ide !== "claude-code") {
    const { foldersOf } = await import("./hooks/hook-input.js");
    workspacePath = foldersOf(sent).map(projectAt).find((p) => p !== null) ?? undefined;
    if (!workspacePath) return;
  }
  // From the plugin, which runs in every project.
  if (!workspacePath) {
    workspacePath = projectAt(process.env.CLAUDE_PROJECT_DIR || process.cwd()) ?? undefined;
    if (!workspacePath) return;
    const { EVENT_OF, settingsHookRuns } = await import("./setup/one-install.js");
    if (EVENT_OF[hookName] && settingsHookRuns(EVENT_OF[hookName], hookName, process.env.CLAUDE_PROJECT_DIR || workspacePath)) return;
  }

  if (hookName === "pre-tool-use") {
    const { runPreToolUseHook } = await import("./hooks/pre-tool-use.js");
    await runPreToolUseHook(workspacePath, ide);
  } else if (hookName === "post-tool-use") {
    const { runPostToolUseHook } = await import("./hooks/post-tool-use.js");
    await runPostToolUseHook(workspacePath, ide);
  } else if (hookName === "session-end") {
    const { runSessionEndHook } = await import("./hooks/session-end.js");
    await runSessionEndHook(workspacePath, ide);
  } else if (hookName === "instructions-loaded") {
    const { runInstructionsLoadedHook } = await import("./hooks/instructions-loaded.js");
    await runInstructionsLoadedHook();
  } else if (hookName === "session-start") {
    const { runSessionStartHook } = await import("./hooks/session-start.js");
    runSessionStartHook(workspacePath, ide);
  }
}

/** The commands that start a model. */
const RUNS_A_MODEL = new Set(["dream", "propose", "audit-kb", "auth", "import"]);

async function main() {
  if (RUNS_A_MODEL.has(command) && noModelRuns()) { console.error(command === "import" ? "This version starts no model runs of its own, so it can't import." : USE_PLUGIN); process.exit(1); }
  switch (command) {
    case "init":
    case "setup": {
      const { parseIdeFlag } = await import("./utils/ide-detect.js");
      const usageLine = `Usage: ${BIN} init [path] [--plugin] [--ide=<claude-code|cursor|codex>]`;
      const paths: string[] = [];
      const { pluginIsOn } = await import("./setup/one-install.js");
      let plugin = isPluginCopy();
      let ideGiven = false;
      for (let i = 1; i < args.length; i++) {
        const a = args[i];
        if (a === "--help" || a === "-h") { usage(); process.exit(0); }
        if (a === "--plugin") plugin = true;
        else if (a === "--ide") { ideGiven = true; i++; }
        else if (a.startsWith("--ide=")) ideGiven = true;
        else if (a.startsWith("-")) { console.error(`Error: unknown option: ${a}\n${usageLine}`); process.exit(2); }
        else paths.push(a);
      }
      const ide = parseIdeFlag(args) ?? (ideGiven ? undefined : "claude-code");
      if (!ide || paths.length > 1) { console.error(usageLine); process.exit(2); }
      if (plugin && ide !== "claude-code") { console.error(`Error: --ide=${ide} doesn't work with the plugin.`); process.exit(2); }
      if (ide === "claude-code" && pluginIsOn()) plugin = true; // it brings the same hooks and tools
      const projectPath = resolve(paths[0] ?? ".");
      if (!existsSync(projectPath)) { console.error(`Error: path does not exist: ${projectPath}`); process.exit(2); }

      if (command === "setup") console.log(`\`${BIN} setup\` is now \`${BIN} init\`. It starts with no rules and runs no model.`);
      const { initProject, offerCleanUp } = await import("./tools/init.js");
      let state = initProject(projectPath);
      if (state === "untrusted") {
        const { askToTrust } = await import("./tools/trust.js");
        const { askLine } = await import("./utils/terminal.js");
        if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error(`${whyNotOn(projectPath)}\nNothing was changed.`); process.exit(1); }
        if (!await askToTrust(projectPath, { ask: askLine, print: (text) => console.log(text) })) process.exit(1);
        state = initProject(projectPath);
      }
      const created = state === "new";
      console.log(created ? `${PRODUCT} is turned on in ${projectPath}, with no rules.` : `${PRODUCT} is ${state === "again" ? "turned on again" : "already turned on"} in ${projectPath}. Its entries and settings stay as they are.`);
      if (created) console.log(`  ${STORAGE_DIR}/config.yaml: created`);

      if (plugin) {
        console.log("  Hooks and tools: from the plugin");
      } else {
        // Cursor reads .mcp.json too, so it is written for every editor.
        writeMcpJson(projectPath);
        if (ide === "cursor") {
          const { writeCursorMcpJson, writeCursorHooksJson, writeCursorRulesMdc } = await import("./setup/cursor-writers.js");
          writeCursorMcpJson(projectPath, buildServeCommand());
          writeCursorHooksJson(projectPath, buildHookCommand);
          writeCursorRulesMdc(projectPath, false);
          console.log(`  .cursor/: mcp.json, hooks.json and rules/${FILES}.mdc written`);
        } else if (ide === "codex") {
          const { writeCodexConfigToml, writeCodexHooksJson } = await import("./setup/codex-writers.js");
          writeCodexConfigToml(projectPath, buildServeCommand());
          writeCodexHooksJson(projectPath, buildHookCommand);
          console.log("  .codex/: config.toml and hooks.json written");
        } else {
          const { installUserHooks, launcherPath, otherSettings, userSettingsPath } = await import("./setup/user-hooks.js");
          const { removeProjectHooks } = await import("./tools/off.js");
          try {
            const added = installUserHooks(process.argv[1] ?? BIN);
            console.log(`  ${userSettingsPath()}: ${added ? "hooks added, for all projects. They do nothing where this is not turned on" : "hooks are there already"}`);
            if (added) console.log(`  ${launcherPath()}: what those hooks start`);
            const other = otherSettings();
            if (added && other) console.log(`  ${other}: no hooks here. Sessions started without CLAUDE_CONFIG_DIR use this file, and have no safety gate`);
            if (removeProjectHooks(projectPath)) console.log("  .claude/settings.json: older hooks removed from this project");
          } catch (err) {
            console.error(`  Hooks: NOT ADDED. ${(err as Error).message}`);
            process.exitCode = 1;
          }
        }
      }
      const { updateRuleFiles } = await import("./entries/rule-files.js");
      updateRuleFiles(projectPath, (text) => console.log(text));
      if (created) console.log(`  ${STORAGE_DIR}/.gitignore: created, so that git leaves out the working files`);
      const { gitMismatch } = await import("./storage/git-share.js");
      const mismatch = gitMismatch(projectPath);
      if (mismatch) console.log(`\n${mismatch}`);

      const { askLine } = await import("./utils/terminal.js");
      const person = process.stdin.isTTY && process.stdout.isTTY;
      await offerCleanUp(projectPath, {
        print: (text) => console.log(text),
        ask: person ? askLine : async () => { console.log(`\nTo remove it, run ${howToIn("init", "in a terminal")}.`); return null; },
      });

      const ws = existsSync(join(projectPath, ".git")) ? null : detectWorkspace(projectPath);
      if (ws && ws.type !== "single") console.log(`\nThis folder holds ${ws.projects.length} projects. Each one is turned on by itself, with \`${howTo("init <path>")}\`.`);

      const { hostApp } = await import("./utils/ide-detect.js");
      if (plugin && hostApp() === "codex") {
        console.log(`\nCodex runs the ${PRODUCT} hooks only after you trust them: type /hooks there. Until then it skips them silently, and nothing is checked.`);
      }
      if (ide === "codex") {
        console.log("\nCodex loads .codex/ only for projects you trust: accept the prompt when it first starts here,");
        console.log(`then run /hooks and trust the four ${PRODUCT} hooks. Until then it skips them silently.`);
      }
      if (created) console.log(`\nStart a new session here. Agents propose rules, and you accept them with \`${howTo("review")}\`.`);
      break;
    }

    case "serve": {
      await import("./server.js");
      break;
    }

    case "self-test": {
      // v0.0.2: local healthcheck for storage / hook adapters / MCP boot.
      // Used by `Show Status` webview indirectly + by power users
      // running the binary from terminal when something looks wrong.
      const { runSelfTest } = await import("./self-test.js");
      const code = await runSelfTest();
      process.exit(code);
    }

    case "status": {
      const projectPath = resolve(args[1] || ".");
      console.log(statusTool(projectPath));
      const { checkForUpdate } = await import("./update-check.js");
      const update = await checkForUpdate();
      if (update) console.log(`\n${update}`);
      break;
    }

    case "hook": {
      const hookName = args[1];
      if (hookName === "test") {
        const line = args.slice(2).join(" ").trim();
        if (!line) { console.error(`Usage: ${BIN} hook test "<command>"`); process.exit(2); }
        const { explainCommand } = await import("./hooks/pre-tool-use.js");
        console.log(explainCommand(line, process.cwd()));
        break;
      }
      // Parse --workspace flag from CLI args
      const wsIdx = args.indexOf("--workspace");
      const workspacePath = wsIdx >= 0 && args[wsIdx + 1] ? args[wsIdx + 1] : undefined;
      // Parse --ide flag from CLI args (defaults to claude-code).
      const { parseIdeFlag } = await import("./utils/ide-detect.js");
      const { ENV } = await import("./brand.js");
      const { peekHookInput } = await import("./hooks/hook-input.js");
      const { detectIdeFromHookStdin, hostApp } = await import("./utils/ide-detect.js");
      const sent = await peekHookInput();
      // Codex and Cursor can run the plugin's hooks too, and don't say so.
      const ide = parseIdeFlag(args) ?? detectIdeFromHookStdin(sent) ?? hostApp();
      process.env[ENV.IDE] = ide;
      await runHook(hookName, ide, workspacePath, sent);
      // Cursor counts silence as a failed hook, and blocks where the hook is set to fail closed.
      // An empty answer has no opinion, so the person's own settings still decide.
      if (ide === "cursor" && hookName === "pre-tool-use" && !process.exitCode) process.stdout.write("{}\n");
      break;
    }

    case "check-init": {
      // The plugin's SessionStart hook. It runs in every folder that is
      // opened, so it says nothing where the app is off. It writes only that it
      // showed the rules that were added automatically, and the day of a reminder.
      const { detectIdeFromHookStdin, hostApp } = await import("./utils/ide-detect.js");
      const { foldersOf, peekHookInput } = await import("./hooks/hook-input.js");
      const sent = process.stdin.isTTY ? undefined : await peekHookInput();
      const app = detectIdeFromHookStdin(sent) ?? hostApp();
      if (app !== "claude-code") {
        const { runSessionStartHook } = await import("./hooks/session-start.js");
        const project = foldersOf(sent).map(projectAt).find((p) => p !== null);
        if (project) runSessionStartHook(project, app);
        break;
      }
      const folder = resolve(args[1] || ".");
      if (!isOn(folder)) break;
      const { continueNotice } = await import("./history/last-session.js");
      const { session_id: current, source } = (sent ?? {}) as Record<string, unknown>;
      let handoff = "";
      try { handoff = continueNotice(folder, typeof current === "string" ? current : undefined); } catch { /* the session starts all the same */ }
      const context = `[${PRODUCT}] Turned on for this project.${handoff && ` ${handoff}`}`;
      let notice: string | null = null;
      // A script has nobody who reads it.
      if (!(process.env.CLAUDE_CODE_ENTRYPOINT ?? "").startsWith("sdk") && existsSync(join(folder, STORAGE_DIR, "automatic"))) {
        const { startNotice } = await import("./audit/automatic.js");
        try { notice = startNotice(folder); } catch { /* the session starts all the same */ }
      }
      if (!(process.env.CLAUDE_CODE_ENTRYPOINT ?? "").startsWith("sdk") && source !== "compact") {
        const { reminder } = await import("./audit/reminder.js");
        try { notice = [notice, reminder(folder)].filter(Boolean).join("\n\n") || null; } catch { /* the same */ }
      }
      // Only the terminal is known to show the notice itself. The Claude app logs it and shows
      // nothing, so there Claude passes it on.
      const pass = notice && process.env.CLAUDE_CODE_ENTRYPOINT !== "cli"
        ? `\nThe app may not show the person the notice below. Start your first reply with it, in the person's language and with nothing left out, then answer their message. It is only news for them: do nothing else about it.\n\n${notice}` : "";
      console.log(notice ? JSON.stringify({ systemMessage: notice, hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context + pass } }) : context);
      break;
    }

    case "dream": {
      // The nightly audit for one project: queue in, inbox out. Memory is not changed.
      const flags = new Map<string, string>();
      const paths: string[] = [];
      for (let i = 1; i < args.length; i++) {
        if (args[i].startsWith("--")) flags.set(args[i], args[++i] ?? "");
        else paths.push(args[i]);
      }
      const number = (flag: string) => (flags.has(flag) ? Number(flags.get(flag) || NaN) : undefined);
      const [limit, budgetUsd] = [number("--limit"), number("--budget")];
      const project = resolve(paths[0] ?? ".");
      const wrong = [...flags.keys()].find((f) => !["--limit", "--budget", "--model"].includes(f));
      if (wrong || paths.length > 1 || [limit, budgetUsd].some((n) => n !== undefined && !(n > 0))) {
        console.error(`Usage: ${BIN} dream [path] [--limit <n>] [--budget <usd>] [--model <name>]`);
        process.exit(2);
      }
      if (!existsSync(join(project, STORAGE_DIR))) { console.error(`${project} has no ${STORAGE_DIR}/ folder. Run \`${howTo("init")}\` there first.`); process.exit(1); }
      { const why = whyNotOn(project); if (why) { console.error(why); process.exit(1); } }
      const { checkLogin } = await import("./utils/login-check.js");
      const login = await checkLogin();
      if (login.state === "failed") { console.error(`${login.detail}\n${login.fix}`); process.exit(1); }
      const { readConfig } = await import("./storage/config.js");
      const { runQueue } = await import("./audit/run-queue.js");
      let report;
      try {
        report = await runQueue(project, { limit, budgetUsd, model: flags.get("--model") || readConfig(project).analyzeModel, log: (line) => console.log(line) });
      } catch (err) { console.error((err as Error).message); process.exit(1); }
      const complete = report.left === 0 && report.failed === 0;
      console.log(`${complete ? "Complete" : "INCOMPLETE"}: ${report.waiting} waiting, ${report.audited} read, ${report.failed} failed, ${report.skipped} skipped, ${report.left} left. ` +
        `${report.proposals} proposals, ${report.dropped} dropped, $${report.costUsd.toFixed(2)}.`);
      if (report.stopped) console.log(`Stopped early: ${report.stopped}.`);
      if (report.proposals) console.log(`To review them: ${howTo("review")}${paths[0] ? ` ${paths[0]}` : ""}`);
      process.exit(complete || limit !== undefined && report.failed === 0 ? 0 : 1);
    }

    case "rules": {
      // One argument is a folder if there is one of that name, and else an id.
      const [first, second] = args.slice(1);
      const isFolder = first !== undefined && !/^[rdgpl]-\d+$/i.test(first) && existsSync(first);
      if (args.length > 3 || args.slice(1).some((a) => a.startsWith("-")) || (second !== undefined && isFolder)) {
        console.error(`Usage: ${BIN} rules [path], or ${BIN} rules <ID> [path]`);
        process.exit(2);
      }
      const id = isFolder ? undefined : first;
      const project = resolve((isFolder ? first : second) ?? ".");
      if (!existsSync(join(project, STORAGE_DIR))) { console.error(`${project} has no ${STORAGE_DIR}/ folder.`); process.exit(1); }
      const { listRules, showRule } = await import("./tools/rules.js");
      const out = id === undefined ? listRules(project) : showRule(project, id);
      if (out === null) { console.error(`There is no rule ${id} here. To see them all: ${howTo("rules")}`); process.exit(1); }
      console.log(out);
      break;
    }
    case "import": {
      const at = args.indexOf("--model");
      const model = at < 0 ? undefined : args[at + 1];
      const rest = args.slice(1).filter((_, i) => at < 0 || (i + 1 !== at && i + 1 !== at + 1));
      if (rest[0] !== "echomem" || rest.length !== 2 || rest[1].startsWith("-") || (at >= 0 && !model)) { console.error(`Usage: ${BIN} import echomem <export.json> [--model <name>]`); process.exit(2); }
      const login = await checkLogin();
      if (login.state === "failed") { console.error(`${login.detail}\n${login.fix}`); process.exit(1); }
      const { readConfig } = await import("./storage/config.js");
      const { importEchomem } = await import("./audit/import-echomem.js");
      try {
        console.log("Reading the export. This takes a minute or so.");
        const r = await importEchomem(resolve(rest[1]), { model: model ?? readConfig(homedir()).analyzeModel });
        for (const p of r.proposed) console.log(`  ${p.kind}: ${p.title}`);
        for (const d of r.dropped) console.log(`  left out: ${d.title} (${d.reason})`);
        console.log(`${r.read} memories read, ${r.proposed.length} proposed, $${r.costUsd.toFixed(2)}. Nothing is in force until you accept it.`);
        if (r.proposed.length) console.log(`To review them: ${howTo("personal review")}`);
      } catch (err) { console.error((err as Error).message); process.exit(1); }
      break;
    }
    case "personal": {
      const sub = args[1];
      if (args.length > 2 || (sub !== undefined && !["on", "off", "review"].includes(sub))) { console.error(`Usage: ${BIN} personal [on|off|review]`); process.exit(2); }
      const { personalStatus, reviewPersonal, turnPersonal } = await import("./tools/personal.js");
      const print = (text: string) => console.log(text);
      if (sub === undefined) { print(personalStatus()); break; }
      // For a person only: it changes what every project gets.
      if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error(needsPerson(`personal ${sub}`)); process.exit(1); }
      if (sub === "review") {
        const { askLine, editText } = await import("./utils/terminal.js");
        await reviewPersonal({ ask: askLine, edit: editText, print });
      } else turnPersonal(sub === "on", print);
      break;
    }
    case "automatic": {
      const sub = args[1];
      if (args.length > 3 || (sub !== undefined && !["on", "off"].includes(sub))) { console.error(`Usage: ${BIN} automatic [on|off] [path]`); process.exit(2); }
      const project = resolve(args[2] ?? ".");
      if (!existsSync(join(project, STORAGE_DIR))) { console.error(`${project} has no ${STORAGE_DIR}/ folder. Run \`${howTo("init")}\` there first.`); process.exit(1); }
      { const why = whyNotOn(project); if (why) { console.error(why); process.exit(1); } }
      const { automaticStatus } = await import("./audit/automatic.js");
      if (sub !== undefined) {
        // For a person only: from then on, rules count without their approval.
        if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error(needsPerson(`automatic ${sub}`)); process.exit(1); }
        const { setAutomatic } = await import("./storage/automatic-switch.js");
        setAutomatic(project, sub === "on");
      }
      console.log(automaticStatus(project));
      break;
    }
    case "reminders": {
      const sub = args[1];
      if (args.length > 2 || (sub !== undefined && !["on", "off"].includes(sub))) { console.error(`Usage: ${BIN} reminders [on|off]`); process.exit(2); }
      const { remindersStatus, setReminders } = await import("./storage/reminders-switch.js");
      if (sub !== undefined) {
        // It is about what the person sees, so an agent doesn't decide it.
        if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error(needsPerson(`reminders ${sub}`)); process.exit(1); }
        setReminders(sub === "on");
      }
      console.log(remindersStatus());
      break;
    }
    case "trust": {
      // For a person only: it lets the project's own gate rules count.
      if (args.length > 2 || args[1]?.startsWith("-")) { console.error(`Usage: ${BIN} trust [path]`); process.exit(2); }
      const project = resolve(args[1] ?? ".");
      if (!existsSync(join(project, STORAGE_DIR))) { console.error(`${project} has no ${STORAGE_DIR}/ folder, so there is nothing to trust. To turn ${PRODUCT} on there: ${howTo("init")}`); process.exit(1); }
      if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error(needsPerson("trust")); process.exit(1); }
      const { askToTrust } = await import("./tools/trust.js");
      const { askLine } = await import("./utils/terminal.js");
      if (!await askToTrust(project, { ask: askLine, print: (text) => console.log(text) })) process.exit(1);
      console.log(`To add the hooks and tools, if you haven't yet: ${howTo("init")}`);
      break;
    }
    case "off": {
      // For a person only: it stops the safety gate.
      if (args.length > 2 || args[1]?.startsWith("-")) { console.error(`Usage: ${BIN} off [path]`); process.exit(2); }
      const project = resolve(args[1] ?? ".");
      if (!existsSync(join(project, STORAGE_DIR))) { console.error(`${project} has no ${STORAGE_DIR}/ folder.`); process.exit(1); }
      if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error(needsPerson("off")); process.exit(1); }
      const { turnOff } = await import("./tools/off.js");
      if (!turnOff(project, (text) => console.log(text))) process.exitCode = 1;
      break;
    }
    case "check": {
      if (args.length > 2 || args[1]?.startsWith("-")) { console.error(`Usage: ${BIN} check [path]`); process.exit(2); }
      const project = resolve(args[1] ?? ".");
      if (!existsSync(join(project, STORAGE_DIR))) { console.error(`${project} has no ${STORAGE_DIR}/ folder.`); process.exit(1); }
      const { checkRules } = await import("./tools/check.js");
      const { ok, text } = checkRules(project);
      console.log(text);
      if (!ok) process.exitCode = 1;
      break;
    }
    case "log": {
      const rest = args.slice(1);
      const at = rest.indexOf("--limit");
      const limit = at < 0 ? undefined : Number(rest.splice(at, 2)[1]);
      if (rest.length > 1 || rest.some((a) => a.startsWith("-")) || (limit !== undefined && !(Number.isInteger(limit) && limit > 0))) {
        console.error(`Usage: ${BIN} log [path] [--limit <n>]`);
        process.exit(2);
      }
      const project = resolve(rest[0] ?? ".");
      if (!existsSync(join(project, STORAGE_DIR))) { console.error(`${project} has no ${STORAGE_DIR}/ folder.`); process.exit(1); }
      const { showLog } = await import("./tools/log.js");
      console.log(showLog(project, limit));
      break;
    }
    case "retire": {
      // For a person only, like review.
      const [id, folder] = args.slice(1);
      if (!id || args.length > 3 || args.slice(1).some((a) => a.startsWith("-"))) { console.error(`Usage: ${BIN} retire <ID> [path]`); process.exit(2); }
      const project = resolve(folder ?? ".");
      if (!existsSync(join(project, STORAGE_DIR))) { console.error(`${project} has no ${STORAGE_DIR}/ folder.`); process.exit(1); }
      { const why = whyNotOn(project); if (why) { console.error(why); process.exit(1); } }
      if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error(needsPerson("retire")); process.exit(1); }
      const { retireRule } = await import("./tools/retire.js");
      const { askLine } = await import("./utils/terminal.js");
      try {
        await retireRule(project, id, { ask: askLine, print: (text) => console.log(text) });
      } catch (err) { console.error((err as Error).message); process.exit(1); }
      break;
    }
    case "review": {
      // Only a person may approve. The gate blocks agents from this command,
      // and without a terminal there is no person to ask.
      const wrong = args.slice(1).some((a) => a.startsWith("-")) || args.length > 2;
      if (wrong) { console.error(`Usage: ${BIN} review [path]`); process.exit(2); }
      const project = resolve(args[1] ?? ".");
      if (!existsSync(join(project, STORAGE_DIR))) { console.error(`${project} has no ${STORAGE_DIR}/ folder.`); process.exit(1); }
      { const why = whyNotOn(project); if (why) { console.error(why); process.exit(1); } }
      if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error(needsPerson("review")); process.exit(1); }
      const { reviewInbox, waitingProposals } = await import("./audit/review.js");
      const { convertOlder, olderEntries } = await import("./audit/convert.js");
      const { askLine, editText } = await import("./utils/terminal.js");
      const { updateRuleFiles } = await import("./entries/rule-files.js");
      const io = { ask: askLine, edit: editText, print: (text: string) => console.log(text) };
      updateRuleFiles(project, io.print); // entries may have been changed by hand, or have run out
      const waiting = waitingProposals(project).length > 0;
      const own = waitingProposals(homedir()).length;
      if (own) console.log(`${own} ${own === 1 ? "proposal is" : "proposals are"} for every project and not in this review: ${howTo("personal review")}`);
      const { lookInTerminal, toLookAt } = await import("./audit/automatic.js");
      const added = toLookAt(project).length > 0;
      if (added && (await lookInTerminal(project, io)).stopped) break;
      if (added && !waiting && olderEntries(project).length === 0) break;
      if (!waiting && olderEntries(project).length === 0) { console.log("Nothing to review."); break; }
      if (waiting) {
        const r = await reviewInbox(project, io);
        console.log(`\n${r.accepted} accepted, ${r.rejected} rejected, ${r.left} still waiting.`);
        if (r.stopped) break;
      }
      const c = await convertOlder(project, io);
      if (c.converted || c.retired) console.log(`\n${c.converted} converted, ${c.retired} retired, ${c.left} still in the older format.`);
      break;
    }

    case "propose": {
      // One session in, proposals out. Reads the session file and writes only --out.
      const value = (flag: string) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
      const [transcript, out] = [args[1], value("--out")];
      if (!transcript || transcript.startsWith("--") || !out) {
        console.error(`Usage: ${BIN} propose <session.jsonl> --out <proposals.json> [--model <name>]`);
        process.exit(2);
      }
      const { checkLogin } = await import("./utils/login-check.js");
      const login = await checkLogin();
      if (login.state === "failed") { console.error(`${login.detail}\n${login.fix}`); process.exit(1); }
      const { auditSession } = await import("./audit/audit-session.js");
      const audit = await auditSession(resolve(transcript), { model: value("--model") });
      writeFileSync(resolve(out), JSON.stringify(audit, null, 2) + "\n", { mode: 0o600 });
      console.log(`${audit.kept.length} proposals, ${audit.dropped.length} dropped, $${audit.costUsd.toFixed(2)}`);
      break;
    }

    case "cleanup": {
      const subCommand = args[1];
      const dryRun = args.includes("--dry-run");
      // Path is the first non-flag arg after subCommand, or "."
      const pathArg = args.slice(2).find(a => !a.startsWith("--"));
      const projectPath = resolve(pathArg || ".");

      if (subCommand === "legacy-artifacts") {
        const { cleanupLegacyArtifacts } = await import("./tools/cleanup.js");
        console.log(`Cleaning legacy artifacts in ${projectPath}${dryRun ? " (dry run)" : ""}...`);
        const result = cleanupLegacyArtifacts(projectPath, { dryRun, onProgress: console.log });
        console.log(`\nSummary: ${result.sessionsDeleted} sessions, ${result.auditLogsDeleted} audit logs, ${result.legacyDirsRemoved.length} legacy dirs`);
        if (result.backupPath) console.log(`Backup: ${result.backupPath}`);
      } else if (subCommand === "decisions-normalize") {
        const { normalizeDecisions } = await import("./tools/cleanup.js");
        console.log(`Normalizing decisions in ${projectPath}${dryRun ? " (dry run)" : ""}...`);
        const result = normalizeDecisions(projectPath, { dryRun, onProgress: console.log });
        console.log(`\nSummary: ${result.filesUpdated} updated, ${result.filesSkipped} skipped, ${result.locations} locations`);
      } else {
        console.error(`Unknown cleanup subcommand: ${subCommand}`);
        console.error("Available: legacy-artifacts, decisions-normalize");
        process.exit(1);
      }
      break;
    }

    case "audit-kb": {
      const paths = args.slice(1).filter((a) => a !== "--all-repos");
      if (paths.length > 1 || paths[0]?.startsWith("-")) { console.error(`Usage: ${BIN} audit-kb [path] [--all-repos]`); process.exit(2); }
      const root = resolve(paths[0] ?? ".");
      const all = args.includes("--all-repos") ? [...new Set([root, ...detectWorkspace(root).projects.map((p) => resolve(root, p.path))])].filter((p) => isOn(p)) : [root];
      if (all.length === 0) { console.error(`${PRODUCT} isn't turned on in ${root} or a project in it.`); process.exit(1); }
      { const why = args.includes("--all-repos") ? null : whyNotOn(root); if (why) { console.error(why); process.exit(1); } }
      await requireLogin();
      const { runKbAudit } = await import("./agents/kb-auditor.js");
      const { readConfig } = await import("./storage/config.js");
      for (const project of all) {
        try {
          const r = await runKbAudit(project, { model: readConfig(project).auditorModel });
          console.log(`${project}: ${r.entries} entries checked, ${r.added} proposals, $${r.costUsd.toFixed(2)}. Nothing was changed.`);
          for (const n of r.notAdded) console.log(`  Not proposed: ${n}`);
          if (r.added) console.log(`  To review them: ${howTo("review")} ${project}`);
        } catch (err) { console.error(`${project}: ${(err as Error).message}`); process.exitCode = 1; }
      }
      break;
    }

    case "stats": {
      const statsPath = resolve(args[1] || ".");
      const { worklogStats } = await import("./storage/worklog.js");
      const s = worklogStats(statsPath);
      console.log(`${PRODUCT} Stats for ${statsPath}\n`);
      console.log(`Sessions:      ${s.totalSessions}`);
      console.log(`Audits:        ${s.totalAudits}`);
      console.log(`Total cost:    $${s.totalCostUsd.toFixed(2)}`);
      console.log(`Safety blocks: ${s.safetyBlocks.length}`);
      if (s.safetyBlocks.length > 0) {
        console.log(`\nRecent safety blocks:`);
        for (const b of s.safetyBlocks.slice(0, 10)) {
          const ts = b.timestamp.replace("T", " ").slice(0, 19);
          console.log(`  [${ts}] ${b.tool}: ${b.target.slice(0, 60)} - ${b.reason}`);
        }
      }
      if (s.recentErrors.length > 0) {
        console.log(`\nRecent errors:`);
        for (const e of s.recentErrors.slice(0, 5)) {
          const ts = e.timestamp.replace("T", " ").slice(0, 19);
          console.log(`  [${ts}] ${e.error.slice(0, 100)}`);
        }
      }
      break;
    }

    case "auth": {
      const { runAuth } = await import("./tools/auth.js");
      await runAuth(args.slice(1));
      break;
    }

    case "config": {
      // <bin> config                       every setting and where it comes from
      // <bin> config get <key>
      // <bin> config set [--user] <key> <value>
      const { CONFIG_KEYS, ConfigError, resolveConfig, setConfig, userConfigPath, configPath, configExists, configValue } =
        await import("./storage/config.js");
      const user = args.includes("--user");
      const [sub, key, value] = args.slice(1).filter((a) => a !== "--user");
      const projectPath = resolve(".");
      const fail = (msg: string): never => { console.error(msg); process.exit(1); };

      try {
        if (sub === undefined || sub === "list") {
          const { config, sources } = resolveConfig(projectPath);
          for (const k of CONFIG_KEYS) console.log(`${k} = ${configValue(config, k)}  (${sources[k]})`);
          console.log(`\nYours:   ${userConfigPath()}\nProject: ${configPath(projectPath)}`);
        } else if (sub === "get") {
          if (!key || !CONFIG_KEYS.includes(key)) fail(`usage: ${BIN} config get <${CONFIG_KEYS.join("|")}>`);
          console.log(configValue(resolveConfig(projectPath).config, key));
        } else if (sub === "set") {
          if (!key || value === undefined) fail(`usage: ${BIN} config set [--user] <key> <value>`);
          if (!user && !configExists(projectPath)) {
            fail(`${projectPath} is not turned on. Run \`${howTo("init")}\` first, or add --user to change the setting for all projects.`);
          }
          setConfig(user ? "user" : "project", projectPath, key, value);
          console.log(`Saved ${key} = ${value} in ${user ? userConfigPath() : configPath(projectPath)}`);
          if (key === "git" && configExists(projectPath)) {
            const { applyGitSetting, gitMismatch } = await import("./storage/git-share.js");
            applyGitSetting(projectPath);
            const mismatch = gitMismatch(projectPath);
            if (mismatch) console.log(mismatch);
          }
          if (key === "git" && user) console.log(`Other projects follow at their next \`${howTo("review")}\` or \`${howTo("init")}\`.`);
        } else {
          fail(`usage: ${BIN} config [list | get <key> | set [--user] <key> <value>]`);
        }
      } catch (err) {
        if (err instanceof ConfigError) fail(err.message);
        throw err;
      }
      break;
    }

    case "help":
    case "--help":
    case "-h":
    case undefined: {
      usage();
      break;
    }

    default: {
      console.error(`Unknown command: ${command}`);
      usage();
      process.exit(1);
    }
  }
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  // For a PreToolUse hook only exit code 2 blocks; 1 would let the call through.
  process.exit(process.argv[2] === "hook" && process.argv[3] === "pre-tool-use" ? 2 : 1);
});
