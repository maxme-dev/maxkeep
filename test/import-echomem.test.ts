import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importEchomem } from "../src/audit/import-echomem.js";
import { answersPath, inboxPath, proposalKey, readInbox } from "../src/audit/inbox.js";
import { reviewInbox } from "../src/audit/review.js";
import { personalEntries } from "../src/entries/approved.js";
import { saveEntry } from "../src/entries/store.js";
import { memoriesPath } from "../src/history/old-memories.js";
import { recallTool } from "../src/tools/agent-tools.js";
import type { AgentSdk } from "../src/utils/agent-sdk.js";
import { makeStorage } from "./storage-helper.js";

const VARS = ["HOME", "USERPROFILE", "CLAUDE_CONFIG_DIR"] as const;
const real = Object.fromEntries(VARS.map((k) => [k, process.env[k]]));
let root = "", home = "", dir = "", file = "";
const KEY = `ghp_${"a1".repeat(18)}`;
const memory = (id: string, title: string, text: string) => ({ id, title, time: "2026-02-03T10:00:00+00:00", text: `Memory ID: ${id}\nOpen private memory: [x](https://example.com/${id})\nTime: 2026 | Location: Unknown\nCategory: Work | Object: x\n${text}` });
const MEMORIES = [
  memory("11111111-aaaa", "invented note about timers", "Description: Always test a kitchen timer with a short time before baking anything."),
  memory("22222222-aaaa", "Shop checkout PR", `Description: Merged the checkout. Token ${KEY}. <private>salary</private>`),
];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "import-")));
  [home, dir] = ["home", "shop"].map((d) => join(root, d));
  for (const d of [home, dir]) mkdirSync(d);
  process.env.HOME = process.env.USERPROFILE = home;
  process.env.CLAUDE_CONFIG_DIR = join(home, "cc");
  makeStorage(dir, home);
  file = join(root, "memories.json");
  writeFileSync(file, JSON.stringify(MEMORIES));
});
afterEach(() => {
  for (const k of VARS) if (real[k] === undefined) delete process.env[k]; else process.env[k] = real[k];
  rmSync(root, { recursive: true, force: true });
});

/** A model that reads every file and answers with these picks. */
function fake(proposals: unknown, seen: { text?: string } = {}): AgentSdk {
  return { ide: "claude-code", async *query(q) {
    const paths = [...q.prompt.matchAll(/part-\d+\.txt/g)].map((m) => join(q.options.cwd!, m[0]));
    seen.text = paths.map((p) => readFileSync(p, "utf-8")).join("");
    yield { type: "assistant", message: { content: paths.map((p) => ({ type: "tool_use", name: "Read", input: { file_path: p } })) } } as never;
    yield { type: "result", subtype: "success", total_cost_usd: 0.1, structured_output: { proposals } } as never;
  } };
}
const pick = (over = {}) => ({
  kind: "lesson", title: "Test a kitchen timer with a short time", text: "A kitchen timer can be slow. Try it with one minute before you rely on it.",
  why: "The cake burned.", evidence: [{ block: "B1", quote: "Always test a kitchen timer with a short time" }], ...over,
});
const run = (picks: unknown, seen?: { text?: string }) => importEchomem(file, { model: "m", sdk: fake(picks, seen) });

describe("importing from EchoMem", () => {
  it("proposes what the model picked, for the user to decide, and nothing else", async () => {
    const r = await run([pick()]);
    assert.deepEqual([r.read, r.proposed.length, r.dropped.length], [2, 1, 0]);
    const [p] = readInbox(home);
    assert.deepEqual([p.kind, p.source, p.basis, p.evidence[0].from], ["lesson", "import", "unchecked", "import"]);
    assert.match(p.evidence[0].quote, /2026-02-03/);
    assert.equal(personalEntries().length, 0);
    assert.ok(!existsSync(inboxPath(dir)), "not in a project's inbox");
  });

  it("never gives secrets, private text or links to the model, and doesn't keep them", async () => {
    const seen: { text?: string } = {};
    await run([], seen);
    for (const text of [seen.text!, readFileSync(memoriesPath(), "utf-8")]) {
      assert.match(text, /Merged the checkout/);
      assert.doesNotMatch(text, new RegExp(`${KEY}|salary|example\\.com|Location: Unknown`));
    }
    if (process.platform !== "win32") assert.equal(statSync(memoriesPath()).mode & 0o777, 0o600);
  });

  it("drops picks that the named memory doesn't support, or of another kind", async () => {
    const r = await run([
      pick({ evidence: [{ block: "B2", quote: "Always test a kitchen timer" }] }),
      pick({ evidence: [{ block: "B1", quote: "Always" }] }),
      pick({ kind: "rule" }), pick({ text: `Use ${KEY} for it` }), null,
    ]);
    assert.equal(r.proposed.length, 0);
    assert.deepEqual(r.dropped.map((d) => d.reason), ["its words aren't in the memory it names", "its words aren't in the memory it names", "missing fields", "contains a secret", "missing fields"]);
  });

  it("leaves out what a project has, what waits, and what was rejected", async () => {
    await run([pick()]);
    assert.match((await run([pick()])).dropped[0].reason, /already waiting/);
    const [p] = readInbox(home);
    writeFileSync(answersPath(home), JSON.stringify({ id: p.id, key: proposalKey(p), at: "", answer: "rejected" }) + "\n");
    assert.match((await run([pick()])).dropped[0].reason, /rejected it before/);

    writeFileSync(answersPath(home), JSON.stringify({ id: p.id, key: "x", at: "", answer: "accepted" }) + "\n");
    saveEntry(dir, { scope: "project", kind: "rule", title: pick().title, text: pick().text, load: "always", evidence: { type: "user", quote: "yes" } } as never);
    assert.match((await run([pick()])).dropped[0].reason, /shop already has it as R-001/);
  });

  it("writes nothing when the file or the run is no good", async () => {
    const skipped: AgentSdk = { ide: "claude-code", async *query() { yield { type: "result", subtype: "success", structured_output: { proposals: [pick()] } } as never; } };
    await assert.rejects(importEchomem(file, { model: "m", sdk: skipped }), /skipped/);
    for (const bad of ["{", "[]", '{"a":1}', '[{"title":1}]']) { writeFileSync(file, bad); await assert.rejects(run([pick()]), /EchoMem export|holds no memories/); }
    assert.ok(!existsSync(memoriesPath()) && !existsSync(inboxPath(home)));
  });

  it("says in the review and in the entry that EchoMem wrote it", async () => {
    await run([pick()]);
    const out: string[] = [];
    const answers = ["a", "l", "y"];
    await reviewInbox(home, { ask: async () => answers.shift() ?? null, edit: async () => null, print: (t: string) => { out.push(t); } } as never);
    assert.match(out.join("\n"), /EchoMem: "Always test[\s\S]*EchoMem, which wrote it itself/);
    assert.equal(personalEntries()[0]?.entry?.evidence.type, "older-entry");
  });

  it("lets recall search the old memories, only with all projects", async () => {
    await run([]);
    const found = recallTool(dir, { query: "merged checkout", past_sessions: "all_projects" });
    assert.match(found, /history, not rules[\s\S]*2026-02-03, from EchoMem: Shop checkout PR, id echomem:22222222-aaaa/);
    assert.match(recallTool(dir, { id: "echomem:22222222-aaaa" }), /history, not rules[\s\S]*Merged the checkout/);
    assert.match(recallTool(dir, { query: "merged checkout", past_sessions: "this_project" }), /Nothing found/);
    assert.match(recallTool(dir, { id: "echomem:" }), /There is no/);
  });
});
