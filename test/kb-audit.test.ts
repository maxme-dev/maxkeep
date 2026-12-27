import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runKbAudit } from "../src/agents/kb-auditor.js";
import { readInbox } from "../src/audit/inbox.js";
import { STORAGE_DIR } from "../src/brand.js";
import { saveApproved } from "../src/entries/approved.js";
import type { AgentQuery, AgentSdk } from "../src/utils/agent-sdk.js";
import { makeStorage } from "./storage-helper.js";

let dir = "";
beforeEach(() => { dir = realpathSync.native(mkdtempSync(join(tmpdir(), "kb-"))); makeStorage(dir); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function fake(final: object) {
  const seen: { query?: AgentQuery } = {};
  const sdk: AgentSdk = { ide: "claude-code", async *query(q) { seen.query = q; yield { type: "result", subtype: "success", total_cost_usd: 0.2, ...final } as never; } };
  return { sdk, seen };
}
/** Every file outside the inbox, with its content. */
const files = () => (readdirSync(dir, { recursive: true }) as string[]).filter((f) => !f.includes("inbox") && statSync(join(dir, f)).isFile()).sort().map((f) => [f, readFileSync(join(dir, f), "utf-8")]);
const add = (title: string) => saveApproved(dir, { scope: "project", kind: "rule", title, text: `${title} here.`, evidence: { type: "user", quote: title }, load: "always" } as Parameters<typeof saveApproved>[1]).entry.id;
const change = (over: object) => ({ change: "retire", id: "R-001", title: "Use npm", text: "package.json says pnpm.", why: "", quote: '"packageManager": "pnpm@9"', ...over });

describe("checking the approved entries", () => {
  it("only proposes: the entries and rule files stay as they are", async () => {
    const [a, b] = [add("Use npm"), add("Test before a commit")];
    const before = files();
    const { sdk, seen } = fake({ structured_output: { proposals: [change({ id: a }), change({ change: "replace", id: b, title: "Test first", text: "Run npm test before a commit." })] } });
    const r = await runKbAudit(dir, { sdk });
    assert.deepEqual([r.entries, r.added, r.notAdded, r.costUsd], [2, 2, [], 0.2]);
    assert.deepEqual(files(), before);
    assert.deepEqual(readInbox(dir).map((p) => [p.change, p.target, p.kind, p.basis]), [["retire", a, "rule", "unchecked"], ["replace", b, "rule", "unchecked"]]);
    const o = seen.query!.options;
    assert.deepEqual([o.tools, o.permissionMode, o.settingSources, o.strictMcpConfig], [["Read", "Grep", "Glob"], "dontAsk", [], true]);
    assert.ok(seen.query!.prompt.includes("Test before a commit here."));
  });

  it("refuses a new entry and an id that doesn't exist, and says so", async () => {
    add("Use npm");
    const r = await runKbAudit(dir, { sdk: fake({ structured_output: { proposals: [change({ change: "new" }), change({ id: "R-999" })] } }).sdk });
    assert.equal(r.added, 0);
    assert.match(r.notAdded.join("\n"), /only an existing entry[\s\S]*R-999: there is no such entry/);
    assert.deepEqual(readInbox(dir), []);
  });

  it("is an error without an answer, and starts nothing without entries", async () => {
    assert.equal((await runKbAudit(dir, { sdk: { ide: "claude-code", query() { throw new Error("must not run"); } } })).entries, 0);
    add("Use npm");
    await assert.rejects(runKbAudit(dir, { sdk: fake({ result: "text" }).sdk }), /no usable answer/);
  });
});
