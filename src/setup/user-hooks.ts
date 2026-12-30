/** The hooks for Claude Code. They are in the user's settings, once, for every project. */

import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FILES, PRODUCT, STORAGE_DIR } from "../brand.js";
import { atomicWrite, readSafe } from "../storage/engine.js";
import { stableNodePath } from "../utils/node-path.js";
import { withoutOwnHooks } from "../utils/own-hooks.js";
import { howTo } from "../utils/how-to-run.js";

type Json = Record<string, any>;

export const userSettingsPath = (): string => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "settings.json");
export const launcherPath = (): string => join(homedir(), STORAGE_DIR, `${FILES}.mjs`);

/** Per event: what it runs and what goes with it. */
const HOOKS: Record<string, { name: string; matcher?: string; timeout: number; onFailure?: "block" }> = {
  // Without onFailure, a gate that crashes, times out or cannot start lets the call through.
  PreToolUse: { name: "pre-tool-use", timeout: 15, onFailure: "block" },
  PostToolUse: { name: "post-tool-use", matcher: "Edit|Write|NotebookEdit", timeout: 10 },
  SessionEnd: { name: "session-end", timeout: 120 },
  InstructionsLoaded: { name: "instructions-loaded", timeout: 5 },
};

/**
 * Puts them there, in place of older ones of ours. Returns false if they were
 * there already. Throws, with the settings unchanged, if the file can't be read.
 * `app` is the file that runs the app.
 */
export function installUserHooks(app: string): boolean {
  const path = userSettingsPath();
  const settings = readSettings(path);
  const before = JSON.stringify(settings);
  const hooks: Json = settings.hooks ?? {};
  for (const [event, { name, matcher, ...rest }] of Object.entries(HOOKS)) {
    // Absolute paths, because a session may not have the same PATH. Quoted for sh and cmd.exe.
    const command = `"${stableNodePath()}" "${launcherPath()}" hook ${name} --app "${resolve(app)}"`;
    const group = { ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command, ...rest }] };
    const others = hooks[event] ?? [];
    // Left where it is if it is the same, so that running this again changes nothing.
    if (others.some((g: unknown) => JSON.stringify(g) === JSON.stringify(group)) && withoutOwnHooks(others).length === others.length - 1) continue;
    hooks[event] = [...withoutOwnHooks(others), group];
  }
  settings.hooks = hooks;

  const launcher = readFileSync(launcherSource(), "utf-8");
  if (readSafe(launcherPath()) !== launcher) atomicWrite(launcherPath(), launcher);
  if (JSON.stringify(settings) === before) return false;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(settings, null, 2) + "\n"); // in place: it may be a link, and keeps its rights
  return true;
}

/** Next to the built app, or in the source folder above this one. */
function launcherSource(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return [here, dirname(here)].map((d) => join(d, "launcher.mjs")).find((f) => existsSync(f)) ?? join(here, "launcher.mjs");
}

function readSettings(path: string): Json {
  const text = existsSync(path) ? readFileSync(path, "utf-8") : "";
  if (!text.trim()) return {};
  const fix = `Nothing was changed in it. Fix it, then run \`${howTo("init")}\` again. Until then ${PRODUCT} can't block or log anything.`;
  let doc: unknown;
  try { doc = JSON.parse(text); } catch (err) { throw new Error(`${path} is not valid JSON (${(err as Error).message}). ${fix}`); }
  const isMap = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isMap(doc) || (doc.hooks !== undefined && (!isMap(doc.hooks) || Object.values(doc.hooks).some((g) => !Array.isArray(g))))) {
    throw new Error(`${path} has hooks in a form that Claude Code doesn't use. ${fix}`);
  }
  return doc;
}

/** Another settings file, which Claude Code uses when CLAUDE_CONFIG_DIR isn't set. */
export function otherSettings(): string | null {
  const usual = join(homedir(), ".claude", "settings.json");
  return resolve(usual) !== resolve(userSettingsPath()) && existsSync(usual) ? usual : null;
}
