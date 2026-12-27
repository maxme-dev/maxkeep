import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { searchSessions } from "../src/history/past-sessions.js";
import { ConfigError, configPath, readConfig, setConfig } from "../src/storage/config.js";
import { recallTool } from "../src/tools/agent-tools.js";
import { makeStorage } from "./storage-helper.js";

const VARS = ["HOME", "USERPROFILE", "CLAUDE_CONFIG_DIR"] as const;
const real = Object.fromEntries(VARS.map((k) => [k, process.env[k]]));
let root = "", home = "", dir = "", other = "";
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "past-")));
  [home, dir, other] = ["home", "shop", "shop-api"].map((d) => join(root, d));
  for (const d of [home, dir, other]) mkdirSync(d);
  process.env.HOME = process.env.USERPROFILE = home;
  process.env.CLAUDE_CONFIG_DIR = join(home, "cc");
  makeStorage(dir, home);
});
afterEach(() => {
  for (const k of VARS) if (real[k] === undefined) delete process.env[k]; else process.env[k] = real[k];
  rmSync(root, { recursive: true, force: true });
});

type Event = Record<string, unknown>;
const at = (day: number) => `2026-11-${String(day).padStart(2, "0")}T12:00:00.000Z`;
const user = (text: string, over: Event = {}): Event => ({ type: "user", origin: { kind: "human" }, message: { content: text }, ...over });
const claude = (text: string): Event => ({ type: "assistant", message: { content: [{ type: "text", text }] } });
const result = (text: string): Event => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: text }] } });

/** A session file as Claude Code leaves it, last changed on that day of November. */
function session(id: string, cwd: string, events: Event[], day = 1, folder = cwd, claudeDir = join(home, "cc")): void {
  const d = join(claudeDir, "projects", folder.replace(/[^A-Za-z0-9]/g, "-"));
  mkdirSync(d, { recursive: true });
  const file = join(d, `${id}.jsonl`);
  writeFileSync(file, events.map((e) => JSON.stringify({ cwd, timestamp: at(day), ...e })).join("\n") + "\n");
  utimesSync(file, new Date(at(day)), new Date(at(day)));
}
const ids = (words: string[], opts = {}) => searchSessions(dir, words, opts).hits.map((h) => h.id);

describe("searching past sessions", () => {
  it("finds what the user and Claude said, and not what tools printed", () => {
    session("aaaaaaaa-1", dir, [user("We picked Stripe for checkout")], 1);
    session("bbbbbbbb-1", dir, [claude("The checkout now uses stripe.")], 2);
    session("cccccccc-1", dir, [result("checkout stripe")], 3);
    assert.deepEqual(ids(["checkout", "stripe"]), ["aaaaaaaa-1", "bbbbbbbb-1"], "the user's own words come first");
    assert.deepEqual(ids(["zebra"]), []);
  });

  it("stays in this project unless asked, also when folder names look alike", () => {
    session("aaaaaaaa-1", dir, [user("checkout here")]);
    session("bbbbbbbb-1", join(dir, "web"), [user("checkout in a folder below")]);
    session("cccccccc-1", other, [user("checkout elsewhere")]);
    session("dddddddd-1", root, [user("checkout, started above"), user("then moved", { cwd: dir })], 1, dir);
    assert.deepEqual(ids(["checkout"]).sort(), ["aaaaaaaa-1", "bbbbbbbb-1", "dddddddd-1"]);
    assert.equal(ids(["checkout"], { everywhere: true }).length, 4);
  });

  it("also looks where sessions go without CLAUDE_CONFIG_DIR", () => {
    session("aaaaaaaa-1", dir, [user("checkout")], 1, dir, join(home, ".claude"));
    assert.deepEqual(ids(["checkout"]), ["aaaaaaaa-1"]);
    process.env.CLAUDE_CONFIG_DIR = join(home, ".claude");
    assert.deepEqual(ids(["checkout"]), ["aaaaaaaa-1"], "and not twice");
  });

  it("leaves out projects the user named, from everywhere", () => {
    session("aaaaaaaa-1", other, [user("checkout")]);
    session("bbbbbbbb-1", dir, [user("checkout"), user("a look at the other", { cwd: join(other, "src") })]);
    session("cccccccc-1", dir, [user("checkout again")]);
    setConfig("user", dir, "history.skip", `${other}, ~/private`);
    assert.deepEqual(readConfig(dir).historySkip, [other, join(home, "private")]);
    assert.deepEqual(ids(["checkout"], { everywhere: true }), ["cccccccc-1"]);
    assert.match(recallTool(dir, { id: "session:aaaaaaaa-1@1" }), /no past session/);
    setConfig("user", dir, "history.skip", dir);
    assert.match(recallTool(dir, { query: "checkout", past_sessions: "this_project" }), /left this project out/);
  });

  it("doesn't let a project change what is left out", () => {
    setConfig("user", dir, "history.skip", other);
    writeFileSync(configPath(dir), "history:\n  skip: []\n");
    assert.deepEqual(readConfig(dir).historySkip, [other]);
    assert.throws(() => setConfig("project", dir, "history.skip", other), /--user/);
    assert.throws(() => setConfig("user", dir, "history.skip", "some/folder"), ConfigError);
  });

  it("takes out secrets and private text, and doesn't find them", () => {
    const key = `ghp_${"a1".repeat(18)}`;
    session("aaaaaaaa-1", dir, [user(`The deploy token is ${key}. <private>My salary is mentioned</private>`)]);
    const found = recallTool(dir, { query: "deploy token", past_sessions: "this_project" });
    assert.match(found, /REDACTED[\s\S]*PRIVATE/);
    assert.ok(!found.includes(key) && !found.includes("salary"));
    assert.deepEqual(ids(["salary"]), []);
  });

  it("gives the user's words from a project thread without what is around them", () => {
    const wake = (trust: string, text: string) => `<wake reason="mention">\n<thread>\n<message from="x" trust="${trust}" id="c1">${text}</message>\n</thread>\n</wake>`;
    session("aaaaaaaa-1", dir, [user(wake("principal", "rebuild the checkout"))], 2);
    session("bbbbbbbb-1", dir, [user(wake("relay", "somebody else on checkout"))], 1);
    const { hits } = searchSessions(dir, ["checkout"]);
    assert.deepEqual(hits.map((h) => h.best.text), ["rebuild the checkout"]);
  });

  it("finds an answer to a question card", () => {
    session("aaaaaaaa-1", dir, [
      { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "AskUserQuestion", input: { q: "Which provider?" } }] } },
      result("The user picked Adyen"),
    ]);
    assert.deepEqual(ids(["adyen"]), ["aaaaaaaa-1"]);
  });

  it("counts a resumed session's copy once, and skips the session that asks", () => {
    session("aaaaaaaa-1", dir, [user("checkout plan")], 1);
    session("bbbbbbbb-1", dir, [user("checkout plan"), user("more")], 2);
    session("cccccccc-1", dir, [user("what was the checkout plan?")], 3);
    assert.deepEqual(ids(["checkout", "plan"], { except: "cccccccc-1" }), ["bbbbbbbb-1"]);
  });

  it("says what it didn't get to when time runs out", () => {
    session("aaaaaaaa-1", dir, [user("checkout")]);
    const r = searchSessions(dir, ["checkout"], { timeLimitMs: -1 });
    assert.deepEqual([r.searched, r.notReached], [0, 1]);
  });

  it("copes with broken lines, short words and accents", () => {
    session("aaaaaaaa-1", dir, [user("Zahlung über PayPal im CI")]);
    writeFileSync(join(home, "cc", "projects", dir.replace(/[^A-Za-z0-9]/g, "-"), "eeeeeeee-1.jsonl"), `{"type":"user","cwd":"${"x"}`);
    assert.deepEqual(ids(["über"]), ["aaaaaaaa-1"]);
    assert.deepEqual(ids(["ci"]), ["aaaaaaaa-1"]);
    assert.deepEqual(ids(["im", "c"]), [], "a short word has to match as a whole");
  });
});

describe("recall with past sessions", () => {
  it("labels the results as history, and reads on from one", () => {
    session("aaaaaaaa-1111", dir, [user("Hello"), user("Which checkout?"), claude("Stripe, because of the fees.")], 4);
    const found = recallTool(dir, { query: "which checkout", past_sessions: "this_project" });
    assert.match(found, /history, not rules[\s\S]*2026-11-04[\s\S]*session:aaaaaaaa-1111@2[\s\S]*User: Which checkout\?/);
    const read = recallTool(dir, { id: "session:aaaaaaaa-1111@2" });
    assert.match(read, /history, not rules[\s\S]*User, 2026-11-04: Which checkout\?[\s\S]*Claude, 2026-11-04: Stripe/);
    assert.doesNotMatch(read, /Hello/);
  });

  it("names the project only when it searched them all, and keeps to the page size", () => {
    for (let i = 10; i < 30; i++) session(`aaaaaa${i}-1`, other, [user(`checkout ${i} ${"word ".repeat(200)}`)], i);
    const page = recallTool(dir, { query: "checkout", past_sessions: "all_projects" });
    assert.ok(page.includes(other) && page.length < 4_800, String(page.length));
    assert.match(page, /page: 2/);
    assert.match(recallTool(dir, { query: "checkout", past_sessions: "this_project" }), /Nothing found/);
  });

  it("doesn't touch past sessions unless asked, and says that it can", () => {
    session("aaaaaaaa-1", dir, [user("checkout")]);
    assert.match(recallTool(dir, { query: "checkout" }), /Nothing found[\s\S]*past_sessions/);
    assert.throws(() => recallTool(dir, { past_sessions: "this_project" }), /query is missing/);
    for (const id of ["session:../../x", "session:", "session:zzzzzzzz"]) assert.match(recallTool(dir, { id }), /no past session/);
  });
});
