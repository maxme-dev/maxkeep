import {
  answersPath,
  isRejected,
  proposalKey,
  readAnswers,
  readInbox
} from "./chunk-UZKQGYBY.mjs";
import {
  addWorkingRule
} from "./chunk-IG2HWB3L.mjs";
import {
  entriesLike,
  findApproved,
  givePath,
  isPersonalKind,
  retireApproved,
  sameFamily,
  saveApproved
} from "./chunk-CLLWYKLH.mjs";
import {
  ChangedError,
  KINDS,
  alwaysLoaded,
  checkText,
  clean,
  findSimilar,
  limitFor,
  mustMatch,
  oneLine,
  overLimit,
  personalDetail,
  personalIsOn,
  ruleFile,
  scopeOf,
  showRuleFile,
  sizeOf,
  titleKey,
  updateRuleFiles
} from "./chunk-BOPDFTDB.mjs";
import {
  howTo
} from "./chunk-LMGET7CT.mjs";
import {
  appendLine
} from "./chunk-LR3JQIFO.mjs";

// src/audit/review.ts
import { chmodSync } from "node:fs";

// src/audit/make-room.ts
var count = (n) => n.toLocaleString("en-US");
async function makeRoom(projectPath, entry, io) {
  for (; ; ) {
    const over = overLimit(projectPath, entry);
    if (!over) return {};
    const others = alwaysLoaded(projectPath, entry);
    io.print([
      `
${scopeOf(entry) === "personal" ? "Personal rules" : "Rules"} that load in every session get ${count(limitFor(scopeOf(entry)))} characters together. This one needs ${count(over.needs)}, and ${count(over.left)} are left.`,
      ...others.map((e) => `  ${e.id}  ${count(sizeOf(e)).padStart(6)}  ${clean(e.title)}`),
      ""
    ].join("\n"));
    const key = (await io.ask(`Give [t]his one a path  ${others.length ? "give [a]nother one a path  [d]rop one  " : ""}[c]ancel: `))?.trim().toLowerCase();
    if (key === void 0 || key === "c" || key === "cancel") return null;
    if (key === "t" || key === "this") {
      const paths = await askPaths(io);
      if (paths.length) return { paths };
    } else if (others.length && (key === "a" || key === "another" || key === "d" || key === "drop")) {
      const id = (await io.ask(`Which one? (${others.map((e) => e.id).join(", ")}, or Enter to go back) `))?.trim().toLowerCase();
      const other = others.find((e) => e.id.toLowerCase() === id);
      if (!other) continue;
      try {
        if (key.startsWith("a")) await narrow(projectPath, other, io);
        else await drop(projectPath, other, io);
      } catch (err) {
        io.print(clean(err.message));
      }
    }
  }
}
var askPaths = async (io) => splitPaths(await io.ask("Paths it applies to, such as docs/**, separated by commas (Enter to go back): ") ?? "");
var splitPaths = (text) => clean(text).split(",").map((p) => p.trim()).filter(Boolean);
async function narrow(projectPath, e, io) {
  const paths = await askPaths(io);
  if (!paths.length) return;
  io.print(`
${showRuleFile(ruleFile(givePath(projectPath, e, paths, { dryRun: true })))}
`);
  if (!saysYes(await io.ask("Save it? [Y/n] "), true)) return;
  givePath(projectPath, e, paths);
  updateRuleFiles(projectPath, io.print);
  io.print(`Updated ${e.id}.`);
}
async function drop(projectPath, e, io) {
  const why = clean(await io.ask("Why? (Enter to go back) ") ?? "").trim();
  if (!why) return;
  checkText({ reason: why });
  retireApproved(projectPath, { id: e.id, entry: e }, oneLine(why));
  updateRuleFiles(projectPath, io.print);
  io.print(`Retired ${e.id}.`);
}

// src/audit/review.ts
var EXPIRE_DAYS = 30;
var ORDER = ["safety", "rule", "decision", "gotcha", "preference", "lesson"];
function waitingProposals(projectPath, now = Date.now()) {
  const answers = readAnswers(projectPath);
  const answered = new Set(answers.map((a) => a.id));
  const seen = /* @__PURE__ */ new Set();
  return readInbox(projectPath).map((p) => ({ ...p, title: clean(p.title), text: clean(p.text), paths: p.paths?.map(clean), evidence: p.evidence.map((e) => ({ ...e, quote: clean(e.quote) })) })).filter((p) => {
    if (answered.has(p.id) || isRejected(answers, p)) return false;
    if (p.kind === "gotcha" && p.basis !== "user" && now - Date.parse(p.proposedAt) > EXPIRE_DAYS * 864e5) return false;
    const same = JSON.stringify([proposalKey(p), oneLine(p.text), p.target]);
    return seen.has(same) ? false : !!seen.add(same);
  }).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}
function answer(projectPath, p, a) {
  const path = answersPath(projectPath);
  appendLine(path, JSON.stringify({ id: p.id, key: proposalKey(p), at: (/* @__PURE__ */ new Date()).toISOString(), ...a }));
  chmodSync(path, 384);
}
var isPersonal = (p) => isPersonalKind(p.kind);
function splitWhy(text) {
  const m = /\nWhy: ([\s\S]*?)(?=\nReplaces: |$)/.exec(text);
  return m ? { text: text.slice(0, m.index) + text.slice(m.index + m[0].length), why: m[1] } : { text, why: "" };
}
function sameTitle(projectPath, p) {
  if (p.kind === "safety") return null;
  const e = entriesLike(projectPath, p.kind).find((x) => titleKey(x) === titleKey(p));
  return e ? { name: e.id, text: e.text, entry: e } : null;
}
function targetOf(projectPath, p) {
  const e = findApproved(projectPath, p.target ?? "");
  if (!e || !sameFamily(p.kind, e)) throw new Error(`${p.target} is no longer an active entry. Reject this, or skip it.`);
  return e;
}
function evidenceOf(p) {
  const quotes = (from) => p.evidence.filter((e) => from.includes(e.from)).map((e) => oneLine(e.quote)).join(" ... ");
  if (p.basis === "unchecked") return { type: p.source === "import" ? "older-entry" : "agent", quote: p.evidence.map((e) => oneLine(e.quote)).join(" ... ") };
  const user = quotes(["user"]);
  return user ? { type: "user", quote: user } : { type: "tool-output", quote: quotes(["error", "result", "command", "notice", "assistant"]) };
}
function entryOf(p, given = {}) {
  const { text, why } = splitWhy(p.text);
  const kind = p.kind;
  return {
    scope: KINDS[kind].scope,
    kind,
    title: p.title,
    text,
    details: why && `Why: ${why}`,
    ...given.paths ? { paths: given.paths, load: "trigger" } : { ...p.paths?.length ? { paths: p.paths } : {}, ...given.load ? { load: given.load } : {} },
    evidence: evidenceOf(p),
    ...p.session ? { source: { session: p.session.slice(0, 8) } } : {}
  };
}
function previewOf(projectPath, p, match = {}) {
  if (p.kind === "safety" || p.change === "retire") return void 0;
  if (!p.change && !match.id && oneLine(sameTitle(projectPath, p)?.text ?? "") === oneLine(splitWhy(p.text).text)) return void 0;
  const on = p.change ? targetOf(projectPath, p) : match.id ? findApproved(projectPath, match.id) ?? void 0 : void 0;
  return saveApproved(projectPath, entryOf(p, match), on, p.change ? "replace" : match.how, { dryRun: true }).entry;
}
function acceptProposal(projectPath, p, opts = {}) {
  const { text, why } = splitWhy(p.text);
  const quotes = p.evidence.map((e) => `- ${e.from === "user" ? "You said" : e.from === "agent" ? "Quoted by the agent, not checked" : e.from === "import" ? "EchoMem" : "Session"}: "${oneLine(e.quote)}"`).join("\n");
  const from = [p.session && `session ${p.session.slice(0, 8)}`, p.proposedAt.slice(0, 10)].filter(Boolean).join(", ");
  const reason = [why, p.paths?.length && `Applies to: ${p.paths.join(", ")}`, `Evidence (${from}):
${quotes}`].filter(Boolean).join("\n\n");
  let savedAs;
  const target = p.change ? targetOf(projectPath, p) : null;
  if (p.change === "retire") {
    checkText({ text: p.text, reason });
    const because = oneLine(`${p.title}: ${p.text}`);
    retireApproved(projectPath, target, because);
    savedAs = `retired ${p.target}`;
  } else if (p.kind === "safety") {
    if (!opts.rule) throw new Error("Not saved: choose the rule for the gate first.");
    checkText({ rule: opts.rule.value });
    addWorkingRule(projectPath, opts.rule.type, opts.rule.value);
    savedAs = `gate rule: ${RULE_LABEL[opts.rule.type]} ${opts.rule.value}`;
  } else {
    const same = target || opts.id ? null : sameTitle(projectPath, p)?.entry;
    if (same && oneLine(same.text) === oneLine(text)) savedAs = same.id;
    else {
      const on = target ?? (opts.id ? findApproved(projectPath, opts.id) : null);
      if (opts.id && !on) throw new Error(`${opts.id} is no longer an active entry.`);
      savedAs = saveApproved(
        projectPath,
        entryOf(p, opts),
        on ?? void 0,
        target ? "replace" : opts.how,
        opts.shown === void 0 ? {} : { check: mustMatch(opts.shown) }
      ).entry.id;
    }
  }
  answer(projectPath, p, { answer: "accepted", savedAs, ...opts.edited ? { edited: true } : {} });
  return savedAs;
}
function rejectProposal(projectPath, p) {
  answer(projectPath, p, { answer: "rejected" });
}
function similarDecisions(projectPath, p) {
  const words = (s) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
  const mine = words(`${p.title} ${p.text}`);
  return entriesLike(projectPath, "decision").map((e) => ({ e, shared: [...words(`${e.title} ${e.text}`)].filter((w) => mine.has(w)).length })).filter((x) => x.shared >= 2).sort((a, b) => b.shared - a.shared).slice(0, 3).map((x) => x.e);
}
function editEntry(io, e) {
  const edited = io.edit(`${e.title}

${e.text}
`);
  if (edited === null) {
    io.print("Not changed.");
    return null;
  }
  const [title, ...rest] = clean(edited).trim().split("\n");
  const text = rest.join("\n").trim();
  if (title.trim() && text) return { title: title.trim(), text };
  io.print("Not changed: the first line is the title, and the text follows it.");
  return null;
}
async function reviewInbox(projectPath, io) {
  const report = { accepted: 0, rejected: 0, left: 0 };
  const waiting = waitingProposals(projectPath);
  review: for (let i = 0; i < waiting.length; i++) {
    let p = waiting[i];
    let edited = false;
    let preview;
    const show = () => {
      let file = "";
      preview = void 0;
      try {
        const e = previewOf(projectPath, p);
        preview = e && !(isPersonal(p) && !e.paths.length) ? ruleFile(e) : void 0;
        if (preview !== void 0) file = `${showRuleFile(preview)}
`;
      } catch (err) {
        file = `  ${clean(err.message)}
`;
      }
      io.print(describe(projectPath, p, i + 1, waiting.length) + (file && `
${file}`));
    };
    show();
    for (; ; ) {
      const key = (await io.ask("[a]ccept  [e]dit  [r]eject  [s]kip  [q]uit: "))?.trim().toLowerCase();
      if (key === void 0 || key === "q" || key === "quit") {
        report.stopped = true;
        break review;
      }
      if (key === "s" || key === "skip") break;
      if (key === "r" || key === "reject") {
        rejectProposal(projectPath, waiting[i]);
        report.rejected++;
        io.print("Rejected.");
        break;
      }
      if (key === "e" || key === "edit") {
        const changed = editEntry(io, p);
        if (!changed) continue;
        p = { ...p, ...changed };
        edited = true;
        show();
        continue;
      }
      if (key !== "a" && key !== "accept") continue;
      try {
        const rule = p.kind === "safety" ? await chooseRule(p, io) : void 0;
        const match = p.change || p.kind === "safety" ? {} : await chooseMatch(projectPath, p, io);
        if (match === null || rule === null) {
          io.print("Not saved.");
          continue;
        }
        let e = previewOf(projectPath, p, match);
        if (e && isPersonal(p) && !e.paths.length) {
          const load = await chooseLoad(io);
          if (load === null) {
            io.print("Not saved.");
            continue;
          }
          match.load = load;
          e = previewOf(projectPath, p, match);
        }
        const room = e ? await makeRoom(projectPath, e, io) : {};
        if (!room) {
          io.print("Not saved.");
          continue;
        }
        if (room.paths) e = previewOf(projectPath, p, { ...match, ...room });
        const other = match.id || match.load || room.paths;
        const shown = other && e ? ruleFile(e) : preview;
        if (other && shown !== void 0) {
          io.print(`
${showRuleFile(shown)}
`);
          if (!saysYes(await io.ask("Save it? [Y/n] "), true)) {
            io.print("Not saved.");
            continue;
          }
        }
        const savedAs = acceptProposal(projectPath, p, { ...match, ...room, edited, rule, shown });
        io.print(p.change === "retire" ? `Done: ${savedAs}.` : match.how === "update" ? `Updated ${savedAs}.` : `Saved as ${savedAs}.`);
        updateRuleFiles(projectPath, io.print);
        report.accepted++;
        break;
      } catch (err) {
        io.print(clean(err.message));
        if (err instanceof ChangedError) show();
      }
    }
  }
  report.left = waitingProposals(projectPath).length;
  return report;
}
var RULE_LABEL = {
  bash_deny: "block",
  bash_ask: "ask before",
  fs_deny: "no access to",
  fs_readonly: "read-only",
  git_protected_branch: "protected branch"
};
var RULE_KEYS = {
  b: { type: "bash_deny", question: "Block every command that starts with" },
  k: { type: "bash_ask", question: "Ask you before every command that starts with" },
  n: { type: "fs_deny", question: "No reading or changing of the file or folder" },
  r: { type: "fs_readonly", question: "No Edit or Write in the file or folder (shell commands aren't checked)" },
  p: { type: "git_protected_branch", question: "Protect the branch" }
};
async function chooseRule(p, io) {
  for (; ; ) {
    const key = (await io.ask("Rule for the gate: [b]lock a command  as[k] before a command  [n]o access to a path  [r]ead-only path  [p]rotect a branch  [c]ancel: "))?.trim().toLowerCase();
    if (key === void 0 || key === "c" || key === "cancel") return null;
    const kind = Object.hasOwn(RULE_KEYS, key) ? RULE_KEYS[key] : void 0;
    if (!kind) continue;
    const offer = kind.type.startsWith("fs_") ? p.paths?.[0] : kind.type.startsWith("bash_") ? /`([^`\n]+)`/.exec(p.text)?.[1] : void 0;
    const given = await io.ask(`${kind.question}${offer ? ` [${offer}]` : ""}: `);
    if (given === null) return null;
    const value = oneLine(clean(given)) || offer;
    if (value) return { type: kind.type, value };
  }
}
async function chooseLoad(io) {
  for (; ; ) {
    const key = (await io.ask("Load it in [e]very session of every project, or only when Claude [l]ooks it up?  [c]ancel: "))?.trim().toLowerCase();
    if (key === void 0 || key === "c" || key === "cancel") return null;
    if (key === "e" || key === "every") return "always";
    if (key === "l" || key === "look") return "search";
  }
}
async function chooseMatch(projectPath, p, io) {
  const same = sameTitle(projectPath, p);
  if (same && oneLine(same.text) === oneLine(splitWhy(p.text).text)) return {};
  const alike = findSimilar(entriesLike(projectPath, p.kind), { title: p.title, text: splitWhy(p.text).text });
  const says = /^Replaces: /m.test(p.text) && (p.kind === "decision" || p.kind === "rule") ? similarDecisions(projectPath, p) : [];
  const matches = [...new Map([...same?.entry ? [same.entry] : [], ...alike, ...says].map((e) => [e.id, e])).values()];
  if (matches.length === 0) return {};
  io.print([
    says.length ? "It says it replaces something. These are the closest:" : "This looks like what you already have:",
    ...matches.map((e) => `
  ${e.id}  ${clean(e.title)}${e.id === same?.entry?.id ? " (same title)" : ""}
${indent(indent(clean(e.text)))}`),
    ""
  ].join("\n"));
  const canUpdate = matches.filter((e) => e.entry?.kind === p.kind);
  for (; ; ) {
    const key = (await io.ask(`${canUpdate.length ? "[u]pdate it, same id  " : ""}[r]eplace it  keep [b]oth  [c]ancel: `))?.trim().toLowerCase();
    if (key === void 0 || key === "c" || key === "cancel") return null;
    if (key === "b" || key === "both") return {};
    const how = key === "r" || key === "replace" ? "replace" : (key === "u" || key === "update") && canUpdate.length ? "update" : null;
    if (!how) continue;
    const from = how === "update" ? canUpdate : matches;
    if (from.length === 1 && matches.length === 1) return { id: from[0].id, how };
    for (; ; ) {
      const id = await io.ask(`Which one? (${from.map((e) => e.id).join(", ")}, or Enter to go back) `);
      if (id === null) return null;
      if (!id.trim()) break;
      const found = from.find((e) => e.id.toLowerCase() === id.trim().toLowerCase());
      if (found) return { id: found.id, how };
      io.print(`${clean(id.trim())} is not one of these.`);
    }
  }
}
var FROM = { agent: "Quoted by the agent", import: "EchoMem", user: "You said", assistant: "Agent said", command: "Command", result: "Output", error: "Error", notice: "Notice" };
function describe(projectPath, p, n, of) {
  const shared = !isPersonal(p) && p.kind !== "safety" && p.change !== "retire";
  const personal = shared && personalDetail([p.title, p.text, evidenceOf(p).quote, ...p.paths ?? []]);
  const notes = [
    p.source === "agent" && `The agent proposed this, and its quote hasn't been checked. Accept it only if you agree with it.`,
    p.source === "import" && "This comes from EchoMem, which wrote it itself. Accept it only if you agree with it.",
    p.kind === "safety" && "If you accept, you choose the rule that the gate gets.",
    isPersonal(p) && p.change !== "retire" && `This is about you, so it counts in every project.${personalIsOn() ? "" : ` Personal rules are turned off: it is saved, and Claude gets it once you run \`${howTo("personal on")}\`.`}`,
    personal && `Project memory is meant to be shared, and ${personal}.`
  ].filter(Boolean);
  let now = [];
  if (p.change) {
    try {
      const t = targetOf(projectPath, p);
      now = ["", `  Now: ${clean(t.title)}`, indent(clean(t.text))];
    } catch (err) {
      now = ["", `  ${err.message}`];
    }
  }
  const what = p.change === "retire" ? `Retire ${p.target}` : p.change === "replace" ? `Replace ${p.target} with this ${p.kind}` : `New ${p.kind}`;
  return [
    `
[${n} of ${of}] ${clean(what)}${p.basis === "tool-output" ? ", from tool output only" : ""}`,
    p.title,
    "",
    indent(p.text),
    ...now,
    ...p.paths?.length ? ["", `  Applies to: ${p.paths.join(", ")}`] : [],
    "",
    ...p.evidence.map((e) => `  ${FROM[e.from] ?? e.from}: "${oneLine(e.quote)}"`),
    ...notes.length ? [""] : [],
    ...notes.map((note) => `  (${note})`),
    ""
  ].join("\n");
}
var saysYes = (s, byDefault = false) => s !== null && (s.trim() ? /^y(es)?$/i.test(s.trim()) : byDefault);
var indent = (text) => text.split("\n").map((l) => `  ${l}`).join("\n");

export {
  makeRoom,
  splitPaths,
  EXPIRE_DAYS,
  waitingProposals,
  sameTitle,
  acceptProposal,
  rejectProposal,
  similarDecisions,
  editEntry,
  reviewInbox,
  chooseLoad,
  saysYes,
  indent
};
