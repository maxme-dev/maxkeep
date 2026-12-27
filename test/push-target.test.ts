import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkCommand, defaultRules } from "../src/storage/safety.js";

let root = "", main = "", feat = "", plain = "";
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" });

before(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "push here-")));
  [main, feat, plain] = [join(root, "main"), join(root, "feat"), join(root, "plain")];
  mkdirSync(plain);
  git(root, "init", "-q", "--bare", "remote.git");
  git(root, "init", "-q", "-b", "main", "main");
  writeFileSync(join(main, "notes"), "x");
  git(main, "add", ".");
  git(main, "commit", "-qm", "x");
  git(main, "remote", "add", "origin", join(root, "remote.git"));
  git(main, "push", "-qu", "origin", "main");
  git(main, "branch", "fix");
  git(main, "worktree", "add", "-q", "-b", "feat", feat);
});
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const answer = (command: string, cwd: string, rules = defaultRules()) => {
  const v = checkCommand(rules, command, { cwd });
  return v.allowed ? "allow" : v.ask ? "ask" : "block";
};

describe("a push that doesn't name its branch", () => {
  it("is blocked while a protected branch is checked out", () => {
    for (const c of [
      "git push", "git push origin", "git push -u origin HEAD", "git push origin @", "git push --follow-tags", "git -c a.b=c push", "npm test && git push", "git commit -am x; git push",
      "git checkout notes && git push", "git checkout -- notes && git push", "git switch -c a && git switch main && git push", `cd ${JSON.stringify(plain)} && cd ../main && git push`,
    ]) assert.equal(answer(c, main), "block", c);
    for (const c of ["git -C ../main push", "cd ../main && git push", "git -C .. -C main push", "git checkout main && git push", "git switch main && git push"]) assert.equal(answer(c, feat), "block", c);
  });

  it("is allowed on another branch, also one made in the same command", () => {
    for (const c of ["git push", "git push -u origin HEAD", "git -C ../plain push"]) assert.equal(answer(c, feat), "allow", c);
    for (const c of [
      "git checkout -b new && git push -u origin HEAD", "git switch -c new && git commit -m x && git push", "git switch --create=new && git push", "git checkout fix && git push",
      "git push origin fix", "git push origin main:fix", "git push --tags", "git push --dry-run", "git push -n", "git -C ../feat push", "cd ../feat && git push", "git switch --detach main && git push", "git status",
    ]) assert.equal(answer(c, main), "allow", c);
    assert.equal(answer("git push", plain), "allow", "not a repo, so nothing can be pushed");
  });

  it("is blocked when it pushes every branch", () => {
    for (const c of ["git push --all", "git push origin --branches", "git push origin :", "git push origin 'refs/heads/*'", "git push origin 'refs/heads/*:refs/heads/*'"]) assert.equal(answer(c, feat), "block", c);
    assert.equal(answer("git push origin 'refs/tags/*'", feat), "allow");
  });

  it("follows git's own settings for where a push goes", () => {
    git(feat, "config", "push.default", "upstream");
    git(feat, "branch", "-q", "--set-upstream-to=origin/main", "feat");
    assert.equal(answer("git push", feat), "block");
    git(feat, "config", "--unset", "push.default");
    git(feat, "branch", "-q", "--unset-upstream", "feat");
    assert.equal(answer("git push", feat), "allow");
  });

  it("asks when it can't tell the folder, and leaves it alone when main may be pushed", () => {
    assert.equal(answer("cd $SOMEWHERE && git push", feat), "ask");
    assert.equal(answer("cd $SOMEWHERE && git push && git push --force", feat), "block");
    const open = defaultRules();
    open.git.allowDirectPushToMain = true;
    assert.equal(answer("git push", main, open), "allow");
  });
});
