/**
 * the app MCP Server - stdio transport.
 *
 * Server-side state:
 * - Detects workspace/project from cwd at startup
 * - Tells the agent when to use its three tools, in `instructions`
 * - Defaults project_path in all tools from cwd
 */

import { BIN, ENV, GATE_MARKER, PRODUCT, STORAGE_DIR } from "./brand.js";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ElicitResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { handoffTool, proposeTool, recallTool } from "./tools/agent-tools.js";
import { repairArguments } from "./tools/save-input.js";
import { readConfig } from "./storage/config.js";
import { automaticIsOn } from "./storage/automatic-switch.js";
import { isOn, projectAt } from "./storage/turned-on.js";
import { detectWorkspace } from "./utils/workspace-detector.js";
import {
  listClaudeSessionMappings,
  clearClaudeSessionMapping,
  clearLegacyActiveSession,
  clearLegacyPendingAuditsDir,
  isPidAlive,
  loadSession,
  closeSession,
  getOwnAncestorPids,
} from "./storage/sessions.js";
import { continueNotice } from "./history/last-session.js";
import { logEvent } from "./storage/worklog.js";
import { KINDS } from "./audit/check-proposals.js";
import { SessionReader } from "./audit/reader.js";
import { isPluginCopy } from "./setup/one-install.js";
import { CutOffError, inTerminalVersion, required, showsWhole, type AskForm } from "./forms/form.js";
import { ACTIONS, runForPerson } from "./forms/person.js";
import { takeAsked } from "./forms/asked.js";
import { inPages } from "./forms/form.js";
import { finishOutput } from "./utils/finish-output.js";
import { howToIn, terminalLine } from "./utils/how-to-run.js";
import { hostApp } from "./utils/ide-detect.js";
import { queueEndedSession, queueOrphanSessions } from "./audit/queue.js";
import { APP_VERSION } from "./types.js";

// --- Server state (detected at startup from --workspace flag or cwd) ---
//
// When the Cursor extension registers the MCP server it cannot control the
// cwd Cursor uses to spawn us — empirically Cursor spawns from the user's
// home directory regardless of which workspace is open. Falling back to
// cwd makes the server report a wrong `defaultProjectPath` and tools like
// recall (called without explicit project_path) look up
// `<storage>/` in the wrong place. The fix is the extension passing
// `--workspace <abs>` at registration time so the server has the right
// root from the first tool call.
//
// Resolution order:
//   1. --workspace <path> CLI flag (passed by the Cursor extension)
//   2. ENV.WORKSPACE env var (escape hatch for hand-spawned servers)
//   3. process.cwd() (legacy Claude Code CLI behaviour — server spawns
//      from the project root so cwd already points at the right place)
function resolveServerRoot(): string {
  const argv = process.argv;
  const flagIdx = argv.indexOf("--workspace");
  if (flagIdx > -1 && argv[flagIdx + 1]) return argv[flagIdx + 1];
  const fromEnv = process.env[ENV.WORKSPACE];
  if (fromEnv) return fromEnv;
  return projectAt(process.cwd()) ?? process.cwd(); // it may be a folder inside the project
}

const serverCwd = resolveServerRoot();
const serverHasGit = existsSync(join(serverCwd, ".git"));
const serverWorkspace = detectWorkspace(serverCwd);
// Codex starts the plugin's server in the plugin's own folder and doesn't say which
// project is open. The hook at the start of a session does, and the agent passes it on.
const inClaude = hostApp() === "claude-code";
const knowsProject = inClaude || isOn(serverCwd);
const isWorkspace = serverHasGit ? false : serverWorkspace.type !== "single";
const defaultProjectPath = serverCwd;
const defaultWorkspacePath = isWorkspace ? serverCwd : null;

// The MCP server does NOT create an app session at startup. the app sessions
// are created lazily by hooks on the first tool call — that's when we learn
// the Claude session_id, which is the key for multi-window isolation.
//
// Instead of a single "currentSession", the server owns all app sessions
// created by hooks of the same IDE instance that spawned us. Hooks record
// ownerPpid via getClaudeCodePid() (their grandparent above the sh wrapper).
// Under Claude Code that equals our PARENT — claude spawns hooks and the
// MCP server alike. Cursor adds a layer: hooks hang off the cursor-server
// main process while we are a child of the extension host, so the recorded
// owner is our GRANDparent and strict ppid equality never matched — every
// Cursor extension install had session close / audit / worklog silently
// dead ("No active app session found", QA 2026-06-11). Match against our
// ancestor chain instead; chain[0] is process.ppid, so the Claude Code
// behavior is unchanged.
const OWN_PPID = process.ppid;
const OWN_ANCESTOR_PIDS = new Set<number>(getOwnAncestorPids(4));
function isOwnedMapping(ownerPpid: number | undefined): boolean {
  return ownerPpid != null && OWN_ANCESTOR_PIDS.has(ownerPpid);
}

// Clean up any legacy <storage>/active-session single-file marker from
// older versions. It is stale by definition after the switch to per-Claude
// mapping files.
clearLegacyActiveSession(defaultProjectPath);
// Same for the legacy <storage>/pending-audits/ directory: that state now
// lives on SessionMeta.auditStatus, so the directory is dead weight.
clearLegacyPendingAuditsDir(defaultProjectPath);

/**
 * The session that this server belongs to, if a hook has recorded it. After an
 * editor reload the record names a dead process; it still counts if no other does.
 */
function ownedMapping() {
  const all = listClaudeSessionMappings(defaultProjectPath);
  return all.find((m) => isOwnedMapping(m.ownerPpid)) ?? all.find((m) => m.ownerPpid != null && !isPidAlive(m.ownerPpid));
}

// When this server exits it queues its sessions for the audit and starts
// nothing: the editor may kill it within milliseconds, and the audit runs
// later, with the `dream` command.

let cleanupRunning = false;
async function cleanupAndExit(reason: string): Promise<void> {
  if (cleanupRunning) return;
  cleanupRunning = true;
  reader.close();

  // Find all mapping files owned by our Claude Code parent process, queue the
  // session of each, clear the mapping, and exit.
  try {
    const mappings = listClaudeSessionMappings(defaultProjectPath);
    const owned = mappings.filter(m => isOwnedMapping(m.ownerPpid));

    // Deduplicate: group the app sessions by Claude session ID.
    // Multiple app sessions can share the same Claude session (race condition
    // from parallel hooks). Only audit one per Claude session — the newest.
    const claudeToApp = new Map<string, { appId: string; createdAt: number }[]>();
    for (const m of owned) {
      const session = loadSession(defaultProjectPath, m.appSessionId);
      if (!session) continue;
      for (const ref of session.claudeSessions ?? []) {
        const list = claudeToApp.get(ref.id) ?? [];
        list.push({ appId: m.appSessionId, createdAt: Date.parse(session.createdAt) || 0 });
        claudeToApp.set(ref.id, list);
      }
    }
    const toAudit = new Set<string>();
    const toSkip = new Set<string>();
    for (const [, entries] of claudeToApp) {
      entries.sort((a, b) => b.createdAt - a.createdAt); // newest first
      toAudit.add(entries[0].appId);
      for (let i = 1; i < entries.length; i++) toSkip.add(entries[i].appId);
    }
    // Mark duplicates as done so they don't linger
    for (const skipId of toSkip) {
      try { closeSession(defaultProjectPath, skipId); } catch {}
    }

    process.stderr.write(
      `${PRODUCT} cleanup (${reason}): ${owned.length} owned, ${toAudit.size} to queue, ${toSkip.size} deduped\n`,
    );
    for (const m of owned) {
      if (!toAudit.has(m.appSessionId)) {
        try { clearClaudeSessionMapping(defaultProjectPath, m.claudeSessionId); } catch {}
        continue;
      }
      try {
        queueEndedSession(defaultProjectPath, m.appSessionId);
      } catch (err) {
        process.stderr.write(`${PRODUCT} cleanup: failed to queue ${m.appSessionId}: ${err}\n`);
      }
      try { clearClaudeSessionMapping(defaultProjectPath, m.claudeSessionId); } catch {}
    }
  } catch (err) {
    process.stderr.write(`${PRODUCT} cleanup scan failed (${reason}): ${err}\n`);
  }
  await finishOutput(process.stdout);
  process.exit(0);
}

// --- Build instructions for Claude Code ---

function commitTagRequired(): boolean {
  try {
    return readConfig(defaultProjectPath).commitTag;
  } catch {
    return false; // a broken config is reported by the tools and blocked by the hook
  }
}

function buildInstructions(): string {
  if (!knowsProject) return `${PRODUCT} keeps a project's approved rules and decisions, and blocks risky commands. Where it is turned on, a message at the start of the session says so and names the project: pass that as project_path in every call. ` +
    "Use `recall` before you make a choice that may have been settled already. Use `propose` when the user states a lasting rule, decision or preference: it isn't in force until the user accepts it, so never say that something was saved. Use `handoff` when long work stops half way. " +
    "When a command is blocked, tell the user which command and why, and don't look for a way around it.";
  const on = isOn(defaultProjectPath);
  const parts = [`${PRODUCT} keeps this project's approved rules and decisions, and blocks risky commands. Project: ${defaultProjectPath}.`];
  if (isWorkspace) {
    parts.push(`This is a workspace with ${serverWorkspace.projects.length} projects, each with its own ${STORAGE_DIR}/. For one of them, pass its absolute path as project_path.`);
  }
  if (!on) {
    parts.push(`It is not turned on in this folder, so its tools do nothing here. Only the user can turn it on, with ${howToIn("init", "in their own terminal")}.`);
    return parts.join(" ");
  }
  parts.push("Use `recall` before you make a choice that may have been settled already, or when the user refers to an earlier decision.");
  parts.push("Use `propose` when the user states a lasting rule, decision or preference, or when a problem in the project's setup took real work to solve. A proposal isn't in force until the user accepts it, so never say that something was saved." + (automaticIsOn(defaultProjectPath)
    ? " Here the user lets some be added without a review: the tool's answer says when one was, and only then you say so. Quote the user word for word, and propose only what they meant to last. Keep the text as narrow as their words: one that says more waits for a review." : ""));
  parts.push("Use `handoff` when the user ends the session or a long piece of work stops half way.");
  // The plugin, Codex and Cursor say this in a hook, which also runs again after /clear.
  if (inClaude && !isPluginCopy()) {
    try { parts.push(continueNotice(defaultProjectPath)); } catch { /* the tools still work */ }
  }
  parts.push(`Only the user can change the safety rules, ${PRODUCT}'s own files and its hooks. When a command is blocked, tell the user which command and why, and don't look for a way around it. Publishing and releasing are for the user: prepare everything, then give them the commands.`);
  if (isPluginCopy() && inClaude) parts.push(`If the user has no \`${BIN}\` command in their terminal, they can type /${BIN}:review, /${BIN}:start, /${BIN}:off, /${BIN}:personal, /${BIN}:automatic or /${BIN}:retire in Claude Code, which asks them in a form.`);
  if (commitTagRequired()) {
    parts.push(`Every git commit and git push command must end with \`${GATE_MARKER} pr=<NUMBER|none> repo=<OWNER/REPO>\`, or it is blocked. Example: \`git commit -m "fix bug" ${GATE_MARKER} pr=42 repo=owner/name\`. Use pr=none if there is no PR yet.`);
  }
  return parts.filter(Boolean).join(" ");
}

const server = new McpServer(
  // Report the real release version: serverInfo previously hardcoded
  // "0.1.0", which made "which version is my IDE actually running?"
  // undebuggable from the client side.
  { name: BIN, version: APP_VERSION },
  { instructions: buildInstructions() },
);

// --- Tools ---

const projectPath = z.string().optional().describe("Absolute path of the project. Leave it out for the current one.");
const page = z.number().int().min(1).optional().describe("Page number, for a long answer. Leave it out for the first page.");
const needed = (name: string, hint: string) => z.string({ error: `${name} is REQUIRED: ${hint}. Call again with all fields in one call.` });

const projectFor = (path: string | undefined): string => {
  if (!path && !knowsProject) throw new Error("project_path is REQUIRED here: the absolute path of the project that is open. Call again with it.");
  return path ?? defaultProjectPath;
};

/** Runs a tool. An error is an answer that says how to fix the call. */
function answer(run: () => string) {
  try {
    return { content: [{ type: "text" as const, text: run() }] };
  } catch (err) {
    return { isError: true, content: [{ type: "text" as const, text: (err as Error).message }] };
  }
}

/** What a client shows before it runs a tool. None of them goes online; `replaces`: it writes over something. */
const label = (title: string, does: "reads" | "adds" | "replaces") =>
  ({ title, readOnlyHint: does === "reads", destructiveHint: does === "replaces", openWorldHint: false });

server.registerTool("propose", {
  description:
    "Suggest a new entry for the project's approved rules and knowledge, or a change to one. It goes to the user's inbox and has no effect until they accept it, unless the answer says that it was added. " +
    "Use it for what would help an agent a month from now: a rule or decision the user stated, or an exact command, setting or failure that took work to find. " +
    "Don't use it for what the code or git history shows, for results or progress (use `handoff`), or for anything secret. " +
    'Example: {"kind": "rule", "title": "Use pnpm, not npm", "text": "Install and run scripts with pnpm in this repo.", "why": "npm ignores the workspace file.", "quote": "always use pnpm here"}. ' +
    'To change an entry, find its id with `recall`, then pass change "replace" with the full new text, or "retire" with the reason as text.',
  inputSchema: {
    project_path: projectPath,
    kind: z.enum(["rule", "decision", "gotcha", "safety", "preference", "lesson"], { error: "kind is REQUIRED: one of rule, decision, gotcha, safety, preference, lesson." })
      .describe("rule: how to work here. decision: a choice and its reason. gotcha: a trap in the project's setup and how to avoid it. safety: a command or path to block. preference, lesson: about the user, for every project."),
    title: needed("title", "a short name").max(200).describe("Short, with words someone would search for"),
    text: needed("text", "the entry itself").max(4000).describe("The entry, as facts that make sense on their own. When it comes from the user's words, say only what they said: no places, cases, exceptions or examples that they didn't name. For safety, put the exact command in backticks"),
    why: z.string().max(2000).optional().describe("The reason, or for a gotcha what goes wrong"),
    paths: z.array(z.string()).max(20).optional().describe('Where it applies, such as ["docs/**"]. Leave it out for the whole project'),
    quote: needed("quote", "the user's own words, or the tool output that shows it").max(1000).describe("The user's words, exactly as they wrote them. For a gotcha, tool output is fine too. The user sees this when they decide"),
    change: z.enum(["new", "replace", "retire"]).optional().describe("Default: new"),
    id: z.string().optional().describe("For replace and retire: the id of the entry, such as D-012"),
  },
  annotations: label("Propose a rule for the user's review", "adds"),
}, async ({ project_path, ...input }) => answer(() => proposeTool(projectFor(project_path), input, ownedMapping()?.claudeSessionId)));

server.registerTool("recall", {
  description:
    "Read the project's approved rules, decisions and gotchas. Pass `query` to search by words, `id` for the full text of one entry, or nothing for a list of all. " +
    'Id "handoff" returns the note about where the last session stopped, and "last-session" the end of a session that left none. ' +
    'With `past_sessions`, `query` searches what the user and Claude said in earlier sessions instead: use it when the user refers to something from before and no entry covers it. Proposals that still wait for the user are not included. ' +
    'Example: {"query": "deploy production"}, then {"id": "D-012"}.',
  inputSchema: {
    project_path: projectPath,
    query: z.string().optional().describe("Words to look for. Plain text search, so use the words an entry would contain"),
    id: z.string().optional().describe('An id from a list or search, such as D-012, build-before-docs or session:1a2b3c4d@120, or "handoff" or "last-session"'),
    past_sessions: z.enum(["this_project", "all_projects"]).optional().describe("Search past sessions instead of approved entries. all_projects only when the user asks about work in other projects"),
    page,
  },
  annotations: label("Look up approved rules or past sessions", "reads"),
}, async ({ project_path, ...input }) => answer(() => {
  const project = projectFor(project_path);
  return recallTool(project, input, defaultWorkspacePath && project !== defaultWorkspacePath ? defaultWorkspacePath : undefined, ownedMapping()?.claudeSessionId);
}));

server.registerTool("handoff", {
  description:
    "Note where this session stopped, for the next one. It replaces the previous handoff and saves no rules or knowledge: use `propose` for those. " +
    "Use it when the user ends the session, or when long work stops half way.",
  inputSchema: {
    project_path: projectPath,
    stopped_at: needed("stopped_at", "one line on where the session stopped").describe("One line, such as: review of pull request 12 done, not merged"),
    summary: needed("summary", 'what was done, or "nothing"').describe("What was done, in 2 to 5 bullet points"),
    in_progress: needed("in_progress", 'unfinished work, or "nothing"').describe("Unfinished work: branches, pull requests, uncommitted changes"),
    next_steps: needed("next_steps", 'what comes next, or "nothing"').describe("What to do next, concretely"),
    blockers: z.string().optional(),
    test_results: z.string().optional(),
    dirty_branches: z.string().optional().describe("Branches with uncommitted or unpushed work"),
    prs: z.array(z.object({ url: z.string(), title: z.string(), status: z.string() })).optional(),
  },
  annotations: label("Leave a note for the next session", "replaces"),
}, async ({ project_path, ...input }) => answer(() => handoffTool(projectFor(project_path), input, ownedMapping()?.appSessionId)));

// --- For the plugin's subagent that reads finished sessions ---

// Other apps have neither that subagent nor the commands for the forms below.
const reader = new SessionReader();
if (isPluginCopy() && inClaude) {
  const only = `Only for the ${BIN}:session-reader subagent, which the user starts with /${BIN}:dream. It is blocked for any other agent.`;
  server.registerTool("read_session", {
    description: `Give the next finished session, in parts. ${only}`,
    inputSchema: { project_path: projectPath, part: z.number().int().min(1).optional().describe("Leave it out to open the next session") },
    annotations: label("Read a finished session", "reads"),
    _meta: { "anthropic/maxResultSizeChars": 100_000 },
  }, async ({ project_path, part }) => answer(() => reader.read(project_path ?? defaultProjectPath, part)));
  server.registerTool("submit_proposals", {
    description: `Hand in the proposals for the session that was just read. ${only}`,
    inputSchema: {
      project_path: projectPath,
      proposals: z.array(z.object({
        kind: z.enum(KINDS), title: z.string(), text: z.string(), why: z.string().optional(), replaces: z.string().optional(),
        evidence: z.array(z.object({ block: z.string().describe("The block's marker, such as B157"), quote: z.string().describe("Word for word from that block") })),
      })),
    },
    annotations: label("Hand in proposals from a finished session", "adds"),
  }, async ({ project_path, proposals }) => answer(() => reader.submit(project_path ?? defaultProjectPath, proposals)));
}

// --- For the person: the hook on a typed command calls this, never an agent ---

if (isPluginCopy() && hostApp() !== "cursor") {
  const ask: AskForm = async (message, properties) => {
    if (inClaude && !showsWhole(message, inTerminalVersion())) throw new CutOffError();
    // The person may take their time. The default would be a minute.
    if (!server.server.getClientCapabilities()?.elicitation) throw new Error("This app can't show a form.");
    // Not elicitInput: it throws where a required answer is missing, and the person should hear which one.
    const r = await server.server.request({ method: "elicitation/create", params: { mode: "form", message, requestedSchema: { type: "object", properties, required: required(properties) } } }, ElicitResultSchema, { timeout: 3_600_000 });
    return r.action === "accept" ? Object.fromEntries(Object.entries(r.content ?? {}).map(([k, v]) => [k, String(v)])) : null;
  };
  let open = false;
  if (!inClaude) server.registerTool("user_form", {
    description: `Opens a form for the user. Only right after the user typed a ${PRODUCT} command, such as "${BIN} review", and a message told you to call this.`,
    inputSchema: {},
    annotations: label("Ask the user in a form", "replaces"),
  }, async () => {
    const say = (text: string) => ({ content: [{ type: "text" as const, text }] });
    const asked = takeAsked();
    if (!asked) return { ...say(`The user didn't just type a ${PRODUCT} command, so no form was opened. They can type "${BIN} review", or start, off, personal or retire in place of review.`), isError: true };
    try { return say(await runForPerson(asked.action, asked.args, asked.project, inPages(ask))); }
    catch (err) { return say((err as Error).message); }
  });
  else server.registerTool("user_form", {
    description: `Opens a form for the user. Only for the commands that the user types, such as /${BIN}:review. It is blocked for agents.`,
    inputSchema: { action: z.enum(ACTIONS), args: z.string().optional() },
    annotations: label("Ask the user in a form", "replaces"),
  }, async ({ action, args }) => {
    let reason: string;
    if (open) reason = "A form is open already. Answer or decline that one first.";
    else {
      open = true;
      try { reason = await runForPerson(action, args ?? "", defaultProjectPath, ask); }
      catch (err) { reason = `${(err as Error).message}\nWhat you submitted before this is saved. In a terminal, this does the same: ${terminalLine(`${action === "start" ? "init" : action}${args ? ` ${args}` : ""}`)}`; }
      finally { open = false; }
    }
    // Blocking the command is what keeps the model out of it: the reason goes to the person only.
    // Claude Code shows it under a heading that sounds like an error, such as "A hook blocked your prompt".
    return { content: [{ type: "text" as const, text: JSON.stringify({ decision: "block", reason: `This is ${PRODUCT}'s answer, not an error.\n${reason}` }) }] };
  });
}

// --- Start server ---
async function main() {
  const transport = new StdioServerTransport();

  // Queue on disconnect: when Claude Code closes the stdio pipe, stdin
  // receives EOF. The MCP server process survives (Claude Code is known to
  // not kill child MCP servers on exit, issue #1935).
  //
  // Note: we listen on process.stdin directly because MCP SDK's
  // StdioServerTransport only handles 'data' and 'error' events — it does
  // not react to stdin 'end'/'close', so transport.onclose never fires on
  // its own. This bypasses that limitation.
  process.stdin.on("end", () => { void cleanupAndExit("stdin-end"); });
  process.stdin.on("close", () => { void cleanupAndExit("stdin-close"); });

  process.on("SIGINT", () => { void cleanupAndExit("sigint"); });
  process.on("SIGTERM", () => { void cleanupAndExit("sigterm"); });
  process.on("SIGHUP", () => { void cleanupAndExit("sighup"); });

  await server.connect(transport);

  // Repair common mistakes in calls before the arguments are validated.
  const deliver = transport.onmessage;
  transport.onmessage = (message) => {
    if ("method" in message && message.method === "tools/call" && message.params) {
      message.params.arguments = repairArguments(String(message.params.name), message.params.arguments);
    }
    deliver?.(message);
  };

  // Startup fallback: sessions left behind by a server that was killed before
  // it could queue them (e.g. SIGKILL from a force-closed editor) are added to
  // the audit queue. No worker starts here: starting one per session on every
  // server start is what re-ran the same audits without limit.
  setTimeout(() => {
    queueOrphansInBackground();
  }, 3000);
}

function queueOrphansInBackground(): void {
  if (!isOn(defaultProjectPath)) return;
  try {
    // Skip any session this server still owns through an active mapping file.
    const ownedAppIds = new Set(
      listClaudeSessionMappings(defaultProjectPath)
        .filter(m => isOwnedMapping(m.ownerPpid))
        .map(m => m.appSessionId),
    );
    for (const id of queueOrphanSessions(defaultProjectPath, ownedAppIds)) {
      logEvent(defaultProjectPath, "session_orphan_audit_queued", id, { closedByPpid: OWN_PPID, workerSpawned: false });
    }
  } catch (err) {
    process.stderr.write(`${PRODUCT} orphan scan failed: ${err}\n`);
  }
}

main().catch((err) => {
  process.stderr.write(`${PRODUCT} MCP server error: ${err}\n`);
  process.exit(1);
});
