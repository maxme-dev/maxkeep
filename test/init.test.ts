import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { BIN, FILES, MCP_SERVER, PRODUCT, STORAGE_DIR } from "../src/brand.js";
import { defaultRules, loadSafetyRules } from "../src/storage/safety.js";
import { SECTION_END, SECTION_START, findBlock, removeBlock } from "../src/setup/instructions-section.js";
import { offerCleanUp } from "../src/tools/init.js";

const CLI = join(import.meta.dirname, "..", "src", "cli.ts");
const TSX = import.meta.resolve("tsx");
const BLOCK = `${SECTION_START}\n## ${PRODUCT}\n\nCall \`context\`.\n${SECTION_END}`;

let root = "";
let home = "";
let dir = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "init-"));
  [home, dir] = [join(root, "home"), join(root, "project")];
  mkdirSync(home);
  // Setup finds its own hooks by the name of the file that wrote them.
  writeFileSync(join(root, `${BIN}.mjs`), `import ${JSON.stringify(pathToFileURL(CLI).href)};\n`);
  mkdirSync(dir);
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

/** No `claude` can be found, so a model run would fail loudly. */
const run = (args: string[], over: { cwd?: string; input?: string; env?: Record<string, string> } = {}) =>
  spawnSync(process.execPath, ["--import", TSX, join(root, `${BIN}.mjs`), ...args], {
    encoding: "utf-8", cwd: over.cwd ?? dir, input: over.input ?? "",
    env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, ".claude"), CLAUDE_PLUGIN_ROOT: "", ...over.env },
  });

/** Every file under a folder with its text. */
function files(from = dir): Record<string, string> {
  return Object.fromEntries(readdirSync(from, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .map((path) => [relative(from, path).replaceAll("\\", "/"), readFileSync(path, "utf-8")]));
}

describe("init", () => {
  it("turns an empty folder on, with no rules and no CLAUDE.md", () => {
    const r = run(["init"]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(Object.keys(files()).sort(), [".mcp.json", `${STORAGE_DIR}/.gitignore`, `${STORAGE_DIR}/config.yaml`].sort());
    assert.ok(JSON.parse(files()[".mcp.json"]).mcpServers[MCP_SERVER]);
    assert.match(r.stdout, /no rules/i);
    for (const path of Object.keys(files())) assert.ok(r.stdout.includes(path), `says that it wrote ${path}`);
    assert.deepEqual(loadSafetyRules(dir), defaultRules(), "the gate's standard rules still count");
    assert.deepEqual(Object.keys(files(home)).sort(), [".claude/settings.json", `${STORAGE_DIR}/${FILES}.mjs`, `${STORAGE_DIR}/trusted`].sort());
  });

  it("leaves a CLAUDE.md and other files as they are, also when run again", () => {
    writeFileSync(join(dir, "CLAUDE.md"), "# Mine\n\nUse pnpm.\n");
    writeFileSync(join(dir, "AGENTS.md"), "# Mine too\n");
    assert.equal(run(["init"]).status, 0);
    writeFileSync(join(dir, STORAGE_DIR, "config.yaml"), "commit_tag: true\n");
    const before = files();
    assert.equal(before["CLAUDE.md"], "# Mine\n\nUse pnpm.\n");
    assert.equal(before["AGENTS.md"], "# Mine too\n");
    const again = run(["init"]);
    assert.match(again.stdout, /already turned on/i);
    assert.deepEqual(files(), before);
  });

  it("leaves your .gitignore alone, and says so if that keeps the rules out of git", () => {
    spawnSync("git", ["init", "-q"], { cwd: dir });
    writeFileSync(join(dir, ".gitignore"), "dist/\n");
    assert.doesNotMatch(run(["init"]).stdout, /not shared/);
    writeFileSync(join(dir, ".gitignore"), `dist/\n${STORAGE_DIR}/\n`);
    const again = run(["init"]);
    assert.ok(again.stdout.includes(`not shared in git, because of "${STORAGE_DIR}/" in .gitignore, line 2.`), again.stdout);
    assert.equal(files()[".gitignore"], `dist/\n${STORAGE_DIR}/\n`);
  });

  it("only makes its storage when the plugin brings the hooks and the server", () => {
    run(["init", "--plugin"]);
    assert.deepEqual(Object.keys(files()).sort(), [`${STORAGE_DIR}/.gitignore`, `${STORAGE_DIR}/config.yaml`]);
  });

  it("writes no instructions file for Codex either", () => {
    assert.equal(run(["init", "--ide=codex"]).status, 0);
    assert.ok(existsSync(join(dir, ".codex", "hooks.json")));
    assert.ok(!existsSync(join(dir, "AGENTS.md")));
  });

  it("refuses the home folder, a missing folder and unknown flags, and writes nothing", () => {
    for (const args of [["init", home], ["init", join(dir, "nope")], ["init", "--fast"], ["init", dir, dir], ["init", "--ide=emacs"]]) {
      const r = run(args);
      assert.notEqual(r.status, 0, args.join(" "));
      assert.ok(r.stderr.trim(), args.join(" "));
    }
    assert.deepEqual([files(home), files()], [{}, {}]);
    assert.ok(!existsSync(join(dir, "nope")));
  });

  it("still answers to setup, and says so", () => {
    const r = run(["setup"]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes(`${BIN} init`));
    assert.ok(existsSync(join(dir, STORAGE_DIR, "config.yaml")));
  });

  it("without a person to ask, only says that there is an old block", () => {
    writeFileSync(join(dir, "CLAUDE.md"), `# Mine\n\n${BLOCK}\n`);
    const r = run(["init"]);
    assert.match(r.stdout, /CLAUDE\.md/);
    assert.equal(files()["CLAUDE.md"], `# Mine\n\n${BLOCK}\n`);
  });
});

describe("the plugin's hooks", () => {
  const hooks = [["check-init"], ["hook", "pre-tool-use"], ["hook", "post-tool-use"], ["hook", "session-end"]];
  const fire = (args: string[]) => run(args, {
    env: { CLAUDE_PLUGIN_ROOT: join(root, "plugin") },
    input: JSON.stringify({ session_id: "s1", transcript_path: join(root, "t.jsonl"), cwd: dir, tool_name: "Write", tool_input: { file_path: join(dir, "a.txt"), content: "x" } }),
  });

  it("say nothing and touch nothing in a folder that isn't turned on", () => {
    mkdirSync(join(root, "plugin"));
    writeFileSync(join(root, "plugin", "package.json"), "{}");
    for (const own of [null, "# Mine\n", `# Mine\n\n${BLOCK}\n`]) {
      if (own) writeFileSync(join(dir, "CLAUDE.md"), own);
      const before = files(root);
      for (const args of hooks) {
        const r = fire(args);
        assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""], args.join(" "));
      }
      assert.deepEqual(files(root), before);
    }
  });

  it("write no file at session start in a project that is turned on", () => {
    run(["init", "--plugin"]);
    mkdirSync(join(root, "plugin"));
    const before = files(root);
    assert.match(fire(["check-init"]).stdout, /turned on/i);
    assert.deepEqual(files(root), before);
  });
});

describe("the old block in CLAUDE.md", () => {
  const removed = (text: string) => removeBlock(text, findBlock(text)!);

  it("is cut out, and all other text stays", () => {
    assert.equal(removed(`# Mine\n\nUse pnpm.\n\n${BLOCK}\n`), "# Mine\n\nUse pnpm.\n");
    assert.equal(removed(`${BLOCK}\n\n# Mine\n`), "# Mine\n");
    assert.equal(removed(`# Mine\n\n${BLOCK}\n\n## Testing\n\ntext\n`), "# Mine\n\n## Testing\n\ntext\n");
    assert.equal(removed(`# Mine\r\n\r\n${BLOCK.replaceAll("\n", "\r\n")}\r\n\r\ntext\r\n`), "# Mine\r\n\r\ntext\r\n");
    assert.equal(removed(`${BLOCK}\n`), "");
  });

  it("is only found between both markers", () => {
    for (const text of ["", "# Mine\n", `## ${PRODUCT}\n\nmine\n`, `${SECTION_START}\nmine\n`, `mine\n${SECTION_END}\n`, `${SECTION_END}\n${SECTION_START}\n`]) assert.equal(findBlock(text), null, text);
  });

  const offer = async (answer: string | null) => {
    const shown: string[] = [];
    const asked: string[] = [];
    await offerCleanUp(dir, { print: (t) => shown.push(t), ask: async (q) => { asked.push(q); return answer; } });
    return { shown: shown.join("\n"), asked };
  };

  it("is shown first, and removed only on a yes", async () => {
    const path = join(dir, "CLAUDE.md");
    const text = `# Mine\n\n${BLOCK}\n\nafter\n`;
    writeFileSync(path, text);
    for (const no of ["", "n", "what", null]) {
      const { shown, asked } = await offer(no);
      assert.ok(shown.includes("Call `context`."), "shows the text");
      assert.equal(asked.length, 1);
      assert.equal(readFileSync(path, "utf-8"), text);
    }
    await offer("y");
    assert.equal(readFileSync(path, "utf-8"), "# Mine\n\nafter\n");
    assert.deepEqual((await offer("y")).asked, [], "asks once");
  });

  it("is removed from AGENTS.md too, through a link", { skip: process.platform === "win32" }, async () => {
    writeFileSync(join(dir, "AGENTS.md"), `# Mine\n\n${BLOCK}\n`);
    symlinkSync("AGENTS.md", join(dir, "CLAUDE.md"));
    assert.equal((await offer("yes")).asked.length, 1);
    assert.ok(lstatSync(join(dir, "CLAUDE.md")).isSymbolicLink());
    assert.equal(readFileSync(join(dir, "AGENTS.md"), "utf-8"), "# Mine\n");
  });
});
