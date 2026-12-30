// src/types.ts
var APP_VERSION = true ? "0.7.0-beta.2" : "0.0.0-dev";
var DEFAULT_AUDITOR_MODEL = "claude-sonnet-4-6";
var DEFAULT_ANALYZE_MODEL = "claude-haiku-5-5";
var DEFAULT_PROJECT_CONFIG = {
  analyzeModel: DEFAULT_ANALYZE_MODEL,
  auditorModel: DEFAULT_AUDITOR_MODEL,
  commitTag: false,
  git: "on",
  historySkip: []
};

export {
  APP_VERSION,
  DEFAULT_PROJECT_CONFIG
};
