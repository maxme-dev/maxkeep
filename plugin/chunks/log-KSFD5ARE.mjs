import {
  localTime,
  whyLoaded
} from "./chunk-2BMF3R5U.mjs";
import {
  readLoads
} from "./chunk-JQ3R7ONK.mjs";
import "./chunk-P5A45SAK.mjs";
import {
  clean,
  oneLine
} from "./chunk-WNF3V5W2.mjs";
import "./chunk-2WDNZVLR.mjs";
import "./chunk-DACRIX4P.mjs";
import "./chunk-LEFYAKYC.mjs";
import "./chunk-NIKN5KPI.mjs";
import {
  readWorklog
} from "./chunk-7JWD5WFV.mjs";
import "./chunk-JIV6GFMR.mjs";
import "./chunk-JZ26DZMD.mjs";
import "./chunk-LNTKUHOU.mjs";
import {
  howTo
} from "./chunk-QQWBCUXM.mjs";
import "./chunk-GWIXZRR5.mjs";
import "./chunk-LR3JQIFO.mjs";
import "./chunk-W2VXCJCX.mjs";
import "./chunk-YAFGQ22W.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/tools/log.ts
var SHOWN = 30;
function showLog(projectPath, limit = SHOWN) {
  const rows = [...loadRows(readLoads(projectPath)), ...gateRows(projectPath)].sort((a, b) => b.at - a.at);
  if (!rows.length) {
    return `Nothing is logged on this machine yet. If you turned this project on before the log existed, run \`${howTo("init")}\` once.`;
  }
  const out = rows.slice(0, limit).map((r) => {
    const start = `${localTime(r.at)}  ${r.what.padEnd(9)}`;
    return [start + shown(r.text), ...r.reason ? [" ".repeat(start.length) + shown(r.reason)] : []].join("\n");
  });
  if (rows.length > limit) out.push(`
${rows.length - limit} earlier. To see more: ${howTo(`log --limit ${Math.min(rows.length, limit * 10)}`)}`);
  return out.join("\n");
}
var shown = (text) => clean(oneLine(text));
function loadRows(loads) {
  const groups = [];
  for (const l of loads) {
    const at = Date.parse(l.at);
    const key = JSON.stringify([l.session, l.why, l.file]);
    const same = groups.find((g) => at - g.at < TOGETHER_MS && g.key === key);
    if (same) same.ids.add(l.id);
    else groups.push({ key, at, ids: /* @__PURE__ */ new Set([l.id]), load: l });
  }
  return groups.map((g) => ({ at: g.at, what: "loaded", text: `${[...g.ids].sort().join(", ")}: ${whyLoaded(g.load)}` }));
}
var TOGETHER_MS = 5e3;
function gateRows(projectPath) {
  return readWorklog(projectPath, { type: "safety_block" }).flatMap((e) => {
    const at = Date.parse(e.timestamp);
    const text = (key) => typeof e.data?.[key] === "string" ? e.data[key] : "";
    if (Number.isNaN(at)) return [];
    return [{ at, what: text("rule") === "ask" ? "asked" : "blocked", text: `${text("tool")}: ${text("target")}`, reason: text("reason") }];
  });
}
export {
  SHOWN,
  showLog
};
