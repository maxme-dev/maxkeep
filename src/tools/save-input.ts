/**
 * Puts right what agents commonly get wrong when they call a tool that writes, before
 * the arguments are validated, and checks what is about to be stored.
 *
 * Two mistakes are repaired: a field under another common name, and fields that
 * ended up as raw tool-call text inside the field before them:
 *
 *   text: 'Use X.</text>\n<parameter name="paths">["x"]'
 */

import { findSecret } from "../utils/secrets.js";

type Args = Record<string, unknown>;

interface Shape {
  fields: string[];
  /** Fields that hold a list of texts. */
  lists: string[];
  /** For each field, other names to accept, tried in order. */
  aliases: Record<string, string[]>;
}

const TOOLS: Record<string, Shape> = {
  propose: {
    fields: ["project_path", "kind", "title", "text", "why", "paths", "quote", "change", "id"],
    lists: ["paths"],
    aliases: {
      title: ["name"], text: ["content", "description", "body", "decision"], why: ["reasoning", "rationale", "reason"],
      quote: ["evidence"], kind: ["type"], change: ["action"],
    },
  },
  handoff: {
    fields: ["project_path", "stopped_at", "summary", "in_progress", "next_steps", "blockers", "test_results", "dirty_branches", "prs"],
    lists: [],
    aliases: {},
  },
};

/** Repaired arguments for a tool that writes; any other tool's arguments unchanged. */
export function repairArguments(tool: string, args: unknown): unknown {
  const shape = Object.hasOwn(TOOLS, tool) ? TOOLS[tool] : undefined;
  if (!shape || !isRecord(args)) return args;
  return repair(args, shape);
}

const isRecord = (v: unknown): v is Args => typeof v === "object" && v !== null && !Array.isArray(v);
const isGiven = (v: unknown) => v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");

function repair(args: Args, shape: Shape): Args {
  const out: Args = { ...args };
  const names = [...shape.fields, ...Object.values(shape.aliases).flat()];
  for (const [key, value] of Object.entries(args)) {
    if (typeof value !== "string") continue;
    const split = splitLeaked(value, key, names);
    // If a field was also given properly, leave the text for checkText to refuse
    // rather than choose between the two.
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

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// The prefix is spelled in two parts so that this file is not itself tool-call text.
const NS = "(?:antml" + ":)?";
const OPEN = `<${NS}parameter name="`;
const END = `</${NS}(?:parameter|invoke|function_calls)>`;

/** Split a value at the first leaked closing tag, or null when there is none. */
function splitLeaked(value: string, own: string, names: string[]): { text: string; fields: Record<string, string> } | null {
  const start = new RegExp(`\\s*</${NS}(${[...names, "parameter"].join("|")})>\\s*(?=${OPEN}|${END}|$)`, "g");
  for (let m = start.exec(value); m; m = start.exec(value)) {
    const text = value.slice(0, m.index);
    const rest = value.slice(m.index + m[0].length);
    // "<title>x</title>" at the end of a sentence about HTML is just text.
    if (!rest.trim() && m[1] !== own && m[1] !== "parameter") continue;
    if (new RegExp(`<${m[1]}\\b`).test(text)) continue;

    const fields: Record<string, string> = {};
    const part = new RegExp(`${OPEN}(\\w+)"[^>]*>([\\s\\S]*?)(?=\\s*</${NS}\\w+>\\s*(?:${OPEN}|${END}|$)|\\s*${OPEN}|$)`, "g");
    for (const p of rest.matchAll(part)) {
      if (!names.includes(p[1])) return null;
      fields[p[1]] = p[2].trim();
    }
    return { text, fields };
  }
  return null;
}

const LEFTOVER = new RegExp(`</${NS}\\w+>\\s*${OPEN}|${END}\\s*$`);

/** Refuse text that must not be stored. `values` maps field names to their text. */
export function checkText(values: Record<string, string | string[] | undefined | null>): void {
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

/** Refuse a call without its required texts, naming all that are missing. */
export function requireText(values: Record<string, string | undefined | null>): void {
  const missing = Object.entries(values).filter(([, v]) => !isGiven(v)).map(([k]) => k);
  if (missing.length > 0) throw new Error(`Not saved: ${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} missing or empty. Call again with all of the fields.`);
}

/** One line, for values that go into a file's header. */
export const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Drops terminal codes and invisible characters, which could hide or fake text. */
export const clean = (text: string) => text.replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === "\n" ? c : c === "\t" ? " " : ""));
