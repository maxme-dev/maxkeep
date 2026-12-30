/**
 * Everything that carries the product's name or home, in one place.
 *
 * Nothing else in src/ may spell it out: comments say "the app", "<bin>" and "<storage>", and
 * strings use these constants. test/brand.test.ts enforces that. To rename,
 * change this file, package.json, .claude-plugin/plugin.json, .mcp.json,
 * templates/ and the prose docs.
 */

/** Name shown to people. */
export const PRODUCT = "MaxKeep";

/** Command name, and the name of the plugin and its server. */
export const BIN = "maxkeep";

/** The name until 0.7.0-beta.1. People may still have it in settings and scripts, so whatever recognizes our own things knows both. */
export const OLD_BIN = "maxme";

/** Our own names, the present one first. */
export const NAMES: readonly string[] = [BIN, OLD_BIN];

/** Either name, for use inside a regular expression. */
export const ANY_BIN = `(?:${NAMES.join("|")})`;

/**
 * The platform's name, for folders and files: `.maxme/`, `.claude/rules/maxme/`. They
 * hold what the user approved, so they keep their name whatever the product is called.
 */
export const FILES = "maxme";

/** What marks a rule file as ours, also part of the platform. A change here would rewrite the files in every project. */
export const RULE_TAG = "MAXME";

/** Directory that holds a project's knowledge base. */
export const STORAGE_DIR = `.${FILES}`;

/** Folders where other memory tools for Claude Code keep their notes in a project. Only read, to spot repeats. */
export const OTHER_MEMORY = [".axme-code"];

/** Name the MCP server is registered under. Tool names carry no prefix. */
export const MCP_SERVER = BIN;

/** Comment that carries PR metadata on a commit or push, when that check is on. */
export const GATE_MARKER = `#!${BIN}`;

/** The same from before the name changed, which still counts. */
export const OLD_GATE_MARKER = `#!${OLD_BIN}`;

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
