/**
 * Shared agent query options builder for the audits.
 */

import { ENV } from "../brand.js";
import { execSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { resolveAuthMode, loadCursorApiKey } from "./auth-config.js";
import { noModelRuns, USE_PLUGIN } from "./no-model-runs.js";


/**
 * Find the `claude` CLI binary path. Cached after first successful lookup.
 *
 * The Claude Agent SDK resolves its own executable via `import.meta.url`,
 * which is `undefined` inside our bundled CJS builds and crashes with
 * `fileURLToPath(undefined)` (B-006 / D-121). Every `sdk.query()` call must
 * set `pathToClaudeCodeExecutable` to the result of this function.
 *
 * Resolution order (B-009 — first match wins):
 *   1. `ENV.CLAUDE_EXECUTABLE` env var — explicit override for CI / unusual installs
 *   2. `CLAUDE_CODE_ENTRYPOINT` env var — set by Claude Code itself in some contexts
 *   3. `which`/`where.exe` PATH lookup. On Windows the npm shim is
 *      `claude.cmd`, but spawn() of .cmd hits CVE-2024-27980 EINVAL — so we
 *      derive the real `claude.exe` underneath
 *      `<npm-prefix>/node_modules/@anthropic-ai/claude-code/bin/claude.exe`
 *      and return that instead.
 *   4. Standard install locations (no PATH dependency):
 *      - ~/.local/bin/claude
 *      - /usr/local/bin/claude
 *      - /opt/homebrew/bin/claude (macOS Apple Silicon)
 *      - /usr/bin/claude
 *   5. nvm-managed installs: ~/.nvm/versions/node/* /bin/claude
 *
 * Returns undefined only if none of the above yields a readable file.
 * Callers should treat undefined as "claude not installed" and either
 * fail-fast with an actionable message or skip the LLM call.
 */
let _claudePath: string | undefined;
export function findClaudePath(): string | undefined {
  if (_claudePath !== undefined) return _claudePath || undefined;

  // 1. Explicit override
  const override = process.env[ENV.CLAUDE_EXECUTABLE];
  if (override && existsSync(override)) {
    _claudePath = override;
    return _claudePath;
  }

  // 2. SDK's own env var
  if (process.env.CLAUDE_CODE_ENTRYPOINT && existsSync(process.env.CLAUDE_CODE_ENTRYPOINT)) {
    _claudePath = process.env.CLAUDE_CODE_ENTRYPOINT;
    return _claudePath;
  }

  // 3. PATH lookup — `which` on POSIX, `where.exe` on Windows.
  // Use stdio:['ignore','pipe','ignore'] to suppress stderr leakage (Windows
  // PowerShell renders tool-not-found messages even when we try/catch).
  try {
    const lookup = process.platform === "win32" ? "where.exe claude" : "which claude";
    const p = execSync(lookup, { encoding: "utf-8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }).trim();
    const lines = p.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (process.platform === "win32") {
      // npm's claude.cmd is a shim that ultimately invokes the real
      // claude.exe under <npm-prefix>/node_modules/@anthropic-ai/claude-code/
      // bin/claude.exe. The Agent SDK can spawn .exe directly (no
      // CVE-2024-27980 EINVAL like .cmd/.bat) AND avoids the SDK's own
      // import.meta.url-based fallback which crashes inside our esbuild
      // bundle (fileURLToPath(undefined)). Always prefer the .exe.
      const cmd = lines.find((r) => /\\claude\.cmd$/i.test(r));
      if (cmd) {
        const exeCandidate = join(
          dirname(cmd),
          "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe",
        );
        if (existsSync(exeCandidate)) {
          _claudePath = exeCandidate;
          return _claudePath;
        }
      }
      // Fallback: any .exe directly in the where.exe output (rare on npm
      // installs but possible for custom layouts).
      const directExe = lines.find((r) => /\.exe$/i.test(r) && existsSync(r));
      if (directExe) {
        _claudePath = directExe;
        return _claudePath;
      }
      // Last resort on Windows: bare name / .ps1 / .cmd. SDK will likely
      // fail on these (.cmd → spawn EINVAL, bare → not executable by
      // cmd.exe), so caller's deterministic fallback kicks in.
    } else {
      const first = lines[0];
      if (first && existsSync(first)) {
        _claudePath = first;
        return _claudePath;
      }
    }
  } catch { /* not in PATH — continue to standard locations */ }

  // 4. Standard install locations
  const home = homedir();
  const standardPaths = [
    join(home, ".local", "bin", "claude"),
    "/usr/local/bin/claude",
    "/opt/homebrew/bin/claude",
    "/usr/bin/claude",
  ];
  for (const candidate of standardPaths) {
    if (existsSync(candidate)) {
      _claudePath = candidate;
      return _claudePath;
    }
  }

  // 5. nvm-managed installs (common on dev machines)
  try {
    const nvmDir = join(home, ".nvm", "versions", "node");
    if (existsSync(nvmDir)) {
      for (const ver of readdirSync(nvmDir)) {
        const candidate = join(nvmDir, ver, "bin", "claude");
        if (existsSync(candidate)) {
          _claudePath = candidate;
          return _claudePath;
        }
      }
    }
  } catch { /* nvm not present — fine */ }

  _claudePath = "";
  return undefined;
}

/** @internal Reset cached claude path. Used in tests only. */
export function _resetFindClaudePath(): void {
  _claudePath = undefined;
}

/**
 * Value to pass as the SDK's `pathToClaudeCodeExecutable` option.
 *
 * Always equal to findClaudePath() — the SDK needs an explicit path because
 * its own `fileURLToPath(import.meta.url)` fallback crashes inside our
 * esbuild bundle (import.meta.url is undefined there). On Windows
 * findClaudePath() now resolves the `.cmd` shim back to the real `.exe`
 * (CVE-2024-27980 only affected .cmd/.bat — passing .exe to spawn is safe).
 */
export function claudePathForSdk(): string | undefined {
  return findClaudePath();
}

export type AgentRole = "auditor";

/**
 * Build the env passed to every Claude Code subprocess we spawn for LLM work.
 *
 * Two things happen here:
 *   1. `ENV.SKIP_HOOKS` is set to suppress ghost app sessions when the sub-claude
 *      inadvertently launches <bin> as its own MCP server.
 *   2. If the user has selected `subscription` as the auth mode (either via
 *      `<bin> auth`, or by heuristic when only the
 *      subscription is detected), we delete `ANTHROPIC_API_KEY` before
 *      handing env to the subprocess. Claude Code checks the env var before
 *      its OAuth credentials, so leaving an empty-balance key in env would
 *      surface as "Credit balance is too low" or 401 auth errors even when
 *      the user has an active subscription. Delete, not empty string: Claude
 *      Code treats an empty-string value as "set" and still prefers it over
 *      OAuth.
 */
export function buildAgentEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    [ENV.SKIP_HOOKS]: "1",
  };
  if (noModelRuns()) throw new Error(USE_PLUGIN); // the commands stop earlier; this is for one that forgets to
  const mode = resolveAuthMode();
  if (mode === "subscription") {
    delete env.ANTHROPIC_API_KEY;
  }
  if (mode === "cursor_sdk") {
    // Hydrate CURSOR_API_KEY from cursor.yaml so the Cursor SDK adapter
    // (lazy-imported at agent invocation time) can pick it up via env.
    // If env already has a key, keep it — this lets users override the
    // saved file on a per-run basis without rewriting cursor.yaml.
    if (!env.CURSOR_API_KEY) {
      const fileKey = loadCursorApiKey();
      if (fileKey) env.CURSOR_API_KEY = fileKey;
    }
    // Cursor SDK doesn't read ANTHROPIC_API_KEY today, but if it ever
    // adds dual-provider support, an empty-balance Anthropic key in env
    // could surprise the user. Drop it explicitly.
    delete env.ANTHROPIC_API_KEY;
  }
  return env;
}
