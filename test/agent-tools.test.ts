import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { answersPath, inboxPath, readInbox } from "../src/audit/inbox.js";
import { ENV, STORAGE_DIR } from "../src/brand.js";
import { defaultRules, writeSafetyRules } from "../src/storage/safety.js";
import { saveApproved } from "../src/entries/approved.js";
import { oldDecision, oldMemory } from "./old-entries.js";
import { makeStorage } from "./storage-helper.js";

let dir = "";
let home = "";
let client: Client;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "tools-"));
  home = mkdtempSync(join(tmpdir(), "tools-home-"));
  makeStorage(dir, home);
  writeSafetyRules(dir, defaultRules());
  oldDecision(dir, "Deploy from main", "Production deploys come from the main branch.", "required", "One source.");
  oldMemory(dir, "Build before docs", "Run npm run build before docs:spec.", "pattern", "It reads the built files.");
  saveApproved(dir, { ...entry, title: "Wrap tables", text: "Tables scroll in their own box.", details: "Why: phones.", paths: ["web/**"] });
  client = new Client({ name: "test", version: "0" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ["--import", import.meta.resolve("tsx"), join(process.cwd(), "src/cli.ts"), "serve"], cwd: dir, stderr: "ignore",
    env: { ...process.env, HOME: home, USERPROFILE: home, [ENV.WORKSPACE]: dir } as Record<string, string>,
  }));
});
afterEach(async () => {
  await client.close();
  // Windows keeps the folder locked until the server has fully stopped.
  for (const d of [dir, home]) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
  return { error: r.isError === true, text: r.content[0].text };
};
/** Every file under these folders, with its text. */
function files(...folders: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (p: string) => {
    if (!existsSync(p)) return;
    if (statSync(p).isDirectory()) for (const f of readdirSync(p)) walk(join(p, f));
    else out[p.slice(dir.length + STORAGE_DIR.length + 2).replaceAll("\\", "/")] = readFileSync(p, "utf-8");
  };
  for (const f of folders) walk(join(dir, STORAGE_DIR, f));
  return out;
}
const entry = { scope: "project" as const, kind: "rule" as const, evidence: { type: "user" as const, quote: "yes, wrap them" } };
const rule = { kind: "rule", title: "Use tabs", text: "Indent with tabs.", quote: "always use tabs" };
const stop = { stopped_at: "Half way", summary: "- one", in_progress: "branch x", next_steps: "- finish" };

describe("the agent's three tools", () => {
  it("are the only ones, and change no rule, decision, memory or safety rule", async () => {
    assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), ["handoff", "propose", "recall"]);
    const before = files(".");
    const calls: Array<[string, Record<string, unknown>]> = [
      ["propose", rule],
      ["propose", { ...rule, kind: "safety", title: "No deploys", text: "Never run `npm run deploy`." }],
      ["propose", { ...rule, kind: "decision", title: "Deploy from staging", change: "replace", id: "D-001" }],
      ["propose", { ...rule, kind: "gotcha", title: "Not needed", change: "retire", id: "build-before-docs" }],
      ["propose", { ...rule, title: "Wrap all tables", change: "replace", id: "R-001" }],
      ["recall", {}], ["recall", { query: "deploy" }], ["recall", { id: "D-001" }],
      ["handoff", stop],
    ];
    for (const [name, args] of calls) {
      const r = await call(name, args);
      assert.equal(r.error, false, r.text);
    }
    const after = files(".");
    for (const [path, text] of Object.entries(before)) assert.equal(after[path], text, path);
    const added = Object.keys(after).filter((f) => !(f in before));
    for (const f of added) assert.match(f, /^(?:inbox\/proposals\.jsonl|plans\/handoff(?:-\w+)?\.md)$/);
    assert.equal(readInbox(dir).length, 5);
  });

  it("are the ones the server's instructions name", () => {
    const text = client.getInstructions() ?? "";
    for (const name of ["propose", "recall", "handoff"]) assert.ok(text.includes(`\`${name}\``), name);
    assert.doesNotMatch(text, /`(?:context|oracle|save_\w+|begin_close|finalize_close|decisions|memories)`/);
  });
});

describe("propose", () => {
  it("adds to the inbox, marked as the agent's, and says that nothing is in force yet", async () => {
    const r = await call("propose", { ...rule, why: "The linter expects them", paths: ["src/**"] });
    assert.match(r.text, /waits[\s\S]*review/);
    const [p] = readInbox(dir);
    assert.deepEqual([p.source, p.kind, p.title, p.text, p.paths, p.basis], ["agent", "rule", "Use tabs", "Indent with tabs.\nWhy: The linter expects them", ["src/**"], "unchecked"]);
    assert.deepEqual(p.evidence, [{ line: 0, quote: "always use tabs", from: "agent" }]);
    if (process.platform !== "win32") assert.equal(statSync(inboxPath(dir)).mode & 0o777, 0o600);
  });

  it("repairs common mistakes, and explains what it refuses", async () => {
    assert.equal((await call("propose", { kind: "rule", name: "T", content: `C</content>\n<parameter name="quote">Q</quote>` })).error, false);
    assert.deepEqual([readInbox(dir)[0].title, readInbox(dir)[0].text, readInbox(dir)[0].evidence[0].quote], ["T", "C", "Q"]);
    const refused = async (over: object, why: RegExp) => {
      const r = await call("propose", { ...rule, ...over });
      assert.ok(r.error && why.test(r.text), r.text);
    };
    await refused({ quote: undefined }, /quote is REQUIRED/);
    await refused({ quote: " " }, /quote is missing/);
    for (const field of ["title", "text", "why", "quote"]) await refused({ [field]: "ghp_" + "a1".repeat(18) }, new RegExp(`${field} contains a GitHub token`));
    await refused({ change: "replace" }, /id is missing/);
    await refused({ id: "D-001" }, /change/);
    await refused({ change: "retire", id: "D-009" }, /no active rule or decision "D-009"/);
    await refused({ change: "retire", id: "build-before-docs" }, /no active rule or decision/);
    await refused({ kind: "gotcha", change: "retire", id: "R-001" }, /no active gotcha/);
    await refused({ paths: ["/etc/hosts"] }, /relative to the project/);
    await refused({ kind: "gotcha", change: "retire", id: "nope" }, /no active gotcha "nope"/);
    await refused({ kind: "safety", change: "retire", id: "npm publish" }, /rules\.yaml/);
    await refused({ kind: "lesson", change: "replace", id: "build-before-docs" }, /no active preference or lesson/);
    await refused({ project_path: "sub/folder" }, /absolute/);
    await refused({ project_path: home }, /not turned on/);
    assert.equal(readInbox(dir).length, 1);
    assert.ok(!existsSync(join(home, STORAGE_DIR, "inbox")));
  });

  it("doesn't add what already waits or was rejected", async () => {
    await call("propose", rule);
    assert.match((await call("propose", rule)).text, /already waits/i);
    const [p] = readInbox(dir);
    writeFileSync(answersPath(dir), JSON.stringify({ id: p.id, key: "rule: use tabs", at: "x", answer: "rejected" }) + "\n");
    assert.match((await call("propose", { ...rule, text: "Tabs, please." })).text, /rejected/);
    assert.equal(readInbox(dir).length, 1);
  });
});

describe("recall", () => {
  it("lists, searches and fetches approved entries", async () => {
    const all = (await call("recall")).text;
    assert.ok(["D-001 (decision, required)", "build-before-docs (memory)", "R-001 (rule, advisory)"].every((x) => all.includes(x)), all);
    const found = (await call("recall", { query: "how do we deploy to production" })).text;
    assert.ok(found.includes("D-001") && !found.includes("build-before-docs"), found);
    assert.match((await call("recall", { id: "d-001" })).text, /required[\s\S]*main branch[\s\S]*One source/);
    assert.match((await call("recall", { query: "web folder" })).text, /R-001/);
    assert.match((await call("recall", { id: "r-001" })).text, /# R-001: Wrap tables[\s\S]*applies to\*\*: web\/\*\*[\s\S]*approved[\s\S]*"yes, wrap them" \(the user said\)[\s\S]*own box[\s\S]*Why: phones/);
    assert.match((await call("recall", { id: "build-before-docs" })).text, /reads the built files/);
    assert.match((await call("recall", { query: "kubernetes" })).text, /Nothing/);
    assert.match((await call("recall", { id: "D-009" })).text, /no entry/i);
  });

  it("doesn't return what only waits in the inbox", async () => {
    await call("propose", rule);
    assert.match((await call("recall", { query: "tabs" })).text, /Nothing/);
  });

  it("comes in pages of about 4,000 characters", async () => {
    for (let i = 0; i < 40; i++) saveApproved(dir, { ...entry, paths: ["src/**"], title: `Caching rule ${i}`, text: `Cache part ${i}. ${"word ".repeat(60)}` });
    const first = (await call("recall", { query: "caching" })).text;
    assert.ok(first.length < 4600, String(first.length));
    assert.match(first, /page: 2/);
    assert.notEqual((await call("recall", { query: "caching", page: 2 })).text, first);
  });
});

describe("handoff", () => {
  it("is replaced each time, and recall returns it", async () => {
    await call("handoff", stop);
    await call("handoff", { ...stop, stopped_at: "Nearly done", blockers: "None" });
    assert.match(readFileSync(join(dir, STORAGE_DIR, "plans", "handoff.md"), "utf-8"), /Nearly done/);
    const { text } = await call("recall", { id: "handoff" });
    assert.ok(text.includes("Nearly done") && text.includes("branch x") && !text.includes("Half way"), text);
  });

  it("refuses secrets and missing parts", async () => {
    const r = await call("handoff", { ...stop, next_steps: "Use AKIA" + "Z7QWERTY2MNBVCX4" });
    assert.ok(r.error && /next_steps contains an AWS key/.test(r.text), r.text);
    assert.ok((await call("handoff", { stopped_at: "x" })).error);
    assert.ok(!existsSync(join(dir, STORAGE_DIR, "plans", "handoff.md")));
  });
});
