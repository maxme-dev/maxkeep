import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { STORAGE_DIR } from "../src/brand.js";
import { formatEntry, isCurrent, parseEntry, summary } from "../src/entries/entry.js";
import { currentEntries, readStore, retireEntry, saveEntry, storeRoot, type SaveInput, type StoredEntry } from "../src/entries/store.js";

let dir = "";
let root = "";
let home = "";
const real = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "entries-"));
  root = join(dir, STORAGE_DIR);
  home = mkdtempSync(join(tmpdir(), "entries-home-"));
  process.env.HOME = process.env.USERPROFILE = home; // the personal store is in the home folder
});
afterEach(() => {
  for (const [k, v] of Object.entries(real)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  for (const d of [dir, home]) rmSync(d, { recursive: true, force: true });
});

/** Without the fields that have no value. */
const plain = (e: object) => JSON.parse(JSON.stringify(e));
const TODAY = "2026-12-26";
const rule = (over: Partial<SaveInput> = {}): SaveInput => ({
  scope: "project", kind: "rule", title: "Indent with tabs", text: "Use tabs in every source file.",
  evidence: { type: "user", quote: "always use tabs" }, ...over,
});
function save(over: Partial<SaveInput> = {}, opts: { approved?: boolean; today?: string } = {}): StoredEntry {
  const r = saveEntry(dir, rule(over), { today: TODAY, ...opts });
  assert.equal(r.outcome, "saved", JSON.stringify(r));
  return (r as { entry: StoredEntry }).entry;
}
const outcome = (over: Partial<SaveInput>, opts = {}) => saveEntry(dir, rule(over), { today: TODAY, ...opts });
const GOTCHA: Partial<SaveInput> = {
  kind: "gotcha", title: "Build before docs:spec", text: "Run `npm run build` first.", errors: ["spec file is older than source"],
  evidence: { type: "tool-output", quote: "spec file is older than source ... spec OK" },
};

describe("entry files", () => {
  it("reads the example in the product doc", () => {
    const e = parseEntry(`---
id: G-007
kind: gotcha
title: Build before running docs:spec
status: active              # active, superseded or archived
load: trigger               # always, trigger or search
paths: ["docs/**"]
commands: ["npm run docs:spec"]
errors: ["spec file is older than source"]
evidence:
  type: tool-output         # or: user
  quote: "spec file is older than source ... after npm run build: spec OK"
source: {session: 5f2c, commit: 12e5, pr: 0212}
created: 2026-12-24
last_verified: 2026-12-24
true_since: null
expires: null
supersedes: []
superseded_by: null
owner: me
---
\`docs:spec\` reads the built files, so run \`npm run build\` first.

## Details
The script never triggers a build itself.
`);
    assert.deepEqual(e.source, { session: "5f2c", commit: "12e5", pr: "0212" });
    assert.deepEqual([e.created, e.expires, e.supersedes, e.enforce], ["2026-12-24", undefined, [], undefined]);
    assert.equal(e.details, "The script never triggers a build itself.");
    assert.deepEqual(e.extra, { owner: "me" }, "a field it doesn't know is kept");
    assert.deepEqual(parseEntry(formatEntry(e)), e);
  });

  it("gives back what was put in, however awkward", () => {
    const awkward = {
      title: "Quote: \"yes\" # not a comment", text: "First.\n\n---\n\nSecond: {a} [b] 日本語", details: "## Sub\n\n---\nid: X-1\n---",
      paths: ["src/**/*.ts", "a, b.md"], commands: ["git commit -m \"x: y\"", "- no", "null"], errors: ["true"],
      evidence: { type: "user" as const, quote: "don't: \\n \"ever\" — да" },
    };
    const { file, ...saved } = save(awkward);
    assert.deepEqual(plain(parseEntry(readFileSync(file, "utf-8"))), plain(saved));
    assert.equal(saved.details, awkward.details);
    assert.deepEqual(saved.commands, awkward.commands);
    assert.equal(summary(saved), "First.");
  });

  it("can read back everything it saves", () => {
    const e = save({ title: "null", evidence: { type: "user", quote: "~" } });
    assert.deepEqual(readStore(root).entries.map((x) => [x.title, x.evidence.quote]), [[e.title, "~"]]);
    assert.throws(() => outcome({ title: "Other", text: "## Details\nAll of it." }), /the text is missing/);
  });

  it("reads Windows line endings and a byte order mark", () => {
    const { file, ...saved } = save({ details: "More." });
    assert.deepEqual(plain(parseEntry("\uFEFF" + readFileSync(file, "utf-8").replaceAll("\n", "\r\n"))), plain(saved));
  });

  it("says what is wrong with a damaged file, keeps the rest, and never reuses its id", () => {
    save();
    const { file } = save({ title: "Never push on Friday", text: "Wait until Monday.", enforce: "required", commands: ["git push"] });
    const good = readFileSync(file, "utf-8");
    for (const [from, to, says] of [
      ["enforce: required", "enforce: requird", /enforce "requird" should be required, advisory/],
      ["load: trigger", "load: search\nload: always", /not valid YAML/],
      ["commands:", "comands:", /load is trigger, but there are no paths/],
      ["created: 2026-12-26", "created: 2026-02-31", /created should be a date/],
      ["id: R-002", "id: D-002", /should look like R-001 for a rule/],
      ["kind: rule", "kind: preference", /./],
      ["---\n", "", /header between two --- lines/],
    ] as const) {
      assert.ok(good.includes(from), from);
      writeFileSync(file, good.replace(from, to));
      const { entries, problems } = readStore(root);
      assert.deepEqual(entries.map((e) => e.id), ["R-001"], to);
      assert.equal(problems.length, 1);
      assert.match(problems[0].problem, says);
    }
    assert.equal(save({ title: "Third thing", text: "Completely different words here." }).id, "R-003");
  });

  it("reports an entry in the wrong folder, which could be a private one in a shared repo", () => {
    const { file } = save({ kind: "preference", scope: "personal", title: "Short answers", text: "Keep answers short." });
    mkdirSync(join(root, "rules"), { recursive: true });
    renameSync(file, join(root, "rules", basename(file)));
    assert.match(readStore(root).problems[0].problem, /a preference belongs in preferences\//);
  });
});

describe("saving entries", () => {
  it("gives each kind its own ids and folder, and starts as advisory", () => {
    const a = save();
    const b = save({ kind: "decision", title: "Host on Fly", text: "Production runs on Fly." });
    const c = save({ ...GOTCHA, evidence: { type: "user", quote: "yes, build first" } });
    assert.deepEqual([a.id, b.id, c.id], ["R-001", "D-001", "G-001"]);
    assert.deepEqual([a.enforce, b.enforce, c.enforce], ["advisory", "advisory", undefined]);
    assert.deepEqual([a.load, c.load], ["search", "trigger"]);
    assert.equal(a.file, join(root, "rules", "R-001-indent-with-tabs.md"));
    assert.deepEqual(readStore(root).problems, []);
  });

  it("keeps personal entries out of the project, readable only by their owner", () => {
    assert.equal(storeRoot("personal", dir), join(home, STORAGE_DIR));
    const lesson = save({ kind: "lesson", scope: "personal", title: "Check backups", text: "Restore one before trusting it." });
    const fact = save({ kind: "fact", scope: "personal", title: "Accountant", text: "Reach them at jo@firm.co in the mornings." });
    assert.deepEqual([lesson.id, fact.id], ["L-001", "L-002"], "both kinds share the L numbers");
    assert.ok(fact.file.startsWith(join(home, STORAGE_DIR, "facts")));
    if (process.platform !== "win32") assert.equal(statSync(fact.file).mode & 0o777, 0o600);
    assert.equal(existsSync(root), false);
  });

  it("refuses what breaks a rule, and saves nothing", () => {
    for (const [over, says] of [
      [{ scope: undefined }, /say project or personal/],
      [{ scope: "personal" }, /a rule is project, not personal/],
      [{ kind: "note" }, /kind should be/],
      [{ title: " " }, /title is missing/],
      [{ text: "" }, /text is missing/],
      [{ evidence: { type: "user", quote: "" } }, /evidence quote is missing/],
      [{ evidence: undefined }, /evidence quote is missing/],
      [{ evidence: { type: "tool-output", quote: "ok" } }, /need the user's words/],
      [{ enforce: "required" }, /needs paths or commands/],
      [{ ...GOTCHA, enforce: "advisory" }, /has no enforce level/],
      [{ paths: ["/etc/hosts"] }, /relative to the project/],
      [{ paths: ["../other/**"] }, /relative to the project/],
      [{ expires: "2026-12-01" }, /in the past/],
      [{ expires: "15 January" }, /should be a date/],
      [{ points_to: "decisions/register.md#C213" }, /only a decision/],
      [{ details: "key: ghp_abcdefghijklmnopqrstuvwxyz0123456789" }, /details contains a GitHub token/],
      [{ evidence: { type: "user", quote: "use ghp_abcdefghijklmnopqrstuvwxyz0123456789" } }, /evidence quote contains a GitHub token/],
      [{ replaces: "R-009" }, /no entry R-009/],
    ] as const) assert.throws(() => outcome(over as Partial<SaveInput>), says);
    assert.deepEqual(readStore(root), { entries: [], problems: [] });
    assert.equal(existsSync(join(root, ".entries.lock")), false);
  });

  it("asks a person about tool output and about personal details", () => {
    assert.equal(outcome(GOTCHA).outcome, "needs-review");
    for (const over of [
      { text: "Ask jo@client.com before a release." },
      { evidence: { type: "user" as const, quote: "it is in /Users/jo/keys" } },
    ]) assert.equal(outcome(over).outcome, "needs-review");
    assert.deepEqual(readStore(root).entries, []);
    assert.equal(save(GOTCHA, { approved: true }).id, "G-001");
    assert.equal(save({ text: "Clone git@github.com:o/r and mail me@example.com." }).id, "R-001", "these name nobody");
  });

  it("points to a decision recorded elsewhere without copying it", () => {
    const e = save({ kind: "decision", title: "Pricing tiers", text: undefined, points_to: "decisions/register.md#C213" });
    assert.equal(readStore(root).entries[0].points_to, e.points_to);
  });

  it("warns about a long summary but saves it", () => {
    const r = outcome({ text: "x".repeat(401) });
    assert.match(r.outcome === "saved" ? r.warnings[0] : "", /401 characters; aim for 400/);
  });

  it("offers a near match instead of adding a second one", () => {
    save({ text: "Indent source files with tabs, because the linter expects them." });
    assert.equal(outcome({ title: "Indent with TABS!", text: "Indent source files with tabs, because the linter expects them." }).outcome, "exists");
    const other = { title: "Source files use tabs", text: "The linter expects source files to indent with tabs." };
    const r = outcome(other);
    assert.deepEqual(r.outcome === "similar" && r.entries.map((e) => e.id), ["R-001"]);
    assert.equal(save({ ...other, distinct_from: ["R-001"] }).id, "R-002");
    assert.equal(save({ title: "Deploy from main", text: "Release builds come from the main branch only." }).id, "R-003");
  });
});

describe("changing entries", () => {
  it("corrects one in place and keeps what wasn't given", () => {
    const old = save({ paths: ["src/**"], enforce: "required", details: "Why.", expires: "2027-01-15", source: { pr: "7" } }, { today: "2026-12-01" });
    const e = save({ update: old.id, title: "Indent using tabs", text: "Tabs everywhere.", expires: null });
    assert.deepEqual([e.id, e.file, e.created, e.last_verified], [old.id, old.file, "2026-12-01", TODAY]);
    assert.deepEqual([e.enforce, e.paths, e.details, e.expires, e.source], ["required", ["src/**"], "Why.", undefined, { pr: "7" }]);
    assert.equal(readStore(root).entries.length, 1);
    assert.throws(() => outcome({ update: old.id, kind: "decision" }), /to make it a decision, use replaces/);
  });

  it("replaces one, linked both ways, as strict as before, with the old one in the archive", () => {
    const old = save({ enforce: "required", paths: ["src/**"], details: "Only true of tabs." }, { today: "2026-10-01" });
    const e = save({ title: "Indent with spaces", text: "Two spaces.", replaces: old.id });
    assert.deepEqual([e.id, e.supersedes, e.enforce, e.paths, e.details], ["R-002", ["R-001"], "required", ["src/**"], ""]);
    const was = readStore(root).entries.find((x) => x.id === old.id)!;
    assert.deepEqual([was.status, was.superseded_by, was.created, was.true_until, was.text], ["superseded", "R-002", "2026-10-01", TODAY, old.text]);
    assert.equal(was.file, join(root, "archive", basename(old.file)));
    assert.deepEqual(currentEntries(root, TODAY).map((x) => x.id), ["R-002"]);
    assert.throws(() => outcome({ replaces: old.id }), /R-001 was already replaced by R-002/);
  });

  it("retires one with a reason and never gives its id to another", () => {
    const old = save();
    assert.throws(() => retireEntry(dir, "project", old.id, " "), /reason is missing/);
    const gone = retireEntry(dir, "project", old.id, "We use a formatter now", TODAY);
    assert.deepEqual([gone.status, gone.retired_reason, gone.true_until], ["archived", "We use a formatter now", TODAY]);
    assert.equal(existsSync(old.file), false);
    assert.deepEqual(currentEntries(root, TODAY), []);
    assert.throws(() => retireEntry(dir, "project", old.id, "again"), /R-001 was retired/);
    assert.equal(save().id, "R-002");
  });

  it("stops using an entry after its last day", () => {
    const e = save({ expires: "2027-01-15" });
    assert.deepEqual([isCurrent(e, "2027-01-15"), isCurrent(e, "2027-01-16")], [true, false]);
    assert.deepEqual(currentEntries(root, "2027-01-16"), []);
  });

  it("doesn't bring a replaced entry back after a crash halfway", () => {
    const old = save();
    const before = readFileSync(old.file, "utf-8");
    save({ title: "Indent with spaces", text: "Two spaces.", replaces: old.id });
    rmSync(join(root, "archive"), { recursive: true });
    writeFileSync(old.file, before); // as if it stopped before marking the old one
    assert.deepEqual(currentEntries(root, TODAY).map((e) => e.id), ["R-002"]);
    assert.throws(() => outcome({ update: old.id }), /already replaced by R-002/);
  });

  it("reports two files with one id, and won't change either", () => {
    const e = save();
    writeFileSync(join(root, "rules", "R-001-from-a-branch.md"), readFileSync(e.file, "utf-8").replace("tabs", "spaces"));
    assert.match(readStore(root).problems[0].problem, /R-001 is also the id of R-001-/);
    assert.throws(() => retireEntry(dir, "project", "R-001", "x"), /the id of 2 entries/);
  });
});

describe("sessions saving at once", () => {
  it("never share an id or lose an entry", async () => {
    const store = pathToFileURL(join(import.meta.dirname, "../src/entries/store.ts")).href;
    const script = (n: number) => `
      const { saveEntry } = await import(${JSON.stringify(store)});
      for (let i = 0; i < 5; i++) {
        const r = saveEntry(${JSON.stringify(dir)}, { scope: "project", kind: "rule", title: "Rule ${n}x" + i, text: "Text ${n}x" + i, evidence: { type: "user", quote: "q" } });
        if (r.outcome !== "saved") throw new Error(JSON.stringify(r));
      }`;
    await Promise.all([1, 2, 3, 4].map((n) => new Promise<void>((done, fail) => {
      const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script(n)], { stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      child.stderr.on("data", (d) => { err += d; });
      child.on("exit", (code) => (code === 0 ? done() : fail(new Error(err))));
    })));
    const { entries, problems } = readStore(root);
    assert.deepEqual(problems, []);
    assert.equal(entries.length, 20);
    assert.equal(new Set(entries.map((e) => e.id)).size, 20);
    assert.deepEqual(readdirSync(root), ["rules"]);
  });

  it("clears a lock that a crash left behind", () => {
    const lock = join(root, ".entries.lock");
    mkdirSync(lock, { recursive: true });
    const old = new Date(Date.now() - 60_000);
    utimesSync(lock, old, old);
    assert.equal(save().id, "R-001");
  });
});
