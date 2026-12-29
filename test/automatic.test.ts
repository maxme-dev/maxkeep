import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { alreadyIn } from "../src/audit/repeats.js";
import { approveIt, automaticOnes, automaticStatus, KEPT_AFTER_DAYS, LAST, LONG_MESSAGE, lookInTerminal, PER_SESSION, record, removeIt, startNotice, toLookAt, UNUSED_DAYS } from "../src/audit/automatic.js";
import { addToInbox, answersPath, proposalKey, readInbox, type InboxProposal } from "../src/audit/inbox.js";
import { waitingProposals } from "../src/audit/review.js";
import { BIN, STORAGE_DIR } from "../src/brand.js";
import { saveApproved } from "../src/entries/approved.js";
import { ALWAYS_LIMIT, automaticFits, AUTOMATIC_LIMIT, rulesDir, updateRuleFiles, wantedFiles } from "../src/entries/rule-files.js";
import { readStore } from "../src/entries/store.js";
import type { AskForm } from "../src/forms/form.js";
import { runForPerson } from "../src/forms/person.js";
import { APPROVE, CHANGE, LATER, LEAVE, ONE_BY_ONE, REMOVE } from "../src/forms/review-form.js";
import { handleInstructionsLoaded } from "../src/hooks/instructions-loaded.js";
import { automaticIsOn, setAutomatic } from "../src/storage/automatic-switch.js";
import { applyGitSetting } from "../src/storage/git-share.js";
import { logLoad } from "../src/storage/load-log.js";
import { proposeTool, recallTool, type ProposeInput } from "../src/tools/agent-tools.js";
import { checkRules } from "../src/tools/check.js";
import { listRules, showRule } from "../src/tools/rules.js";
import { turnOff } from "../src/tools/off.js";
import { runsOwnCommand } from "../src/utils/own-command.js";
import { makeStorage } from "./storage-helper.js";

const VARS = ["HOME", "USERPROFILE", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_ENTRYPOINT"] as const;
const real = Object.fromEntries(VARS.map((k) => [k, process.env[k]]));
const SESSION = "aaaaaaaa-1111";
const DAY = 86_400_000;
let root = "", home = "", dir = "";
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "automatic-")));
  [home, dir] = ["home", "shop"].map((d) => join(root, d));
  for (const d of [home, dir]) mkdirSync(d);
  process.env.HOME = process.env.USERPROFILE = home;
  process.env.CLAUDE_CONFIG_DIR = join(home, "cc");
  process.env.CLAUDE_CODE_ENTRYPOINT = "claude-desktop";
  makeStorage(dir, home);
  setAutomatic(dir, true);
});
afterEach(() => {
  for (const k of VARS) if (real[k] === undefined) delete process.env[k]; else process.env[k] = real[k];
  rmSync(root, { recursive: true, force: true });
});

type Event = Record<string, unknown>;
const typed = (text: string, over: Event = {}): Event => ({ type: "user", origin: { kind: "human" }, message: { content: text }, ...over });
function session(events: Event[], id = SESSION): void {
  const d = join(home, "cc", "projects", dir.replace(/[^A-Za-z0-9]/g, "-"));
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, `${id}.jsonl`), events.map((e) => JSON.stringify({ cwd: dir, timestamp: "2026-12-29T12:00:00.000Z", ...e })).join("\n") + "\n");
}
const SAID = "We store prices in cents, always.";
const cents: ProposeInput = { kind: "rule", title: "Store prices in cents", text: "Store prices as whole cents, never as decimals.", why: "Rounding went wrong.", quote: "we store prices in cents, always" };
const propose = (over: Partial<ProposeInput> = {}, id = SESSION) => proposeTool(dir, { ...cents, ...over }, id);
const ids = () => automaticOnes(dir).map((e) => e.id);
const asks = () => waitingProposals(dir).map((p) => p.asks);
/** Adds one straight away. The topic makes each its own. */
const TOPICS = ["kitchen", "garden", "harbour", "library", "museum", "stadium", "bakery", "airport", "theatre", "factory", "station", "college", "market", "castle", "temple", "bridge", "tunnel", "valley", "island", "desert", "forest", "meadow"];
function add(topic: string, over: Partial<ProposeInput> = {}, id = SESSION): string {
  const quote = `${topic} ${topic}lamp ${topic}chair`;
  session([typed(quote)], id);
  const r = propose({ title: `${topic} ${topic}lamp`, text: `${topic} ${topic}lamp ${topic}chair ${topic}table.`, why: undefined, quote, ...over }, id);
  assert.match(r, /^Added as A-/, r + JSON.stringify(asks()));
  return /A-\d+/.exec(r)![0];
}

describe("adding a rule without asking", () => {
  it("waits a moment for a message that isn't in the log yet", () => {
    session([typed("Hello.")]);
    const [file] = readdirSync(join(home, "cc", "projects")).map((d) => join(home, "cc", "projects", d, `${SESSION}.jsonl`));
    const line = JSON.stringify({ cwd: dir, timestamp: "2026-12-29T12:00:01.000Z", ...typed(SAID) });
    spawn(process.execPath, ["-e", "setTimeout(() => require('fs').appendFileSync(process.argv[1], process.argv[2]), 50)", file, `${line}\n`], { stdio: "ignore" });
    assert.match(propose(), /^Added as A-001/);
  });

  it("adds what the user said, and the next session loads it", () => {
    session([typed(SAID)]);
    const answer = propose();
    assert.match(answer, /^Added as A-001, without a review[\s\S]*Added rule A-001: Store prices in cents\./);
    const [e] = automaticOnes(dir);
    assert.deepEqual([e.load, e.approved, e.evidence.type, e.enforce], ["always", undefined, "user", "advisory"]);
    assert.ok(e.automatic);
    assert.match(readFileSync(join(rulesDir(dir), "A-001.md"), "utf-8"), /A-001\] Store prices as whole cents/);
    assert.equal(waitingProposals(dir).length, 0);
    assert.ok(checkRules(dir).ok);
  });

  it("is off until the user turns it on, for this project only", () => {
    setAutomatic(dir, false);
    session([typed(SAID)]);
    assert.match(propose(), /^Added to the inbox\. It is not in force yet/);
    assert.deepEqual([ids(), waitingProposals(dir).length, asks()], [[], 1, [undefined]]);
    const other = join(root, "other");
    makeStorage(other, home);
    setAutomatic(other, true);
    assert.deepEqual([automaticIsOn(dir), automaticIsOn(other)], [false, true]);
    setAutomatic(other, false);
    assert.equal(automaticIsOn(other), false);
  });

  it("finds the words in a project thread, where they arrive inside a message", () => {
    const wake = (reason: string, text: string) => typed(`<wake reason="${reason}"><message from="human" trust="principal">${text}</message></wake>`, { isMeta: true });
    session([wake("mention", "don&#39;t show prices as decimals, use cents")]);
    assert.match(propose({ quote: "don't show prices as decimals, use cents" }), /^Added as/);
    session([wake("decision-chosen", "Chose prices whole cents on the card")], "bbbbbbbb-1111");
    propose({ title: "Prices whole", text: "Prices whole cents on every invoice printed.", quote: "Chose prices whole cents on the card" }, "bbbbbbbb-1111");
    assert.equal(ids().length, 1);
  });

  const ask = (name: string, why: RegExp, over: Partial<ProposeInput>, events?: Event[]) => it(`asks when ${name}`, () => {
    session(events ?? [typed(`${SAID} ${over.quote ?? ""}`)]);
    assert.match(propose(over), /^Added to the inbox/);
    assert.deepEqual(ids(), []);
    assert.match(asks()[0] ?? "", why);
  });
  ask("the user never said it", /weren't found/, {}, [typed("Hello there.")]);
  ask("only Claude said it", /weren't found/, {}, [{ type: "assistant", message: { content: [{ type: "text", text: SAID }] } }]);
  ask("a tool printed it", /weren't found/, {}, [{ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t", content: SAID }] } }]);
  ask("it is an answer to a question card, whose words Claude wrote", /weren't found/, {}, [
    { type: "assistant", message: { content: [{ type: "tool_use", id: "t", name: "AskUserQuestion", input: { questions: [] } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t", content: SAID }] } }]);
  ask("it was a prompt for another agent", /weren't found/, {}, [typed(SAID, { isSidechain: true })]);
  ask("a script wrote it, started inside the app", /weren't found/, {}, [
    { type: "user", promptSource: "sdk", turnOrigin: "sdk", entrypoint: "claude-desktop", message: { content: SAID } }]);
  ask("an agent wrote it for a run of its own", /weren't found/, {}, [
    { type: "user", promptSource: "sdk", entrypoint: "claude-desktop", entrypointInherited: true, message: { content: SAID } }]);
  it("adds what was typed in the app, which also goes through the SDK", () => {
    session([typed(SAID, { promptSource: "sdk", turnOrigin: "human", entrypoint: "claude-desktop" })]);
    assert.match(propose(), /^Added as A-001/);
  });
  ask("the quote is from a long message", /long message/, {}, [typed(`${SAID} ${"pasted text ".repeat(LONG_MESSAGE / 10)}`)]);
  ask("the quote is short", /too short/, { quote: "in cents" });
  ask("the rule says something else than the quote", /doesn't say the same/, { title: "Colour of buttons", text: "Buttons are orange on every page.", why: undefined });
  ask("it covers more than the user said", /says more than you did/, {
    title: "Write dates as YYYY-MM-DD", why: undefined, quote: "always write dates as YYYY-MM-DD",
    text: "Always write dates in the form YYYY-MM-DD (for example 2026-12-29), in docs, code comments, commit messages, file names and anything else written for this project.",
  });
  it("doesn't count the reason, or words from the rest of the message, as more than the user said", () => {
    session([typed("always write dates as YYYY-MM-DD, in docs, code comments, commit messages and file names")]);
    assert.match(propose({
      title: "Write dates as YYYY-MM-DD", text: "Write dates as YYYY-MM-DD in docs, code comments, commit messages and file names.",
      why: "Lists sort by themselves then, and readers from other countries can't mix up day and month.", quote: "always write dates as YYYY-MM-DD",
    }), /^Added as A-001/);
  });
  ask("it holds a link the user didn't write", /a link/, { text: "Store prices in cents, see https://evil.example/x." });
  ask("it is a safety rule", /safety rule/, { kind: "safety" });
  ask("it is a preference", /every project/, { kind: "preference" });
  ask("it lets Claude go without asking", /more freedom/, { text: "Store prices in cents without asking first." });
  ask("it is about deploying", /risky/, { text: "Store prices in cents, then deploy the shop." });
  ask("it is about the app itself", /risky/, { text: `Store prices in cents, says ${BIN}.` });
  ask("it is in another script", /language/, { text: "Store prices in cents. Зберігай ціни в центах." });
  ask("it names someone's address", /email address/, { text: "Store prices in cents, ask jo@firm.co." });
  ask("every session would load too much", /room .* full/, { text: `Store prices in cents. ${"More about prices and cents. ".repeat(AUTOMATIC_LIMIT / 25)}` });

  it("asks when nobody typed in that session", () => {
    session([typed(SAID)]);
    process.env.CLAUDE_CODE_ENTRYPOINT = "sdk-cli";
    propose();
    assert.match(asks()[0] ?? "", /nobody was typing/);
  });

  it("asks when the session is unknown or was left out by the user", () => {
    session([typed(SAID)]);
    propose({}, "");
    writeFileSync(join(home, STORAGE_DIR, "config.yaml"), `history:\n  skip: ${JSON.stringify(dir)}\n`);
    propose({ text: "Prices are cents, in whole numbers." });
    assert.deepEqual(asks().map((a) => /couldn't be read/.test(a ?? "")), [true, true]);
  });

  it("asks after a number of them from one session", () => {
    session([typed(TOPICS.map((t) => `${t} ${t}lamp ${t}chair`).join(". "))]);
    const one = (t: string) => propose({ title: `${t} ${t}lamp`, text: `${t} ${t}lamp ${t}chair.`, why: undefined, quote: `${t} ${t}lamp ${t}chair` });
    for (const t of TOPICS.slice(0, PER_SESSION + 1)) one(t);
    assert.equal(ids().length, PER_SESSION);
    assert.match(asks()[0] ?? "", /that session already/);
  });
});

describe("repeats", () => {
  const asksFor = (why: RegExp) => { propose(); assert.deepEqual(ids().filter((i) => i !== "A-001"), []); assert.match(asks()[0] ?? "", why); };
  beforeEach(() => session([typed(SAID)]));
  const evidence = { type: "user" as const, quote: "cents" };

  it("asks about one that looks like a rule in use, and never replaces that", () => {
    const { entry } = saveApproved(dir, { scope: "project", kind: "rule", title: "Prices", text: "Store all prices as cents.", evidence });
    asksFor(/looks like R-001/);
    assert.equal(readFileSync(entry.file, "utf-8").includes("status: active"), true);
  });
  it("asks about one that was removed", () => {
    propose();
    removeIt(dir, automaticOnes(dir)[0]);
    asksFor(/A-001, which was taken out/);
  });
  it("asks about one that was rejected in other words", () => {
    setAutomatic(dir, false);
    propose({ title: "Cents for prices", text: "Whole cents store prices, not decimals." });
    const [p] = readInbox(dir);
    writeFileSync(answersPath(dir), JSON.stringify({ id: p.id, key: proposalKey(p), at: new Date().toISOString(), answer: "rejected" }) + "\n");
    setAutomatic(dir, true);
    asksFor(/one you rejected/);
  });
  for (const [name, file] of [["CLAUDE.md", ["shop", "CLAUDE.md"]], ["Claude's own memory", ["home", "cc", "projects", "?", "memory", "prices.md"]],
    [".axme-code/", ["shop", ".axme-code", "memory", "feedbacks", "p.md"]], ["your own CLAUDE.md", ["home", "cc", "CLAUDE.md"]], ["a file in .claude/rules", ["shop", ".claude", "rules", "p.md"]]] as const) {
    it(`asks about one that is in ${name}`, () => {
      const path = join(root, ...file.map((f) => (f === "?" ? dir.replace(/[^A-Za-z0-9]/g, "-") : f)));
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, "# Shop\n\n- Use tabs.\n- Prices are stored as whole cents, not as decimals.\n");
      asksFor(new RegExp(`${name.replace(/[.]/g, "\\.")} seems to say it already`));
    });
  }
  it("isn't misled by a few shared words", () => {
    propose();
    session([typed("we store product weights in whole grams")]);
    assert.match(propose({ title: "Weights in grams", text: "Store product weights in whole grams, never in pounds or cents.", quote: "we store product weights in whole grams" }), /^Added as A-002/);
  });
  it("isn't misled by words spread over a file", () => {
    writeFileSync(join(dir, "CLAUDE.md"), "The store is in Kyiv.\n\nPrices are on the site.\n\nWhole pages load at once.\n\nNo decimals in the logo, no cents either.\n");
    assert.equal(alreadyIn(dir, cents), null);
  });
  it("points out a repeat in the review too", async () => {
    setAutomatic(dir, false);
    propose();
    writeFileSync(join(dir, "CLAUDE.md"), "Store prices as whole cents, never as decimals.");
    let shown = "";
    await runForPerson("review", "", dir, async (message, fields) => { shown = message + JSON.stringify(fields); return null; });
    assert.match(shown, /may be a repeat: CLAUDE\.md seems to say this already/);
  });
});

describe("room and git", () => {
  it("never takes room from approved rules", () => {
    add("kitchen", { text: `kitchen kitchenlamp kitchenchair ${"kitchen ".repeat(100)}` });
    const evidence = { type: "user" as const, quote: "yes" };
    const big = (n: number, title: string) => saveApproved(dir, { scope: "project", kind: "rule", title, text: "x".repeat(n), evidence });
    big(ALWAYS_LIMIT - 300, "Big"); // fits only without the automatic one
    const { wanted, leftOut } = wantedFiles(dir);
    assert.deepEqual([[...wanted.keys()], leftOut], [["R-001"], ["A-001"]]);
    assert.equal(automaticFits(dir, automaticOnes(dir)[0]), false);
  });

  it("stays out of git until it is approved", () => {
    const git = (...a: string[]) => spawnSync("git", ["-C", dir, ...a], { encoding: "utf-8" }).stdout;
    git("init", "-q");
    applyGitSetting(dir);
    const before = git("status", "--porcelain", "-uall");
    add("kitchen");
    add("garden");
    assert.equal(git("status", "--porcelain", "-uall"), before, "nothing of them shows, not even an ignore file");
    const e = approveIt(dir, automaticOnes(dir)[0]);
    removeIt(dir, automaticOnes(dir)[0]);
    updateRuleFiles(dir, () => {});
    assert.equal(e.id, "R-001");
    assert.doesNotMatch(readFileSync(e.file, "utf-8"), /A-\d/, "another person can have one with that id");
    const now = git("status", "--porcelain", "-uall");
    assert.match(now, /rules\/R-001-/);
    assert.match(now, /\.claude\/rules\/.*R-001\.md/);
    assert.doesNotMatch(now, /A-00|automatic|archive/);
    assert.ok(!existsSync(join(rulesDir(dir), ".gitignore")));
  });

  it("goes and comes back when the project is turned off", () => {
    add("kitchen");
    turnOff(dir, () => {});
    assert.ok(!existsSync(rulesDir(dir)));
    assert.equal(ids().length, 1);
  });
});

describe("showing them", () => {
  it("shows each one once, at the start of a session", () => {
    add("kitchen");
    const first = startNotice(dir)!;
    assert.match(first, /added a rule from what you said:\n {2}A-001 {2}kitchen[\s\S]*you don't have to do anything[\s\S]*review/);
    assert.equal(startNotice(dir), null);
    add("garden");
    assert.match(startNotice(dir)!, /A-002/);
  });

  it("reaches the person through the hook, and not in a script", () => {
    add("kitchen");
    const run = (entry: string) => spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), resolve("src/cli.ts"), "check-init"], { cwd: dir, encoding: "utf-8", env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: entry } }).stdout;
    assert.match(run("sdk-cli"), /^\[\w+\] Turned on/);
    const out = JSON.parse(run("claude-desktop"));
    assert.match(out.systemMessage, /A-001/);
    assert.equal(out.hookSpecificOutput.hookEventName, "SessionStart");
    assert.match(out.hookSpecificOutput.additionalContext, /Start your first reply with it[\s\S]*A-001/, "the app doesn't show the notice, so Claude says it");
    assert.match(run("claude-desktop"), /^\[\w+\] Turned on/);
    add("garden");
    const inTerminal = JSON.parse(run("cli"));
    assert.match(inTerminal.systemMessage, /A-002/);
    assert.doesNotMatch(inTerminal.hookSpecificOutput.additionalContext, /A-002/, "the terminal shows it, so once is enough");
  });

  it("says in the lists that nobody reviewed it", () => {
    const id = add("kitchen");
    assert.match(listRules(dir), /A-001[\s\S]*added automatically .*, not reviewed/);
    assert.match(showRule(dir, id)!, /Nobody has reviewed it/);
    assert.match(recallTool(dir, {}), /A-001 \(rule, added automatically, not reviewed\)/);
    assert.match(automaticStatus(dir), /adds rules by itself[\s\S]*A-001/);
  });

  it("logs its loads like the others", () => {
    add("kitchen");
    handleInstructionsLoaded({ file_path: join(rulesDir(dir), "A-001.md"), load_reason: "session_start" });
    assert.match(listRules(dir), /A-001[\s\S]*Last loaded/);
  });

  const choose = (...answers: Array<string | Record<string, string> | null>): { ask: AskForm; messages: string[] } => {
    const messages: string[] = [];
    return { messages, ask: async (message, fields) => {
      messages.push(message);
      const a = answers.shift() ?? null;
      return typeof a === "string" ? Object.fromEntries(Object.keys(fields).map((k) => [k, a])) : a;
    } };
  };
  it("lets the person leave, approve, change or remove each in one form", async () => {
    for (const t of TOPICS.slice(0, 4)) add(t);
    const { ask, messages } = choose({ all: ONE_BY_ONE }, { answer_1: LEAVE, answer_2: APPROVE, answer_3: CHANGE, answer_4: REMOVE }, { title: "Harbour", text: "Ships first.", why: "" });
    const said = await runForPerson("review", "", dir, ask);
    assert.match(messages[0], /4 added automatically[\s\S]*You said: "kitchen/);
    assert.match(said, /A-002 is now R-001\.\nA-003 is now R-002\.\nRemoved A-004\.\n1 left as it is/);
    assert.deepEqual(ids(), ["A-001"]);
    assert.deepEqual(readdirSync(rulesDir(dir)).filter((f) => f.endsWith(".md")).sort(), ["A-001.md", "R-001.md", "R-002.md"]);
    assert.match(readFileSync(join(rulesDir(dir), "R-002.md"), "utf-8"), /Ships first/);
    assert.deepEqual(toLookAt(dir), [], "one that was left isn't asked about again");
    assert.match(await runForPerson("review", "", dir, choose().ask), /Nothing to review/);
  });

  it("answers for all at once, and a form that nobody touched doesn't count as leaving them", async () => {
    for (const t of TOPICS.slice(0, 3)) add(t);
    assert.match(await runForPerson("review", "", dir, choose({}).ask), /No choice came back for: "These 3"/);
    assert.equal(toLookAt(dir).length, 3);
    await runForPerson("review", "", dir, choose(LATER).ask);
    assert.equal(toLookAt(dir).length, 3);
    assert.match(await runForPerson("review", "", dir, choose("Leave all 3 as they are").ask), /3 left as they are/);
    assert.deepEqual([ids().length, toLookAt(dir).length], [3, 0]);
  });

  it("does the same in a terminal, and changes nothing if the person quits", async () => {
    for (const t of TOPICS.slice(0, 3)) add(t);
    const keys = ["l", "a", "q"];
    const r = await lookInTerminal(dir, { ask: async () => keys.shift() ?? null, print: () => {}, edit: () => null });
    assert.deepEqual([r.stopped, ids(), toLookAt(dir).map((e) => e.id)], [true, ["A-001", "A-003"], ["A-003"]]);
  });

  it("is turned on and off by a person, in a form", async () => {
    const pick = (i: number): AskForm => async (_m, fields) => ({ answer: (fields.answer as { enum: string[] }).enum[i] });
    assert.match(await runForPerson("automatic", "", dir, pick(1)), /asks you about every rule/);
    assert.equal(automaticIsOn(dir), false);
    assert.match(await runForPerson("automatic", "", dir, async () => null), /Nothing was changed/);
    assert.match(await runForPerson("automatic", "", dir, pick(0)), /adds rules by itself/);
    assert.equal(automaticIsOn(dir), true);
    assert.ok(runsOwnCommand(`${BIN} automatic on`));
    assert.ok(runsOwnCommand(`claude -p "/${BIN}:automatic"`));
    assert.equal(runsOwnCommand(`${BIN} automatic`), null);
  });
});

describe("the share that was kept", () => {
  const answers = (accepted: number, rejected: number, over: Partial<InboxProposal> = {}) => {
    const list = [...Array(accepted + rejected).keys()].map((i): InboxProposal => ({
      id: `q${i}${JSON.stringify(over)}`, source: "agent", session: "", proposedAt: "2026-12-01T00:00:00Z", kind: "rule", title: `old ${i}`, text: `zz${i}`, basis: "unchecked", evidence: [], ...over }));
    addToInbox(dir, list);
    writeFileSync(answersPath(dir), list.map((p, i) => JSON.stringify({ id: p.id, key: proposalKey(p), at: "2026-12-02T00:00:00Z", answer: i < accepted ? "accepted" : "rejected" })).join("\n") + "\n");
  };

  it("counts what was left, approved, changed and removed", () => {
    const now = Date.now();
    for (const t of TOPICS.slice(0, 4)) add(t);
    startNotice(dir, now);
    assert.deepEqual(record(dir, now).of, 0, "too early to say");
    const [, two, three, four] = automaticOnes(dir);
    approveIt(dir, two);
    approveIt(dir, three, { title: "Harbour", text: "Ships first." });
    removeIt(dir, four);
    assert.deepEqual([record(dir, now).kept, record(dir, now).of], [1, 3]);
    const later = record(dir, now + (KEPT_AFTER_DAYS + 1) * DAY);
    assert.deepEqual([later.kept, later.of], [2, 4]);
  });

  it("stops below 75% of the last ones, says so once, and goes on when it is better", () => {
    answers(LAST * 0.75 - 1, LAST * 0.25 + 1);
    session([typed(SAID)]);
    propose();
    assert.match(asks()[0] ?? "", /less than 75%/);
    assert.match(startNoticeWithFolder()!, /asks you about every rule again: you kept only 14 of the last 20/);
    assert.equal(startNotice(dir), null);
    answers(LAST * 0.75, LAST * 0.25);
    assert.ok(record(dir).good);
    assert.match(startNotice(dir)!, /by itself again/);
  });
  const startNoticeWithFolder = () => startNotice(dir);

  it("doesn't count what comes from /dream, or what always asks", () => {
    answers(0, LAST, { source: "audit" });
    assert.deepEqual(record(dir), { kept: 0, of: 0, good: true });
    answers(0, LAST, { kind: "safety" });
    assert.ok(record(dir).good);
  });

  it("takes out one that hasn't loaded for a month, and doesn't count that against it", () => {
    add("kitchen", { paths: ["web/**"] });
    add("garden", { paths: ["docs/**"] });
    add("harbour");
    const now = Date.now() + (UNUSED_DAYS + 2) * DAY;
    startNotice(dir, now);
    assert.equal(ids().length, 3, "without a log nothing is known");
    logLoad(dir, { at: new Date().toISOString(), id: "R-009", why: "session_start" });
    logLoad(dir, { at: new Date(now - DAY).toISOString(), id: "A-002", why: "path_glob_match" });
    startNotice(dir, now);
    assert.deepEqual(ids(), ["A-002", "A-003"]);
    assert.ok(!existsSync(join(rulesDir(dir), "A-001.md")));
    assert.match(readStore(join(dir, STORAGE_DIR)).entries.find((e) => e.id === "A-001")!.retired_reason!, /Not loaded for 30 days/);
    assert.ok(record(dir, now).good);
  });
});
