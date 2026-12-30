import {
  noteAsked,
  typedCommand
} from "./chunk-RJJ5R3C5.mjs";
import "./chunk-NZNDTXKW.mjs";
import "./chunk-7XO472EW.mjs";
import "./chunk-DPEVNF5M.mjs";
import "./chunk-NID7WYF2.mjs";
import "./chunk-LKZA26L3.mjs";
import "./chunk-2BMF3R5U.mjs";
import "./chunk-3HFKX7S2.mjs";
import "./chunk-3F6ZAFR3.mjs";
import "./chunk-JQ3R7ONK.mjs";
import "./chunk-6YF6HCBZ.mjs";
import "./chunk-RYVGP2UE.mjs";
import "./chunk-2WHR6MCM.mjs";
import "./chunk-P5A45SAK.mjs";
import "./chunk-WNF3V5W2.mjs";
import {
  projectAt
} from "./chunk-2WDNZVLR.mjs";
import "./chunk-DACRIX4P.mjs";
import "./chunk-LEFYAKYC.mjs";
import "./chunk-LYLELYCV.mjs";
import "./chunk-NIKN5KPI.mjs";
import "./chunk-JIV6GFMR.mjs";
import "./chunk-JZ26DZMD.mjs";
import "./chunk-LNTKUHOU.mjs";
import "./chunk-QQWBCUXM.mjs";
import "./chunk-GWIXZRR5.mjs";
import "./chunk-LR3JQIFO.mjs";
import "./chunk-W2VXCJCX.mjs";
import {
  BIN,
  ENV,
  PRODUCT
} from "./chunk-YAFGQ22W.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/hooks/user-prompt.ts
function runUserPromptHook(sent) {
  if (process.env[ENV.SKIP_HOOKS] === "1") return;
  const { prompt, cwd } = sent ?? {};
  const typed = typeof prompt === "string" && typeof cwd === "string" ? typedCommand(prompt) : null;
  if (!typed) return;
  noteAsked({ ...typed, project: projectAt(cwd) ?? cwd });
  const additionalContext = `The user typed a ${PRODUCT} command. Call the tool \`user_form\` of the ${BIN} server now, once, before anything else. It asks the user in a form. Then pass on its answer in full, and do nothing else.`;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext } }) + "\n");
}
export {
  runUserPromptHook
};
