import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import yaml from "js-yaml";

// GitHub's test machines cost money while the repo is private, and macOS costs about ten times what Linux does.
// These tests work out which jobs start, by reading the two expressions the workflows use.
type Run = { private: boolean; event: "push" | "pull_request" | "workflow_dispatch"; base?: string };
type Job = { if?: string; strategy: { matrix: { os: string; claude?: string[] } } };

const load = (file: string) =>
  yaml.load(readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), "utf-8")) as { on: Record<string, { branches?: string[] } | null>; jobs: Record<string, Job> };

/** GitHub's `&&`, `||`, `==`, `!` and quotes mean the same in JavaScript for these expressions. */
const evaluate = (expression: string, run: Run): unknown =>
  new Function("github", "fromJSON", `return (${expression.replace(/^\$\{\{|\}\}$/g, "")})`)(
    { event_name: run.event, base_ref: run.base ?? "", event: { repository: { private: run.private } } }, JSON.parse);

const systems = (file: string, run: Run): string[] => {
  const [job] = Object.values(load(file).jobs);
  if (job.if && !evaluate(job.if, run)) return [];
  return evaluate(job.strategy.matrix.os, run) as string[];
};

const FREE = ["ubuntu-latest", "windows-latest"], ALL = ["ubuntu-latest", "macos-latest", "windows-latest"];

describe("GitHub's test machines", () => {
  for (const file of ["ci.yml", "clean-machine.yml"]) {
    it(`${file}: a private repo starts nothing for everyday work`, () => {
      assert.deepEqual(systems(file, { private: true, event: "pull_request", base: "phase-1" }), []);
      assert.deepEqual(systems(file, { private: true, event: "push" }), []);
    });
    it(`${file}: a private repo tests Linux and Windows for a release and by hand`, () => {
      assert.deepEqual(systems(file, { private: true, event: "pull_request", base: "main" }), FREE);
      assert.deepEqual(systems(file, { private: true, event: "workflow_dispatch" }), FREE);
    });
    it(`${file}: a public repo tests all three systems`, () => {
      assert.deepEqual(systems(file, { private: false, event: "pull_request", base: "main" }), ALL);
      assert.deepEqual(systems(file, { private: false, event: "workflow_dispatch" }), ALL);
    });
    it(`${file}: can be started by hand, and a newer push stops the older run`, () => {
      const w = load(file) as ReturnType<typeof load> & { concurrency?: { "cancel-in-progress"?: boolean } };
      assert.ok("workflow_dispatch" in w.on);
      assert.equal(w.concurrency?.["cancel-in-progress"], true);
    });
  }
  it("ci.yml: a public repo tests every pull request, and a branch with one isn't tested twice", () => {
    assert.deepEqual(systems("ci.yml", { private: false, event: "pull_request", base: "phase-1" }), ALL);
    assert.deepEqual(load("ci.yml").on.push?.branches, ["main", "phase-*"]);
  });
});
