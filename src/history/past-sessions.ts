/**
 * Plain text search over the sessions that Claude Code keeps on this machine.
 * Nothing is copied or indexed: the files are read when somebody asks, newest
 * first, within a time limit. Only what the user and Claude wrote is searched,
 * after secrets and `<private>` text are taken out, as for the audit.
 *
 * A session tells what was said, not what was approved. The answers say so.
 */

import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { readSession } from "../audit/transcript-copy.js";
import { readConfig } from "../storage/config.js";
import { clean, oneLine } from "../tools/save-input.js";
import { localDate } from "../entries/entry.js";

/** Long enough for a large project, short enough that the caller still waits. */
export const TIME_LIMIT_MS = 20_000;
/** Beyond this many sessions, better words help more than more results. */
const MOST_SESSIONS = 40;
const SNIPPET = 320;

export interface Message { line: number; who: "user" | "claude"; text: string; at: string }
export interface SessionHit { id: string; project: string; best: Message; score: number; count: number }
export interface SearchReport { hits: SessionHit[]; searched: number; notReached: number; oldestSearched?: string; skippedProject?: true }
export interface SearchOptions {
  /** All projects on this machine, and not only this one. */
  everywhere?: boolean;
  /** The session that asks. It would find its own question. */
  except?: string;
  timeLimitMs?: number;
}

// --- Which files ---

interface SessionFile { path: string; id: string; mtime: number }

/** Sessions started without CLAUDE_CONFIG_DIR are in the usual folder. */
function sessionFolders(): string[] {
  const all = [process.env.CLAUDE_CONFIG_DIR, join(homedir(), ".claude")].filter((d): d is string => !!d).map((d) => join(d, "projects"));
  return [...new Set(all.flatMap((d) => { try { return [realpathSync(d)]; } catch { return []; } }))];
}

/** How Claude Code names a project's folder. It cuts long names, and adds something to those. */
const folderName = (path: string) => path.replace(/[^A-Za-z0-9]/g, "-").slice(0, 200);

function sessionFiles(project?: string): SessionFile[] {
  const names = project ? [...new Set([project, real(project)].map(folderName))] : [];
  return sessionFolders().flatMap((root) => list(root)
    .filter((d) => !project || names.some((n) => d.startsWith(n)))
    .flatMap((d) => list(join(root, d)).filter((f) => f.endsWith(".jsonl")).flatMap((f) => {
      const path = join(root, d, f);
      const s = statSync(path, { throwIfNoEntry: false });
      return s?.isFile() ? [{ path, id: basename(f, ".jsonl"), mtime: s.mtimeMs }] : [];
    }))).sort((a, b) => b.mtime - a.mtime);
}

const list = (dir: string): string[] => { try { return readdirSync(dir); } catch { return []; } };
const real = (path: string): string => { try { return realpathSync(path); } catch { return resolve(path); } };
const within = (path: string, dir: string): boolean => {
  const r = relative(dir, path);
  return r === "" || (!r.startsWith("..") && !isAbsolute(r));
};

/** The folders a session worked in, first the one it started in. */
function foldersOf(file: Buffer): string[] {
  const out = new Set<string>();
  const key = '"cwd":"';
  for (let at = file.indexOf(key); at >= 0; at = file.indexOf(key, at + 1)) {
    const end = file.indexOf('"', at + key.length);
    if (end < 0) break;
    try { out.add(JSON.parse(file.toString("utf-8", at + key.length - 1, end + 1)) as string); } catch { /* cut off, or a quote inside */ }
  }
  return [...out];
}

/** The user's own folders to leave out, also when somebody asks from inside one. */
const leftOut = (): string[] => readConfig(homedir()).historySkip.flatMap((d) => [...new Set([resolve(d), real(d)])]);

// --- What was said ---

const typesOf = (line: string) => /"type":"(?:user|assistant|attachment)"/.test(line);

/** The messages in a session, or only those whose raw line passes. */
function messagesOf(file: Buffer, wanted: (line: string) => boolean = () => true): Message[] {
  const lines = file.toString("utf-8").split("\n");
  // Blank lines keep the numbers right. An answer to a question card is only known by the question.
  const kept = lines.map((l) => (typesOf(l) && (l.includes('"AskUserQuestion"') || wanted(l)) ? l : ""));
  return readSession(kept.join("\n")).flatMap((b): Message[] => {
    const text = b.speaker === "assistant" ? b.text : b.speaker === "user" || b.speaker === "notice" ? typed(b) : "";
    if (!text.trim()) return [];
    const at = /"timestamp":"([^"]+)"/.exec(lines[b.line - 1])?.[1] ?? "";
    return [{ line: b.line, who: b.speaker === "assistant" ? "claude" : "user", text: clean(text), at }];
  });
}

/** What the user typed. In a project thread their words arrive inside an automated message. */
function typed({ speaker, text }: { speaker: string; text: string }): string {
  if (text.startsWith("<wake")) return [...text.matchAll(/<message\b[^>]*\btrust="principal"[^>]*>([\s\S]*?)<\/message>/g)].map((m) => m[1]).join("\n");
  return speaker === "user" ? text : "";
}

// --- Search ---

export const wordsIn = (text: string): string[] => [...new Set(text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])];

/** As a word, or as the start of one if it is long enough to mean something. */
const matcher = (word: string) => new RegExp(`(?<![\\p{L}\\p{N}])${word}${word.length >= 4 ? "" : "(?![\\p{L}\\p{N}])"}`, "iu");

/** How many of the words a text has to hold. */
export const needed = (words: string[]) => Math.max(1, Math.ceil(words.length * 0.6));
export const matchCount = (text: string, words: string[]) => words.filter((w) => matcher(w).test(text)).length;

export function searchSessions(project: string, words: string[], opts: SearchOptions = {}): SearchReport {
  const skip = leftOut();
  const here = [...new Set([resolve(project), real(project)])];
  if (!opts.everywhere && here.some((h) => skip.some((d) => within(h, d)))) return { hits: [], searched: 0, notReached: 0, skippedProject: true };

  const tests = words.map(matcher);
  const need = needed(words);
  // A quick look at the bytes first: most files hold none of the words.
  const spellings = words.map((w) => [...new Set([w, w[0].toUpperCase() + w.slice(1), w.toUpperCase()])]);
  const mayMatch = (file: Buffer) => spellings.filter((s) => s.some((v) => file.includes(v))).length >= need;
  const count = (text: string) => tests.filter((t) => t.test(text)).length;

  const files = sessionFiles(opts.everywhere ? undefined : project).filter((f) => f.id !== opts.except);
  const end = performance.now() + (opts.timeLimitMs ?? TIME_LIMIT_MS);
  const hits: SessionHit[] = [];
  const said = new Set<string>(); // a resumed session starts with a copy of the one before
  let searched = 0;
  for (const f of files) {
    if (performance.now() > end) break;
    searched++;
    let file: Buffer;
    try { file = readFileSync(f.path); } catch { continue; } // removed meanwhile, or too large
    if (!mayMatch(file)) continue;
    const folders = foldersOf(file);
    if (folders.some((c) => skip.some((d) => within(c, d)))) continue;
    // The file's folder can also be that of another project: a-b and a/b get the same name. A session can start
    // somewhere else and move here, so any folder it worked in counts.
    if (!opts.everywhere && !folders.some((c) => here.some((h) => within(c, h)))) continue;
    let best: { m: Message; score: number } | undefined;
    let n = 0;
    for (const m of messagesOf(file, (line) => count(line) >= need)) {
      const found = count(m.text);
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
    searched, notReached: files.length - searched, ...(last ? { oldestSearched: localDate(new Date(last.mtime)) } : {}),
  };
}

/** The part of a message around the first of the words. */
export function snippet(text: string, words: string[]): string {
  const flat = oneLine(text);
  if (flat.length <= SNIPPET) return flat;
  const first = Math.min(...words.map((w) => flat.search(matcher(w))).filter((i) => i >= 0), flat.length);
  const from = Math.max(0, Math.min(first - 80, flat.length - SNIPPET));
  return `${from ? "…" : ""}${flat.slice(from, from + SNIPPET).trim()}${from + SNIPPET < flat.length ? "…" : ""}`;
}

/** Where Claude Code may keep its own notes about a project. */
export const memoryFolders = (project: string): string[] =>
  sessionFolders().flatMap((root) => [...new Set([project, real(project)].map(folderName))].map((n) => join(root, n, "memory")));

/**
 * What a person typed in one session, message by message. Not what a tool, another agent or a
 * question card put in their place, nor the prompt of a script: one that is started inside the
 * app looks like the app from its environment, but Claude Code notes who wrote the prompt. Null if the session can't be found or may not be read.
 */
export function typedIn(id: string): string[] | null {
  const f = /^[\w-]{8,}$/.test(id) ? sessionFiles().find((x) => x.id === id) : undefined;
  if (!f) return null;
  const file = readFileSync(f.path);
  const skip = leftOut();
  if (foldersOf(file).some((c) => skip.some((d) => within(c, d)))) return null;
  const lines = file.toString("utf-8").split("\n").filter((l) => typesOf(l) && !l.includes('"type":"tool_result"') && !l.includes('"isSidechain":true')
    && !l.includes('"turnOrigin":"sdk"') && !l.includes('"entrypointInherited":true'));
  return readSession(lines.join("\n")).flatMap((b) => {
    if (b.speaker !== "user" && b.speaker !== "notice") return [];
    // In a project thread, a tap on a card arrives as a message in the card's words.
    if (/^<wake\b[^>]*\breason="decision-chosen"/.test(b.text)) return [];
    const text = b.text.startsWith("<wake") ? unescape(typed(b)) : typed(b);
    return text.trim() ? [clean(text)] : [];
  });
}

const ENTITIES: Record<string, string> = { "&#39;": "'", "&#34;": '"', "&quot;": '"', "&lt;": "<", "&gt;": ">", "&amp;": "&" };
const unescape = (s: string) => s.replace(/&(?:#39|#34|quot|lt|gt|amp);/g, (m) => ENTITIES[m]);

/** One session from a line on, or null if there is none with this id that may be read. */
export function readPastSession(id: string, fromLine = 1): { project: string; messages: Message[] } | null {
  const f = /^[\w-]{8,}$/.test(id) ? sessionFiles().find((x) => x.id.startsWith(id)) : undefined;
  if (!f) return null;
  const file = readFileSync(f.path);
  const folders = foldersOf(file);
  const skip = leftOut();
  if (folders.some((c) => skip.some((d) => within(c, d)))) return null;
  return { project: folders[0] ?? "", messages: messagesOf(file).filter((m) => m.line >= fromLine) };
}

/** Whether the user keeps this project out of everything that reads past sessions. */
export function isLeftOut(project: string): boolean {
  const skip = leftOut();
  return [resolve(project), real(project)].some((h) => skip.some((d) => within(h, d)));
}

/** How much of the end of a session is given, and of one message. */
const END = 8_000, ONE = 2_000;
const cut = (m: Message): Message => (m.text.length > ONE ? { ...m, text: `${m.text.slice(0, ONE / 2)}\n[…]\n${m.text.slice(-ONE / 2)}` } : m);

/** The first message of a session and its last ones, or null if it can't be read or isn't from this project. */
export function endOfSession(id: string, project: string): { first: Message; last: Message[] } | null {
  const f = /^[\w-]{8,}$/.test(id) ? sessionFiles().find((x) => x.id === id) : undefined;
  if (!f) return null;
  const file = readFileSync(f.path);
  const folders = foldersOf(file), skip = leftOut();
  const here = [resolve(project), real(project)];
  if (folders.some((c) => skip.some((d) => within(c, d))) || !folders.some((c) => here.some((h) => within(c, h)))) return null;
  const [first, ...rest] = messagesOf(file).map(cut);
  if (!first) return null;
  let left = END;
  const last: Message[] = [];
  for (const m of rest.reverse()) {
    left -= m.text.length;
    if (left < 0) break;
    last.unshift(m);
  }
  return { first, last };
}
