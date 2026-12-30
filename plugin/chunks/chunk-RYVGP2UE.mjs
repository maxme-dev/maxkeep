import {
  addWorkingRule
} from "./chunk-2WHR6MCM.mjs";
import {
  entriesLike,
  findApproved,
  givePath,
  isPersonalKind,
  retireApproved,
  sameFamily,
  saveApproved
} from "./chunk-P5A45SAK.mjs";
import {
  ChangedError,
  KINDS,
  alwaysLoaded,
  checkText,
  clean,
  findSimilar,
  limitFor,
  localDate,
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
  updateRuleFiles,
  words
} from "./chunk-WNF3V5W2.mjs";
import {
  answersPath,
  isRejected,
  proposalKey,
  readAnswers,
  readInbox,
  readSession
} from "./chunk-LYLELYCV.mjs";
import {
  readConfig
} from "./chunk-JIV6GFMR.mjs";
import {
  howTo
} from "./chunk-QQWBCUXM.mjs";
import {
  appendLine,
  readSafe
} from "./chunk-LR3JQIFO.mjs";
import {
  FILES,
  OTHER_MEMORY
} from "./chunk-YAFGQ22W.mjs";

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

// src/audit/repeats.ts
import { readdirSync as readdirSync2, statSync as statSync2 } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { join as join2 } from "node:path";

// src/history/past-sessions.ts
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
var TIME_LIMIT_MS = 2e4;
var MOST_SESSIONS = 40;
var SNIPPET = 320;
function sessionFolders() {
  const all = [process.env.CLAUDE_CONFIG_DIR, join(homedir(), ".claude")].filter((d) => !!d).map((d) => join(d, "projects"));
  return [...new Set(all.flatMap((d) => {
    try {
      return [realpathSync(d)];
    } catch {
      return [];
    }
  }))];
}
var folderName = (path) => path.replace(/[^A-Za-z0-9]/g, "-").slice(0, 200);
function sessionFiles(project) {
  const names = project ? [...new Set([project, real(project)].map(folderName))] : [];
  return sessionFolders().flatMap((root) => list(root).filter((d) => !project || names.some((n) => d.startsWith(n))).flatMap((d) => list(join(root, d)).filter((f) => f.endsWith(".jsonl")).flatMap((f) => {
    const path = join(root, d, f);
    const s = statSync(path, { throwIfNoEntry: false });
    return s?.isFile() ? [{ path, id: basename(f, ".jsonl"), mtime: s.mtimeMs }] : [];
  }))).sort((a, b) => b.mtime - a.mtime);
}
var list = (dir) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};
var real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
};
var within = (path, dir) => {
  const r = relative(dir, path);
  return r === "" || !r.startsWith("..") && !isAbsolute(r);
};
function foldersOf(file) {
  const out = /* @__PURE__ */ new Set();
  const key = '"cwd":"';
  for (let at = file.indexOf(key); at >= 0; at = file.indexOf(key, at + 1)) {
    const end = file.indexOf('"', at + key.length);
    if (end < 0) break;
    try {
      out.add(JSON.parse(file.toString("utf-8", at + key.length - 1, end + 1)));
    } catch {
    }
  }
  return [...out];
}
var leftOut = () => readConfig(homedir()).historySkip.flatMap((d) => [.../* @__PURE__ */ new Set([resolve(d), real(d)])]);
var typesOf = (line) => /"type":"(?:user|assistant|attachment)"/.test(line);
function messagesOf(file, wanted = () => true) {
  const lines = file.toString("utf-8").split("\n");
  const kept = lines.map((l) => typesOf(l) && (l.includes('"AskUserQuestion"') || wanted(l)) ? l : "");
  return readSession(kept.join("\n")).flatMap((b) => {
    const text = b.speaker === "assistant" ? b.text : b.speaker === "user" || b.speaker === "notice" ? typed(b) : "";
    if (!text.trim()) return [];
    const at = /"timestamp":"([^"]+)"/.exec(lines[b.line - 1])?.[1] ?? "";
    return [{ line: b.line, who: b.speaker === "assistant" ? "claude" : "user", text: clean(text), at }];
  });
}
function typed({ speaker, text }) {
  if (text.startsWith("<wake")) return [...text.matchAll(/<message\b[^>]*\btrust="principal"[^>]*>([\s\S]*?)<\/message>/g)].map((m) => m[1]).join("\n");
  return speaker === "user" ? text : "";
}
var matcher = (word) => new RegExp(`(?<![\\p{L}\\p{N}])${word}${word.length >= 4 ? "" : "(?![\\p{L}\\p{N}])"}`, "iu");
var needed = (words2) => Math.max(1, Math.ceil(words2.length * 0.6));
var matchCount = (text, words2) => words2.filter((w) => matcher(w).test(text)).length;
function searchSessions(project, words2, opts = {}) {
  const skip = leftOut();
  const here = [.../* @__PURE__ */ new Set([resolve(project), real(project)])];
  if (!opts.everywhere && here.some((h) => skip.some((d) => within(h, d)))) return { hits: [], searched: 0, notReached: 0, skippedProject: true };
  const tests = words2.map(matcher);
  const need = needed(words2);
  const spellings = words2.map((w) => [.../* @__PURE__ */ new Set([w, w[0].toUpperCase() + w.slice(1), w.toUpperCase()])]);
  const mayMatch = (file) => spellings.filter((s) => s.some((v) => file.includes(v))).length >= need;
  const count2 = (text) => tests.filter((t) => t.test(text)).length;
  const files = sessionFiles(opts.everywhere ? void 0 : project).filter((f) => f.id !== opts.except);
  const end = performance.now() + (opts.timeLimitMs ?? TIME_LIMIT_MS);
  const hits = [];
  const said = /* @__PURE__ */ new Set();
  let searched = 0;
  for (const f of files) {
    if (performance.now() > end) break;
    searched++;
    let file;
    try {
      file = readFileSync(f.path);
    } catch {
      continue;
    }
    if (!mayMatch(file)) continue;
    const folders = foldersOf(file);
    if (folders.some((c) => skip.some((d) => within(c, d)))) continue;
    if (!opts.everywhere && !folders.some((c) => here.some((h) => within(c, h)))) continue;
    let best;
    let n = 0;
    for (const m of messagesOf(file, (line) => count2(line) >= need)) {
      const found = count2(m.text);
      const key = oneLine(m.text);
      if (found < need || said.has(key)) continue;
      said.add(key);
      n++;
      const score = found * 2 + (m.who === "user" ? 1 : 0);
      if (!best || score > best.score) best = { m, score };
    }
    if (best) hits.push({ id: f.id, project: folders[0] ?? "", best: best.m, score: best.score, count: n });
  }
  const last = files[searched - 1];
  return {
    hits: hits.sort((a, b) => b.score - a.score || b.best.at.localeCompare(a.best.at)).slice(0, MOST_SESSIONS),
    searched,
    notReached: files.length - searched,
    ...last ? { oldestSearched: localDate(new Date(last.mtime)) } : {}
  };
}
function snippet(text, words2) {
  const flat = oneLine(text);
  if (flat.length <= SNIPPET) return flat;
  const first = Math.min(...words2.map((w) => flat.search(matcher(w))).filter((i) => i >= 0), flat.length);
  const from = Math.max(0, Math.min(first - 80, flat.length - SNIPPET));
  return `${from ? "\u2026" : ""}${flat.slice(from, from + SNIPPET).trim()}${from + SNIPPET < flat.length ? "\u2026" : ""}`;
}
var memoryFolders = (project) => sessionFolders().flatMap((root) => [...new Set([project, real(project)].map(folderName))].map((n) => join(root, n, "memory")));
function typedIn(id) {
  const f = /^[\w-]{8,}$/.test(id) ? sessionFiles().find((x) => x.id === id) : void 0;
  if (!f) return null;
  const file = readFileSync(f.path);
  const skip = leftOut();
  if (foldersOf(file).some((c) => skip.some((d) => within(c, d)))) return null;
  const lines = file.toString("utf-8").split("\n").filter((l) => typesOf(l) && !l.includes('"type":"tool_result"') && !l.includes('"isSidechain":true') && !l.includes('"turnOrigin":"sdk"') && !l.includes('"entrypointInherited":true'));
  return readSession(lines.join("\n")).flatMap((b) => {
    if (b.speaker !== "user" && b.speaker !== "notice") return [];
    if (/^<wake\b[^>]*\breason="decision-chosen"/.test(b.text)) return [];
    const text = b.text.startsWith("<wake") ? unescape(typed(b)) : typed(b);
    return text.trim() ? [clean(text)] : [];
  });
}
var ENTITIES = { "&#39;": "'", "&#34;": '"', "&quot;": '"', "&lt;": "<", "&gt;": ">", "&amp;": "&" };
var unescape = (s) => s.replace(/&(?:#39|#34|quot|lt|gt|amp);/g, (m) => ENTITIES[m]);
function readPastSession(id, fromLine = 1) {
  const f = /^[\w-]{8,}$/.test(id) ? sessionFiles().find((x) => x.id.startsWith(id)) : void 0;
  if (!f) return null;
  const file = readFileSync(f.path);
  const folders = foldersOf(file);
  const skip = leftOut();
  if (folders.some((c) => skip.some((d) => within(c, d)))) return null;
  return { project: folders[0] ?? "", messages: messagesOf(file).filter((m) => m.line >= fromLine) };
}

// src/audit/repeats.ts
var sameWord = (a, b) => a === b || Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a));
function says(text, rule) {
  const mine = words(rule), theirs = words(text);
  const shared = [...mine].filter((w) => [...theirs].some((t) => sameWord(t, w))).length;
  return shared > 0 && shared >= Math.min(3, mine.size) && (shared / mine.size >= 0.6 || shared / theirs.size >= 0.8);
}
var MOST_FILES = 300;
var LARGEST_FILE = 2e5;
function alreadyIn(projectPath, rule) {
  const config = process.env.CLAUDE_CONFIG_DIR || join2(homedir2(), ".claude");
  const single = [["CLAUDE.md"], ["CLAUDE.local.md"], ["AGENTS.md"], [".claude", "CLAUDE.md"]].map((f) => ({ path: join2(projectPath, ...f), name: f.join("/") }));
  const files = [
    ...single,
    { path: join2(config, "CLAUDE.md"), name: "your own CLAUDE.md" },
    ...markdownIn(join2(projectPath, ".claude", "rules")).map((path) => ({ path, name: "a file in .claude/rules" })),
    ...memoryFolders(projectPath).flatMap(markdownIn).map((path) => ({ path, name: "Claude's own memory" })),
    ...OTHER_MEMORY.flatMap((d) => markdownIn(join2(projectPath, d)).map((path) => ({ path, name: `${d}/` })))
  ];
  for (const { path, name } of files) {
    if ((statSync2(path, { throwIfNoEntry: false })?.size ?? Infinity) > LARGEST_FILE) continue;
    if (readSafe(path).split(/\n\s*\n|\n(?=\s*(?:[-*+]|\d+[.)])\s|#)/).some((part) => says({ title: "", text: part.replace(/\n/g, " ") }, rule))) return name;
  }
  return null;
}
function markdownIn(dir, depth = 0) {
  try {
    return readdirSync2(dir, { withFileTypes: true }).flatMap((f) => {
      const path = join2(dir, f.name);
      if (f.isDirectory()) return depth < 4 && f.name !== FILES ? markdownIn(path, depth + 1) : [];
      return f.isFile() && f.name.endsWith(".md") ? [path] : [];
    }).slice(0, MOST_FILES);
  } catch {
    return [];
  }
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
  const named = [...words({ title: "", text: /^Replaces: (.*)/m.exec(p.text)?.[1] ?? "" })];
  if (!named.length) return [];
  const enough = Math.max(Math.min(2, named.length), named.length / 2);
  return entriesLike(projectPath, "decision").map((e) => {
    const theirs = words(e);
    return { e, shared: named.filter((w) => theirs.has(w)).length };
  }).filter((x) => x.shared >= enough).sort((a, b) => b.shared - a.shared).slice(0, 3).map((x) => x.e);
}
function lookAlikes(projectPath, p) {
  const same = sameTitle(projectPath, p);
  const text = splitWhy(p.text).text;
  if (p.change || p.kind === "safety") return { same: void 0, says: false, matches: [], nothingNew: false };
  if (same && oneLine(same.text) === oneLine(text)) return { same: same.entry, says: false, matches: [], nothingNew: true };
  const alike = findSimilar(entriesLike(projectPath, p.kind), { title: p.title, text });
  const says2 = p.kind === "decision" || p.kind === "rule" ? similarDecisions(projectPath, p) : [];
  return { same: same?.entry, says: says2.length > 0, matches: [...new Map([...same?.entry ? [same.entry] : [], ...alike, ...says2].map((e) => [e.id, e])).values()], nothingNew: false };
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
  const { same, says: says2, matches } = lookAlikes(projectPath, p);
  if (matches.length === 0) return {};
  io.print([
    says2 ? "It says it replaces something. These are the closest:" : "This looks like what you already have:",
    ...matches.map((e) => `
  ${e.id}  ${clean(e.title)}${e.id === same?.id ? " (same title)" : ""}
${indent(indent(clean(e.text)))}`),
    ""
  ].join("\n"));
  const canUpdate = matches.filter((e) => e.entry?.kind === p.kind);
  for (; ; ) {
    const key = (await io.ask(`${canUpdate.length ? "[u]pdate it, same id  " : ""}re[p]lace it  keep [b]oth  [c]ancel: `))?.trim().toLowerCase();
    if (key === void 0 || key === "c" || key === "cancel") return null;
    if (key === "b" || key === "both") return {};
    const how = key === "p" || key === "replace" ? "replace" : (key === "u" || key === "update") && canUpdate.length ? "update" : null;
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
function writtenIn(projectPath, p) {
  const file = alreadyIn(projectPath, { title: p.title, text: splitWhy(p.text).text });
  return file && `It may be a repeat: ${file} seems to say this already.`;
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
    p.asks && `Not added automatically: ${p.asks}.`,
    shared && !p.change && writtenIn(projectPath, p),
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
  needed,
  matchCount,
  searchSessions,
  snippet,
  typedIn,
  readPastSession,
  sameWord,
  says,
  alreadyIn,
  makeRoom,
  splitPaths,
  EXPIRE_DAYS,
  waitingProposals,
  isPersonal,
  splitWhy,
  sameTitle,
  targetOf,
  entryOf,
  previewOf,
  acceptProposal,
  rejectProposal,
  similarDecisions,
  lookAlikes,
  editEntry,
  reviewInbox,
  chooseLoad,
  writtenIn,
  saysYes,
  indent
};
