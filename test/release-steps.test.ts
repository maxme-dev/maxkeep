import { describe, it } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error a plain script without types
import { freshRepoSteps, OLD_BASE, oldHistory, releaseSteps } from "../scripts/release-steps.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const steps = (version: string, rehearse = false): string => releaseSteps({ version, rehearse, notes: `release-notes/${version}.md` });

describe("the commands a person runs for a release", () => {
  it("publish the plugin only, not an npm package", () => {
    assert.doesNotMatch(steps("0.7.0-beta.1"), /npm (publish|login)/);
  });
  it("run every GitHub test after the repo is public and before the tag", () => {
    const text = steps("0.7.0-beta.1");
    const at = ["--visibility public", "gh workflow run ci.yml", "gh workflow run clean-machine.yml", "gh run list", "git tag v0.7.0-beta.1", "gh release create"].map((s) => text.indexOf(s));
    assert.ok(!at.includes(-1), `a step is missing: ${at}`);
    assert.deepEqual(at, [...at].sort((a, b) => a - b));
  });
  it("mark only a beta as a prerelease", () => {
    assert.match(steps("0.7.0-beta.1"), /--prerelease/);
    assert.doesNotMatch(steps("0.7.0"), /--prerelease/);
  });
  it("start with the real run after a rehearsal", () => {
    assert.match(steps("0.7.0", true), /node scripts\/release\.mjs 0\.7\.0\n/);
    assert.doesNotMatch(steps("0.7.0"), /node scripts\/release\.mjs/);
  });
});

describe("the old history stays private", () => {
  const inRepo = (check: (git: (...args: string[]) => string, dir: string) => void) => {
    const dir = mkdtempSync(join(tmpdir(), "release-history-"));
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir, encoding: "utf-8" }).trim();
    try {
      git("init", "-q");
      git("commit", "-q", "--allow-empty", "-m", "one");
      check(git, dir);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };

  it("a fresh repo may be released, also with later commits", () => inRepo((git, dir) => {
    git("commit", "-q", "--allow-empty", "-m", "two");
    assert.equal(oldHistory(dir), "");
  }));
  it("a repo that holds the old history may not, whatever branch is checked out", () => inRepo((git, dir) => {
    const old = git("rev-parse", "HEAD");
    git("switch", "-q", "--orphan", "clean");
    git("commit", "-q", "--allow-empty", "-m", "looks fresh");
    assert.match(oldHistory(dir, old), /old history/);
  }));
  it("a shallow clone or a folder without git may not, because its history can't be read", () => inRepo((git, dir) => {
    git("commit", "-q", "--allow-empty", "-m", "two");
    const clone = join(dir, "clone");
    git("clone", "-q", "--depth", "1", pathToFileURL(dir).href, clone);
    assert.match(oldHistory(clone), /can't be read/);
    assert.match(oldHistory(join(dir, "missing")), /can't be read/);
  }));
  it("the way out renames the old repo before the fresh one takes its name", () => {
    const text: string = freshRepoSteps("0.7.0-beta.1");
    const at = ["gh repo rename", "git remote set-url origin", "gh repo create maxme-dev/maxme-keep --private", "node scripts/release.mjs 0.7.0-beta.1"].map((s) => text.indexOf(s));
    assert.ok(!at.includes(-1), `a step is missing: ${at}`);
    assert.deepEqual(at, [...at].sort((a, b) => a - b));
    assert.doesNotMatch(text, /visibility/);
  });
  it("GitHub's copy is checked for it just before the repo becomes public", () => {
    const text = steps("0.7.0-beta.1");
    const check = text.indexOf(`gh api repos/maxme-dev/maxme-keep/commits/${OLD_BASE}`);
    assert.ok(check > 0 && check < text.indexOf("--visibility public"));
  });
  it("a rehearsal shows the fresh repo first", () => {
    const text: string = releaseSteps({ version: "0.7.0", rehearse: true, notes: "n", old: true });
    const first = text.indexOf("gh repo rename");
    assert.ok(first > 0 && first < text.indexOf("git switch -c release/0.7.0"));
  });
});
