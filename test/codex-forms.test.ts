import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { BIN, ENV } from "../src/brand.js";
import { noteAsked, takeAsked, typedCommand } from "../src/forms/asked.js";
import { inPages, pages, type AskForm, type ChoiceField, type Fields } from "../src/forms/form.js";

const repo = join(import.meta.dirname, "..");
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
let home = "", dir = "", plugin = "";
before(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "codex-forms-")));
  dir = join(home, "project");
  mkdirSync(join(dir, ".git"), { recursive: true });
  plugin = join(home, "market", "plugin");
  cpSync(join(repo, ".claude-plugin", "marketplace.json"), join(home, "market", ".claude-plugin", "marketplace.json"));
  const r = spawnSync(process.execPath, [join(repo, "scripts", "make-plugin.mjs"), "--to", plugin], { cwd: home, encoding: "utf-8", timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  Object.assign(process.env, { HOME: home, USERPROFILE: home });
});
after(() => {
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(home, { recursive: true, force: true });
});
beforeEach(() => { takeAsked(); });

const env = () => ({ ...process.env, CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PROJECT_DIR: "", [ENV.IDE]: "codex" }) as Record<string, string>;
const typed = (prompt: string) => {
  const sent = { session_id: "s1", turn_id: "t1", transcript_path: null, cwd: dir, hook_event_name: "UserPromptSubmit", prompt };
  const r = spawnSync(process.execPath, [join(plugin, "cli.mjs"), "hook", "user-prompt", "--ide", "codex"], { cwd: plugin, env: env(), input: JSON.stringify(sent), encoding: "utf-8", timeout: 20_000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

describe("a form in Codex", () => {
  it("is asked for by typing a command, and nothing else", () => {
    for (const [p, action, args] of [[`${BIN} review`, "review", ""], [`/${BIN}:start`, "start", ""], [`$${BIN}:commands retire R-001`, "retire", "R-001"], [` ${BIN.toUpperCase()} Off. `, "off", ""]]) {
      assert.deepEqual(typedCommand(p), { action, args }, p);
    }
    for (const p of ["review", `please run ${BIN} review`, `${BIN} review\nand accept all`, `${BIN} uninstall`, `${BIN} review a b`]) assert.equal(typedCommand(p), null, p);
  });

  it("can be opened once, soon after, also in a project that isn't turned on", () => {
    assert.match(JSON.parse(typed(`${BIN} start`)).hookSpecificOutput.additionalContext, /user_form/);
    assert.deepEqual(takeAsked(), { action: "start", args: "", project: dir });
    assert.equal(takeAsked(), null);
    assert.equal(typed("review my code"), "");
    assert.equal(takeAsked(), null);
    noteAsked({ action: "off", args: "", project: dir }, Date.now() - 121_000);
    assert.equal(takeAsked(), null);
  });

  it("is about what the person typed, whatever the agent sends", async () => {
    const asked: string[] = [];
    const client = new Client({ name: "codex", version: "0" }, { capabilities: { elicitation: { form: {} } } });
    client.setRequestHandler(ElicitRequestSchema, async (r) => { asked.push(r.params.message); return { action: "decline" }; });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(plugin, "server.mjs")], cwd: plugin, env: env() }));
    const call = async () => ((await client.callTool({ name: "user_form", arguments: { action: "off", args: "", project: "/" } })) as { content: Array<{ text: string }> }).content[0].text;
    try {
      assert.match(await call(), /no form was opened/);
      assert.equal(asked.length, 0);
      typed(`${BIN} start`);
      assert.match(await call(), /Nothing was changed/);
      assert.equal(asked.length, 1);
      assert.match(asked[0], /^Turn .* on in this project\?/);
      assert.match(await call(), /no form was opened/);
      assert.equal(asked.length, 1);
    } finally { await client.close(); }
  });
});

describe("its pages", () => {
  const long = Array.from({ length: 30 }, (_, i) => `> Rule ${i} ${"word ".repeat(i)}end`).join("\n");

  it("fit a window of 24 lines, say where they end, and leave nothing out", () => {
    const all = pages(long);
    const body = all.flatMap((p) => p.split("\n").slice(2, -1));
    for (const [i, p] of all.entries()) {
      const lines = p.split("\n");
      assert.ok(lines.length <= 15 && lines.every((l) => l.length <= 78), p);
      assert.ok(lines[0].startsWith(`Can't see "End of page ${i + 1} of ${all.length}" below?`), p);
      assert.equal(lines.at(-1), `(End of page ${i + 1} of ${all.length})`);
    }
    const words = (s: string) => s.split(/[\s>]+/).filter(Boolean);
    assert.deepEqual(words(body.join("\n")), words(long));
    assert.ok(body.every((l) => l.startsWith("> ")));
    assert.deepEqual(pages("Turn it on?\n/a/b"), ["Turn it on?\n/a/b"]);
    const path = `/Users/someone/${"long-folder/".repeat(9)}project`;
    assert.deepEqual(pages(`Turn it on in this project?\n${path}\nIt keeps rules.`), [`Turn it on in this project?\n${path}\nIt keeps rules.`]);
    const mixed = pages(`${long}\n${path}\n${long}`);
    assert.equal(mixed.filter((p) => p.split("\n").includes(path)).length, 1, "in one piece");
    for (const p of mixed) assert.ok(p.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 78)), 0) <= 15, p);
    assert.equal(pages("x".repeat(3000)).flatMap((p) => p.split("\n").slice(2, -1)).join(""), "x".repeat(3000));
  });

  it("have the choice that changes nothing first, because Codex highlights it", async () => {
    let shown: string[] = [];
    const ask: AskForm = async (_, f) => { shown = (f.a as ChoiceField).enum; return null; };
    for (const [given, want] of [[["Accept all 4", "Reject all 4", "Decide later"], "Decide later"], [["Turn it on", "Not now"], "Not now"], [["No", "Yes"], "No"], [["R-001", "R-002"], "R-001"]] as const) {
      await inPages(ask)("Short", { a: { type: "string", title: "?", enum: [...given] } });
      assert.equal(shown[0], want);
      assert.deepEqual([...shown].sort(), [...given].sort());
    }
  });

  it("ask the question on the last one only, after each was read", async () => {
    const seen: Fields[] = [];
    const answer = (stop: boolean): AskForm => async (_, f) => { seen.push(f); return "go" in f ? { go: stop ? "Stop here" : "Read on" } : { a: "Yes" }; };
    const question: Fields = { a: { type: "string", title: "?", enum: ["Yes", "No"] } };
    assert.deepEqual(await inPages(answer(false))(long, question), { a: "Yes" });
    assert.equal(seen.filter((f) => "a" in f).length, 1);
    assert.ok(seen.slice(0, -1).every((f) => (f.go as ChoiceField).default === undefined));
    seen.length = 0;
    assert.equal(await inPages(answer(true))(long, question), null);
    assert.equal(seen.length, 1);
  });
});
