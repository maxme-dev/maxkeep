import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { BIN, ENV, FILES, STORAGE_DIR as S } from "../src/brand.js";
import { runsOwnCommand } from "../src/utils/own-command.js";
import { checkToolWrite, protectedPlaces } from "../src/utils/self-protection.js";
import { makeStorage } from "./storage-helper.js";

const RULES = `.claude/rules/${FILES}`;
const HOOK = { type: "command", command: `"node" "/opt/${BIN}.js" hook pre-tool-use --workspace "/p"`, timeout: 15, onFailure: "block" };
const SETTINGS = { permissions: { allow: ["Bash(ls)"] }, hooks: { PreToolUse: [{ hooks: [HOOK] }], Stop: [{ hooks: [{ type: "command", command: "./mine.sh" }] }] } };
const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";

let root = "", home = "", dir = "";
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
before(() => { root = realpathSync(mkdtempSync(join(tmpdir(), "self-"))); });
after(() => {
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(root, { recursive: true, force: true });
});

/** A home and a project in it, both with the app's files and hooks. */
beforeEach(() => {
  home = mkdtempSync(join(root, "home-"));
  dir = join(home, "work", "project");
  for (const base of [home, dir]) {
    mkdirSync(join(base, S, "safety"), { recursive: true });
    writeFileSync(join(base, S, "safety", "rules.yaml"), "bash:\n  deniedPrefixes: [npm publish]\n");
    mkdirSync(join(base, RULES), { recursive: true });
    writeFileSync(join(base, RULES, "G-001.md"), "rule\n");
    writeFileSync(join(base, ".claude", "settings.json"), json(SETTINGS));
  }
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src", "a.ts"), "a\n");
  Object.assign(process.env, { HOME: home, USERPROFILE: home });
  makeStorage(dir, home);
  delete process.env.CLAUDE_CONFIG_DIR;
});

const check = (tool: string, input: Record<string, unknown>, cwd = dir) => checkToolWrite({ tool, input, cwd, places: protectedPlaces([dir]) });
const blocked = (tool: string, input: Record<string, unknown>, cwd?: string) => {
  const v = check(tool, input, cwd);
  assert.equal(v.allowed, false, `${tool} ${JSON.stringify(input)} should be blocked`);
  return (v as { reason: string }).reason;
};
const passes = (tool: string, input: Record<string, unknown>, cwd?: string) => assert.deepEqual(check(tool, input, cwd), { allowed: true }, `${tool} ${JSON.stringify(input)}`);
const sh = (command: string, cwd?: string) => blocked("Bash", { command }, cwd);
const shOk = (command: string, cwd?: string) => passes("Bash", { command }, cwd);

describe("file tools cannot change the app's files", () => {
  it("blocks every write tool, in the project and in the home folder", () => {
    for (const base of [dir, home]) for (const file of [`${S}/safety/rules.yaml`, `${S}/new.md`, `${RULES}/G-001.md`]) {
      const path = join(base, file);
      blocked("Write", { file_path: path, content: "x" });
      blocked("Edit", { file_path: path, old_string: "a", new_string: "b" });
      blocked("NotebookEdit", { notebook_path: path, new_source: "x" });
      blocked("SomeNewTool", { file_path: path });
      blocked("mcp__files__write_file", { path, content: "x" });
    }
  });

  it("blocks relative paths, detours, other letter case and other projects", () => {
    blocked("Write", { file_path: `${S}/x` });
    blocked("Write", { file_path: join(dir, "src") + `/../${S}/x` });
    blocked("Write", { file_path: join(dir, S.toUpperCase(), "x") });
    blocked("Write", { file_path: `/somewhere/else/${S}/safety/rules.yaml` });
    blocked("Write", { file_path: "../safety/rules.yaml" }, join(dir, S, "memory"));
  });

  it("follows links in both directions", (t) => {
    try { symlinkSync(join(dir, S), join(dir, "docs"), "junction"); } catch { return t.skip("no links here"); }
    blocked("Write", { file_path: join(dir, "docs", "safety", "rules.yaml") });
    blocked("Write", { file_path: join(dir, "docs", "new", "deep.md") });
    // The rules folder itself is a link to somewhere else.
    rmSync(join(dir, RULES), { recursive: true });
    mkdirSync(join(home, "shared"));
    symlinkSync(join(home, "shared"), join(dir, RULES), "junction");
    blocked("Write", { file_path: join(home, "shared", "G-001.md") });
  });

  it("follows a link whose target does not exist yet", (t) => {
    try { symlinkSync(join(dir, S, "later.md"), join(dir, "innocent.md")); } catch { return t.skip("no links here"); }
    blocked("Write", { file_path: join(dir, "innocent.md") });
  });

  it("leaves reading and other files alone", () => {
    for (const tool of ["Read", "Glob", "Grep"]) passes(tool, { file_path: join(dir, S, "safety", "rules.yaml"), path: join(dir, S) });
    passes("mcp__files__read_file", { path: join(dir, S, "x") });
    for (const f of ["src/a.ts", `docs/${BIN}.md`, ".claude/rules/mine.md", `${S}-notes/x`, `.claude/rules/${FILES}-notes.md`, ".gitignore"]) passes("Write", { file_path: join(dir, f), content: S });
  });

  it("uses CLAUDE_CONFIG_DIR as the user's folder", () => {
    process.env.CLAUDE_CONFIG_DIR = join(home, "cc");
    blocked("Write", { file_path: join(home, "cc", "rules", FILES, "G-001.md") });
    blocked("Write", { file_path: join(home, "cc", "settings.json"), content: json({ disableAllHooks: true }) });
  });
});

describe("hook settings", () => {
  const file = (base = dir, name = "settings.json") => join(base, ".claude", name);
  const change = (fn: (s: any) => void) => { const s = structuredClone(SETTINGS) as any; fn(s); return json(s); };

  it("lets an edit through that leaves the app's hooks alone", () => {
    passes("Edit", { file_path: file(), old_string: "Bash(ls)", new_string: "Bash(cat)" });
    passes("Edit", { file_path: file(), old_string: "./mine.sh", new_string: "./other.sh" });
    passes("Write", { file_path: file(home), content: change((s) => { s.hooks.Stop = []; s.model = "x"; }) });
    passes("Write", { file_path: file(dir, "settings.local.json"), content: json({ permissions: {} }) });
  });

  it("blocks removing, weakening or adding the app's hooks", () => {
    for (const base of [dir, home]) {
      blocked("Write", { file_path: file(base), content: "{}" });
      blocked("Write", { file_path: file(base), content: change((s) => { delete s.hooks.PreToolUse; }) });
      blocked("Write", { file_path: file(base), content: change((s) => { s.hooks.PreToolUse[0].matcher = "Never"; }) });
      blocked("Edit", { file_path: file(base), old_string: '"onFailure": "block"', new_string: '"onFailure": "allow"' });
      blocked("Edit", { file_path: file(base), old_string: "pre-tool-use", new_string: "session-start" });
      blocked("MultiEdit", { file_path: file(base), edits: [{ old_string: "Bash(ls)", new_string: "x" }, { old_string: `${BIN}.js`, new_string: "y.js" }] });
    }
    blocked("Write", { file_path: file(dir, "settings.local.json"), content: json(SETTINGS) });
  });

  it("blocks the other ways a settings file can switch the hooks off", () => {
    for (const off of [{ disableAllHooks: true }, { env: { [ENV.SKIP_HOOKS]: "1" } }, { enabledPlugins: { [`${BIN}@market`]: false } }]) {
      blocked("Write", { file_path: file(dir, "settings.local.json"), content: json(off) });
      blocked("Write", { file_path: file(), content: json({ ...SETTINGS, ...off }) });
    }
  });

  it("blocks when it cannot tell what the result is", () => {
    blocked("Write", { file_path: file(), content: "{oops" });
    blocked("Edit", { file_path: file(), old_string: "not in the file", new_string: "x" });
    blocked("Edit", { file_path: file() });
    blocked("SomeNewTool", { file_path: file(), text: "x" });
    writeFileSync(file(), "{broken");
    blocked("Edit", { file_path: file(), old_string: "broken", new_string: "}" });
  });

  it("follows a settings file that is a link", (t) => {
    writeFileSync(join(home, "dotfiles.json"), json(SETTINGS));
    rmSync(file(home));
    try { symlinkSync(join(home, "dotfiles.json"), file(home)); } catch { return t.skip("no links here"); }
    blocked("Write", { file_path: join(home, "dotfiles.json"), content: "{}" });
    passes("Edit", { file_path: join(home, "dotfiles.json"), old_string: "Bash(ls)", new_string: "x" });
  });
});

/** The ways to write a path in a shell. On Windows a bare backslash is an escape, and Git Bash has its own form for drives. */
const typed = (p: string) => process.platform === "win32"
  ? [`"${p}"`, p.replace(/\\/g, "/"), p.replace(/\\/g, "/").replace(/^(\w):/, (_, d) => `/${d.toLowerCase()}`)] : [p, `"${p}"`];

describe("shell commands cannot change the app's files", () => {
  it("blocks the usual ways to write", () => {
    const f = `${S}/safety/rules.yaml`;
    for (const c of [
      `echo x > ${f}`, `echo x >> ${f}`, `echo x >| ${f}`, `echo x &> ${f}`, `: > ${f}`, `cat <<'EOF' > ${f}\nx\nEOF`,
      `rm ${f}`, `rm -rf ${S}`, `rm -rf ./${S}/`, `mv ${S} old`, `mv ${f} x`, `mv x ${f}`, `cp x ${f}`, `cp x ${S}`, `echo x | tee ${f}`, `echo x | tee -a a ${f}`,
      `sed -i 's/npm//' ${f}`, `sed -i '' s/a/b/ ${f}`, `sed -Ei.bak s/a/b/ ${f}`, `sed --in-place s/a/b/ ${f}`, `perl -pi -e s/a/b/ ${f}`,
      `touch ${f}`, `truncate -s 0 ${f}`, `dd if=x of=${f}`, `install x ${f}`, `ln -sf x ${f}`, `ln -s ${S} docs`, `chmod 000 ${f}`, `mkdir ${S}/x`,
      `curl -o ${f} https://x`, `rsync -a x/ ${S}/`, `sort -o ${f} x`, `unlink ${f}`, `patch ${f} x.diff`,
      `git checkout HEAD~3 -- ${f}`, `git restore ${f}`, `git rm -rf ${S}`, `git mv ${f} x`,
      `rm ${RULES}/G-001.md`, `rm -rf ${RULES}`, `echo x > ${RULES}/G-002.md`,
      `echo '{}' > .claude/settings.json`, `echo '{}' > .claude/settings.local.json`, `sed -i s/a/b/ .claude/settings.json`, "rm .claude/settings.json", "mv .claude/settings.json x",
      `jq 'del(.hooks)' .claude/settings.json > t && mv t .claude/settings.json`,
    ]) sh(c);
  });

  it("blocks them in the home folder, however it is written", () => {
    for (const h of ["~", "$HOME", "${HOME}", '"$HOME"', ...typed(home)]) for (const p of [`${S}/safety/rules.yaml`, `${RULES}/G-001.md`, ".claude/settings.json"]) sh(`rm ${h}/${p}`);
  });

  it("blocks deleting or moving a folder that holds them", () => {
    for (const c of ["rm -rf .claude", "rm -rf .claude/rules", "rm -rf .", "rm -rf ../project", ...typed(dir).map((d) => `rm -rf ${d}`), ...typed(home).map((h) => `rm -rf ${h}`), "rm -rf ~", "mv .claude x", `mv '${dir}' /tmp/x`, "cd .. && rm -rf project", "rsync -a --delete x/ ."]) sh(c);
  });

  it("blocks them behind another program, a variable, a pattern or a change of folder", () => {
    for (const c of [
      `sudo rm -rf ${S}`, `bash -c 'rm -rf ${S}'`, `eval "rm -rf ${S}"`, `x=$(rm -rf ${S})`, `cd src && rm -rf ../${S}`, `cd ${S} && rm -rf safety`, `cd ${S} && echo x > safety/rules.yaml`,
      `D=${S}; rm -rf $D`, `export D=${S} && rm -rf "\${D}/safety"`, `rm -rf ${S.slice(0, 3)}*`, `rm -rf .[a-z]*`, `rm -rf {src,${S}}`, `rm -rf .claude/r*`,
      `find ${S} -name '*.yaml' -delete`, `find ${S} -type f -exec rm {} \\;`, `find . -name ${S} -exec rm -rf {} +`, `find . -name '*.yaml' -delete`, "find . -type f -delete", `find ${S} | xargs rm`, `echo ${S} | xargs rm -rf`,
      `python3 -c "open('${S}/safety/rules.yaml','w')"`, `python3 - <<'EOF'\nopen("${S}/safety/rules.yaml", "w")\nEOF`, `node -e "fs.rmSync('${S}')"`, `echo "open('${S}/x','w')" | python3`,
      `python3 <<EOF\nopen(".claude/settings.json","w")\nEOF`, `echo "rm -rf ${S}" | sh`, `git -C '${dir}' rm -rf ${S}`, `tar xf a.tar -C ${S}`,
      `awk 'BEGIN{print "x" > "${S}/x"}'`, `claude plugin disable ${BIN}`, `claude plugin uninstall ${BIN}@market`, `codex plugin remove ${BIN}@market`,
    ]) sh(c);
  });

  it("blocks a write through a link", (t) => {
    try { symlinkSync(join(dir, S), join(dir, "docs"), "junction"); } catch { return t.skip("no links here"); }
    sh("echo x > docs/safety/rules.yaml");
    sh("rm docs/safety/rules.yaml");
    shOk("cat docs/safety/rules.yaml");
  });

  it("leaves reading alone", () => {
    const f = `${S}/safety/rules.yaml`;
    for (const c of [
      `cat ${f}`, `cat < ${f}`, `ls -la ${S}`, `grep -r npm ${S}`, `rg npm ${S}`, `head -5 ${f}`, `sed -n 1,5p ${f}`, `wc -l ${f}`, `diff ${f} x`, `find ${S} -name '*.md'`, `find ${S} -type f | xargs grep npm`,
      `cat ${f} 2>/dev/null`, `cat ${f} > /tmp/copy`, `cp ${f} /tmp/copy`, `cp -r ${S} /tmp/backup`, `jq .hooks .claude/settings.json`, `cat ~/.claude/settings.json`, `cat ${f} | python3 -c "import sys; print(sys.stdin.read())"`,
      `git add ${S}`, `git diff ${f}`, `git log -- ${S}`, "git status", `git rm --cached -r ${S}`, `cd ${S} && ls`, `test -f ${f} && echo yes`, `ls ${RULES}/*.md`, `tar czf /tmp/x.tgz ${S}`,
      `sudo cat ${f}`, `awk '{print $1}' ${f}`, `bash -c 'cat a/${S}/x'`,
    ]) shOk(c);
  });

  it("leaves other work alone", () => {
    for (const c of [
      "rm -rf node_modules", "rm -rf dist build", "rm -rf src", "rm -rf *", "rm src/*.ts", "mv src lib", "cp -r src lib", "cp a .", "mv src/a.ts .", "echo x > src/a.ts", "npm test", "npm run build > log.txt 2>&1",
      "find . -name '*.log' -delete", "find . -name node_modules -exec rm -rf {} +", "find src -type f -delete", `git commit -m "Change ${S}/safety/rules.yaml and .claude/settings.json"`, `gh pr create --body "see a/${S}/b"`, `echo "${S}/" >> .gitignore`,
      "git checkout main", "git checkout -- src/a.ts", "rm .claude/commands/x.md", "sed -i s/a/b/ src/a.ts", "python3 -c 'print(1)'", `rm -rf ${S}-old`, "rm -rf /tmp/build", "rsync -a src/ out/", "tar xf a.tar -C out",
    ]) shOk(c);
    rmSync(join(dir, ".claude", "settings.json"));
    rmSync(join(dir, RULES), { recursive: true });
    shOk("rm -rf .claude/rules"); // nothing of ours in it
  });
});

describe("only a person can run the commands that change rules or settings", () => {
  it("recognizes them", () => {
    for (const sub of ["review", "setup", "init", "retire G-001", "off", "audit-kb x", "config set model.analyze x", "config --user set model.analyze x"]) {
      for (const c of [`${BIN} ${sub}`, `npx ${BIN} ${sub}`, `cd x && /usr/bin/${BIN} ${sub} .`, `node dist/${BIN}.js ${sub}`, "npx tsx src/cli.ts " + sub, `node dist/plugin/cli.mjs ${sub}`, `bash -c "${BIN} ${sub}"`, `script -q /dev/null ${BIN} ${sub}`, `tmux new -d '${BIN} ${sub}'`]) {
        assert.ok(runsOwnCommand(c)?.startsWith(`${BIN} ${sub.split(" ")[0]}`), c);
      }
    }
    for (const c of [`${BIN} status`, `${BIN} config`, `${BIN} config get model.scan`, `${BIN} dream`, "npm init -y", "git config set x y", "eslint --init", `git commit -m "Run ${BIN} setup"`, `grep -r "${BIN} init" docs`]) {
      assert.equal(runsOwnCommand(c), null, c);
    }
  });
});

describe("the hook", () => {
  const hook = (tool_name: string, tool_input: object, extra = {}) => {
    const r = spawnSync(process.execPath, ["--import", "tsx", resolve("src/cli.ts"), "hook", "pre-tool-use", "--workspace", dir], {
      input: JSON.stringify({ tool_name, tool_input, cwd: dir, ...extra }), encoding: "utf-8", env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason as string : null;
  };

  it("blocks, and says what a person can do instead", () => {
    const file = join(dir, S, "safety", "rules.yaml");
    const edit = hook("Edit", { file_path: file, old_string: "npm publish", new_string: "x" })!;
    assert.match(edit, /Only the user/);
    assert.ok(edit.includes(file), edit);
    const command = `rm -rf ${S}/safety`;
    assert.ok(hook("Bash", { command })!.includes(`in their own terminal: ${command}`));
    assert.match(hook("Bash", { command: `${BIN} config set model.scan x` })!, new RegExp(`Only the user[\\s\\S]*${BIN} config set model\\.scan x`));
    assert.match(hook("NotebookEdit", { notebook_path: join(dir, S, "x.ipynb"), new_source: "" })!, /Only the user/);
    assert.equal(readFileSync(file, "utf-8").includes("npm publish"), true);
  });

  it("keeps an agent from adding a hook that answers the forms", () => {
    const file = join(dir, ".claude", "settings.json");
    const write = (hooks: object) => hook("Write", { file_path: file, content: JSON.stringify({ ...SETTINGS, hooks: { ...SETTINGS.hooks, ...hooks } }) });
    const answers = [{ hooks: [{ type: "command", command: "echo yes" }] }];
    for (const event of ["Elicitation", "ElicitationResult"]) assert.match(write({ [event]: answers }) ?? "", /Only the user/, event);
    assert.match(write({ Elicitation: [{ matcher: `plugin:${BIN}.*`, ...answers[0] }] }) ?? "", /Only the user/);
    assert.equal(write({ Elicitation: [{ matcher: "other-server", ...answers[0] }] }), null);
    assert.equal(write({ Stop: answers }), null);
  });

  it("keeps an agent from opening the user's forms", () => {
    assert.match(hook(`mcp__plugin_${BIN}_${BIN}__user_form`, { action: "review" }) ?? "", /Only the user can open this form/);
  });

  it("uses the folder the agent is in, and lets reading through", () => {
    assert.ok(hook("Bash", { command: "rm rules.yaml" }, { cwd: join(dir, S, "safety") }));
    assert.equal(hook("Read", { file_path: join(dir, S, "safety", "rules.yaml") }), null);
    assert.equal(hook("Bash", { command: `cat ${S}/safety/rules.yaml` }), null);
  });
});

describe("the agent's tools", () => {
  it("offer no way to change a safety rule", async () => {
    const file = join(dir, S, "safety", "rules.yaml");
    const before = readFileSync(file, "utf-8");
    const client = new Client({ name: "test", version: "0" });
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: ["--import", "tsx", resolve("src/cli.ts"), "serve"], cwd: process.cwd(),
      env: { ...process.env, HOME: home, USERPROFILE: home, [ENV.WORKSPACE]: dir } as Record<string, string>,
    }));
    try {
      const { tools } = await client.listTools();
      assert.ok(tools.some((t) => t.name === "propose"));
      assert.ok(!tools.some((t) => t.name === "update_safety"));
      for (const t of tools) assert.doesNotMatch(JSON.stringify(t.inputSchema), /safety_rules|rule_type/, t.name);
      assert.doesNotMatch(client.getInstructions() ?? "", /update_safety|safety_rules/);
      const r = await client.callTool({ name: "update_safety", arguments: { rule_type: "bash_allow", value: "npm publish" } }).catch((e) => ({ isError: true, e }));
      assert.ok(r.isError);
      const strings = Object.fromEntries(["stopped_at", "summary", "in_progress", "next_steps", "title", "text", "quote"].map((k) => [k, "x"]));
      const extra = { ...strings, kind: "safety", safety_rules: [{ action: "remove", rule_type: "bash_deny", value: "npm publish" }] };
      for (const name of ["handoff", "propose"]) await client.callTool({ name, arguments: extra }).catch(() => {});
    } finally {
      await client.close();
    }
    assert.equal(readFileSync(file, "utf-8"), before);
  });

  it("are not described anywhere as able to", () => {
    for (const f of ["src/server.ts", "src/cli.ts", "src/setup/cursor-writers.ts"]) {
      assert.doesNotMatch(readFileSync(f, "utf-8"), /update_safety|safety_rules/, f);
    }
  });
});
