import {
  readLoads
} from "./chunk-JQ3R7ONK.mjs";
import {
  automaticIsOn
} from "./chunk-6YF6HCBZ.mjs";
import {
  alreadyIn,
  editEntry,
  entryOf,
  indent,
  sameWord,
  says,
  splitWhy,
  typedIn,
  waitingProposals
} from "./chunk-RYVGP2UE.mjs";
import {
  approvedEntries,
  isPersonalKind,
  saveApproved
} from "./chunk-P5A45SAK.mjs";
import {
  AUTOMATIC,
  automaticFits,
  clean,
  currentEntries,
  isAutomatic,
  isCurrent,
  localDate,
  oneLine,
  personalDetail,
  readStore,
  retireEntry,
  saveEntry,
  storeRoot,
  summary,
  syncRuleFiles,
  updateRuleFiles,
  words
} from "./chunk-WNF3V5W2.mjs";
import {
  readAnswers,
  readInbox,
  readLines
} from "./chunk-LYLELYCV.mjs";
import {
  howTo
} from "./chunk-QQWBCUXM.mjs";
import {
  appendLine
} from "./chunk-LR3JQIFO.mjs";
import {
  ANY_BIN,
  PRODUCT,
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/audit/automatic.ts
import { join } from "node:path";
var KEEP_SHARE = 0.75;
var LAST = 20;
var KEPT_AFTER_DAYS = 14;
var UNUSED_DAYS = 30;
var PER_SESSION = 5;
var LONG_MESSAGE = 1500;
var NEW_WORDS = 6;
var LOG_DELAY_MS = 1e3;
var UNUSED = `Not loaded for ${UNUSED_DAYS} days.`;
var DAY_MS = 864e5;
var FREEDOM = /\b(?:without (?:\S+ ){0,3}?(?:ask|approv|permission|confirm|review|check|test|warn)\w*|(?:no need|not? (?:have|need) to|n[o']t (?:\S+ )?(?:ask|wait|check|confirm|bother))|may|skip\w*|bypass\w*|ignor\w*|disabl\w*|allow\w*|permit\w*|permission\w*|approv\w*|automatically|auto-\w+|overrid\w*|forc(?:e|ed|es|ing)|turn(?:ed)? off|exempt\w*|free to|trust(?:s|ed)?)\b|--no-|--force/i;
var DANGER = /\b(?:push\w*|publish\w*|deploy\w*|delet\w*|destroy\w*|wip(?:e|es|ed|ing)|merg\w*|secrets?|passwords?|credentials?|tokens?|api.?keys?|sudo|curl|wget|chmod|production|safety|rm)\b|\.env\b|\.claude\b/i;
function whyAsk(projectPath, p) {
  if (p.change) return "it changes a rule you have";
  if (p.kind === "safety") return "it is a safety rule";
  if (isPersonalKind(p.kind)) return "it would count in every project";
  if (p.source !== "agent") return "it wasn't suggested while you worked";
  if ((process.env.CLAUDE_CODE_ENTRYPOINT ?? "").startsWith("sdk")) return "nobody was typing in that session";
  const all = [p.title, p.text, ...p.paths ?? []].join("\n");
  if (new RegExp("\\p{L}", "u").test(all.replace(new RegExp("\\p{Script=Latin}", "gu"), ""))) return "its words can't be checked in this language";
  if (FREEDOM.test(all)) return "it may give Claude more freedom";
  if (DANGER.test(all) || new RegExp(`\\b${ANY_BIN}\\b`, "i").test(all)) return "it is about something risky";
  const personal = personalDetail([all, ...p.evidence.map((e) => e.quote)]);
  if (personal) return personal;
  const said = whereSaid(p);
  if (typeof said === "string") return said;
  const links = all.match(/https?:\/\/[^\s)>"'`]+/g) ?? [];
  if (links.some((l) => !said.message.includes(l))) return "it holds a link that you didn't write";
  const known = whoKnows(projectPath, p);
  if (known) return known;
  const from = p.session.slice(0, 8);
  if (automaticOnes(projectPath).filter((e) => e.source.session === from).length >= PER_SESSION) return `${PER_SESSION} were added from that session already`;
  if (!record(projectPath).good) return `you kept less than ${KEEP_SHARE * 100}% of the last ones`;
  return null;
}
function whereSaid(p) {
  const quote = oneLine(p.evidence[0]?.quote ?? "");
  const flat = (s) => oneLine(s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').toLowerCase();
  const look = () => {
    try {
      return (p.session ? typedIn(p.session) : null)?.filter((m) => quote && flat(m).includes(flat(quote)));
    } catch {
      return void 0;
    }
  };
  let holding = look();
  if (!holding?.length) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOG_DELAY_MS);
    holding = look();
  }
  if (!holding) return "the session couldn't be read to check your words";
  if (!holding.length) return "your exact words weren't found in the session";
  if (quote.split(" ").length < 3) return "the quote is too short to tell what you meant";
  const message = holding.find((m) => m.length <= LONG_MESSAGE);
  if (!message) return "the quote is from a long message, which can hold pasted text";
  const rule = words({ title: p.title, text: splitWhy(p.text).text });
  const shared = [...words({ title: "", text: quote })].filter((w) => [...rule].some((r) => sameWord(r, w)));
  if (shared.length < 2) return "it doesn't say the same as your words";
  const mine = [...words({ title: "", text: message })];
  if ([...rule].filter((r) => !mine.some((w) => sameWord(r, w))).length > NEW_WORDS) return "it says more than you did";
  return { message };
}
function whoKnows(projectPath, p) {
  const rule = { title: p.title, text: splitWhy(p.text).text };
  const { entries } = readStore(storeRoot("project", projectPath));
  const has = approvedEntries(projectPath).find((e) => says(e, rule));
  if (has) return `it looks like ${has.id}, which you have`;
  const gone = entries.find((e) => e.status !== "active" && says(e, rule));
  if (gone) return `it looks like ${gone.id}, which was taken out`;
  const rejected = new Set(readAnswers(projectPath).filter((a) => a.answer === "rejected").map((a) => a.id));
  if (readInbox(projectPath).some((o) => rejected.has(o.id) && says({ title: o.title, text: splitWhy(o.text).text }, rule))) return "it looks like one you rejected";
  if (waitingProposals(projectPath).some((o) => says({ title: o.title, text: splitWhy(o.text).text }, rule))) return "it looks like one that waits for you";
  const file = alreadyIn(projectPath, rule);
  return file && `${file} seems to say it already`;
}
function addAutomatically(projectPath, given) {
  const p = { ...given, title: clean(given.title), text: clean(given.text), paths: given.paths?.map(clean) };
  const why = whyAsk(projectPath, p);
  if (why) return { why };
  const checked = { ...p, basis: "user", evidence: p.evidence.map((e) => ({ ...e, from: "user" })) };
  let fits = true;
  try {
    const r = saveEntry(projectPath, {
      ...entryOf(checked),
      ...p.paths?.length ? {} : { load: "always" },
      distinct_from: approvedEntries(projectPath).map((e) => e.id)
      // compared above, more closely
    }, {
      automatic: true,
      check: (e) => {
        if (!automaticFits(projectPath, e)) {
          fits = false;
          throw new Error("no room");
        }
      }
    });
    if (r.outcome !== "saved") return { why: "it looks like one you have" };
    updateRuleFiles(projectPath, () => {
    });
    return { id: r.entry.id };
  } catch (err) {
    if (!fits) return { why: "the room for automatic rules is full" };
    return { why: `it couldn't be saved: ${err.message}` };
  }
}
var automaticOnes = (projectPath) => currentEntries(storeRoot("project", projectPath)).filter(isAutomatic).sort((a, b) => a.id < b.id ? -1 : 1);
var notesPath = (projectPath) => join(storeRoot("project", projectPath), AUTOMATIC, "notes.jsonl");
var readNotes = (projectPath) => readLines(notesPath(projectPath));
var note = (projectPath, id, what, now = Date.now()) => appendLine(notesPath(projectPath), JSON.stringify({ id, at: new Date(now).toISOString(), what }));
function toLookAt(projectPath) {
  const left = new Set(readNotes(projectPath).filter((n) => n.what === "left").map((n) => n.id));
  return automaticOnes(projectPath).filter((e) => !left.has(e.id));
}
var leaveIt = (projectPath, e) => note(projectPath, e.id, "left");
var removeIt = (projectPath, e) => {
  retireEntry(projectPath, "project", e.id, "Removed in the review.");
};
function approveIt(projectPath, e, changed) {
  const now = changed ? splitWhy(changed.text) : void 0;
  return saveApproved(projectPath, {
    scope: "project",
    kind: e.kind,
    title: changed?.title ?? e.title,
    text: now?.text ?? e.text,
    details: now ? now.why && `Why: ${now.why}` : e.details,
    load: e.load,
    evidence: e.evidence,
    source: e.source
  }, { id: e.id, entry: e }).entry;
}
var textOf = (e) => e.details.startsWith("Why: ") ? `${e.text}
${e.details}` : e.text;
function record(projectPath, now = Date.now()) {
  const { entries } = readStore(storeRoot("project", projectPath));
  const shown = new Map(readNotes(projectPath).filter((n) => n.what === "shown" || n.what === "left").reverse().map((n) => [n.id, Date.parse(n.at)]));
  const same = (a, b) => !!b && oneLine(a.title) === oneLine(b.title) && oneLine(a.text) === oneLine(b.text);
  const added = entries.filter(isAutomatic).flatMap((e) => {
    const ended = e.true_until ? Date.parse(`${e.true_until}T12:00:00`) : void 0;
    const since = shown.get(e.id);
    const long = since !== void 0 && (ended ?? now) - since >= KEPT_AFTER_DAYS * DAY_MS;
    if (long) return [{ at: since + KEPT_AFTER_DAYS * DAY_MS, kept: true }];
    if (ended === void 0 || e.retired_reason === UNUSED) return [];
    return [{ at: ended, kept: same(e, entries.find((o) => o.id === e.superseded_by)) }];
  });
  const proposals = new Map(readInbox(projectPath).map((p) => [p.id, p]));
  const asked = readAnswers(projectPath).flatMap((a) => {
    const p = proposals.get(a.id);
    return p?.source === "agent" && !p.change && p.kind !== "safety" && !isPersonalKind(p.kind) ? [{ at: Date.parse(a.at), kept: a.answer === "accepted" && !a.edited }] : [];
  });
  const last = [...added, ...asked].sort((a, b) => a.at - b.at).slice(-LAST);
  const kept = last.filter((x) => x.kept).length;
  return { kept, of: last.length, good: last.length < LAST || kept / last.length >= KEEP_SHARE };
}
var SHOWN_AT_ONCE = 10;
function startNotice(projectPath, now = Date.now()) {
  const today = localDate(new Date(now));
  if (retireUnused(projectPath, now) > 0) syncRuleFiles(projectPath, today);
  const notes = readNotes(projectPath);
  const seen = new Set(notes.filter((n) => n.what === "shown").map((n) => n.id));
  const fresh = automaticOnes(projectPath).filter((e) => !seen.has(e.id));
  const out = [];
  if (fresh.length) {
    const first = fresh.slice(0, SHOWN_AT_ONCE);
    out.push(
      `${PRODUCT} added ${fresh.length === 1 ? "a rule" : `${fresh.length} rules`} from what you said:`,
      ...first.map((e) => `  ${e.id}  ${oneLine(clean(summary(e)))}`),
      ...fresh.length > first.length ? [`  and ${fresh.length - first.length} more, which come next time`] : [],
      `If ${fresh.length === 1 ? "it is" : "they are"} right, you don't have to do anything. To change or remove ${fresh.length === 1 ? "it" : "one"}: ${howTo("review")}`
    );
    for (const e of first) note(projectPath, e.id, "shown", now);
  }
  if (automaticIsOn(projectPath)) {
    const r = record(projectPath, now);
    const before = notes.filter((n) => n.what === "stopped" || n.what === "going").at(-1)?.what ?? "going";
    if (r.good !== (before === "going")) {
      note(projectPath, "", r.good ? "going" : "stopped", now);
      out.push(r.good ? `${PRODUCT} adds rules by itself again: you kept ${r.kept} of the last ${r.of}.` : `${PRODUCT} asks you about every rule again: you kept only ${r.kept} of the last ${r.of}.`);
    }
  }
  return out.length ? out.join("\n") : null;
}
function retireUnused(projectPath, now) {
  const old = now - UNUSED_DAYS * DAY_MS;
  const list = automaticOnes(projectPath).filter((e) => e.load === "trigger" && Date.parse(`${e.automatic}T12:00:00`) < old && isCurrent(e, localDate(new Date(now))));
  if (!list.length) return 0;
  const loads = readLoads(projectPath);
  if (!loads.length || Date.parse(loads[0].at) > old) return 0;
  const used = new Set(loads.filter((l) => Date.parse(l.at) >= old).map((l) => l.id));
  const unused = list.filter((e) => !used.has(e.id));
  for (const e of unused) retireEntry(projectPath, "project", e.id, UNUSED);
  return unused.length;
}
async function lookInTerminal(projectPath, io) {
  const list = toLookAt(projectPath);
  for (const [i, e] of list.entries()) {
    io.print(clean([`
[${i + 1} of ${list.length}] ${e.id}, added automatically and in use`, e.title, "", indent(textOf(e)), ...e.paths.length ? ["", `  Applies to: ${e.paths.join(", ")}`] : [], "", `  You said: "${e.evidence.quote}"`, ""].join("\n")));
    for (; ; ) {
      const key = (await io.ask("[l]eave it  [a]pprove  [e]dit  [r]emove  [q]uit: "))?.trim().toLowerCase();
      if (key === void 0 || key === "q" || key === "quit") return { stopped: true };
      try {
        if (key === "l" || key === "leave") leaveIt(projectPath, e);
        else if (key === "r" || key === "remove") {
          removeIt(projectPath, e);
          io.print("Removed.");
        } else if (key === "a" || key === "approve") io.print(`Saved as ${approveIt(projectPath, e).id}.`);
        else if (key === "e" || key === "edit") {
          const changed = editEntry(io, { title: e.title, text: textOf(e) });
          if (!changed) continue;
          io.print(`Saved as ${approveIt(projectPath, e, changed).id}.`);
        } else continue;
      } catch (err) {
        io.print(clean(err.message));
        continue;
      }
      updateRuleFiles(projectPath, io.print);
      break;
    }
  }
  return { stopped: false };
}
function automaticStatus(projectPath) {
  const on = automaticIsOn(projectPath);
  const list = automaticOnes(projectPath);
  const r = record(projectPath);
  return clean([
    on ? `${PRODUCT} adds rules by itself in this project, from your own words. It still asks about safety rules, about changes to rules you have, and when it isn't sure.` : `${PRODUCT} asks you about every rule in this project.`,
    ...on && !r.good ? [`Right now it asks about every one, because you kept only ${r.kept} of the last ${r.of}. It goes on at ${KEEP_SHARE * 100}%.`] : r.of ? [`You kept ${r.kept} of the last ${r.of}.`] : [],
    ...list.length ? ["", "Added automatically and in use:", ...list.map((e) => `  ${e.id}  ${e.title}`), "", `To take one out: ${howTo("retire <ID>")}`] : [],
    `They stay on this computer, in ${STORAGE_DIR}/${AUTOMATIC}/, until you approve them.`,
    `To turn this ${on ? "off" : "on"}: ${howTo(`automatic ${on ? "off" : "on"}`)}${on && list.length ? ". The rules above stay until you take them out" : ""}.`
  ].join("\n"));
}

export {
  KEEP_SHARE,
  LAST,
  KEPT_AFTER_DAYS,
  UNUSED_DAYS,
  PER_SESSION,
  LONG_MESSAGE,
  NEW_WORDS,
  whyAsk,
  addAutomatically,
  automaticOnes,
  toLookAt,
  leaveIt,
  removeIt,
  approveIt,
  textOf,
  record,
  startNotice,
  lookInTerminal,
  automaticStatus
};
