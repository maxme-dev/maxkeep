import {
  left_out
} from "./chunks/chunk-TPU5MFFY.mjs";
import {
  detectWorkspace
} from "./chunks/chunk-CCQ3YCOE.mjs";
import {
  waitingProposals
} from "./chunks/chunk-RYVGP2UE.mjs";
import {
  safetyExists
} from "./chunks/chunk-2WHR6MCM.mjs";
import {
  approvedEntries,
  personalEntries
} from "./chunks/chunk-P5A45SAK.mjs";
import {
  ALWAYS_LIMIT,
  alwaysLoaded,
  personalIsOn,
  readStore,
  sizeOf,
  storeRoot
} from "./chunks/chunk-WNF3V5W2.mjs";
import {
  isOn,
  projectAt,
  whyNotOn
} from "./chunks/chunk-2WDNZVLR.mjs";
import "./chunks/chunk-DACRIX4P.mjs";
import "./chunks/chunk-LEFYAKYC.mjs";
import {
  getLastSession,
  listSessions
} from "./chunks/chunk-DFOMS6PO.mjs";
import "./chunks/chunk-LYLELYCV.mjs";
import "./chunks/chunk-NIKN5KPI.mjs";
import {
  readWorklog
} from "./chunks/chunk-7JWD5WFV.mjs";
import {
  USE_PLUGIN,
  noModelRuns
} from "./chunks/chunk-TOTZBVY5.mjs";
import "./chunks/chunk-JIV6GFMR.mjs";
import {
  APP_VERSION
} from "./chunks/chunk-JZ26DZMD.mjs";
import "./chunks/chunk-LNTKUHOU.mjs";
import {
  howTo,
  howToIn,
  isPluginCopy,
  needsPerson,
  stableNodePath,
  terminalLine
} from "./chunks/chunk-QQWBCUXM.mjs";
import "./chunks/chunk-GWIXZRR5.mjs";
import "./chunks/chunk-LR3JQIFO.mjs";
import "./chunks/chunk-W2VXCJCX.mjs";
import {
  BIN,
  FILES,
  MCP_SERVER,
  OLD_BIN,
  PRODUCT,
  STORAGE_DIR
} from "./chunks/chunk-YAFGQ22W.mjs";
import "./chunks/chunk-KU5ELU4C.mjs";

// src/cli.ts
import { homedir } from "node:os";
import { resolve, join as join2 } from "node:path";
import { writeFileSync, existsSync as existsSync2, readFileSync } from "node:fs";

// src/tools/status.ts
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
function statusTool(projectPath) {
  if (!isOn(projectPath)) {
    const why = existsSync(join(projectPath, STORAGE_DIR)) ? whyNotOn(projectPath) : null;
    return why ?? `${PRODUCT} is not turned on here. Run ${howToIn("init", "in a terminal")} to turn it on.`;
  }
  const all = approvedEntries(projectPath);
  const count = (kind, one, many, old = false) => {
    const n = all.filter((e) => e.kind === kind && !e.entry === old).length;
    return `${n} ${n === 1 ? one : many}`;
  };
  const { problems } = readStore(storeRoot("project", projectPath));
  const safety = safetyExists(projectPath) ? "standard rules and the project's own" : "standard rules";
  const sessions = listSessions(projectPath);
  const lastSession = getLastSession(projectPath);
  const waiting = waitingProposals(projectPath).length;
  const events = readWorklog(projectPath, { limit: 1 });
  const used = alwaysLoaded(projectPath).reduce((n, e) => n + sizeOf(e), 0);
  const lines = [
    `# ${PRODUCT} Status`,
    "",
    `Approved: ${count("rule", "rule", "rules")}, ${count("decision", "decision", "decisions")}, ${count("gotcha", "gotcha", "gotchas")}`,
    ...all.some((e) => !e.entry) ? [`In the older format: ${count("decision", "decision", "decisions", true)}, ${count("memory", "memory", "memories", true)}`] : [],
    ...problems.length ? ["Not in use until you fix the file:", ...problems.map((p) => `  ${relative(projectPath, p.file)}: ${p.problem}`)] : [],
    ...used ? [`Loads in every session: ${used} of ${ALWAYS_LIMIT} characters`] : [],
    `Your own rules, for every project: ${personalIsOn() ? "on" : "off"}, ${personalEntries().length} approved`,
    `Safety: ${safety}`,
    `Sessions: ${sessions.length} total`,
    ...waiting ? [`Inbox: ${waiting} waiting. The user reviews them with ${howToIn("review", "in a terminal")}.`] : []
  ];
  if (lastSession) {
    lines.push(`Last session: ${lastSession.createdAt.slice(0, 19).replace("T", " ")} (${lastSession.filesChanged.length} files changed)`);
  }
  if (events.length > 0) {
    lines.push(`Last event: ${events[0].timestamp.slice(0, 19).replace("T", " ")} (${events[0].type})`);
  }
  return lines.join("\n");
}

// src/cli.ts
import { EventEmitter, setMaxListeners as setMaxEventTargetListeners } from "node:events";
process.setMaxListeners(50);
setMaxEventTargetListeners(50);
EventEmitter.defaultMaxListeners = 50;
var args = process.argv.slice(2);
var command = args[0];
if (command === "--version" || command === "-v") {
  console.log(APP_VERSION);
  process.exit(0);
}
async function requireLogin() {
  const login = await left_out();
  if (login.state === "failed") {
    console.error(`
Error: ${login.detail}
${login.fix}
`);
    process.exit(1);
  }
  if (login.state === "unknown") console.error(`Warning: ${login.detail} Trying anyway.`);
  else console.log(`  Sign-in: ${login.detail}`);
}
function buildHookCommand(hookName, projectPath) {
  const nodeExec = stableNodePath();
  const self = resolve(process.argv[1] ?? BIN);
  const q = (s) => `"${s}"`;
  return `${q(nodeExec)} ${q(self)} hook ${hookName} --workspace ${q(projectPath)}`;
}
function buildServeCommand() {
  return { command: stableNodePath(), args: [resolve(process.argv[1] ?? BIN), "serve"] };
}
function writeMcpJson(projectPath) {
  const path = join2(projectPath, ".mcp.json");
  let config = {};
  const raw = existsSync2(path) ? readFileSync(path, "utf-8") : "";
  if (raw.trim()) {
    try {
      config = JSON.parse(raw);
    } catch (err) {
      console.error(`  .mcp.json: SKIPPED, it is not valid JSON (${err.message}). Fix it, then run init again.`);
      return;
    }
  }
  if (config.mcpServers?.[OLD_BIN]?.command === OLD_BIN) delete config.mcpServers[OLD_BIN];
  config.mcpServers = { ...config.mcpServers, [MCP_SERVER]: { command: BIN, args: ["serve"] } };
  writeFileSync(path, JSON.stringify(config, null, 2) + "\n");
  console.log("  .mcp.json: server added");
}
function usage() {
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
async function runHook(hookName, ide, workspacePath, sent) {
  if (hookName === "user-prompt") {
    const { runUserPromptHook } = await import("./chunks/user-prompt-CNOKSPGY.mjs");
    runUserPromptHook(sent);
    return;
  }
  if (!workspacePath && ide !== "claude-code") {
    const { foldersOf } = await import("./chunks/hook-input-ZGMC2EDG.mjs");
    workspacePath = foldersOf(sent).map(projectAt).find((p) => p !== null) ?? void 0;
    if (!workspacePath) return;
  }
  if (!workspacePath) {
    workspacePath = projectAt(process.env.CLAUDE_PROJECT_DIR || process.cwd()) ?? void 0;
    if (!workspacePath) return;
    const { EVENT_OF, settingsHookRuns } = await import("./chunks/one-install-3LZULDA2.mjs");
    if (EVENT_OF[hookName] && settingsHookRuns(EVENT_OF[hookName], hookName, process.env.CLAUDE_PROJECT_DIR || workspacePath)) return;
  }
  if (hookName === "pre-tool-use") {
    const { runPreToolUseHook } = await import("./chunks/pre-tool-use-TIVSDF3J.mjs");
    await runPreToolUseHook(workspacePath, ide);
  } else if (hookName === "post-tool-use") {
    const { runPostToolUseHook } = await import("./chunks/post-tool-use-IYYLA6JB.mjs");
    await runPostToolUseHook(workspacePath, ide);
  } else if (hookName === "session-end") {
    const { runSessionEndHook } = await import("./chunks/session-end-I6OCC73W.mjs");
    await runSessionEndHook(workspacePath, ide);
  } else if (hookName === "instructions-loaded") {
    const { runInstructionsLoadedHook } = await import("./chunks/instructions-loaded-RQ7FOPOR.mjs");
    await runInstructionsLoadedHook();
  } else if (hookName === "session-start") {
    const { runSessionStartHook } = await import("./chunks/session-start-P3XDKUAM.mjs");
    runSessionStartHook(workspacePath, ide);
  }
}
var RUNS_A_MODEL = /* @__PURE__ */ new Set(["dream", "propose", "audit-kb", "auth", "import"]);
async function main() {
  if (RUNS_A_MODEL.has(command) && noModelRuns()) {
    console.error(command === "import" ? "This version starts no model runs of its own, so it can't import." : USE_PLUGIN);
    process.exit(1);
  }
  switch (command) {
    case "init":
    case "setup": {
      const { parseIdeFlag } = await import("./chunks/ide-detect-G2UQUANL.mjs");
      const usageLine = `Usage: ${BIN} init [path] [--plugin] [--ide=<claude-code|cursor|codex>]`;
      const paths = [];
      const { pluginIsOn } = await import("./chunks/one-install-3LZULDA2.mjs");
      let plugin = isPluginCopy();
      let ideGiven = false;
      for (let i = 1; i < args.length; i++) {
        const a = args[i];
        if (a === "--help" || a === "-h") {
          usage();
          process.exit(0);
        }
        if (a === "--plugin") plugin = true;
        else if (a === "--ide") {
          ideGiven = true;
          i++;
        } else if (a.startsWith("--ide=")) ideGiven = true;
        else if (a.startsWith("-")) {
          console.error(`Error: unknown option: ${a}
${usageLine}`);
          process.exit(2);
        } else paths.push(a);
      }
      const ide = parseIdeFlag(args) ?? (ideGiven ? void 0 : "claude-code");
      if (!ide || paths.length > 1) {
        console.error(usageLine);
        process.exit(2);
      }
      if (plugin && ide !== "claude-code") {
        console.error(`Error: --ide=${ide} doesn't work with the plugin.`);
        process.exit(2);
      }
      if (ide === "claude-code" && pluginIsOn()) plugin = true;
      const projectPath = resolve(paths[0] ?? ".");
      if (!existsSync2(projectPath)) {
        console.error(`Error: path does not exist: ${projectPath}`);
        process.exit(2);
      }
      if (command === "setup") console.log(`\`${BIN} setup\` is now \`${BIN} init\`. It starts with no rules and runs no model.`);
      const { initProject, offerCleanUp } = await import("./chunks/init-FPU6G7XQ.mjs");
      let state = initProject(projectPath);
      if (state === "untrusted") {
        const { askToTrust } = await import("./chunks/trust-ALHBHNS2.mjs");
        const { askLine: askLine2 } = await import("./chunks/terminal-3RSS3JTU.mjs");
        if (!process.stdin.isTTY || !process.stdout.isTTY) {
          console.error(`${whyNotOn(projectPath)}
Nothing was changed.`);
          process.exit(1);
        }
        if (!await askToTrust(projectPath, { ask: askLine2, print: (text) => console.log(text) })) process.exit(1);
        state = initProject(projectPath);
      }
      const created = state === "new";
      console.log(created ? `${PRODUCT} is turned on in ${projectPath}, with no rules.` : `${PRODUCT} is ${state === "again" ? "turned on again" : "already turned on"} in ${projectPath}. Its entries and settings stay as they are.`);
      if (created) console.log(`  ${STORAGE_DIR}/config.yaml: created`);
      if (plugin) {
        console.log("  Hooks and tools: from the plugin");
      } else {
        writeMcpJson(projectPath);
        if (ide === "cursor") {
          const { writeCursorMcpJson, writeCursorHooksJson, writeCursorRulesMdc } = await import("./chunks/cursor-writers-C4UTKKKP.mjs");
          writeCursorMcpJson(projectPath, buildServeCommand());
          writeCursorHooksJson(projectPath, buildHookCommand);
          writeCursorRulesMdc(projectPath, false);
          console.log(`  .cursor/: mcp.json, hooks.json and rules/${FILES}.mdc written`);
        } else if (ide === "codex") {
          const { writeCodexConfigToml, writeCodexHooksJson } = await import("./chunks/codex-writers-X3U3DOCP.mjs");
          writeCodexConfigToml(projectPath, buildServeCommand());
          writeCodexHooksJson(projectPath, buildHookCommand);
          console.log("  .codex/: config.toml and hooks.json written");
        } else {
          const { installUserHooks, launcherPath, otherSettings, userSettingsPath } = await import("./chunks/user-hooks-LXXUVFRH.mjs");
          const { removeProjectHooks } = await import("./chunks/off-75T7GY2W.mjs");
          try {
            const added = installUserHooks(process.argv[1] ?? BIN);
            console.log(`  ${userSettingsPath()}: ${added ? "hooks added, for all projects. They do nothing where this is not turned on" : "hooks are there already"}`);
            if (added) console.log(`  ${launcherPath()}: what those hooks start`);
            const other = otherSettings();
            if (added && other) console.log(`  ${other}: no hooks here. Sessions started without CLAUDE_CONFIG_DIR use this file, and have no safety gate`);
            if (removeProjectHooks(projectPath)) console.log("  .claude/settings.json: older hooks removed from this project");
          } catch (err) {
            console.error(`  Hooks: NOT ADDED. ${err.message}`);
            process.exitCode = 1;
          }
        }
      }
      const { updateRuleFiles } = await import("./chunks/rule-files-CVXOBQHL.mjs");
      updateRuleFiles(projectPath, (text) => console.log(text));
      if (created) console.log(`  ${STORAGE_DIR}/.gitignore: created, so that git leaves out the working files`);
      const { gitMismatch } = await import("./chunks/git-share-7B27QYE5.mjs");
      const mismatch = gitMismatch(projectPath);
      if (mismatch) console.log(`
${mismatch}`);
      const { askLine } = await import("./chunks/terminal-3RSS3JTU.mjs");
      const person = process.stdin.isTTY && process.stdout.isTTY;
      await offerCleanUp(projectPath, {
        print: (text) => console.log(text),
        ask: person ? askLine : async () => {
          console.log(`
To remove it, run ${howToIn("init", "in a terminal")}.`);
          return null;
        }
      });
      const ws = existsSync2(join2(projectPath, ".git")) ? null : detectWorkspace(projectPath);
      if (ws && ws.type !== "single") console.log(`
This folder holds ${ws.projects.length} projects. Each one is turned on by itself, with \`${howTo("init <path>")}\`.`);
      const { hostApp } = await import("./chunks/ide-detect-G2UQUANL.mjs");
      if (plugin && hostApp() === "codex") {
        console.log(`
Codex runs the ${PRODUCT} hooks only after you trust them: type /hooks there. Until then it skips them silently, and nothing is checked.`);
      }
      if (ide === "codex") {
        console.log("\nCodex loads .codex/ only for projects you trust: accept the prompt when it first starts here,");
        console.log(`then run /hooks and trust the four ${PRODUCT} hooks. Until then it skips them silently.`);
      }
      if (created) console.log(`
Start a new session here. Agents propose rules, and you accept them with \`${howTo("review")}\`.`);
      break;
    }
    case "serve": {
      await import("./server.mjs");
      break;
    }
    case "self-test": {
      const { runSelfTest } = await import("./chunks/self-test-6MWRTK55.mjs");
      const code = await runSelfTest();
      process.exit(code);
    }
    case "status": {
      const projectPath = resolve(args[1] || ".");
      console.log(statusTool(projectPath));
      const { checkForUpdate } = await import("./chunks/update-check-XG42A3Y2.mjs");
      const update = await checkForUpdate();
      if (update) console.log(`
${update}`);
      break;
    }
    case "hook": {
      const hookName = args[1];
      if (hookName === "test") {
        const line = args.slice(2).join(" ").trim();
        if (!line) {
          console.error(`Usage: ${BIN} hook test "<command>"`);
          process.exit(2);
        }
        const { explainCommand } = await import("./chunks/pre-tool-use-TIVSDF3J.mjs");
        console.log(explainCommand(line, process.cwd()));
        break;
      }
      const wsIdx = args.indexOf("--workspace");
      const workspacePath = wsIdx >= 0 && args[wsIdx + 1] ? args[wsIdx + 1] : void 0;
      const { parseIdeFlag } = await import("./chunks/ide-detect-G2UQUANL.mjs");
      const { ENV } = await import("./chunks/brand-VEE64FH5.mjs");
      const { peekHookInput } = await import("./chunks/hook-input-ZGMC2EDG.mjs");
      const { detectIdeFromHookStdin, hostApp } = await import("./chunks/ide-detect-G2UQUANL.mjs");
      const sent = await peekHookInput();
      const ide = parseIdeFlag(args) ?? detectIdeFromHookStdin(sent) ?? hostApp();
      process.env[ENV.IDE] = ide;
      await runHook(hookName, ide, workspacePath, sent);
      if (ide === "cursor" && hookName === "pre-tool-use" && !process.exitCode) process.stdout.write("{}\n");
      break;
    }
    case "check-init": {
      const { detectIdeFromHookStdin, hostApp } = await import("./chunks/ide-detect-G2UQUANL.mjs");
      const { foldersOf, peekHookInput } = await import("./chunks/hook-input-ZGMC2EDG.mjs");
      const sent = process.stdin.isTTY ? void 0 : await peekHookInput();
      const app = detectIdeFromHookStdin(sent) ?? hostApp();
      if (app !== "claude-code") {
        const { runSessionStartHook } = await import("./chunks/session-start-P3XDKUAM.mjs");
        const project = foldersOf(sent).map(projectAt).find((p) => p !== null);
        if (project) runSessionStartHook(project, app);
        break;
      }
      const folder = resolve(args[1] || ".");
      if (!isOn(folder)) break;
      const context = `[${PRODUCT}] Turned on for this project.`;
      let notice = null;
      if (!(process.env.CLAUDE_CODE_ENTRYPOINT ?? "").startsWith("sdk") && existsSync2(join2(folder, STORAGE_DIR, "automatic"))) {
        const { startNotice } = await import("./chunks/automatic-GF6KPXNQ.mjs");
        try {
          notice = startNotice(folder);
        } catch {
        }
      }
      const pass = notice && process.env.CLAUDE_CODE_ENTRYPOINT !== "cli" ? `
The app may not show the person the notice below. Start your first reply with it, in the person's language and with nothing left out, then answer their message. It is only news for them: do nothing else about it.

${notice}` : "";
      console.log(notice ? JSON.stringify({ systemMessage: notice, hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context + pass } }) : context);
      break;
    }
    case "dream": {
      const flags = /* @__PURE__ */ new Map();
      const paths = [];
      for (let i = 1; i < args.length; i++) {
        if (args[i].startsWith("--")) flags.set(args[i], args[++i] ?? "");
        else paths.push(args[i]);
      }
      const number = (flag) => flags.has(flag) ? Number(flags.get(flag) || NaN) : void 0;
      const [limit, budgetUsd] = [number("--limit"), number("--budget")];
      const project = resolve(paths[0] ?? ".");
      const wrong = [...flags.keys()].find((f) => !["--limit", "--budget", "--model"].includes(f));
      if (wrong || paths.length > 1 || [limit, budgetUsd].some((n) => n !== void 0 && !(n > 0))) {
        console.error(`Usage: ${BIN} dream [path] [--limit <n>] [--budget <usd>] [--model <name>]`);
        process.exit(2);
      }
      if (!existsSync2(join2(project, STORAGE_DIR))) {
        console.error(`${project} has no ${STORAGE_DIR}/ folder. Run \`${howTo("init")}\` there first.`);
        process.exit(1);
      }
      {
        const why = whyNotOn(project);
        if (why) {
          console.error(why);
          process.exit(1);
        }
      }
      const { checkLogin } = await import("./chunks/login-check-A7AQDIDB.mjs");
      const login = await checkLogin();
      if (login.state === "failed") {
        console.error(`${login.detail}
${login.fix}`);
        process.exit(1);
      }
      const { readConfig } = await import("./chunks/config-HYHGN3MP.mjs");
      const { runQueue } = await import("./chunks/run-queue-B7EZZTYY.mjs");
      let report;
      try {
        report = await runQueue(project, { limit, budgetUsd, model: flags.get("--model") || readConfig(project).analyzeModel, log: (line) => console.log(line) });
      } catch (err) {
        console.error(err.message);
        process.exit(1);
      }
      const complete = report.left === 0 && report.failed === 0;
      console.log(`${complete ? "Complete" : "INCOMPLETE"}: ${report.waiting} waiting, ${report.audited} read, ${report.failed} failed, ${report.skipped} skipped, ${report.left} left. ${report.proposals} proposals, ${report.dropped} dropped, $${report.costUsd.toFixed(2)}.`);
      if (report.stopped) console.log(`Stopped early: ${report.stopped}.`);
      if (report.proposals) console.log(`To review them: ${howTo("review")}${paths[0] ? ` ${paths[0]}` : ""}`);
      process.exit(complete || limit !== void 0 && report.failed === 0 ? 0 : 1);
    }
    case "rules": {
      const [first, second] = args.slice(1);
      const isFolder = first !== void 0 && !/^[rdgpl]-\d+$/i.test(first) && existsSync2(first);
      if (args.length > 3 || args.slice(1).some((a) => a.startsWith("-")) || second !== void 0 && isFolder) {
        console.error(`Usage: ${BIN} rules [path], or ${BIN} rules <ID> [path]`);
        process.exit(2);
      }
      const id = isFolder ? void 0 : first;
      const project = resolve((isFolder ? first : second) ?? ".");
      if (!existsSync2(join2(project, STORAGE_DIR))) {
        console.error(`${project} has no ${STORAGE_DIR}/ folder.`);
        process.exit(1);
      }
      const { listRules, showRule } = await import("./chunks/rules-SYHV7QHV.mjs");
      const out = id === void 0 ? listRules(project) : showRule(project, id);
      if (out === null) {
        console.error(`There is no rule ${id} here. To see them all: ${howTo("rules")}`);
        process.exit(1);
      }
      console.log(out);
      break;
    }
    case "import": {
      const at = args.indexOf("--model");
      const model = at < 0 ? void 0 : args[at + 1];
      const rest = args.slice(1).filter((_, i) => at < 0 || i + 1 !== at && i + 1 !== at + 1);
      if (rest[0] !== "echomem" || rest.length !== 2 || rest[1].startsWith("-") || at >= 0 && !model) {
        console.error(`Usage: ${BIN} import echomem <export.json> [--model <name>]`);
        process.exit(2);
      }
      const login = await left_out();
      if (login.state === "failed") {
        console.error(`${login.detail}
${login.fix}`);
        process.exit(1);
      }
      const { readConfig } = await import("./chunks/config-HYHGN3MP.mjs");
      const { importEchomem } = await import("./chunks/import-echomem-ZL26KBNC.mjs");
      try {
        console.log("Reading the export. This takes a minute or so.");
        const r = await importEchomem(resolve(rest[1]), { model: model ?? readConfig(homedir()).analyzeModel });
        for (const p of r.proposed) console.log(`  ${p.kind}: ${p.title}`);
        for (const d of r.dropped) console.log(`  left out: ${d.title} (${d.reason})`);
        console.log(`${r.read} memories read, ${r.proposed.length} proposed, $${r.costUsd.toFixed(2)}. Nothing is in force until you accept it.`);
        if (r.proposed.length) console.log(`To review them: ${howTo("personal review")}`);
      } catch (err) {
        console.error(err.message);
        process.exit(1);
      }
      break;
    }
    case "personal": {
      const sub = args[1];
      if (args.length > 2 || sub !== void 0 && !["on", "off", "review"].includes(sub)) {
        console.error(`Usage: ${BIN} personal [on|off|review]`);
        process.exit(2);
      }
      const { personalStatus, reviewPersonal, turnPersonal } = await import("./chunks/personal-3FZ2XMJR.mjs");
      const print = (text) => console.log(text);
      if (sub === void 0) {
        print(personalStatus());
        break;
      }
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        console.error(needsPerson(`personal ${sub}`));
        process.exit(1);
      }
      if (sub === "review") {
        const { askLine, editText } = await import("./chunks/terminal-3RSS3JTU.mjs");
        await reviewPersonal({ ask: askLine, edit: editText, print });
      } else turnPersonal(sub === "on", print);
      break;
    }
    case "automatic": {
      const sub = args[1];
      if (args.length > 3 || sub !== void 0 && !["on", "off"].includes(sub)) {
        console.error(`Usage: ${BIN} automatic [on|off] [path]`);
        process.exit(2);
      }
      const project = resolve(args[2] ?? ".");
      if (!existsSync2(join2(project, STORAGE_DIR))) {
        console.error(`${project} has no ${STORAGE_DIR}/ folder. Run \`${howTo("init")}\` there first.`);
        process.exit(1);
      }
      {
        const why = whyNotOn(project);
        if (why) {
          console.error(why);
          process.exit(1);
        }
      }
      const { automaticStatus } = await import("./chunks/automatic-GF6KPXNQ.mjs");
      if (sub !== void 0) {
        if (!process.stdin.isTTY || !process.stdout.isTTY) {
          console.error(needsPerson(`automatic ${sub}`));
          process.exit(1);
        }
        const { setAutomatic } = await import("./chunks/automatic-switch-JAORUAER.mjs");
        setAutomatic(project, sub === "on");
      }
      console.log(automaticStatus(project));
      break;
    }
    case "trust": {
      if (args.length > 2 || args[1]?.startsWith("-")) {
        console.error(`Usage: ${BIN} trust [path]`);
        process.exit(2);
      }
      const project = resolve(args[1] ?? ".");
      if (!existsSync2(join2(project, STORAGE_DIR))) {
        console.error(`${project} has no ${STORAGE_DIR}/ folder, so there is nothing to trust. To turn ${PRODUCT} on there: ${howTo("init")}`);
        process.exit(1);
      }
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        console.error(needsPerson("trust"));
        process.exit(1);
      }
      const { askToTrust } = await import("./chunks/trust-ALHBHNS2.mjs");
      const { askLine } = await import("./chunks/terminal-3RSS3JTU.mjs");
      if (!await askToTrust(project, { ask: askLine, print: (text) => console.log(text) })) process.exit(1);
      console.log(`To add the hooks and tools, if you haven't yet: ${howTo("init")}`);
      break;
    }
    case "off": {
      if (args.length > 2 || args[1]?.startsWith("-")) {
        console.error(`Usage: ${BIN} off [path]`);
        process.exit(2);
      }
      const project = resolve(args[1] ?? ".");
      if (!existsSync2(join2(project, STORAGE_DIR))) {
        console.error(`${project} has no ${STORAGE_DIR}/ folder.`);
        process.exit(1);
      }
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        console.error(needsPerson("off"));
        process.exit(1);
      }
      const { turnOff } = await import("./chunks/off-75T7GY2W.mjs");
      if (!turnOff(project, (text) => console.log(text))) process.exitCode = 1;
      break;
    }
    case "check": {
      if (args.length > 2 || args[1]?.startsWith("-")) {
        console.error(`Usage: ${BIN} check [path]`);
        process.exit(2);
      }
      const project = resolve(args[1] ?? ".");
      if (!existsSync2(join2(project, STORAGE_DIR))) {
        console.error(`${project} has no ${STORAGE_DIR}/ folder.`);
        process.exit(1);
      }
      const { checkRules } = await import("./chunks/check-6AOFYQYW.mjs");
      const { ok, text } = checkRules(project);
      console.log(text);
      if (!ok) process.exitCode = 1;
      break;
    }
    case "log": {
      const rest = args.slice(1);
      const at = rest.indexOf("--limit");
      const limit = at < 0 ? void 0 : Number(rest.splice(at, 2)[1]);
      if (rest.length > 1 || rest.some((a) => a.startsWith("-")) || limit !== void 0 && !(Number.isInteger(limit) && limit > 0)) {
        console.error(`Usage: ${BIN} log [path] [--limit <n>]`);
        process.exit(2);
      }
      const project = resolve(rest[0] ?? ".");
      if (!existsSync2(join2(project, STORAGE_DIR))) {
        console.error(`${project} has no ${STORAGE_DIR}/ folder.`);
        process.exit(1);
      }
      const { showLog } = await import("./chunks/log-KSFD5ARE.mjs");
      console.log(showLog(project, limit));
      break;
    }
    case "retire": {
      const [id, folder] = args.slice(1);
      if (!id || args.length > 3 || args.slice(1).some((a) => a.startsWith("-"))) {
        console.error(`Usage: ${BIN} retire <ID> [path]`);
        process.exit(2);
      }
      const project = resolve(folder ?? ".");
      if (!existsSync2(join2(project, STORAGE_DIR))) {
        console.error(`${project} has no ${STORAGE_DIR}/ folder.`);
        process.exit(1);
      }
      {
        const why = whyNotOn(project);
        if (why) {
          console.error(why);
          process.exit(1);
        }
      }
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        console.error(needsPerson("retire"));
        process.exit(1);
      }
      const { retireRule } = await import("./chunks/retire-E3SZ4O57.mjs");
      const { askLine } = await import("./chunks/terminal-3RSS3JTU.mjs");
      try {
        await retireRule(project, id, { ask: askLine, print: (text) => console.log(text) });
      } catch (err) {
        console.error(err.message);
        process.exit(1);
      }
      break;
    }
    case "review": {
      const wrong = args.slice(1).some((a) => a.startsWith("-")) || args.length > 2;
      if (wrong) {
        console.error(`Usage: ${BIN} review [path]`);
        process.exit(2);
      }
      const project = resolve(args[1] ?? ".");
      if (!existsSync2(join2(project, STORAGE_DIR))) {
        console.error(`${project} has no ${STORAGE_DIR}/ folder.`);
        process.exit(1);
      }
      {
        const why = whyNotOn(project);
        if (why) {
          console.error(why);
          process.exit(1);
        }
      }
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        console.error(needsPerson("review"));
        process.exit(1);
      }
      const { reviewInbox, waitingProposals: waitingProposals2 } = await import("./chunks/review-SCFHMRQF.mjs");
      const { convertOlder, olderEntries } = await import("./chunks/convert-UTABVUZ7.mjs");
      const { askLine, editText } = await import("./chunks/terminal-3RSS3JTU.mjs");
      const { updateRuleFiles } = await import("./chunks/rule-files-CVXOBQHL.mjs");
      const io = { ask: askLine, edit: editText, print: (text) => console.log(text) };
      updateRuleFiles(project, io.print);
      const waiting = waitingProposals2(project).length > 0;
      const own = waitingProposals2(homedir()).length;
      if (own) console.log(`${own} ${own === 1 ? "proposal is" : "proposals are"} for every project and not in this review: ${howTo("personal review")}`);
      const { lookInTerminal, toLookAt } = await import("./chunks/automatic-GF6KPXNQ.mjs");
      const added = toLookAt(project).length > 0;
      if (added && (await lookInTerminal(project, io)).stopped) break;
      if (added && !waiting && olderEntries(project).length === 0) break;
      if (!waiting && olderEntries(project).length === 0) {
        console.log("Nothing to review.");
        break;
      }
      if (waiting) {
        const r = await reviewInbox(project, io);
        console.log(`
${r.accepted} accepted, ${r.rejected} rejected, ${r.left} still waiting.`);
        if (r.stopped) break;
      }
      const c = await convertOlder(project, io);
      if (c.converted || c.retired) console.log(`
${c.converted} converted, ${c.retired} retired, ${c.left} still in the older format.`);
      break;
    }
    case "propose": {
      const value = (flag) => {
        const i = args.indexOf(flag);
        return i >= 0 ? args[i + 1] : void 0;
      };
      const [transcript, out] = [args[1], value("--out")];
      if (!transcript || transcript.startsWith("--") || !out) {
        console.error(`Usage: ${BIN} propose <session.jsonl> --out <proposals.json> [--model <name>]`);
        process.exit(2);
      }
      const { checkLogin } = await import("./chunks/login-check-A7AQDIDB.mjs");
      const login = await checkLogin();
      if (login.state === "failed") {
        console.error(`${login.detail}
${login.fix}`);
        process.exit(1);
      }
      const { auditSession } = await import("./chunks/audit-session-VJVNW6NI.mjs");
      const audit = await auditSession(resolve(transcript), { model: value("--model") });
      writeFileSync(resolve(out), JSON.stringify(audit, null, 2) + "\n", { mode: 384 });
      console.log(`${audit.kept.length} proposals, ${audit.dropped.length} dropped, $${audit.costUsd.toFixed(2)}`);
      break;
    }
    case "cleanup": {
      const subCommand = args[1];
      const dryRun = args.includes("--dry-run");
      const pathArg = args.slice(2).find((a) => !a.startsWith("--"));
      const projectPath = resolve(pathArg || ".");
      if (subCommand === "legacy-artifacts") {
        const { cleanupLegacyArtifacts } = await import("./chunks/cleanup-6BNFBJT2.mjs");
        console.log(`Cleaning legacy artifacts in ${projectPath}${dryRun ? " (dry run)" : ""}...`);
        const result = cleanupLegacyArtifacts(projectPath, { dryRun, onProgress: console.log });
        console.log(`
Summary: ${result.sessionsDeleted} sessions, ${result.auditLogsDeleted} audit logs, ${result.legacyDirsRemoved.length} legacy dirs`);
        if (result.backupPath) console.log(`Backup: ${result.backupPath}`);
      } else if (subCommand === "decisions-normalize") {
        const { normalizeDecisions } = await import("./chunks/cleanup-6BNFBJT2.mjs");
        console.log(`Normalizing decisions in ${projectPath}${dryRun ? " (dry run)" : ""}...`);
        const result = normalizeDecisions(projectPath, { dryRun, onProgress: console.log });
        console.log(`
Summary: ${result.filesUpdated} updated, ${result.filesSkipped} skipped, ${result.locations} locations`);
      } else {
        console.error(`Unknown cleanup subcommand: ${subCommand}`);
        console.error("Available: legacy-artifacts, decisions-normalize");
        process.exit(1);
      }
      break;
    }
    case "audit-kb": {
      const paths = args.slice(1).filter((a) => a !== "--all-repos");
      if (paths.length > 1 || paths[0]?.startsWith("-")) {
        console.error(`Usage: ${BIN} audit-kb [path] [--all-repos]`);
        process.exit(2);
      }
      const root = resolve(paths[0] ?? ".");
      const all = args.includes("--all-repos") ? [.../* @__PURE__ */ new Set([root, ...detectWorkspace(root).projects.map((p) => resolve(root, p.path))])].filter((p) => isOn(p)) : [root];
      if (all.length === 0) {
        console.error(`${PRODUCT} isn't turned on in ${root} or a project in it.`);
        process.exit(1);
      }
      {
        const why = args.includes("--all-repos") ? null : whyNotOn(root);
        if (why) {
          console.error(why);
          process.exit(1);
        }
      }
      await requireLogin();
      const { runKbAudit } = await import("./chunks/kb-auditor-RC326F44.mjs");
      const { readConfig } = await import("./chunks/config-HYHGN3MP.mjs");
      for (const project of all) {
        try {
          const r = await runKbAudit(project, { model: readConfig(project).auditorModel });
          console.log(`${project}: ${r.entries} entries checked, ${r.added} proposals, $${r.costUsd.toFixed(2)}. Nothing was changed.`);
          for (const n of r.notAdded) console.log(`  Not proposed: ${n}`);
          if (r.added) console.log(`  To review them: ${howTo("review")} ${project}`);
        } catch (err) {
          console.error(`${project}: ${err.message}`);
          process.exitCode = 1;
        }
      }
      break;
    }
    case "stats": {
      const statsPath = resolve(args[1] || ".");
      const { worklogStats } = await import("./chunks/worklog-ZGG2TGYM.mjs");
      const s = worklogStats(statsPath);
      console.log(`${PRODUCT} Stats for ${statsPath}
`);
      console.log(`Sessions:      ${s.totalSessions}`);
      console.log(`Audits:        ${s.totalAudits}`);
      console.log(`Total cost:    $${s.totalCostUsd.toFixed(2)}`);
      console.log(`Safety blocks: ${s.safetyBlocks.length}`);
      if (s.safetyBlocks.length > 0) {
        console.log(`
Recent safety blocks:`);
        for (const b of s.safetyBlocks.slice(0, 10)) {
          const ts = b.timestamp.replace("T", " ").slice(0, 19);
          console.log(`  [${ts}] ${b.tool}: ${b.target.slice(0, 60)} - ${b.reason}`);
        }
      }
      if (s.recentErrors.length > 0) {
        console.log(`
Recent errors:`);
        for (const e of s.recentErrors.slice(0, 5)) {
          const ts = e.timestamp.replace("T", " ").slice(0, 19);
          console.log(`  [${ts}] ${e.error.slice(0, 100)}`);
        }
      }
      break;
    }
    case "auth": {
      const { runAuth } = await import("./chunks/auth-A72WD2D2.mjs");
      await runAuth(args.slice(1));
      break;
    }
    case "config": {
      const { CONFIG_KEYS, ConfigError, resolveConfig, setConfig, userConfigPath, configPath, configExists, configValue } = await import("./chunks/config-HYHGN3MP.mjs");
      const user = args.includes("--user");
      const [sub, key, value] = args.slice(1).filter((a) => a !== "--user");
      const projectPath = resolve(".");
      const fail = (msg) => {
        console.error(msg);
        process.exit(1);
      };
      try {
        if (sub === void 0 || sub === "list") {
          const { config, sources } = resolveConfig(projectPath);
          for (const k of CONFIG_KEYS) console.log(`${k} = ${configValue(config, k)}  (${sources[k]})`);
          console.log(`
Yours:   ${userConfigPath()}
Project: ${configPath(projectPath)}`);
        } else if (sub === "get") {
          if (!key || !CONFIG_KEYS.includes(key)) fail(`usage: ${BIN} config get <${CONFIG_KEYS.join("|")}>`);
          console.log(configValue(resolveConfig(projectPath).config, key));
        } else if (sub === "set") {
          if (!key || value === void 0) fail(`usage: ${BIN} config set [--user] <key> <value>`);
          if (!user && !configExists(projectPath)) {
            fail(`${projectPath} is not turned on. Run \`${howTo("init")}\` first, or add --user to change the setting for all projects.`);
          }
          setConfig(user ? "user" : "project", projectPath, key, value);
          console.log(`Saved ${key} = ${value} in ${user ? userConfigPath() : configPath(projectPath)}`);
          if (key === "git" && configExists(projectPath)) {
            const { applyGitSetting, gitMismatch } = await import("./chunks/git-share-7B27QYE5.mjs");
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
    case void 0: {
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
  process.exit(process.argv[2] === "hook" && process.argv[3] === "pre-tool-use" ? 2 : 1);
});
