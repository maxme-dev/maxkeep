/**
 * Can the model runs we start sign in?
 *
 * Asks Claude Code itself, in the same environment those runs get. Finding a
 * binary, a keychain entry or a credentials file is not enough: the login may
 * have expired, or belong to another config directory (CLAUDE_CONFIG_DIR).
 */

import { execFile } from "node:child_process";
import { buildAgentEnv, findClaudePath } from "./agent-options.js";
import { resolveAuthMode } from "./auth-config.js";

export type LoginState =
  /** Confirmed, or a key is set that Claude Code will use. */
  | { state: "ok"; detail: string }
  /** Model runs would fail. `fix` says what to do. */
  | { state: "failed"; detail: string; fix: string }
  /** Claude Code gave no usable answer; a run may still work. */
  | { state: "unknown"; detail: string };

export type StatusRunner = (claude: string, env: NodeJS.ProcessEnv) => Promise<string>;

const TIMEOUT_MS = 15_000;

/** `claude auth status` prints JSON whether or not it exits 0. */
const runStatus: StatusRunner = (claude, env) =>
  new Promise((done, fail) => {
    execFile(claude, ["auth", "status"], { env, timeout: TIMEOUT_MS, encoding: "utf-8" }, (err, stdout) => {
      if (stdout.trim()) done(stdout);
      else fail(err ?? new Error("no output"));
    }).stdin?.end();
  });

export async function checkLogin(opts: { run?: StatusRunner; claudePath?: string | null } = {}): Promise<LoginState> {
  const env = buildAgentEnv();

  if (resolveAuthMode() === "cursor_sdk") {
    return env.CURSOR_API_KEY
      ? { state: "ok", detail: "Cursor API key (not verified)" }
      : { state: "failed", detail: "Cursor mode is chosen but there is no Cursor API key.", fix: "Set CURSOR_API_KEY or choose another sign-in." };
  }

  const claude = opts.claudePath === undefined ? findClaudePath() : opts.claudePath;
  if (!claude) {
    return {
      state: "failed",
      detail: "The `claude` command was not found. Model runs need it, also with an API key.",
      fix: "Install Claude Code: https://code.claude.com/docs",
    };
  }
  if (env.ANTHROPIC_API_KEY?.trim()) return { state: "ok", detail: "ANTHROPIC_API_KEY (not verified)" };

  let status: { loggedIn?: unknown; authMethod?: unknown; configDirectory?: unknown };
  try {
    status = JSON.parse(await (opts.run ?? runStatus)(claude, env));
  } catch (err) {
    return { state: "unknown", detail: `\`claude auth status\` gave no usable answer (${(err as Error).message.split("\n")[0]}).` };
  }
  if (typeof status?.loggedIn !== "boolean") {
    return { state: "unknown", detail: "`claude auth status` did not say whether you are logged in." };
  }

  const configDir = typeof status.configDirectory === "string" ? status.configDirectory : env.CLAUDE_CONFIG_DIR;
  const where = configDir ? ` (config directory ${configDir})` : "";
  if (status.loggedIn) {
    const method = typeof status.authMethod === "string" ? ` via ${status.authMethod}` : "";
    return { state: "ok", detail: `Claude Code login${method}${where}` };
  }
  const prefix = env.CLAUDE_CONFIG_DIR ? `CLAUDE_CONFIG_DIR="${env.CLAUDE_CONFIG_DIR}" ` : "";
  return {
    state: "failed",
    detail: `Claude Code is not logged in${where}.`,
    fix: `Run: ${prefix}claude auth login` +
      (env.CLAUDE_CONFIG_DIR ? "" : "\nIf you use another config directory, set CLAUDE_CONFIG_DIR to it."),
  };
}
