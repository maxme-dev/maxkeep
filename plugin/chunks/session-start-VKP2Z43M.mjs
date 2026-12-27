import {
  isOn
} from "./chunk-MTXSS2MU.mjs";
import {
  configExists
} from "./chunk-B5HZIK3A.mjs";
import "./chunk-LEXWVZLY.mjs";
import "./chunk-LNTKUHOU.mjs";
import "./chunk-LMGET7CT.mjs";
import "./chunk-WRAB3NTU.mjs";
import {
  ENV,
  PRODUCT
} from "./chunk-SPPRDQP3.mjs";
import "./chunk-LR3JQIFO.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/hooks/session-start.ts
async function runSessionStartHook(workspacePath) {
  if (process.env[ENV.SKIP_HOOKS] === "1") return;
  let cwdFromStdin;
  try {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const raw = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
    if (typeof raw.cwd === "string") cwdFromStdin = raw.cwd;
  } catch {
  }
  const root = workspacePath ?? cwdFromStdin ?? process.cwd();
  if (!configExists(root) || !isOn(root)) return;
  const additionalContext = `[${PRODUCT}] Turned on for this project. \`recall\` finds its approved rules and decisions.`;
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } }) + "\n"
  );
}
export {
  runSessionStartHook
};
