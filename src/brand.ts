/**
 * Everything that carries the product's name or home, in one place.
 *
 * The name is not final until its trademark check is done, so nothing else in
 * src/ may spell it out: comments say "the app", "<bin>" and "<storage>", and
 * strings use these constants. test/brand.test.ts enforces that. To rename,
 * change this file, package.json, .claude-plugin/plugin.json, .mcp.json,
 * templates/ and the prose docs.
 */

/** Name shown to people. */
export const PRODUCT = "MAXME";

/** Command name; also names the per-user config and data directories. */
export const BIN = "maxme";

/** Directory that holds a project's knowledge base. */
export const STORAGE_DIR = `.${BIN}`;

/** Folders where other memory tools for Claude Code keep their notes in a project. Only read, to spot repeats. */
export const OTHER_MEMORY = [".axme-code"];

/** Name the MCP server is registered under. Tool names carry no prefix. */
export const MCP_SERVER = BIN;

/** Comment that carries PR metadata on a commit or push, when that check is on. */
export const GATE_MARKER = `#!${BIN}`;

const ENV_PREFIX = "MAXME_";

/** Environment variables the app reads or sets. */
export const ENV = {
  /** "1" silences every hook; set for the model runs the app starts itself. */
  SKIP_HOOKS: `${ENV_PREFIX}SKIP_HOOKS`,
  CLAUDE_EXECUTABLE: `${ENV_PREFIX}CLAUDE_EXECUTABLE`,
  WORKSPACE: `${ENV_PREFIX}WORKSPACE`,
  IDE: `${ENV_PREFIX}IDE`,
  SETUP_FROM_EXTENSION: `${ENV_PREFIX}SETUP_FROM_EXTENSION`,
  VERBOSE_FALLBACK: `${ENV_PREFIX}VERBOSE_FALLBACK`,
  NO_UPDATE_CHECK: `${ENV_PREFIX}NO_UPDATE_CHECK`,
} as const;

/**
 * GitHub "owner/repo" whose releases this build may ask about, or null while
 * there are none. Null means the update check makes no network request.
 */
export const RELEASE_REPO: string | null = null;
