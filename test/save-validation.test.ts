import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkText, repairArguments } from "../src/tools/save-input.js";
import { findSecret } from "../src/utils/secrets.js";
import { slugify } from "../src/utils/slug.js";

// Secrets are put together here so that scanners do not flag this file.
const fake = {
  anthropic: "sk-ant-" + "api03-Zk3Tq9LmPw7RxV2bNc8J",
  github: "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8",
  aws: "AKIA" + "Z7QWERTY2MNBVCX4",
  pem: "-----BEGIN RSA " + "PRIVATE KEY-----",
  url: "postgres://app:" + "Tr0ub4dor3xy@db.internal/x",
  assigned: "DB_PASSWORD=" + "h7Gk29fLq0ZxW4",
};

describe("field names", () => {
  it("accepts the common ones", () => {
    assert.deepEqual(repairArguments("propose", { type: "rule", name: "T", content: "C", rationale: "R", evidence: "Q" }), { kind: "rule", title: "T", text: "C", why: "R", quote: "Q" });
    assert.deepEqual(repairArguments("propose", { title: "T", text: "D", content: "More" }), { title: "T", text: "D", content: "More" });
  });

  it("accepts a list given as text", () => {
    assert.deepEqual(repairArguments("propose", { paths: '["a","b"]' }), { paths: ["a", "b"] });
    assert.deepEqual(repairArguments("propose", { paths: "x, y" }), { paths: ["x", "y"] });
  });

  it("leaves correct calls and other tools alone", () => {
    const good = { kind: "rule", title: "T", text: "D", quote: "Q" };
    assert.deepEqual(repairArguments("propose", good), good);
    assert.deepEqual(repairArguments("recall", { content: "x" }), { content: "x" });
  });
});

describe("leaked tool-call text", () => {
  const open = (name: string) => `<parameter name="${name}">`;

  it("goes back to the fields it belongs to", () => {
    assert.deepEqual(
      repairArguments("propose", { title: "T", text: `Use X.</text>\n${open("paths")}["a", "b"]</parameter>\n${open("why")}Long\ntext</why>\n</invoke>` }),
      { title: "T", text: "Use X.", paths: ["a", "b"], why: "Long\ntext" },
    );
    assert.deepEqual(repairArguments("propose", { title: "T</title>" }), { title: "T" });
    assert.deepEqual(repairArguments("handoff", { summary: `S</summary>\n${open("next_steps")}N</next_steps>` }), { summary: "S", next_steps: "N" });
  });

  it("is not confused with text about HTML", () => {
    for (const text of ["Put it in <title>Home</title>", "Files are named <text>-<timestamp>", "Close the </div> tag", "The page has <body> twice"]) {
      assert.deepEqual(repairArguments("propose", { title: "T", text }), { title: "T", text });
    }
  });

  it("is refused when the field was also given, not dropped", () => {
    const args = { title: "T", why: "One", text: `D</text>\n${open("why")}Two` };
    const out = repairArguments("propose", args) as any;
    assert.deepEqual(out, args);
    assert.throws(() => checkText(out), /raw tool-call text/);
  });
});

describe("secrets", () => {
  it("are found", () => {
    for (const [name, value] of Object.entries(fake)) assert.ok(findSecret(`Note: ${value} works`), name);
  });

  it("are not seen in ordinary notes", () => {
    for (const text of [
      "Set NPM_TOKEN to a Classic Automation token", "password: see 1Password, item Prod DB", "API_KEY=$ANTHROPIC_API_KEY", "token = process.env.GITHUB_TOKEN_V2",
      "Use sk-ant-xxxxxxxxxxxxxxxxxxxxxxxx in tests", "postgres://user:password@localhost/db", "Secret: stored in /etc/app/v2/key1.json", "commit 7ab78f231bd7975c8c7f01c38529bfe5ea0a8b31",
      "token: claude-sonnet-4-6", "api key: getKey(config2024)", "Tokens: 128000 input", "ANTHROPIC_API_KEY=<your-key-here-123>",
    ]) assert.equal(findSecret(text), null, text);
  });

  it("are refused in every field, without being repeated", () => {
    for (const field of ["title", "text", "details", "quote"]) {
      assert.throws(() => checkText({ [field]: `x ${fake.github}` }), (e: Error) =>
        e.message.includes(field) && e.message.includes("GitHub token") && !e.message.includes(fake.github));
    }
    assert.throws(() => checkText({ paths: ["src/**", fake.assigned] }), /paths contains/);
  });
});

describe("file names", () => {
  it("keep titles in any script apart", () => {
    assert.equal(slugify("Не использовать force push", 60), "не-использовать-force-push");
    assert.match(slugify("🔥", 60), /^untitled-[0-9a-f]{8}$/);
    assert.equal(slugify("  Special@#Chars  ", 60), "special-chars");
    assert.equal(slugify("x".repeat(100), 50).length, 50);
  });
});
