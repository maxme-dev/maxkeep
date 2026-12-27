import {
  BIN
} from "./chunk-SPPRDQP3.mjs";

// src/utils/no-model-runs.ts
function noModelRuns() {
  if (true) return true;
  return process.env.TEST_NO_MODEL_RUNS === "1";
}
var USE_PLUGIN = `This version starts no model runs of its own, so it needs no API key and no login. To find rules in finished sessions, open the project in Claude Code with the ${BIN} plugin and type /${BIN}:dream.`;

export {
  noModelRuns,
  USE_PLUGIN
};
