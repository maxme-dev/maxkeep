import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BIN, GATE_MARKER, PRODUCT, STORAGE_DIR } from "../src/brand.js";
import { readConfig, setConfig } from "../src/storage/config.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseGateMarker, checkGit } from "../src/storage/safety.js";
import type { SafetyRules } from "../src/storage/safety.js";
import { makeStorage } from "./storage-helper.js";

const defaultRules: SafetyRules = {
  git: { protectedBranches: ["main", "master"], allowForcePush: false, allowDirectPushToMain: false },
  bash: { deniedPrefixes: [], deniedCommands: [] },
  filesystem: { deniedPaths: [] },
};

/** checkGit with `commit_tag: true`. */
const checkTagged = (rules: SafetyRules, command: string) => checkGit(rules, command, { commitTag: true, cwd: tmpdir() });

// ===== parseGateMarker =====

describe("parseAxmeGate", () => {
  it("parses valid gate metadata", () => {
    const result = parseGateMarker(`git commit -m "fix" ${GATE_MARKER} pr=37 repo=AxmeAI/axme-code`);
    assert.deepEqual(result, { pr: "37", repo: "AxmeAI/axme-code" });
  });

  it("parses pr=none", () => {
    const result = parseGateMarker(`git commit -m "init" ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.deepEqual(result, { pr: "none", repo: "AxmeAI/axme-code" });
  });

  it("returns null for no gate marker", () => {
    assert.equal(parseGateMarker('git commit -m "fix"'), null);
  });

  it("returns null for incomplete gate (missing repo)", () => {
    assert.equal(parseGateMarker(`git commit -m "fix" ${GATE_MARKER} pr=37`), null);
  });

  it("returns null for incomplete gate (missing pr)", () => {
    assert.equal(parseGateMarker(`git commit -m "fix" ${GATE_MARKER} repo=AxmeAI/axme-code`), null);
  });

  it("works with git push", () => {
    const result = parseGateMarker(`git push -u origin feat/xxx ${GATE_MARKER} pr=42 repo=AxmeAI/axme-cli`);
    assert.deepEqual(result, { pr: "42", repo: "AxmeAI/axme-cli" });
  });

  it("works with git -C path", () => {
    const result = parseGateMarker(`git -C /path/to/repo commit -m "msg" ${GATE_MARKER} pr=10 repo=AxmeAI/test`);
    assert.deepEqual(result, { pr: "10", repo: "AxmeAI/test" });
  });

  it("parses with reversed key order (repo before pr)", () => {
    const result = parseGateMarker(`git commit -m "x" ${GATE_MARKER} repo=AxmeAI/axme-code pr=55`);
    assert.deepEqual(result, { pr: "55", repo: "AxmeAI/axme-code" });
  });

  it("parses large PR numbers", () => {
    const result = parseGateMarker(`git commit -m "x" ${GATE_MARKER} pr=9999 repo=AxmeAI/axme-code`);
    assert.deepEqual(result, { pr: "9999", repo: "AxmeAI/axme-code" });
  });

  it(`returns null for empty ${GATE_MARKER} marker`, () => {
    assert.equal(parseGateMarker(`git commit -m "fix" ${GATE_MARKER}`), null);
  });

  it(`returns null for ${GATE_MARKER} with random text`, () => {
    assert.equal(parseGateMarker(`git commit -m "fix" ${GATE_MARKER} something=else`), null);
  });

  it(`does not match plain # ${BIN} (no !)`, () => {
    assert.equal(parseGateMarker(`git commit -m "fix" # ${BIN} pr=37 repo=X/Y`), null);
  });

  it(`does not match #!${PRODUCT} (case sensitive)`, () => {
    assert.equal(parseGateMarker(`git commit -m "fix" #!${PRODUCT} pr=37 repo=X/Y`), null);
  });

  it(`uses LAST ${GATE_MARKER} when commit message also contains ${GATE_MARKER}`, () => {
    const cmd = `git commit -m "refactor: remove code after ${GATE_MARKER} gate change" ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`;
    const result = parseGateMarker(cmd);
    assert.deepEqual(result, { pr: "none", repo: "AxmeAI/axme-code" });
  });

  it(`uses last ${GATE_MARKER} in HEREDOC commit with ${GATE_MARKER} in body`, () => {
    const cmd = `git commit -m "$(cat <<'EOF'\ndead code after ${GATE_MARKER} gate\nEOF\n)" ${GATE_MARKER} pr=42 repo=AxmeAI/test`;
    const result = parseGateMarker(cmd);
    assert.deepEqual(result, { pr: "42", repo: "AxmeAI/test" });
  });

  // --- B-008 regression: greedy \S+ used to swallow the closing quote ---

  it("strips trailing closing quote when marker is inside -m \"...\" string", () => {
    // This is the B-008 reproducer: marker placed INSIDE the quoted message.
    const cmd = `git commit -m "fix: blah ${GATE_MARKER} pr=6 repo=AxmeAI/axme-blog"`;
    const result = parseGateMarker(cmd);
    assert.deepEqual(result, { pr: "6", repo: "AxmeAI/axme-blog" });
  });

  it("strips trailing single quote", () => {
    const cmd = `git commit -m 'fix ${GATE_MARKER} pr=6 repo=AxmeAI/axme-blog'`;
    const result = parseGateMarker(cmd);
    assert.deepEqual(result, { pr: "6", repo: "AxmeAI/axme-blog" });
  });

  it("strips trailing backtick", () => {
    const cmd = `git commit -m \`fix ${GATE_MARKER} pr=6 repo=AxmeAI/axme-blog\``;
    const result = parseGateMarker(cmd);
    assert.deepEqual(result, { pr: "6", repo: "AxmeAI/axme-blog" });
  });

  it("strips trailing punctuation like ) and ,", () => {
    const cmd1 = `git commit -m "$(echo fix ${GATE_MARKER} pr=6 repo=AxmeAI/axme-blog)"`;
    assert.deepEqual(parseGateMarker(cmd1), { pr: "6", repo: "AxmeAI/axme-blog" });
    const cmd2 = `git commit -m "fix ${GATE_MARKER} pr=6 repo=AxmeAI/axme-blog,"`;
    assert.deepEqual(parseGateMarker(cmd2), { pr: "6", repo: "AxmeAI/axme-blog" });
  });

  it("returns null when stripping leaves an empty value", () => {
    // pr=" — value is just a quote, after strip nothing left.
    const cmd = `git commit -m "x ${GATE_MARKER} pr=" repo=AxmeAI/x"`;
    assert.equal(parseGateMarker(cmd), null);
  });
});

// ===== checkGit - gate enforcement =====

describe(`checkGit - gate blocks commit/push without ${GATE_MARKER}`, () => {
  it("blocks git commit without gate", () => {
    const v = checkTagged(defaultRules, 'git commit -m "test"');
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes(GATE_MARKER));
    assert.ok(v.reason!.includes("BLOCKED"));
  });

  it("blocks git push without gate", () => {
    const v = checkTagged(defaultRules, "git push origin feat/xxx");
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes(GATE_MARKER));
  });

  it("blocks git push -u without gate", () => {
    const v = checkTagged(defaultRules, "git push -u origin feat/xxx");
    assert.equal(v.allowed, false);
  });

  it("blocks git commit --amend without gate", () => {
    const v = checkTagged(defaultRules, "git commit --amend --no-edit");
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes(GATE_MARKER));
  });

  it("blocks bare git push without gate", () => {
    const v = checkTagged(defaultRules, "git push");
    assert.equal(v.allowed, false);
  });

  it("block message includes format instruction", () => {
    const v = checkTagged(defaultRules, 'git commit -m "x"');
    assert.ok(v.reason!.includes("pr=<PR_NUMBER|none>"));
    assert.ok(v.reason!.includes("repo=<OWNER/REPO>"));
  });
});

// ===== checkGit - gate allows valid metadata =====

describe("checkGit - gate allows valid metadata", () => {
  it("allows git commit with pr=none", () => {
    const v = checkTagged(defaultRules, `git commit -m "init" ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, true);
  });

  it("allows git push with pr=none", () => {
    const v = checkTagged(defaultRules, `git push -u origin feat/xxx ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, true);
  });

  it("allows git commit --amend with pr=none", () => {
    const v = checkTagged(defaultRules, `git commit --amend --no-edit ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, true);
  });

  it("allows bare git push with pr=none", () => {
    const v = checkTagged(defaultRules, `git push ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, true);
  });

  it("allows with reversed key order", () => {
    const v = checkTagged(defaultRules, `git commit -m "x" ${GATE_MARKER} repo=AxmeAI/axme-code pr=none`);
    assert.equal(v.allowed, true);
  });
});

// ===== checkGit - gate validation =====

describe("checkGit - gate validation errors", () => {
  it("blocks invalid PR number", () => {
    const v = checkTagged(defaultRules, `git commit -m "x" ${GATE_MARKER} pr=abc repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes("Invalid PR number"));
  });

  it("blocks negative PR number", () => {
    const v = checkTagged(defaultRules, `git commit -m "x" ${GATE_MARKER} pr=-1 repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
  });

  it("blocks zero PR number", () => {
    const v = checkTagged(defaultRules, `git commit -m "x" ${GATE_MARKER} pr=0 repo=AxmeAI/axme-code`);
    // 0 is technically parseable as a number but not a valid PR
    // isPrMerged will be called - it will fail on gh and block (fail-closed)
    // This tests the gh error path
    assert.equal(v.allowed, false);
  });

  it("blocks incomplete gate (only pr)", () => {
    const v = checkTagged(defaultRules, `git commit -m "x" ${GATE_MARKER} pr=37`);
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes(GATE_MARKER));
  });

  it("blocks incomplete gate (only repo)", () => {
    const v = checkTagged(defaultRules, `git commit -m "x" ${GATE_MARKER} repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
  });
});

// ===== checkGit - commands that DON'T need gate =====

describe("checkGit - commands not requiring gate", () => {
  const safeCommands = [
    "git add src/file.ts",
    "git add .",
    "git add -A",
    "git status",
    "git status -sb",
    "git branch --show-current",
    "git branch -a",
    "git diff --stat",
    "git diff HEAD",
    "git log --oneline -5",
    "git log --graph",
    "git fetch origin",
    "git fetch --all",
    "git pull --ff-only",
    "git checkout main",
    "git checkout -b feat/new",
    "git switch main",
    "git stash",
    "git stash pop",
    "git merge --no-ff feat/x",
    "git rebase main",
    // "git tag v1.0.0" - now blocked by D-028 (tested separately)
    "git remote -v",
    "git rev-parse HEAD",
    "git cherry-pick abc123",
    "git rm file.txt",
    "git mv old.ts new.ts",
    "git show HEAD",
    "git describe --tags",
    "git clean -n",
  ];

  for (const cmd of safeCommands) {
    it(`allows: ${cmd}`, () => {
      const v = checkTagged(defaultRules, cmd);
      assert.equal(v.allowed, true, `${cmd} should be allowed without gate`);
    });
  }
});

// ===== checkGit - other safety checks still work with gate =====

describe("checkGit - other safety checks with gate present", () => {
  it("still blocks force push -f even with valid gate", () => {
    const v = checkTagged(defaultRules, `git push -f origin feat/x ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes("Force push"));
  });

  it("still blocks force push --force even with valid gate", () => {
    const v = checkTagged(defaultRules, `git push --force origin feat/x ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes("Force push"));
  });

  it("still blocks --force-with-lease even with valid gate", () => {
    const v = checkTagged(defaultRules, `git push --force-with-lease origin feat/x ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
  });

  it("still blocks +refspec force push with gate", () => {
    const v = checkTagged(defaultRules, `git push origin +feat/x ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
  });

  it("still blocks direct push to main with gate", () => {
    const v = checkTagged(defaultRules, `git push origin main ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes("Direct push to main"));
  });

  it("still blocks direct push to master with gate", () => {
    const v = checkTagged(defaultRules, `git push origin master ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
  });

  it("still blocks HEAD:main refspec with gate", () => {
    const v = checkTagged(defaultRules, `git push origin HEAD:main ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
  });

  it("still blocks git reset --hard with gate", () => {
    const v = checkTagged(defaultRules, `git reset --hard HEAD ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes("reset --hard"));
  });

  it("does not false-positive on branch names containing -f", () => {
    const v = checkTagged(defaultRules, `git push origin feat/my-fixes ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, true);
  });

  it("does not false-positive on branch names containing main", () => {
    const v = checkTagged(defaultRules, `git push origin feat/main-refactor ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, true);
  });
});

// ===== checkGit - git -C prefix =====

describe("checkGit - git -C prefix", () => {
  it("allows commit with -C and gate", () => {
    const v = checkTagged(defaultRules, `git -C /home/user/repo commit -m "fix" ${GATE_MARKER} pr=none repo=AxmeAI/test`);
    assert.equal(v.allowed, true);
  });

  it("blocks commit with -C but no gate", () => {
    const v = checkTagged(defaultRules, 'git -C /home/user/repo commit -m "fix"');
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes(GATE_MARKER));
  });

  it("allows push with -C and gate", () => {
    const v = checkTagged(defaultRules, `git -C /repo push origin feat/x ${GATE_MARKER} pr=5 repo=AxmeAI/test`);
    // PR 5 check would call gh - which will fail in test env -> fail-closed
    assert.equal(v.allowed, false); // gh not available -> blocked
  });

  it("blocks force push with -C even with gate", () => {
    const v = checkTagged(defaultRules, `git -C /repo push --force origin feat/x ${GATE_MARKER} pr=none repo=AxmeAI/test`);
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes("Force push"));
  });
});

// ===== checkGit - HEREDOC commit messages =====

describe("checkGit - HEREDOC and complex commit messages", () => {
  it("handles commit with HEREDOC-style message and gate", () => {
    const cmd = `git commit -m "$(cat <<'EOF'\nMultiline message\nEOF\n)" ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`;
    const v = checkTagged(defaultRules, cmd);
    assert.equal(v.allowed, true);
  });

  it("handles commit message containing special characters", () => {
    const v = checkTagged(defaultRules, `git commit -m "fix: handle \"edge\" case" ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, true);
  });

  it("handles commit message with backticks", () => {
    const v = checkTagged(defaultRules, `git commit -m "fix: use \`async\`" ${GATE_MARKER} pr=none repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, true);
  });
});

// ===== checkGit - real PR verification (live gh call) =====

describe("checkGit - live PR verification", () => {
  it("blocks commit referencing a merged PR (PR #36 is merged)", () => {
    const v = checkTagged(defaultRules, `git commit -m "x" ${GATE_MARKER} pr=36 repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes("merged") || v.reason!.includes("BLOCKED") || v.reason!.includes("Cannot verify"));
  });

  it("blocks commit referencing another merged PR (PR #38 is merged)", () => {
    const v = checkTagged(defaultRules, `git commit -m "x" ${GATE_MARKER} pr=38 repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
  });

  it("blocks commit referencing nonexistent PR (fail-closed on gh error)", () => {
    const v = checkTagged(defaultRules, `git commit -m "x" ${GATE_MARKER} pr=999999 repo=AxmeAI/axme-code`);
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes("Cannot verify") || v.reason!.includes("gh CLI error"));
  });

  it("blocks commit referencing nonexistent repo (fail-closed on gh error)", () => {
    const v = checkTagged(defaultRules, `git commit -m "x" ${GATE_MARKER} pr=1 repo=nonexistent/repo-xyz`);
    assert.equal(v.allowed, false);
  });
});

// ===== commit_tag off, the default =====

describe("checkGit without the commit tag", () => {
  it("asks for no tag", () => {
    const v = checkGit(defaultRules, 'git commit -m "x"');
    assert.equal(v.allowed, true);
  });

  it("still enforces force push", () => {
    const v = checkGit(defaultRules, "git push --force origin feat/x");
    assert.equal(v.allowed, false);
  });

  it("still enforces direct-to-main", () => {
    const v = checkGit(defaultRules, "git push origin main");
    assert.equal(v.allowed, false);
  });

  it("asks before git tag", () => {
    const v = checkGit(defaultRules, "git tag v1.0.0");
    assert.equal(!v.allowed && v.ask, true);
  });
});

// ===== checkGit - git tag blocked =====

describe("checkGit - git tag never passes by itself (D-028)", () => {
  it("blocks git tag v1.0.0", () => {
    const v = checkTagged(defaultRules, "git tag v1.0.0");
    assert.equal(v.allowed, false);
    assert.ok(v.reason!.includes("tag"));
    assert.ok(v.reason!.includes("publish"));
  });

  it("blocks git tag -a v1.0.0", () => {
    const v = checkTagged(defaultRules, 'git tag -a v1.0.0 -m "release"');
    assert.equal(v.allowed, false);
  });

  it("blocks git tag with message", () => {
    const v = checkTagged(defaultRules, 'git tag -m "Release v2" v2.0.0');
    assert.equal(v.allowed, false);
  });

  it("blocks git tag --delete (still a tag operation)", () => {
    const v = checkTagged(defaultRules, "git tag --delete v1.0.0");
    assert.equal(v.allowed, false);
  });

  it("allows git tag -l, which only lists", () => {
    assert.equal(checkTagged(defaultRules, "git tag -l").allowed, true);
  });

  it("blocks git -C path tag", () => {
    const v = checkTagged(defaultRules, "git -C /repo tag v1.0.0");
    assert.equal(v.allowed, false);
  });
});

// ===== The setting =====

describe("commit_tag setting", () => {
  const inHome = (user: string, project: string, fn: (dir: string) => void) => {
    const home = mkdtempSync(join(tmpdir(), "tag-"));
    // Windows keeps the home folder in USERPROFILE.
    const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
    Object.assign(process.env, { HOME: home, USERPROFILE: home });
    try {
      const dir = join(home, "project");
      for (const [base, text] of [[home, user], [dir, project]]) {
        mkdirSync(join(base, STORAGE_DIR), { recursive: true });
        writeFileSync(join(base, STORAGE_DIR, "config.yaml"), text);
      }
      makeStorage(dir);
      fn(dir);
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      rmSync(home, { recursive: true, force: true });
    }
  };
  const hook = (dir: string, command: string) => spawnSync(process.execPath,
    ["--import", "tsx", "src/cli.ts", "hook", "pre-tool-use", "--workspace", dir],
    { input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }), encoding: "utf-8" }).stdout;

  it("is off unless asked for", () => inHome("", "", (dir) => {
    assert.equal(readConfig(dir).commitTag, false);
    assert.equal(hook(dir, 'git commit -m "x"'), "");
  }));

  it("can be turned on by a project, and the hook then says what to add", () => inHome("", "commit_tag: true\n", (dir) => {
    assert.ok(hook(dir, 'git commit -m "x"').includes(`${GATE_MARKER} pr=`));
    assert.equal(hook(dir, `git commit -m "x" ${GATE_MARKER} pr=none repo=o/r`), "");
  }));

  it("cannot be turned off by a project when the user wants it", () => inHome("commit_tag: true\n", "commit_tag: false\n", (dir) => {
    assert.equal(readConfig(dir).commitTag, true);
    assert.throws(() => setConfig("project", dir, "commit_tag", "false"), /cannot loosen/);
  }));

  it("never passes the tag's values to a shell", () => {
    const dir = mkdtempSync(join(tmpdir(), "inject-"));
    try {
      const proof = join(dir, "ran");
      for (const repo of [`$(touch\${IFS}${proof})`, `o/r;touch\${IFS}${proof}`, "--web"]) {
        assert.equal(checkTagged(defaultRules, `git commit -m x ${GATE_MARKER} pr=1 repo=${repo}`).allowed, false);
      }
      assert.equal(existsSync(proof), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
