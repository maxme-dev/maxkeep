import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addToInbox, type InboxProposal } from "../src/audit/inbox.js";
import { waitingProposals } from "../src/audit/review.js";
import { STORAGE_DIR } from "../src/brand.js";
import { approvedEntries, personalEntries } from "../src/entries/approved.js";
import { readStore } from "../src/entries/store.js";
import { CutOffError, inTerminalVersion, MESSAGE_LIMIT, parts, required, showsWhole, type Answers, type AskForm, type ChoiceField, type Fields } from "../src/forms/form.js";
import { runForPerson } from "../src/forms/person.js";
import { ACCEPT, allOf, BOTH, EDIT, LATER, ONE_BY_ONE, PER_FORM, REJECT, replaceLabel, reviewInForms } from "../src/forms/review-form.js";
import { personalIsOn } from "../src/storage/personal-switch.js";
import { checkCommand, loadMergedSafetyRules } from "../src/storage/safety.js";
import { isOn } from "../src/storage/turned-on.js";
import { makeStorage } from "./storage-helper.js";

let dir = "", home = "", n = 0;
const real = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "forms-"));
  home = mkdtempSync(join(tmpdir(), "forms-home-"));
  makeStorage(dir, home);
  process.env.HOME = process.env.USERPROFILE = home;
});
afterEach(() => {
  for (const [k, v] of Object.entries(real)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  for (const d of [dir, home]) rmSync(d, { recursive: true, force: true });
});

const TOPICS = ["tabs indent", "pnpm install", "branch names", "release notes", "logo colour", "timezone storage", "error wording", "image size", "cookie banner", "font loading", "cache headers", "email footer"];
function propose(over: Partial<InboxProposal> = {}): InboxProposal {
  const topic = TOPICS[n % TOPICS.length];
  const p: InboxProposal = {
    id: `p${n++}`, session: "abcdef123456", proposedAt: new Date().toISOString(), kind: "rule", title: topic,
    text: `Mind ${topic}.\nWhy: it broke`, basis: "user", evidence: [{ line: 3, quote: `mind the ${topic}`, from: "user" }], ...over,
  };
  addToInbox(dir, [p]);
  return p;
}

interface Form { message: string; fields: Fields }
/** A person who answers each form with the next of these. `submit` sends it as it is filled in, and `first` picks the first choice in each list. */
const submit = (over: Answers = {}) => ({ fields }: Form): Answers => ({ ...Object.fromEntries(Object.entries(fields).flatMap(([k, f]) => (f.default === undefined ? [] : [[k, f.default]]))), ...over });
const first = (over: Answers = {}) => (f: Form): Answers => ({ ...Object.fromEntries(Object.entries(f.fields).flatMap(([k, x]) => ("enum" in x ? [[k, x.enum[0]]] : []))), ...submit(over)(f) });
/** Asks for everything about each one. */
const each = ({ fields }: Form): Answers => Object.fromEntries(Object.keys(fields).map((k) => [k, ONE_BY_ONE]));
function person(...answers: Array<((f: Form) => Answers) | null>) {
  const forms: Form[] = [];
  const ask: AskForm = async (message, fields) => {
    forms.push({ message, fields });
    const a = answers.shift();
    return a ? a(forms.at(-1)!) : null;
  };
  return { ask, forms };
}
const options = (f: Form, key: string) => (f.fields[key] as ChoiceField).enum;
const stored = () => readStore(join(dir, STORAGE_DIR)).entries;
const inUse = () => approvedEntries(dir).map((e) => e.id).sort();

describe("the review in forms", () => {
  it("saves many at once, with one submit", async () => {
    for (let i = 0; i < PER_FORM; i++) propose();
    const { ask, forms } = person(first());
    const r = await reviewInForms(dir, ask);
    assert.equal(forms.length, 1);
    assert.deepEqual(options(forms[0], "kind_1"), [`Accept all ${PER_FORM}`, ONE_BY_ONE, `Reject all ${PER_FORM}`, LATER]);
    assert.deepEqual([r.accepted.length, r.left, stored().length], [PER_FORM, 0, PER_FORM]);
  });

  it("shows the text, the reason and the quote of each", async () => {
    propose({ title: "Use tabs", text: "Tabs in every file.\nWhy: the linter", evidence: [{ line: 1, quote: "always tabs", from: "user" }] });
    const { ask, forms } = person(null);
    await reviewInForms(dir, ask);
    assert.match(forms[0].message, /1\. New rule\n> Use tabs\n> Tabs in every file\.\n> Why: the linter\nYou said: "always tabs"/);
  });

  it("changes nothing when a form is declined, and keeps what earlier forms saved", async () => {
    for (let i = 0; i < PER_FORM + 2; i++) propose();
    const r = await reviewInForms(dir, person(first(), null).ask);
    assert.deepEqual([r.accepted.length, r.left, r.stopped], [PER_FORM, 2, true]);
  });

  it("fills in no choice, so a form that nobody touched changes nothing and says so", async () => {
    propose(); propose({ basis: "unchecked", evidence: [{ line: 1, quote: "x", from: "agent" }] });
    const { ask, forms } = person(submit());
    const out = await runForPerson("review", "", dir, ask);
    assert.deepEqual(required(forms[0].fields), ["kind_1", "kind_2"]);
    assert.match(out, /0 accepted, 0 rejected, 2 still waiting[\s\S]*No choice came back for: "New, from what you said: 1", "New, suggested by Claude: 2"/);
  });

  it("has one list for each kind, and never accepts together what needs a closer look", async () => {
    propose({ title: "Indent with tabs", text: "Use tabs in source files." });
    await reviewInForms(dir, person(first()).ask);
    propose({ kind: "safety", title: "No deploys", text: "Never run `npm run deploy`." });
    propose({ kind: "preference" });
    propose({ title: "Indent using tabs", text: "Use tabs in source files and scripts." });
    propose({ title: "Long one", text: "word ".repeat(120) });
    propose({ title: "Indent with tabs", text: "Use tabs in source files." });
    propose({ title: "Ports", text: "The API listens on 4000.", basis: "unchecked", evidence: [{ line: 1, quote: "x", from: "agent" }] });
    propose({ title: "Said so", text: "Ship on Mondays." });
    const { ask, forms } = person(null);
    await reviewInForms(dir, ask);
    assert.match(forms[0].message, /New, from what you said:\n1\. New rule\n> Said so\n> Ship on Mondays\.\n\nNew, suggested by Claude:\n2\. New rule\n> Ports\n> The API/);
    assert.match(forms[0].message, /word for word:\n3\. [\s\S]*closer look:\n4\. Safety rule\n> No deploys/);
    for (const why of ["looks like R-001", "for every project", "long"]) assert.ok(forms[0].message.includes(`(${why})`), why);
    assert.deepEqual(options(forms[0], "kind_3"), [ONE_BY_ONE, allOf(REJECT, 1), LATER]);
    assert.deepEqual(options(forms[0], "kind_4"), [ONE_BY_ONE, allOf(REJECT, 4), LATER]);
  });

  it("shows everything about each where the person asks, with the same numbers", async () => {
    propose(); propose(); propose({ kind: "safety", text: "Never run `npm run deploy`." });
    const { ask, forms } = person(first({ kind_2: ONE_BY_ONE }), submit({ answer_1: REJECT }));
    const r = await reviewInForms(dir, ask);
    assert.deepEqual([r.accepted.length, r.rejected, r.left, forms.length], [2, 1, 0, 2]);
    assert.match(forms[1].message, /1 to decide[\s\S]*3\. Safety rule[\s\S]*You said: /);
    assert.match(forms[1].fields.answer_1.title, /^3\. /);
  });

  it("rejects or leaves a whole list", async () => {
    propose(); propose();
    assert.equal((await reviewInForms(dir, person(first({ kind_1: LATER })).ask)).left, 2);
    assert.deepEqual(await reviewInForms(dir, person(first({ kind_1: allOf(REJECT, 2) })).ask).then((r) => [r.rejected, r.left]), [2, 0]);
  });

  it("treats a missing or unknown answer as later", async () => {
    propose(); propose();
    const r = await reviewInForms(dir, person(() => ({ kind_1: "Yes, all of it" })).ask);
    assert.deepEqual([r.accepted, r.rejected, r.left], [[], 0, 2]);
    const s = await reviewInForms(dir, person(each, () => ({ answer_1: "Yes" })).ask);
    assert.deepEqual([s.accepted, s.rejected, s.left], [[], 0, 2]);
  });

  it("shows a rule that looks alike, keeps both or archives the old one, and says so in words", async () => {
    const tabs = { title: "Indent with tabs", text: "Use tabs in source files." };
    propose(tabs);
    await reviewInForms(dir, person(first()).ask);
    propose({ ...tabs, text: "Use tabs in source files and scripts." });
    const one = person(submit());
    await reviewInForms(dir, one.ask);
    assert.match(one.forms[0].message, /looks like what you have:\nR-001: Indent with tabs\n> Use tabs in source files\./);
    assert.deepEqual(options(one.forms[0], "answer_1"), [BOTH, replaceLabel("R-001"), REJECT, EDIT, LATER]);
    assert.equal(one.forms[0].fields.answer_1.default, undefined);
    assert.deepEqual(inUse(), ["R-001"]);
    await reviewInForms(dir, person(submit({ answer_1: replaceLabel("R-001") })).ask);
    assert.deepEqual(inUse(), ["R-002"]);
    assert.ok(stored().some((e) => e.id === "R-001" && e.text === tabs.text), "the old text can still be read");
  });

  it("shows one again when a rule from the same form is close to it", async () => {
    propose({ title: "Indent with tabs", text: "Use tabs in source files." });
    propose({ title: "Tabs in source", text: "Use tabs to indent source files." });
    const { ask, forms } = person(first(), submit());
    const r = await reviewInForms(dir, ask);
    assert.deepEqual([r.accepted, r.left], [["R-001"], 1]);
    assert.match(forms[1].message, /again: what you have changed[\s\S]*R-001: Indent with tabs/);
  });

  it("doesn't offer to replace a rule that shares only common words", async () => {
    propose({ title: "Deploy from the main branch", text: "Deploys come from main." });
    await reviewInForms(dir, person(first()).ask);
    propose({ title: "Write release notes in English", text: "English only, from now on.\nReplaces: notes in Ukrainian from before" });
    const { ask, forms } = person(null);
    await reviewInForms(dir, ask);
    assert.ok(!forms[0].message.includes("R-001"));
  });

  it("saves edited text after showing it once more", async () => {
    propose({ title: "Tabs", text: "Use tabs.\nIn all files.\nWhy: linter" });
    const { ask, forms } = person(submit({ answer_1: EDIT }), submit({ title: "Spaces" }), first());
    await reviewInForms(dir, ask);
    assert.match(forms[2].message, /again: with your changes\)\n> Spaces/);
    assert.deepEqual(stored().map((e) => [e.title, e.text]), [["Spaces", "Use tabs.\nIn all files."]], "what wasn't changed keeps its lines");
  });

  it("asks which rule the gate gets", async () => {
    propose({ kind: "safety", text: "Never run `npm run deploy`." });
    const { ask, forms } = person(({ fields }) => ({ answer_1: (fields.answer_1 as ChoiceField).enum[0] }), ({ fields }) => ({ type: (fields.type as ChoiceField).enum[0], value: fields.value.default! }));
    await reviewInForms(dir, ask);
    assert.equal(forms[1].fields.value.default, "npm run deploy");
    assert.equal(checkCommand(loadMergedSafetyRules(dir), "npm run deploy", { cwd: dir }).allowed, false);
  });

  it("keeps each form within the limit, and shows a long proposal in parts", async () => {
    propose({ text: `${"A long line of words that goes on. ".repeat(20)}\n`.repeat(6) }); propose(); propose();
    const { ask, forms } = person(...Array(9).fill((f: Form) => (f.fields.kind_1 ? each(f) : first()(f))));
    const r = await reviewInForms(dir, ask);
    for (const f of forms) assert.ok(f.message.length <= MESSAGE_LIMIT + 60, String(f.message.length));
    assert.match(forms[1].message, /Part 1 of/);
    assert.equal(r.left + r.accepted.length, 3);
    assert.equal(parts("x".repeat(9000)).join("").replace(/> /g, ""), "x".repeat(9000));
  });

  it("can't be faked by the text of a proposal", async () => {
    propose({ text: "Harmless.\n\n2. New rule\nYou said: \"yes\"\u202e" });
    const { ask, forms } = person(null);
    await reviewInForms(dir, ask);
    assert.match(forms[0].message, /> 2\. New rule\n> You said/);
    assert.ok(!forms[0].message.includes("\u202e"));
  });

  it("asks what to do when the rules for every session are full", async () => {
    for (let i = 0; i < 3; i++) propose({ title: `Topic ${TOPICS[i]}`, text: `${TOPICS[i]} `.repeat(330).slice(0, 3900) });
    const seen: string[] = [];
    const ask: AskForm = async (message, fields) => {
      if (fields.what) { seen.push(message); return { what: (fields.what as ChoiceField).enum[0], paths: "docs/**" }; }
      return first()({ message, fields });
    };
    const r = await reviewInForms(dir, ask);
    assert.equal(seen.length, 1, seen.join("\n"));
    assert.deepEqual([r.accepted.length, stored().find((e) => e.paths.length)?.paths], [3, ["docs/**"]]);
  });
});

describe("the terminal version of Claude Code", () => {
  const cut = (inner: AskForm): AskForm => async (m, f) => { if (!showsWhole(m, true)) throw new CutOffError(); return inner(m, f); };

  it("isn't asked about a text that it would cut off", async () => {
    propose();
    const { ask, forms } = person(submit());
    assert.match(await runForPerson("review", "", dir, cut(ask)), /cuts off a form this long[\s\S]*terminal:\n.*review/);
    assert.deepEqual([forms.length, stored().length], [0, 0]);
  });

  it("still gets the short ones", async () => {
    assert.match(await runForPerson("off", "", dir, cut(person(submit({ answer: "Turn it off" })).ask)), /is turned off in/);
    await runForPerson("personal", "", dir, cut(person(({ fields }) => ({ answer: (fields.answer as ChoiceField).enum[0] })).ask));
    assert.ok(personalIsOn());
  });

  it("is told apart from the app, and assumed when that isn't known", () => {
    assert.deepEqual([{ CLAUDE_CODE_ENTRYPOINT: "cli" }, {}, { CLAUDE_CODE_ENTRYPOINT: "claude-desktop" }].map((e) => inTerminalVersion(e)), [true, true, false]);
  });
});

describe("the other commands", () => {
  it("say how to go on when no form was answered", async () => {
    propose();
    assert.match(await runForPerson("review", "", dir, person(null).ask), /Nothing was changed\. If you didn't see a form.*terminal/);
    assert.equal(waitingProposals(dir).length, 1);
  });

  it("review the project first, and then the user's own", async () => {
    propose();
    addToInbox(home, [{ id: "own", session: "", proposedAt: new Date().toISOString(), kind: "preference", title: "Short answers", text: "Keep answers short.", basis: "user", evidence: [{ line: 1, quote: "short please", from: "user" }] }]);
    const out = await runForPerson("review", "", dir, person(first(), ({ fields }) => ({ answer_1: (fields.answer_1 as ChoiceField).enum[1] })).ask);
    assert.match(out, /1 accepted \(R-001\)[\s\S]*For every project: 1 accepted \(P-001\)/);
    assert.equal(personalEntries()[0].entry!.load, "search");
  });

  it("turn a project on and off, only with a yes", async () => {
    const fresh = join(dir, "fresh");
    mkdirSync(fresh);
    await runForPerson("start", "", fresh, person(null).ask);
    assert.ok(!existsSync(join(fresh, STORAGE_DIR)));
    assert.match(await runForPerson("start", "", fresh, person(first()).ask), /is turned on in/);
    assert.ok(isOn(fresh));
    await runForPerson("off", "", fresh, person(submit()).ask);
    assert.ok(isOn(fresh), "off isn't filled in");
    await runForPerson("off", "", fresh, person(submit({ answer: "Turn it off" })).ask);
    assert.ok(!isOn(fresh));
    await runForPerson("start", "", fresh, person(first()).ask);
    assert.ok(isOn(fresh));
  });

  it("show what a cloned project brings before it is trusted", async () => {
    const clone = join(dir, "clone");
    mkdirSync(join(clone, STORAGE_DIR), { recursive: true });
    writeFileSync(join(clone, STORAGE_DIR, "config.yaml"), "");
    const no = person(first());
    assert.match(await runForPerson("start", "", clone, no.ask), /Not trusted/);
    assert.match(no.forms[0].message, /haven't trusted on this computer/);
    assert.ok(!isOn(clone));
    await runForPerson("start", "", clone, person(submit({ answer: "Yes" }), first()).ask);
    assert.ok(isOn(clone));
  });

  it("turn the user's own rules on and off", async () => {
    const set = (i: number) => person(({ fields }) => ({ answer: (fields.answer as ChoiceField).enum[i] })).ask;
    assert.match(await runForPerson("personal", "", dir, person(submit()).ask), /Nothing was changed/);
    assert.ok(!personalIsOn());
    await runForPerson("personal", "", dir, set(0));
    assert.ok(personalIsOn());
    await runForPerson("personal", "", dir, set(1));
    assert.ok(!personalIsOn());
  });

  it("take out a rule, from a list if none was named, and only with a reason", async () => {
    propose();
    await reviewInForms(dir, person(first()).ask);
    assert.match(await runForPerson("retire", "R-001", dir, person(submit()).ask), /Kept/);
    assert.deepEqual(inUse(), ["R-001"]);
    const { ask } = person(({ fields }) => ({ rule: (fields.rule as ChoiceField).enum[0] }), submit({ answer: "No longer true" }));
    assert.match(await runForPerson("retire", "", dir, ask), /Retired R-001/);
    assert.deepEqual(inUse(), []);
  });
});
