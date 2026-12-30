// src/brand.ts
var PRODUCT = "MaxKeep";
var BIN = "maxkeep";
var OLD_BIN = "maxme";
var NAMES = [BIN, OLD_BIN];
var ANY_BIN = `(?:${NAMES.join("|")})`;
var FILES = "maxme";
var RULE_TAG = "MAXME";
var STORAGE_DIR = `.${FILES}`;
var OTHER_MEMORY = [".axme-code"];
var MCP_SERVER = BIN;
var GATE_MARKER = `#!${BIN}`;
var OLD_GATE_MARKER = `#!${OLD_BIN}`;
var ENV_PREFIX = "MAXME_";
var ENV = {
  /** "1" silences every hook; set for the model runs the app starts itself. */
  SKIP_HOOKS: `${ENV_PREFIX}SKIP_HOOKS`,
  CLAUDE_EXECUTABLE: `${ENV_PREFIX}CLAUDE_EXECUTABLE`,
  WORKSPACE: `${ENV_PREFIX}WORKSPACE`,
  IDE: `${ENV_PREFIX}IDE`,
  SETUP_FROM_EXTENSION: `${ENV_PREFIX}SETUP_FROM_EXTENSION`,
  VERBOSE_FALLBACK: `${ENV_PREFIX}VERBOSE_FALLBACK`,
  NO_UPDATE_CHECK: `${ENV_PREFIX}NO_UPDATE_CHECK`
};
var RELEASE_REPO = null;

export {
  PRODUCT,
  BIN,
  OLD_BIN,
  NAMES,
  ANY_BIN,
  FILES,
  RULE_TAG,
  STORAGE_DIR,
  OTHER_MEMORY,
  MCP_SERVER,
  GATE_MARKER,
  OLD_GATE_MARKER,
  ENV,
  RELEASE_REPO
};
