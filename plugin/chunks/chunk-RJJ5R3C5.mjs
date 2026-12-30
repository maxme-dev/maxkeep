import {
  olderEntries
} from "./chunk-NZNDTXKW.mjs";
import {
  initProject,
  offerCleanUp
} from "./chunk-7XO472EW.mjs";
import {
  turnOff
} from "./chunk-DPEVNF5M.mjs";
import {
  moveOldList,
  personalStatus,
  turnPersonal
} from "./chunk-NID7WYF2.mjs";
import {
  retireRule
} from "./chunk-LKZA26L3.mjs";
import {
  askToTrust
} from "./chunk-3HFKX7S2.mjs";
import {
  approveIt,
  automaticStatus,
  leaveIt,
  removeIt,
  textOf,
  toLookAt
} from "./chunk-3F6ZAFR3.mjs";
import {
  automaticIsOn,
  setAutomatic
} from "./chunk-6YF6HCBZ.mjs";
import {
  acceptProposal,
  isPersonal,
  lookAlikes,
  previewOf,
  rejectProposal,
  splitPaths,
  splitWhy,
  targetOf,
  waitingProposals,
  writtenIn
} from "./chunk-RYVGP2UE.mjs";
import {
  approvedEntries,
  personalEntries,
  retireApproved
} from "./chunk-P5A45SAK.mjs";
import {
  alwaysLoaded,
  checkText,
  clean,
  oneLine,
  overLimit,
  personalDetail,
  personalIsOn,
  sizeOf,
  updateRuleFiles
} from "./chunk-WNF3V5W2.mjs";
import {
  trusts,
  whyNotOn
} from "./chunk-2WDNZVLR.mjs";
import {
  gitMismatch
} from "./chunk-DACRIX4P.mjs";
import {
  howTo,
  terminalLine
} from "./chunk-QQWBCUXM.mjs";
import {
  atomicWrite,
  readSafe,
  removeFile
} from "./chunk-LR3JQIFO.mjs";
import {
  hostApp
} from "./chunk-W2VXCJCX.mjs";
import {
  ANY_BIN,
  PRODUCT,
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/forms/form.ts
var MESSAGE_LIMIT = 3500;
var CutOffError = class extends Error {
};
var TERMINAL_LINES = 3;
var TERMINAL_WIDTH = 76;
var showsWhole = (message, terminal) => !terminal || message.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / TERMINAL_WIDTH)), 0) <= TERMINAL_LINES;
var inTerminalVersion = (env = process.env) => (env.CLAUDE_CODE_ENTRYPOINT ?? "cli") === "cli";
var choice = (title, options, preset) => ({ type: "string", title, enum: options, ...preset === void 0 ? {} : { default: preset } });
var required = (fields) => Object.entries(fields).filter(([, f]) => "enum" in f && f.default === void 0).map(([k]) => k);
var text = (title, preset) => ({ type: "string", title, ...preset ? { default: preset } : {} });
var quoted = (s) => s.split("\n").map((l) => `> ${l}`).join("\n");
function parts(message, limit = MESSAGE_LIMIT) {
  const out = [];
  let rest = message;
  while (rest.length > limit) {
    const at = rest.lastIndexOf("\n", limit);
    const cut = at > limit / 2 ? at : limit;
    out.push(rest.slice(0, cut));
    rest = rest.slice(at > limit / 2 ? cut + 1 : cut);
    if (cut === limit) rest = `> ${rest}`;
  }
  return [...out, rest];
}
var READ_ON = "Read on";
var STOP = "Stop here";
async function askLong(ask, message, fields) {
  const all = parts(message);
  for (const [i, part] of all.slice(0, -1).entries()) {
    const a = await ask(`${part}

(Part ${i + 1} of ${all.length})`, { go: choice("Next", [READ_ON, STOP], READ_ON) });
    if (a?.go !== READ_ON) return null;
  }
  return ask(all.at(-1), fields);
}
var PAGE_LINES = 12;
var PAGE_WIDTH = 72;
var PAGE_PLAIN = 5;
var rows = (line) => Math.max(1, Math.ceil(line.length / PAGE_WIDTH));
function pages(message) {
  const lines = message.split("\n").flatMap((line) => {
    if (!line.includes(" ") && rows(line) <= PAGE_PLAIN) return [line];
    const mark = line.startsWith("> ") ? "> " : "";
    const out = [];
    let rest = line;
    while (rest.length > PAGE_WIDTH) {
      const at = rest.lastIndexOf(" ", PAGE_WIDTH);
      const cut = at > PAGE_WIDTH / 2 ? at : PAGE_WIDTH;
      out.push(rest.slice(0, cut));
      rest = mark + rest.slice(cut === at ? cut + 1 : cut);
    }
    return [...out, rest];
  });
  if (lines.reduce((n, l) => n + rows(l), 0) <= PAGE_PLAIN) return [message];
  const all = [[]];
  let used = 0;
  for (const line of lines) {
    if (used && used + rows(line) > PAGE_LINES) {
      all.push([]);
      used = 0;
    }
    all.at(-1).push(line);
    used += rows(line);
  }
  return all.map((page, i) => {
    const end = all.length > 1 ? `End of page ${i + 1} of ${all.length}` : "End of the text";
    return [`Can't see "${end}" below? Then make this window taller first.`, "", ...page, `(${end})`].join("\n");
  });
}
var LATER = "Decide later";
var NOT_NOW = "Not now";
var KEEP_ON = "Keep it on";
var CHANGES_NOTHING = [LATER, NOT_NOW, KEEP_ON, "No"];
var safeFirst = (fields) => Object.fromEntries(Object.entries(fields).map(([k, f]) => {
  const safe = "enum" in f ? f.enum.find((o) => CHANGES_NOTHING.includes(o)) : void 0;
  return [k, "enum" in f && safe ? { ...f, enum: [safe, ...f.enum.filter((o) => o !== safe)] } : f];
}));
var inPages = (ask) => async (message, fields) => {
  const all = pages(message);
  for (const page of all.slice(0, -1)) {
    const a = await ask(page, { go: choice("Next", [READ_ON, STOP]) });
    if (a?.go !== READ_ON) return null;
  }
  return ask(all.at(-1), safeFirst(fields));
};
function asForms(ask) {
  let printed = [];
  const rest = () => {
    const all = printed.join("\n").trim();
    printed = [];
    return all;
  };
  return {
    rest,
    print: (line) => {
      printed.push(line);
    },
    ask: async (question) => {
      const yesNo = /\s*\[y\/N\]\s*$/i;
      const q = question.trim();
      const isYesNo = yesNo.test(q);
      const label = q.replace(yesNo, "").replace(/:$/, "");
      const a = await askLong(ask, [rest(), label].filter(Boolean).join("\n\n"), { answer: isYesNo ? choice("Your answer", ["No", "Yes"]) : text("Your answer") });
      if (!a) return null;
      return isYesNo ? a.answer === "Yes" ? "y" : "n" : a.answer ?? "";
    }
  };
}

// src/forms/person.ts
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// src/forms/review-form.ts
var PER_FORM = 10;
var REJECT = "Reject";
var EDIT = "Edit it first";
var ACCEPT = "Accept";
var BOTH = "Accept, and keep what you have too";
var ONE_BY_ONE = "Choose one by one";
var allOf = (what, n) => n === 1 ? `${what} it` : `${what} all ${n}`;
var EVERY = "Accept, for every session of every project";
var LOOKUP = "Accept, only for when Claude looks it up";
var RULE = "Accept, and choose the gate rule next";
var replaceLabel = (id) => `Replace ${id} with it`;
var GROUPS = {
  said: { title: "New, from what you said", accept: true },
  suggested: { title: "New, suggested by Claude", accept: true },
  have: { title: "You already have these, word for word", accept: false },
  look: { title: "Need a closer look", accept: false }
};
var SHORT = 400;
var FROM = { user: "You said", agent: "Quoted by the agent, not checked", import: "From EchoMem", assistant: "The agent said", command: "Command", result: "Output", error: "Error", notice: "Notice" };
var entryText = (e) => `${e.id}: ${clean(e.title)}
${quoted(clean(e.text))}`;
var besideOf = (list) => JSON.stringify(list.map((e) => [e.id, e.title, e.text]));
function itemFor(projectPath, p, edited = false) {
  const acts = /* @__PURE__ */ new Map();
  const lines = [];
  let beside = [];
  let look = "", have = false;
  const accept = (label, opts = {}) => acts.set(label, { do: "accept", opts });
  lines.push(quoted(p.title), quoted(p.text));
  if (p.paths?.length) lines.push(`Applies to: ${p.paths.join(", ")}`);
  lines.push(...p.evidence.map((e) => `${FROM[e.from] ?? e.from}: "${oneLine(e.quote)}"`));
  if (p.asks) lines.push(`Not added automatically: ${p.asks}.`);
  if (p.change) {
    try {
      const target = targetOf(projectPath, p);
      beside = [target];
      look = p.change === "retire" ? `would take out ${target.id}` : `would replace ${target.id}`;
      lines.push(p.change === "retire" ? "It would take this out:" : "It would replace this:", entryText(target));
      accept(p.change === "retire" ? `Take out ${target.id}` : replaceLabel(target.id));
    } catch (err) {
      look = "can't be done as it is";
      lines.push(clean(err.message));
    }
  } else if (p.kind === "safety") {
    acts.set(RULE, { do: "rule" });
  } else {
    const { matches, nothingNew, says } = lookAlikes(projectPath, p);
    beside = matches;
    const loads = isPersonal(p) && !p.paths?.length;
    if (nothingNew) {
      lines.push("You already have this one, word for word.");
      have = true;
    } else if (matches.length) {
      lines.push(says ? "It says it replaces something. The closest you have:" : "It looks like what you have:", ...matches.map(entryText));
      look = `looks like ${matches.map((m) => m.id).join(" and ")}`;
    }
    if (loads) look ||= "for every project";
    const fresh = matches.length ? BOTH : ACCEPT;
    if (!nothingNew && loads) {
      accept(EVERY, { load: "always" });
      accept(LOOKUP, { load: "search" });
    } else if (!nothingNew) accept(fresh);
    if (!loads) for (const m of matches) accept(replaceLabel(m.id), { id: m.id, how: "replace" });
    const personal2 = !isPersonal(p) && personalDetail([p.title, p.text, ...p.evidence.map((e) => e.quote), ...p.paths ?? []]);
    if (personal2) {
      lines.push(`Careful: project rules are meant to be shared, and ${personal2}.`);
      look ||= "may hold something personal";
    }
    const written = !isPersonal(p) && !nothingNew && writtenIn(projectPath, p);
    if (written) {
      lines.push(written);
      look ||= "may be written down already";
    }
  }
  acts.set(REJECT, { do: "reject" });
  if (p.change !== "retire") acts.set(EDIT, { do: "edit" });
  acts.set(LATER, { do: "later" });
  const kind = nameOf(p), title = oneLine(p.title).slice(0, 120);
  const head = kind === "New rule" ? title : `${kind}: ${title}`;
  const whole = clean([head, quoted(p.text), ...p.paths?.length ? [`Applies to: ${p.paths.join(", ")}`] : [], ...p.asks ? [`Not added automatically: ${p.asks}.`] : []].join("\n"));
  if (whole.length > SHORT || title !== oneLine(p.title)) look ||= "long";
  const group = have ? "have" : look || !acts.has(ACCEPT) ? "look" : p.basis === "user" ? "said" : "suggested";
  const brief = group === "said" || group === "suggested" ? whole : clean(`${head}${look ? ` (${look})` : ""}`);
  return { p, edited, shown: clean(lines.join("\n")), beside: besideOf(beside), acts, group, brief };
}
var nameOf = (p) => p.change === "retire" ? "Take out a rule" : p.change === "replace" ? `Changed ${p.kind}` : p.kind === "safety" ? "Safety rule" : `New ${p.kind}`;
async function reviewInForms(projectPath, ask) {
  const report = { accepted: [], rejected: 0, left: 0, notes: [], stopped: false };
  const note = (line) => {
    report.notes.push(line);
  };
  const later = /* @__PURE__ */ new Set();
  const edits = /* @__PURE__ */ new Map();
  const again = /* @__PURE__ */ new Map();
  const original = /* @__PURE__ */ new Map();
  const oneByOne = /* @__PURE__ */ new Set();
  const numbers = /* @__PURE__ */ new Map();
  const itemOf = (w) => itemFor(projectPath, edits.get(w.id) ?? w, edits.has(w.id));
  const decide = async (item, act) => {
    const { id } = item.p;
    if (act.do === "later") {
      later.add(id);
      return;
    }
    try {
      if (act.do === "reject") {
        rejectProposal(projectPath, original.get(id));
        report.rejected++;
        return;
      }
      if (act.do === "edit") {
        const changed = await editForm(item.p, ask);
        if (changed) {
          edits.set(id, { ...item.p, ...changed });
          again.set(id, "with your changes");
        } else later.add(id);
        return;
      }
      const opts = act.do === "accept" ? { ...act.opts } : {};
      if (act.do === "rule") {
        const rule = await ruleForm(item.p, ask);
        if (!rule) {
          later.add(id);
          return;
        }
        opts.rule = rule;
      }
      if (itemFor(projectPath, item.p, item.edited).beside !== item.beside) {
        again.set(id, "what you have changed since it was shown");
        return;
      }
      const e = previewOf(projectPath, item.p, opts);
      const room = e ? await roomForm(projectPath, e, ask, note) : {};
      if (!room) {
        later.add(id);
        return;
      }
      Object.assign(opts, room);
      report.accepted.push(acceptProposal(projectPath, item.p, { ...opts, edited: item.edited }));
      updateRuleFiles(projectPath, note);
    } catch (err) {
      note(`${oneLine(item.p.title)}: ${clean(err.message)}`);
      later.add(id);
    }
  };
  while (!report.stopped) {
    const waiting = waitingProposals(projectPath).filter((p) => !later.has(p.id));
    if (!waiting.length) break;
    for (const p of waiting) original.set(p.id, p);
    const single = waiting.filter((p) => again.has(p.id) || oneByOne.has(p.id));
    if (!single.length && waiting.length > 1) {
      const batch2 = [];
      let size = 0;
      for (const w of waiting.slice(0, PER_FORM)) {
        const item = itemOf(w);
        size += item.brief.length + 6;
        if (batch2.length && size > MESSAGE_LIMIT - 600) break;
        batch2.push(item);
      }
      const some = Object.keys(GROUPS).map((g) => ({ ...GROUPS[g], items: batch2.filter((i) => i.group === g) })).filter((g) => g.items.length);
      let n = 0;
      numbers.clear();
      for (const i of some.flatMap((g) => g.items)) numbers.set(i.p.id, ++n);
      const nr = (i) => numbers.get(i.p.id);
      const rest = waiting.length - batch2.length;
      const message2 = [
        `${batch2.length} to decide${rest ? `, and ${rest} more after these` : ""}. Pick a choice in each list, then submit. "${ONE_BY_ONE}" shows everything about each one.`,
        ...some.map((g) => `${g.title}:
${g.items.map((i) => `${nr(i)}. ${i.brief}`).join("\n\n")}`)
      ].join("\n\n");
      const fields2 = Object.fromEntries(some.map((g, i) => [`kind_${i + 1}`, choice(
        `${g.title}: ${g.items.map(nr).join(", ")}`,
        [...g.accept ? [allOf("Accept", g.items.length)] : [], ONE_BY_ONE, allOf(REJECT, g.items.length), LATER]
      )]));
      const answers2 = await askLong(ask, message2, fields2);
      if (!answers2) {
        report.stopped = true;
        break;
      }
      for (const [i, g] of some.entries()) {
        const a = answers2[`kind_${i + 1}`];
        for (const item of g.items) {
          if (a === ONE_BY_ONE) oneByOne.add(item.p.id);
          else if (g.accept && a === allOf("Accept", g.items.length)) await decide(item, item.acts.get(ACCEPT));
          else await decide(item, { do: a === allOf(REJECT, g.items.length) ? "reject" : "later" });
        }
      }
      continue;
    }
    const batch = [];
    let message = single.length > 1 ? `${single.length} to decide. Pick a choice in each list, then submit.` : "Pick a choice, then submit.";
    const fields = {};
    for (const w of (single.length ? single : waiting).sort((a, b) => Number(again.has(b.id)) - Number(again.has(a.id))).slice(0, PER_FORM)) {
      const item = itemOf(w);
      const n = numbers.get(w.id) ?? batch.length + 1;
      const why = again.get(w.id);
      const block = `

${n}. ${nameOf(item.p)}${why ? ` (again: ${why})` : ""}
${item.shown}`;
      if (batch.length && message.length + block.length > MESSAGE_LIMIT) break;
      message += block;
      batch.push(item);
      fields[`answer_${batch.length}`] = choice(`${n}. ${oneLine(item.p.title).slice(0, 80)}`, [...item.acts.keys()]);
    }
    const answers = await askLong(ask, message, fields);
    if (!answers) {
      report.stopped = true;
      break;
    }
    for (const [i, item] of batch.entries()) {
      again.delete(item.p.id);
      oneByOne.delete(item.p.id);
      await decide(item, item.acts.get(answers[`answer_${i + 1}`]) ?? { do: "later" });
    }
  }
  report.left = waitingProposals(projectPath).length;
  return report;
}
async function editForm(p, ask, then = "You see it once more before it is saved.") {
  const now = splitWhy(p.text);
  const flat = { title: oneLine(p.title), text: oneLine(now.text), why: oneLine(now.why) };
  const a = await askLong(
    ask,
    `Change what you want. ${then}

${quoted(p.title)}
${quoted(p.text)}`,
    { title: text("Title", flat.title), text: text("Text", flat.text), why: text("Why (can be empty)", flat.why) }
  );
  if (!a) return null;
  const pick = (key, was) => {
    const v = oneLine(clean(a[key] ?? ""));
    return v === flat[key] ? was : v;
  };
  const [title, body, why] = [pick("title", p.title), pick("text", now.text), pick("why", now.why)];
  if (!title || !body) return null;
  return { title, text: why ? `${body}
Why: ${why}` : body };
}
var RULES = {
  "Block every command that starts with it": "bash_deny",
  "Ask you before every command that starts with it": "bash_ask",
  "No reading or changing of this file or folder": "fs_deny",
  "No edits in this file or folder (shell commands aren't checked)": "fs_readonly",
  "Protect this branch": "git_protected_branch"
};
async function ruleForm(p, ask) {
  const offer = p.paths?.[0] ?? /`([^`\n]+)`/.exec(p.text)?.[1];
  const a = await askLong(
    ask,
    `Which rule should the safety gate get?

${quoted(p.title)}
${quoted(p.text)}`,
    { type: choice("What it does", [...Object.keys(RULES), LATER]), value: text("The command, path or branch", offer) }
  );
  const type = a && RULES[a.type];
  const value = oneLine(clean(a?.value ?? ""));
  return type && value ? { type, value } : null;
}
async function roomForm(projectPath, entry, ask, note) {
  const PATH = "Load this one only for the paths below";
  for (; ; ) {
    const over = overLimit(projectPath, entry);
    if (!over) return {};
    const others = new Map(alwaysLoaded(projectPath, entry).map((e) => [`Take out ${e.id}: ${oneLine(clean(e.title)).slice(0, 60)} (${sizeOf(e)})`, e]));
    const a = await ask(`This rule doesn't fit with those that load in every session. It needs ${over.needs} characters, and ${over.left} are left.

${quoted(entry.title)}`, {
      what: choice("What to do", [PATH, ...others.keys(), LATER]),
      paths: text("Paths, such as docs/**, separated by commas"),
      why: text("If you take one out: why?")
    });
    if (!a) return null;
    const other = others.get(a.what);
    const paths = splitPaths(a.paths ?? "");
    const why = oneLine(clean(a.why ?? ""));
    if (a.what === PATH && paths.length) return { paths };
    if (!other || !why) return null;
    checkText({ reason: why });
    retireApproved(projectPath, { id: other.id, entry: other }, why);
    updateRuleFiles(projectPath, note);
    note(`Took out ${other.id}.`);
  }
}
var LEAVE = "Leave it as it is";
var APPROVE = "Approve it, so that it is shared like your other rules";
var CHANGE = "Change it";
var REMOVE = "Remove it";
async function lookAtAutomatic(projectPath, ask) {
  const report = { approved: [], removed: [], left: 0, notes: [], stopped: false };
  const note = (line) => {
    report.notes.push(line);
  };
  const seen = /* @__PURE__ */ new Set();
  let together = true;
  for (; ; ) {
    const list = toLookAt(projectPath).filter((e) => !seen.has(e.id));
    if (!list.length) return report;
    const batch = [];
    let message = `${list.length} added automatically, and in use. Pick a choice, then submit.`;
    const fields = {};
    for (const e of list.slice(0, PER_FORM)) {
      const block = `

${e.id}
${clean([quoted(e.title), quoted(textOf(e)), ...e.paths.length ? [`Applies to: ${e.paths.join(", ")}`] : [], `You said: "${e.evidence.quote}"`].join("\n"))}`;
      if (batch.length && message.length + block.length > MESSAGE_LIMIT) break;
      message += block;
      batch.push(e);
      fields[`answer_${batch.length}`] = choice(`${e.id}. ${oneLine(clean(e.title)).slice(0, 80)}`, [LEAVE, APPROVE, CHANGE, REMOVE, LATER]);
    }
    if (together && batch.length > 1) {
      const n = batch.length;
      const [leave, approve] = [`Leave all ${n} as they are`, `Approve all ${n}, so that they are shared like your other rules`];
      const a = await askLong(ask, message, { all: choice(`These ${n}`, [leave, approve, ONE_BY_ONE, LATER]) });
      if (!a) return { ...report, stopped: true };
      if (a.all === ONE_BY_ONE) {
        together = false;
        continue;
      }
      for (const e of batch) {
        seen.add(e.id);
        try {
          if (a.all === leave) {
            leaveIt(projectPath, e);
            report.left++;
          } else if (a.all === approve) report.approved.push(`${e.id} is now ${approveIt(projectPath, e).id}`);
        } catch (err) {
          note(`${e.id}: ${clean(err.message)}`);
        }
      }
      updateRuleFiles(projectPath, note);
      continue;
    }
    const answers = await askLong(ask, message, fields);
    if (!answers) return { ...report, stopped: true };
    for (const [i, e] of batch.entries()) {
      seen.add(e.id);
      try {
        const a = answers[`answer_${i + 1}`];
        if (a === LEAVE) {
          leaveIt(projectPath, e);
          report.left++;
        } else if (a === REMOVE) {
          removeIt(projectPath, e);
          report.removed.push(e.id);
        } else if (a === APPROVE) report.approved.push(`${e.id} is now ${approveIt(projectPath, e).id}`);
        else if (a === CHANGE) {
          const changed = await editForm({ title: e.title, text: textOf(e) }, ask, "It is saved when you submit this, and counts as approved.");
          if (changed) report.approved.push(`${e.id} is now ${approveIt(projectPath, e, changed).id}`);
        }
      } catch (err) {
        note(`${e.id}: ${clean(err.message)}`);
      }
    }
    updateRuleFiles(projectPath, note);
  }
}

// src/forms/person.ts
var ACTIONS = ["review", "start", "off", "personal", "retire", "automatic"];
var TERMINAL = { review: "review", start: "init", off: "off", personal: "personal", retire: "retire", automatic: "automatic on" };
async function runForPerson(action, args, projectPath, ask) {
  let asked = false, answered = false;
  const missing = [];
  const counted = async (message, fields) => {
    asked = true;
    const a = await ask(message, fields);
    if (a) answered = true;
    if (a) {
      for (const k of required(fields)) if (!a[k]) missing.push(fields[k].title);
    }
    return a;
  };
  let out;
  try {
    out = await run(action, args.trim(), projectPath, counted);
  } catch (err) {
    if (!(err instanceof CutOffError)) throw err;
    return `The terminal version of Claude Code cuts off a form this long, so you weren't asked. The Claude app shows it whole. Here, paste this line in a terminal:
${lineFor(action, args, projectPath)}`;
  }
  if (missing.length) out += `
No choice came back for: ${missing.map((m) => `"${m}"`).join(", ")}. Nothing changed there. Pick one in each list before you submit. If you did, it was lost: please report this.`;
  if (!asked || answered) return out;
  return `Nothing was changed. If you didn't see a form, paste this line in a terminal instead:
${lineFor(action, args, projectPath)}`;
}
function lineFor(action, args, projectPath) {
  const rest = `${action === "retire" ? ` ${args.trim() || "<ID>"}` : action === "personal" ? " on" : ""}${action === "personal" ? "" : ` "${projectPath}"`}`;
  return terminalLine(TERMINAL[action] + rest);
}
async function run(action, args, projectPath, ask) {
  switch (action) {
    case "review":
      return review(projectPath, ask);
    case "start":
      return start(projectPath, ask);
    case "off":
      return off(projectPath, ask);
    case "personal":
      return personal(ask);
    case "retire":
      return retire(projectPath, args, ask);
    case "automatic":
      return automatic(projectPath, ask);
  }
}
var isSetUp = (projectPath) => existsSync(join(projectPath, STORAGE_DIR));
var notOn = (projectPath) => isSetUp(projectPath) ? whyNotOn(projectPath) : `${PRODUCT} is not turned on in ${projectPath}. To turn it on: ${howTo("init")}`;
async function review(projectPath, ask) {
  const why = notOn(projectPath);
  if (why) return why;
  const said = [];
  updateRuleFiles(projectPath, (line) => said.push(line));
  moveOldList();
  const waiting = [projectPath, homedir()].filter((p) => waitingProposals(p).length > 0);
  const added = toLookAt(projectPath).length;
  if (!waiting.length && !added) said.push("Nothing to review.");
  if (added) {
    const r = await lookAtAutomatic(projectPath, ask);
    said.push(...r.notes, ...r.approved.map((a) => `${a}.`), ...r.removed.length ? [`Removed ${r.removed.join(", ")}.`] : [], ...r.left ? [`${r.left} left as ${r.left === 1 ? "it is" : "they are"}.`] : []);
    if (r.stopped) return said.join("\n");
  }
  for (const at of waiting) {
    const r = await reviewInForms(at, ask);
    said.push(...summary(r, at !== projectPath));
    if (r.stopped) break;
  }
  const older = olderEntries(projectPath).length;
  if (older) said.push(`${older} from an older version can be converted. That is only in the terminal: ${terminalLine(`review "${projectPath}"`)}`);
  return said.join("\n");
}
function summary(r, own) {
  const ids = r.accepted.length ? ` (${r.accepted.join(", ")})` : "";
  return [
    ...r.notes,
    `${own ? "For every project: " : ""}${r.accepted.length} accepted${ids}, ${r.rejected} rejected, ${r.left} still waiting.`,
    ...r.left ? [`To go on: ${howTo("review")}`] : [],
    ...r.accepted.length ? ["New sessions follow what you accepted. Sessions that are open now keep what they have."] : [],
    ...own && r.accepted.length && !personalIsOn() ? [`Your own rules are turned off, so Claude doesn't get these yet. To turn them on: ${howTo("personal on")}`] : []
  ];
}
async function start(projectPath, ask) {
  const io = asForms(ask);
  const yes = "Turn it on";
  if (isSetUp(projectPath) && !whyNotOn(projectPath)) io.print(`${PRODUCT} is already turned on in ${projectPath}.`);
  else {
    if (isSetUp(projectPath) && !trusts(projectPath)) {
      if (!await askToTrust(projectPath, io)) return io.rest();
      io.rest();
    }
    const a = await ask(`Turn ${PRODUCT} on in this project?
${projectPath}
It keeps the rules you approve and blocks risky commands.`, { answer: choice("Your answer", [yes, NOT_NOW]) });
    if (a?.answer !== yes) return "Nothing was changed.";
    const state = initProject(projectPath);
    io.print(`${PRODUCT} is turned on${state === "again" ? " again" : ""} in ${projectPath}.`);
  }
  updateRuleFiles(projectPath, io.print);
  const mismatch = gitMismatch(projectPath);
  if (mismatch) io.print(mismatch);
  await offerCleanUp(projectPath, io);
  io.print(`The safety gate works right away. Start a new session for the rest. ${hostApp() === "codex" ? "Codex" : "Claude"} proposes rules, and you accept them with ${howTo("review")}.`);
  return io.rest();
}
async function off(projectPath, ask) {
  if (!isSetUp(projectPath)) return notOn(projectPath);
  const yes = "Turn it off";
  const a = await ask(`Turn ${PRODUCT} off in this project?
${projectPath}
The gate then checks nothing here. Your rules are kept.`, { answer: choice("Your answer", [KEEP_ON, yes]) });
  if (a?.answer !== yes) return "Nothing was changed.";
  const said = [];
  turnOff(projectPath, (line) => said.push(line));
  return said.join("\n");
}
async function personal(ask) {
  const now = personalIsOn();
  const [on, no] = ["On: they load in every project", "Off: no project gets them"];
  const a = await ask(`Your own rules are ${now ? "on" : "off"}. You have ${personalEntries().length}.`, { answer: choice("Your own rules", now || hostApp() === "claude-code" ? [on, no] : [no, on]) });
  if (!a || a.answer !== on && a.answer !== no) return "Nothing was changed.";
  if (a.answer === on === now) return `Nothing was changed.
${personalStatus()}`;
  const said = [];
  turnPersonal(a.answer === on, (line) => said.push(line));
  return said.join("\n");
}
async function automatic(projectPath, ask) {
  if (hostApp() !== "claude-code") return "Adding rules without asking works only in Claude Code for now. Here, every rule waits for your review.";
  const why = notOn(projectPath);
  if (why) return why;
  const now = automaticIsOn(projectPath);
  const [on, no] = ["On: add rules from what I say, and show me", "Off: ask me about every rule"];
  const a = await ask(`Should ${PRODUCT} add rules in this project without asking? It is ${now ? "on" : "off"} now.
It still asks about safety rules, changes to rules you have, and when it isn't sure.`, { answer: choice("New rules", [on, no]) });
  if (!a || a.answer !== on && a.answer !== no) return "Nothing was changed.";
  if (a.answer === on !== now) setAutomatic(projectPath, !now);
  return `${a.answer === on === now ? "Nothing was changed.\n" : ""}${automaticStatus(projectPath)}`;
}
async function retire(projectPath, args, ask) {
  const why = notOn(projectPath);
  if (why) return why;
  let id = args;
  if (!id) {
    const all = new Map([...approvedEntries(projectPath), ...personalEntries()].map((e) => [`${e.id}: ${oneLine(clean(e.title)).slice(0, 80)}`, e.id]));
    if (!all.size) return "There are no approved rules to take out.";
    const a = await ask("Which rule do you want to take out? You see it before anything changes.", { rule: choice("Rule", [...all.keys()]) });
    id = all.get(a?.rule ?? "") ?? "";
    if (!id) return "Nothing was changed.";
  }
  const io = asForms(ask);
  try {
    await retireRule(projectPath, id, io);
  } catch (err) {
    io.print(err.message);
  }
  return io.rest();
}

// src/forms/asked.ts
import { mkdirSync } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { join as join2 } from "node:path";
var file = () => join2(homedir2(), STORAGE_DIR, "asked-form.json");
var VALID_MS = 12e4;
var TYPED = new RegExp(String.raw`^\s*(?:\$${ANY_BIN}:commands\s+|[$/]?${ANY_BIN}(?::|\s+))(${ACTIONS.join("|")})(?:\s+(\S+))?\s*[.!]?\s*$`, "i");
function typedCommand(prompt) {
  const m = TYPED.exec(prompt);
  return m && { action: m[1].toLowerCase(), args: m[2] ?? "" };
}
function noteAsked(asked, now = Date.now()) {
  mkdirSync(join2(homedir2(), STORAGE_DIR), { recursive: true });
  atomicWrite(file(), JSON.stringify({ ...asked, at: now }));
}
function takeAsked(now = Date.now()) {
  let note;
  try {
    note = JSON.parse(readSafe(file()));
  } catch {
    note = null;
  }
  if (!note) return null;
  removeFile(file());
  const fresh = now - note.at >= 0 && now - note.at < VALID_MS;
  return fresh && ACTIONS.includes(note.action) ? { action: note.action, args: note.args, project: note.project } : null;
}

export {
  CutOffError,
  showsWhole,
  inTerminalVersion,
  required,
  inPages,
  ACTIONS,
  runForPerson,
  typedCommand,
  noteAsked,
  takeAsked
};
