import {
  isOff
} from "./chunk-MTXSS2MU.mjs";
import {
  applyGitSetting
} from "./chunk-IGWGNZVK.mjs";
import {
  yaml
} from "./chunk-LNTKUHOU.mjs";
import {
  howTo
} from "./chunk-LMGET7CT.mjs";
import {
  BIN,
  PRODUCT,
  STORAGE_DIR
} from "./chunk-SPPRDQP3.mjs";
import {
  atomicWrite,
  readSafe,
  removeFile
} from "./chunk-LR3JQIFO.mjs";

// src/entries/rule-files.ts
import { chmodSync as chmodSync2, readdirSync as readdirSync2 } from "node:fs";
import { homedir as homedir3 } from "node:os";
import { join as join3, resolve } from "node:path";

// src/storage/personal-switch.ts
import { existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
var switchFile = () => join(homedir(), STORAGE_DIR, "personal-on");
var personalIsOn = () => existsSync(switchFile());
function setPersonal(on) {
  if (on) atomicWrite(switchFile(), `${PRODUCT}'s personal rules are turned on.
`);
  else rmSync(switchFile(), { force: true });
}

// src/utils/secrets.ts
var KNOWN = [
  ["a private key", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY/],
  ["an Anthropic key", /\bsk-ant-[\w-]{16,}/],
  ["an API key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}/],
  ["a Stripe key", /\b[srp]k_live_[A-Za-z0-9]{16,}/],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ["a GitLab token", /\bglpat-[\w-]{18,}/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{30,}/],
  ["an AWS key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ["a Slack token", /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/],
  ["a Google API key", /\bAIza[\w-]{35}/],
  ["a signed token (JWT)", /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/]
];
var URL_PASSWORD = /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:([^\s:/@]{6,})@/gi;
var ASSIGNMENT = /(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential)s?["'`]?\s*(?:=|:)\s*(?:bearer\s+)?["'`]?([^\s"'`,;)]{12,})/gi;
var BEARER = /\bbearer\s+([\w.~+/-]{20,}=*)/gi;
function findSecret(text) {
  for (const [name, pattern] of KNOWN) {
    const m = pattern.exec(text);
    if (m && !isPlaceholder(m[0])) return name;
  }
  for (const m of text.matchAll(URL_PASSWORD)) if (!isPlaceholder(m[1])) return "a password in a URL";
  for (const m of [...text.matchAll(ASSIGNMENT), ...text.matchAll(BEARER)]) {
    if (looksRandom(m[1]) && !isPlaceholder(m[1])) return "a password or token";
  }
  return null;
}
function redactSecrets(text) {
  const cut = "[REDACTED]";
  text = text.replace(/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z]+ )*PRIVATE KEY-----|$)/g, cut);
  for (const [, pattern] of KNOWN) text = text.replace(new RegExp(pattern.source, "g"), (m) => isPlaceholder(m) ? m : cut);
  text = text.replace(URL_PASSWORD, (m, value) => isPlaceholder(value) ? m : m.replace(`:${value}@`, `:${cut}@`));
  for (const pattern of [ASSIGNMENT, BEARER]) {
    text = text.replace(pattern, (m, value) => looksRandom(value) && !isPlaceholder(value) ? m.slice(0, m.lastIndexOf(value)) + cut : m);
  }
  return text;
}
function isPlaceholder(value) {
  return /^[$<{[%*]|\$\{|process\.env|os\.environ|\.\.\.|x{4,}|\*{3,}|0{8,}|example|placeholder|your[_-]|changeme|redacted|^pass(?:word)?$|^secret$/i.test(value);
}
function looksRandom(value) {
  if (/[/\\](?=.*[/\\])|^[\w-]+\.[a-z]{2,4}$|\(/.test(value)) return false;
  return /\d/.test(value) && /[A-Za-z]/.test(value) && !/^(?:[a-z]+|v?\d{1,8}|[a-z]+\d{1,4})(?:[-_.:](?:[a-z]+|v?\d{1,8}|[a-z]+\d{1,4}))*$/i.test(value);
}

// src/tools/save-input.ts
var TOOLS = {
  propose: {
    fields: ["project_path", "kind", "title", "text", "why", "paths", "quote", "change", "id"],
    lists: ["paths"],
    aliases: {
      title: ["name"],
      text: ["content", "description", "body", "decision"],
      why: ["reasoning", "rationale", "reason"],
      quote: ["evidence"],
      kind: ["type"],
      change: ["action"]
    }
  },
  handoff: {
    fields: ["project_path", "stopped_at", "summary", "in_progress", "next_steps", "blockers", "test_results", "dirty_branches", "prs"],
    lists: [],
    aliases: {}
  }
};
function repairArguments(tool, args) {
  const shape = Object.hasOwn(TOOLS, tool) ? TOOLS[tool] : void 0;
  if (!shape || !isRecord(args)) return args;
  return repair(args, shape);
}
var isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isGiven = (v) => v !== void 0 && v !== null && !(typeof v === "string" && v.trim() === "");
function repair(args, shape) {
  const out = { ...args };
  const names = [...shape.fields, ...Object.values(shape.aliases).flat()];
  for (const [key, value] of Object.entries(args)) {
    if (typeof value !== "string") continue;
    const split = splitLeaked(value, key, names);
    if (!split || Object.keys(split.fields).some((f) => isGiven(args[f]) && args[f] !== split.fields[f])) continue;
    out[key] = split.text;
    Object.assign(out, split.fields);
  }
  for (const [field, others] of Object.entries(shape.aliases)) {
    if (isGiven(out[field])) continue;
    const other = others.find((o) => isGiven(out[o]));
    if (!other) continue;
    out[field] = out[other];
    delete out[other];
  }
  for (const field of shape.lists) {
    const value = out[field];
    if (typeof value !== "string") continue;
    const parsed = parseJson(value);
    out[field] = Array.isArray(parsed) ? parsed : value.split(",").map((v) => v.trim()).filter(Boolean);
  }
  return out;
}
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return void 0;
  }
}
var NS = "(?:antml:)?";
var OPEN = `<${NS}parameter name="`;
var END = `</${NS}(?:parameter|invoke|function_calls)>`;
function splitLeaked(value, own, names) {
  const start = new RegExp(`\\s*</${NS}(${[...names, "parameter"].join("|")})>\\s*(?=${OPEN}|${END}|$)`, "g");
  for (let m = start.exec(value); m; m = start.exec(value)) {
    const text = value.slice(0, m.index);
    const rest = value.slice(m.index + m[0].length);
    if (!rest.trim() && m[1] !== own && m[1] !== "parameter") continue;
    if (new RegExp(`<${m[1]}\\b`).test(text)) continue;
    const fields = {};
    const part = new RegExp(`${OPEN}(\\w+)"[^>]*>([\\s\\S]*?)(?=\\s*</${NS}\\w+>\\s*(?:${OPEN}|${END}|$)|\\s*${OPEN}|$)`, "g");
    for (const p of rest.matchAll(part)) {
      if (!names.includes(p[1])) return null;
      fields[p[1]] = p[2].trim();
    }
    return { text, fields };
  }
  return null;
}
var LEFTOVER = new RegExp(`</${NS}\\w+>\\s*${OPEN}|${END}\\s*$`);
function checkText(values) {
  for (const [field, value] of Object.entries(values)) {
    for (const text of Array.isArray(value) ? value : [value]) {
      if (!text) continue;
      const secret = findSecret(text);
      if (secret) {
        throw new Error(`Not saved: ${field} contains ${secret}. Leave the value out and say where it is kept instead, then call again.`);
      }
      if (LEFTOVER.test(text)) {
        throw new Error(`Not saved: ${field} contains raw tool-call text. Send each field as its own argument, then call again.`);
      }
    }
  }
}
function requireText(values) {
  const missing = Object.entries(values).filter(([, v]) => !isGiven(v)).map(([k]) => k);
  if (missing.length > 0) throw new Error(`Not saved: ${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} missing or empty. Call again with all of the fields.`);
}
var oneLine = (text) => text.replace(/\s+/g, " ").trim();
var clean = (text) => text.replace(/[\p{Cc}\p{Cf}]/gu, (c) => c === "\n" ? c : c === "	" ? " " : "");

// src/entries/entry.ts
var KINDS = {
  rule: { prefix: "R", dir: "rules", scope: "project" },
  decision: { prefix: "D", dir: "decisions", scope: "project" },
  gotcha: { prefix: "G", dir: "gotchas", scope: "project" },
  preference: { prefix: "P", dir: "preferences", scope: "personal" },
  lesson: { prefix: "L", dir: "lessons", scope: "personal" },
  fact: { prefix: "L", dir: "facts", scope: "personal" }
};
var scopeOf = (e) => KINDS[e.kind].scope;
var STATUSES = ["active", "superseded", "archived"];
var LOADS = ["always", "trigger", "search"];
var LEVELS = ["required", "advisory"];
var EVIDENCE = ["user", "tool-output", "agent", "older-entry"];
var NOT_AN_ENTRY = "a safety rule belongs in safety/rules.yaml, where the gate reads it";
var SUMMARY_TARGET = 400;
var summary = (e) => e.text.split(/\n\s*\n/, 1)[0].trim();
var takesLevel = (kind) => kind === "rule" || kind === "decision";
var hasTrigger = (e) => e.paths.length + e.commands.length + e.errors.length > 0;
var isCurrent = (e, today) => e.status === "active" && (!e.expires || e.expires >= today);
function localDate(d = /* @__PURE__ */ new Date()) {
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
function isDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && (/* @__PURE__ */ new Date(`${value}T00:00:00Z`)).toJSON()?.slice(0, 10) === value;
}
var isProjectPath = (p) => !/^([/\\~]|[a-z]:)|(^|[/\\])\.\.([/\\]|$)/i.test(p);
function entryProblems(e) {
  const out = [];
  if (!new RegExp(`^${KINDS[e.kind].prefix}-\\d{3,}$`).test(e.id)) out.push(`id "${e.id}" should look like ${KINDS[e.kind].prefix}-001 for a ${e.kind}`);
  if (!e.title) out.push("title is missing");
  if (!e.text && !e.points_to) out.push("the text is missing");
  if (e.enforce && !takesLevel(e.kind)) out.push(`a ${e.kind} has no enforce level; remove it`);
  if (e.points_to && e.kind !== "decision") out.push("only a decision can have points_to");
  if (e.load === "trigger" && !hasTrigger(e)) out.push("load is trigger, but there are no paths, commands or errors");
  if (e.enforce === "required" && e.load !== "always" && e.paths.length + e.commands.length === 0) {
    out.push("a required entry needs paths or commands that say when it applies, or load: always");
  }
  if (!e.evidence.quote) out.push("evidence needs a quote");
  if (e.evidence.type === "tool-output" && e.kind !== "gotcha") out.push("only a gotcha can rest on tool output; the others need the user's words");
  for (const field of ["created", "last_verified", "approved", "true_since", "true_until", "expires"]) {
    if (e[field] && !isDate(e[field])) out.push(`${field} should be a date such as 2026-12-24`);
  }
  for (const p of e.paths) {
    if (!isProjectPath(p)) out.push(`path "${p}" should be relative to the project`);
  }
  return out;
}
var HEADER = [
  "id",
  "kind",
  "title",
  "status",
  "load",
  "enforce",
  "paths",
  "commands",
  "errors",
  "points_to",
  "evidence",
  "source",
  "created",
  "last_verified",
  "approved",
  "true_since",
  "true_until",
  "expires",
  "supersedes",
  "superseded_by",
  "retired_reason"
];
function formatEntry(e) {
  const header = {};
  for (const [key, value] of [...HEADER.map((k) => [k, e[k]]), ...Object.entries(e.extra)]) {
    const empty = value === void 0 || value === "" || typeof value === "object" && value !== null && Object.keys(value).length === 0;
    if (!empty) header[key] = value;
  }
  const top = yaml.dump(header, { schema: yaml.CORE_SCHEMA, lineWidth: -1, flowLevel: 1 });
  const body = [e.text.trim(), e.details.trim() && `## Details

${e.details.trim()}`].filter(Boolean).join("\n\n");
  return `---
${top}---
${body}
`;
}
function parseEntry(file) {
  const m = /^---\n([\s\S]*?)\n---[ \t]*(?:\n([\s\S]*))?$/.exec(file.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"));
  if (!m) throw new Error("the header between two --- lines is missing");
  let raw;
  try {
    raw = yaml.load(m[1], { schema: yaml.FAILSAFE_SCHEMA });
  } catch (err) {
    throw new Error(`the header is not valid YAML: ${err.message.split("\n")[0]}`);
  }
  if (!isMap(raw)) throw new Error("the header has no fields");
  const h = raw;
  const words2 = (key, from = h) => {
    const value = from[key];
    if (value === void 0 || value === null) return void 0;
    if (typeof value !== "string") throw new Error(`${key} should be a single value`);
    return value.trim() || void 0;
  };
  const text = (key, from) => {
    const value = words2(key, from);
    return value === "null" || value === "~" ? void 0 : value;
  };
  const list = (key) => {
    const value = h[key];
    if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value;
    const one = text(key);
    return one === void 0 ? [] : [one];
  };
  const choice = (key, options, from) => {
    const value = text(key, from);
    if (value !== void 0 && !options.includes(value)) throw new Error(`${key} "${value}" should be ${options.join(", ")}`);
    return value;
  };
  const need = (key, value) => {
    if (value === void 0) throw new Error(`${key} is missing`);
    return value;
  };
  const map = (key) => {
    if (h[key] !== void 0 && !isMap(h[key]) && text(key) !== void 0) throw new Error(`${key} should hold named values`);
    return isMap(h[key]) ? h[key] : {};
  };
  const body = m[2] ?? "";
  const cut = /^## Details[ \t]*$/m.exec(body);
  const source = map("source");
  if (text("kind") === "safety") throw new Error(NOT_AN_ENTRY);
  const kind = need("kind", choice("kind", Object.keys(KINDS)));
  const entry = {
    id: need("id", text("id")),
    kind,
    title: need("title", words2("title")),
    status: need("status", choice("status", STATUSES)),
    load: need("load", choice("load", LOADS)),
    // A level that was left out is the weaker one, as for a new entry. A misspelled one is refused above.
    enforce: choice("enforce", LEVELS) ?? (takesLevel(kind) ? "advisory" : void 0),
    paths: list("paths"),
    commands: list("commands"),
    errors: list("errors"),
    points_to: text("points_to"),
    evidence: { type: need("evidence type", choice("type", EVIDENCE, map("evidence"))), quote: words2("quote", map("evidence")) ?? "" },
    source: { session: text("session", source), commit: text("commit", source), pr: text("pr", source) },
    created: need("created", text("created")),
    last_verified: text("last_verified") ?? need("created", text("created")),
    approved: text("approved"),
    true_since: text("true_since"),
    true_until: text("true_until"),
    expires: text("expires"),
    supersedes: list("supersedes"),
    superseded_by: text("superseded_by"),
    retired_reason: text("retired_reason"),
    text: (cut ? body.slice(0, cut.index) : body).trim(),
    details: cut ? body.slice(cut.index + cut[0].length).trim() : "",
    extra: Object.fromEntries(Object.entries(h).filter(([k]) => !HEADER.includes(k)))
  };
  for (const key of ["session", "commit", "pr"]) if (entry.source[key] === void 0) delete entry.source[key];
  const problems = entryProblems(entry);
  if (problems.length > 0) throw new Error(problems.join("; "));
  return entry;
}
var isMap = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

// src/entries/store.ts
import { chmodSync, mkdirSync, readdirSync, renameSync, rmSync as rmSync2, statSync } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { basename, dirname, join as join2 } from "node:path";

// src/utils/slug.ts
import { createHash } from "node:crypto";
function slugify(text, max) {
  const slug = [...text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")].slice(0, max).join("");
  if (slug || !text.trim()) return slug;
  return `untitled-${createHash("sha256").update(text).digest("hex").slice(0, 8)}`;
}

// src/entries/store.ts
var ARCHIVE = "archive";
var storeRoot = (scope, projectPath) => join2(scope === "personal" ? homedir2() : projectPath, STORAGE_DIR);
function readStore(root) {
  const entries = [];
  const problems = [];
  for (const file of entryFiles(root)) {
    const text = readSafe(file);
    if (isOldFormat(text)) continue;
    try {
      const entry = parseEntry(text);
      const dir = basename(dirname(file));
      if (dir !== ARCHIVE && dir !== KINDS[entry.kind].dir) throw new Error(`a ${entry.kind} belongs in ${KINDS[entry.kind].dir}/, not ${dir}/`);
      entries.push({ ...entry, file });
    } catch (err) {
      problems.push({ file, problem: err.message });
    }
  }
  for (const [i, e] of entries.entries()) {
    const twin = entries.findIndex((o) => o.id === e.id);
    if (twin < i) problems.push({ file: e.file, problem: `${e.id} is also the id of ${basename(entries[twin].file)}; give one of them a new id` });
    const newer = e.status === "active" && entries.find((o) => o !== e && o.supersedes.includes(e.id));
    if (newer) Object.assign(e, { status: "superseded", superseded_by: newer.id });
  }
  return { entries, problems };
}
var isOldFormat = (text) => {
  const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  return /^slug:/m.test(header) && !/^kind:/m.test(header);
};
var currentEntries = (root, today = localDate()) => readStore(root).entries.filter((e) => isCurrent(e, today));
var listFiles = (dir, wanted) => {
  try {
    return readdirSync(dir).filter(wanted);
  } catch {
    return [];
  }
};
function entryFiles(root) {
  const dirs = [...new Set(Object.values(KINDS).map((k) => k.dir)), ARCHIVE];
  return dirs.flatMap((dir) => listFiles(join2(root, dir), (f) => f.endsWith(".md") && !/^(\.|(readme|index)\.md$)/i.test(f)).sort().map((f) => join2(root, dir, f)));
}
function saveEntry(projectPath, input, opts = {}) {
  if (input.kind === "safety") refuse(NOT_AN_ENTRY);
  const kind = KINDS[input.kind];
  if (!kind) refuse(`kind should be ${Object.keys(KINDS).join(", ")}`);
  if (input.scope !== "project" && input.scope !== "personal") refuse("scope is missing: say project or personal");
  if (input.scope !== kind.scope) refuse(`a ${input.kind} is ${kind.scope}, not ${input.scope}`);
  if (input.update && input.replaces) refuse("give update or replaces, not both");
  requireText({ title: input.title, "evidence quote": input.evidence?.quote });
  const today = opts.today ?? localDate();
  const root = storeRoot(input.scope, projectPath);
  return withLock(root, () => {
    const { entries } = readStore(root);
    const old = input.update ?? input.replaces;
    const target = old ? findActive(entries, old) : void 0;
    if (input.update && target.kind !== input.kind) refuse(`${target.id} is a ${target.kind}; to make it a ${input.kind}, use replaces`);
    if (opts.id && entries.some((e) => e.id === opts.id)) refuse(`${opts.id} is already the id of another entry`);
    const entry = build(input, target, input.update ? target.id : opts.id ?? nextId(root, input.kind, entries), today);
    if (opts.approved) entry.approved = today;
    checkText({
      title: entry.title,
      text: entry.text,
      details: entry.details,
      "evidence quote": entry.evidence.quote,
      points_to: entry.points_to,
      paths: entry.paths,
      commands: entry.commands,
      errors: entry.errors,
      source: Object.values(entry.source)
    });
    const wrong = entryProblems(entry);
    if (entry.expires && isDate(entry.expires) && entry.expires < today) wrong.push("expires is in the past");
    if (wrong.length > 0) refuse(wrong.join("; "));
    try {
      parseEntry(formatEntry(entry));
    } catch (err) {
      refuse(err.message);
    }
    if (!old) {
      const active = entries.filter((e) => e.status === "active");
      const same = active.find((e) => titleKey(e) === titleKey(entry) && e.kind === entry.kind && oneLine(e.text) === oneLine(entry.text) && e.points_to === entry.points_to);
      if (same) return { outcome: "exists", entry: same };
      const similar = findSimilar(active, entry).filter((e) => !input.distinct_from?.includes(e.id));
      if (similar.length > 0) return { outcome: "similar", entries: similar };
    }
    if (!opts.approved) {
      if (entry.evidence.type === "agent") return { outcome: "needs-review", reason: "an agent gave the quote, and nobody checked it" };
      if (entry.evidence.type === "older-entry") return { outcome: "needs-review", reason: "there is no quote for it" };
      if (entry.evidence.type === "tool-output") return { outcome: "needs-review", reason: "it rests on tool output, not on the user's words" };
      const found = input.scope === "project" ? personalDetail(textsOf(entry)) : null;
      if (found) return { outcome: "needs-review", reason: `project memory is shared, and ${found}` };
    }
    const file = input.update ? target.file : join2(root, kind.dir, `${entry.id}-${slugify(entry.title, 60)}.md`);
    opts.check?.(entry);
    if (!opts.dryRun) write(file, entry, input.scope);
    if (input.replaces && !opts.dryRun) archive(root, target, { status: "superseded", superseded_by: entry.id, true_until: today });
    const warnings = [];
    const length = [...summary(entry)].length;
    if (length > SUMMARY_TARGET) warnings.push(`The first paragraph has ${length} characters; aim for ${SUMMARY_TARGET} and move the rest to details.`);
    return { outcome: "saved", entry: { ...entry, file }, warnings };
  });
}
function retireEntry(projectPath, scope, id, reason, today = localDate()) {
  requireText({ reason });
  checkText({ reason });
  const root = storeRoot(scope, projectPath);
  return withLock(root, () => archive(root, findActive(readStore(root).entries, id), { status: "archived", retired_reason: oneLine(reason), true_until: today }));
}
function refuse(why) {
  throw new Error(`Not saved: ${why}.`);
}
function build(input, target, id, today) {
  const base = input.update ? target : void 0;
  const lines = (given, before) => [...new Set((given ?? before ?? []).map(oneLine).filter(Boolean))];
  const triggers = {
    paths: lines(input.paths, target?.paths),
    commands: lines(input.commands, target?.commands),
    errors: lines(input.errors, target?.errors)
  };
  const date = (given, before) => given === void 0 ? before : given ?? void 0;
  const kept = target && (target.load !== "trigger" || hasTrigger(triggers)) ? target.load : void 0;
  return {
    id,
    kind: input.kind,
    title: oneLine(input.title),
    status: "active",
    load: input.load ?? kept ?? (hasTrigger(triggers) ? "trigger" : "search"),
    enforce: takesLevel(input.kind) ? input.enforce ?? target?.enforce ?? "advisory" : input.enforce,
    ...triggers,
    points_to: input.points_to ?? base?.points_to,
    evidence: { type: input.evidence.type, quote: oneLine(input.evidence.quote) },
    source: input.source ?? base?.source ?? {},
    created: base?.created ?? today,
    last_verified: today,
    true_since: date(input.true_since, base?.true_since),
    expires: date(input.expires, base?.expires),
    supersedes: base?.supersedes ?? (input.replaces ? [target.id] : input.supersedes ?? []),
    text: (input.text ?? base?.text ?? "").trim(),
    details: (input.details ?? base?.details ?? "").trim(),
    extra: base?.extra ?? {}
  };
}
function findActive(entries, id) {
  const found = entries.filter((e2) => e2.id === id);
  if (found.length === 0) refuse(`there is no entry ${id}`);
  if (found.length > 1) refuse(`${id} is the id of ${found.length} entries; give one of them a new id first`);
  const [e] = found;
  if (e.status === "superseded") refuse(`${id} was already replaced${e.superseded_by ? ` by ${e.superseded_by}` : ""}`);
  if (e.status === "archived") refuse(`${id} was retired`);
  return e;
}
function nextId(root, kind, entries) {
  const { prefix } = KINDS[kind];
  const names = [...entryFiles(root).map((f) => basename(f)), ...entries.flatMap((e) => [e.id, ...e.supersedes])];
  const used = names.map((n) => Number(new RegExp(`^${prefix}-(\\d+)`).exec(n)?.[1] ?? 0));
  return `${prefix}-${String(Math.max(0, ...used) + 1).padStart(3, "0")}`;
}
function write(file, entry, scope) {
  atomicWrite(file, formatEntry(entry));
  if (scope === "personal") chmodSync(file, 384);
}
function archive(root, { file, ...entry }, change) {
  const done = { ...entry, ...change };
  const to = join2(root, ARCHIVE, basename(file));
  mkdirSync(dirname(to), { recursive: true });
  write(file, done, KINDS[entry.kind].scope);
  renameSync(file, to);
  return { ...done, file: to };
}
var titleKey = (e) => e.title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
var COMMON = new Set("the and for not but with that this from are was has have can use when before after into only all any its you your must always never should".split(" "));
var words = (e) => new Set((`${e.title} ${summary(e)}`.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? []).filter((w) => !COMMON.has(w)));
function findSimilar(entries, entry) {
  const mine = words(entry);
  return entries.map((e) => {
    const theirs = words(e);
    const shared = [...theirs].filter((w) => mine.has(w)).length;
    const share = shared / Math.max(1, Math.min(mine.size, theirs.size));
    return { e, score: titleKey(e) === titleKey(entry) ? 2 : shared >= 3 && share >= 0.6 ? share : 0 };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3).map((x) => x.e);
}
var textsOf = (e) => [e.title, e.text, e.details, e.evidence.quote, e.points_to, ...e.paths, ...e.commands, ...e.errors];
function personalDetail(texts) {
  const all = texts.join("\n");
  const mail = [...all.matchAll(/[\w.+-]+@([\w-]+\.)+[a-z]{2,}/gi)].some((m) => !/^(git|no-?reply)@|@(\w+\.)*example\.\w+$/i.test(m[0]));
  if (mail) return "this holds an email address";
  if (/(?:\/Users\/|\/home\/|\\Users\\)(?!(?:runner|ubuntu|node|user|username|you|me|name)\b)\w/i.test(all)) return "this holds a path in someone's home folder";
  return null;
}
var WAIT_MS = 5e3;
var STALE_MS = 3e4;
function withLock(root, work) {
  const lock = join2(root, ".entries.lock");
  mkdirSync(root, { recursive: true });
  for (const start = Date.now(); ; ) {
    try {
      mkdirSync(lock);
      break;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
    const age = Date.now() - (statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (age > STALE_MS) rmSync2(lock, { recursive: true, force: true });
    else if (Date.now() - start > WAIT_MS) refuse("another session is saving; try again");
    else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  try {
    return work();
  } finally {
    rmSync2(lock, { recursive: true, force: true });
  }
}

// src/entries/rule-files.ts
var rulesDir = (projectPath) => join3(projectPath, ".claude", "rules", BIN);
var personalRulesDir = () => join3(process.env.CLAUDE_CONFIG_DIR || join3(homedir3(), ".claude"), "rules", BIN);
function ruleFile(e) {
  const always = e.load === "always";
  if (!always && (e.load !== "trigger" || e.paths.length === 0)) return null;
  const header = always ? "" : `---
paths: [${e.paths.map((p) => JSON.stringify(literalNames(p))).join(", ")}]
---
`;
  const text = summary(e) || `${e.title}. Recorded in ${e.points_to}`;
  const level = e.enforce === "required" ? "[required] " : "";
  const until = e.expires ? ` (Until ${e.expires}.)` : "";
  return clean(`${header}[${PRODUCT} ${e.id}] ${level}${plain(text)}${until}
`);
}
function showRuleFile(file) {
  if (file === null) return `  Claude won't load this by itself. It finds it with \`recall\`.`;
  const when = file.startsWith("---\n") ? "when it opens a file under these paths" : "in every session";
  return `  What Claude gets, ${when}:
${file.replace(/\n$/, "").replace(/^/gm, "  | ")}`;
}
var ALWAYS_LIMIT = 1e4;
var PERSONAL_LIMIT = 2e3;
var limitFor = (scope) => scope === "personal" ? PERSONAL_LIMIT : ALWAYS_LIMIT;
var sizeOf = (e) => [...ruleFile(e) ?? ""].length;
var total = (entries) => entries.reduce((n, e) => n + sizeOf(e), 0);
var current = (scope, projectPath, today) => currentEntries(storeRoot(scope, projectPath), today).filter((e) => scopeOf(e) === scope);
function alwaysLoaded(projectPath, besides, scope = besides ? scopeOf(besides) : "project") {
  const out = besides ? [besides.id, ...besides.supersedes] : [];
  return current(scope, projectPath, localDate()).filter((e) => e.load === "always" && !out.includes(e.id));
}
function overLimit(projectPath, entry) {
  if (entry.load !== "always") return null;
  const needs = sizeOf(entry);
  const others = total(alwaysLoaded(projectPath, entry));
  const limit = limitFor(scopeOf(entry));
  if (others + needs <= limit || others + needs <= total(alwaysLoaded(projectPath, void 0, scopeOf(entry)))) return null;
  return { needs, left: Math.max(0, limit - others) };
}
function mustFit(projectPath, entry) {
  if (overLimit(projectPath, entry)) {
    throw new Error(`Not saved: rules that load in every session would pass ${limitFor(scopeOf(entry))} characters together. Retire one, or give one a path.`);
  }
}
var ChangedError = class extends Error {
};
var mustMatch = (shown) => (e) => {
  if (ruleFile(e) !== shown) throw new ChangedError("Not saved: something changed since this was shown. Look at it again.");
};
var wantedFiles = (projectPath, today = localDate()) => isOff(projectPath) ? { wanted: /* @__PURE__ */ new Map(), leftOut: [] } : choose(current("project", projectPath, today), ALWAYS_LIMIT);
var wantedPersonalFiles = (today = localDate()) => personalIsOn() ? choose(current("personal", "", today), PERSONAL_LIMIT) : { wanted: /* @__PURE__ */ new Map(), leftOut: [] };
function choose(entries, limit) {
  const wanted = /* @__PURE__ */ new Map();
  const leftOut = [];
  let used = 0;
  const order = (e) => `${e.enforce === "required" ? 0 : 1} ${e.created} ${e.id}`;
  for (const e of entries.sort((a, b) => order(a) < order(b) ? -1 : 1)) {
    const file = ruleFile(e);
    if (file === null || wanted.has(e.id)) continue;
    if (e.load === "always") {
      if (used + sizeOf(e) > limit) {
        leftOut.push(e.id);
        continue;
      }
      used += sizeOf(e);
    }
    wanted.set(e.id, file);
  }
  return { wanted, leftOut: leftOut.sort() };
}
function syncRuleFiles(projectPath, today = localDate()) {
  const dir = rulesDir(projectPath);
  return withLock(storeRoot("project", projectPath), () => {
    const { wanted, leftOut } = wantedFiles(projectPath, today);
    if (!isOff(projectPath)) applyGitSetting(projectPath);
    const { written, removed } = writeFiles(dir, wanted, PROJECT_FILE);
    if (written.length) applyGitSetting(projectPath);
    return { written, removed, leftOut };
  });
}
function syncPersonalFiles(today = localDate()) {
  const dir = personalRulesDir();
  if (!personalIsOn() && ownFiles(dir, PERSONAL_FILE).length === 0) return { written: [], removed: [], leftOut: [] };
  return withLock(storeRoot("personal", ""), () => {
    const { wanted, leftOut } = wantedPersonalFiles(today);
    const done = writeFiles(dir, wanted, PERSONAL_FILE);
    for (const id of done.written) chmodSync2(join3(dir, `${id}.md`), 384);
    return { ...done, leftOut };
  });
}
function writeFiles(dir, wanted, own) {
  const removed = ownFiles(dir, own).filter((id) => !wanted.has(id));
  for (const id of removed) removeFile(join3(dir, `${id}.md`));
  const written = [...wanted.keys()].filter((id) => readSafe(join3(dir, `${id}.md`)) !== wanted.get(id)).sort();
  for (const id of written) atomicWrite(join3(dir, `${id}.md`), wanted.get(id));
  return { written, removed };
}
function updateRuleFiles(projectPath, print) {
  if (resolve(projectPath) !== resolve(homedir3())) update(`.claude/rules/${BIN}/`, ALWAYS_LIMIT, () => syncRuleFiles(projectPath), print);
  update(personalRulesDir(), PERSONAL_LIMIT, syncPersonalFiles, print);
}
function update(folder, limit, sync, print) {
  try {
    const { leftOut } = sync();
    if (leftOut.length) print(`Not loaded, because rules for every session may hold ${limit} characters together: ${leftOut.join(", ")}. Give one a path or retire one.`);
  } catch (err) {
    print(`The rule files in ${folder} are not up to date: ${err.message}
Fix that, then run \`${howTo("review")}\` again.`);
  }
}
var PROJECT_FILE = /^([RDG]-\d{3,})\.md$/;
var PERSONAL_FILE = /^([PL]-\d{3,})\.md$/;
function ownFiles(dir, own) {
  try {
    return readdirSync2(dir).flatMap((f) => own.exec(f)?.[1] ?? []).sort();
  } catch {
    return [];
  }
}
function literalNames(path) {
  return path.split("/").map((name) => {
    const isName = /^\[\[?(\.\.\.)?[\w-]+\]\]?(\.\w+)*$/.test(name) && !/^\[\w-\w\]/.test(name);
    if (isName) return name.replace(/[[\]]/g, "\\$&");
    return name.replace(/\\.|\[[^\]]+\]|\[/g, (m) => m === "[" ? "\\[" : m);
  }).join("/");
}
var plain = (text) => text.split(/(`+[^`]+`+)/).map((part, i) => i % 2 ? part : part.replace(/(^|\s)(@[^\s`]*[^\s`.,;:!?)])/g, "$1`$2`").replace(/<!--/g, "\\<!--")).join("");

export {
  personalIsOn,
  setPersonal,
  findSecret,
  redactSecrets,
  repairArguments,
  checkText,
  requireText,
  oneLine,
  clean,
  KINDS,
  scopeOf,
  hasTrigger,
  isCurrent,
  localDate,
  isDate,
  isProjectPath,
  storeRoot,
  readStore,
  currentEntries,
  saveEntry,
  retireEntry,
  titleKey,
  findSimilar,
  personalDetail,
  withLock,
  rulesDir,
  personalRulesDir,
  ruleFile,
  showRuleFile,
  ALWAYS_LIMIT,
  PERSONAL_LIMIT,
  limitFor,
  sizeOf,
  alwaysLoaded,
  overLimit,
  mustFit,
  ChangedError,
  mustMatch,
  wantedFiles,
  wantedPersonalFiles,
  syncRuleFiles,
  syncPersonalFiles,
  updateRuleFiles
};
