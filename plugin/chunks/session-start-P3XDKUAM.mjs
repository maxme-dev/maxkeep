import {
  wantedFiles,
  wantedPersonalFiles
} from "./chunk-WNF3V5W2.mjs";
import {
  isOn
} from "./chunk-2WDNZVLR.mjs";
import "./chunk-DACRIX4P.mjs";
import "./chunk-LEFYAKYC.mjs";
import "./chunk-NIKN5KPI.mjs";
import {
  configExists
} from "./chunk-JIV6GFMR.mjs";
import "./chunk-JZ26DZMD.mjs";
import "./chunk-LNTKUHOU.mjs";
import "./chunk-QQWBCUXM.mjs";
import "./chunk-GWIXZRR5.mjs";
import "./chunk-LR3JQIFO.mjs";
import "./chunk-W2VXCJCX.mjs";
import {
  ENV,
  PRODUCT
} from "./chunk-YAFGQ22W.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/entries/rules-text.ts
var TEXT_LIMIT = 9e3;
function rulesAsText(projectPath) {
  const always = [];
  const forPaths = [];
  const leftOut = [];
  let left = TEXT_LIMIT;
  const add = (to, id, line) => {
    const size = Buffer.byteLength(line) + 1;
    if (size > left) {
      leftOut.push(id);
      return;
    }
    left -= size;
    to.push(line);
  };
  const stores = [wantedFiles(projectPath), wantedPersonalFiles()];
  const files = stores.flatMap(({ wanted }) => [...wanted].map(([id, file]) => ({ id, ...split(file) })));
  for (const { id, paths, text } of files) if (!paths) add(always, id, `- ${text}`);
  for (const { id, paths, text } of files) if (paths) add(forPaths, id, `- For ${paths.join(", ")}: ${text}`);
  leftOut.push(...stores.flatMap((s) => s.leftOut));
  const parts = [];
  if (always.length) parts.push(`Rules the user approved. Follow them in the whole session:
${always.join("\n")}`);
  if (forPaths.length) parts.push(`Rules the user approved for certain files. Follow each one when you read or change a file that matches:
${forPaths.join("\n")}`);
  if (leftOut.length) parts.push(`${leftOut.length} more approved ${leftOut.length === 1 ? "rule" : "rules"} did not fit here. Use \`recall\` to find those for a file or subject before you work on it. ${leftOut.slice(0, 40).join(", ")}${leftOut.length > 40 ? " and others" : ""}.`);
  return parts.join("\n\n");
}
function split(file) {
  const m = /^---\npaths: (\[.*\])\n---\n/.exec(file);
  const text = file.slice(m?.[0].length ?? 0).trim().replace(/\n/g, "\n  ");
  return { paths: m && JSON.parse(m[1]).map((p) => p.replace(/\\([[\]])/g, "$1")), text };
}

// src/hooks/session-start.ts
function runSessionStartHook(projectPath, ide) {
  if (process.env[ENV.SKIP_HOOKS] === "1" || !projectPath || !configExists(projectPath) || !isOn(projectPath)) return;
  let rules;
  try {
    rules = rulesAsText(projectPath);
  } catch (err) {
    rules = `Its approved rules could not be read, so none are loaded. Tell the user: ${err.message}`;
  }
  const text = `[${PRODUCT}] Turned on for this project. \`recall\` finds its approved rules and decisions. In calls to its tools, pass project_path: ${JSON.stringify(projectPath)}.${rules && `

${rules}`}`;
  process.stdout.write(JSON.stringify(ide === "cursor" ? { additional_context: text } : { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } }) + "\n");
}
export {
  runSessionStartHook
};
