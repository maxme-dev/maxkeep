/**
 * The published build never starts a model, and so needs no key and no login:
 * a third-party product may not send requests through someone's Claude
 * subscription. There, finished sessions are read inside the person's own Claude
 * Code, when they type the plugin's `dream` command. A build from source can
 * still start runs of its own.
 */

import { BIN } from "../brand.js";

declare const __NO_MODEL_RUNS__: boolean | undefined;

/** Fixed when the app is built, so no setting can lift it in a published copy. */
export function noModelRuns(): boolean {
  if (typeof __NO_MODEL_RUNS__ === "boolean") return __NO_MODEL_RUNS__;
  return process.env.TEST_NO_MODEL_RUNS === "1"; // running from source, in a test
}

export const USE_PLUGIN = `This version starts no model runs of its own, so it needs no API key and no login. ` +
  `To find rules in finished sessions, open the project in Claude Code with the ${BIN} plugin and type /${BIN}:dream.`;
