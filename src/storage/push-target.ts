/** Which branch a `git push` goes to when the command doesn't name one. */

import { execFileSync } from "node:child_process";

/** Git's answer, or null when it has none. Throws if git doesn't answer at all. */
function git(dir: string, args: string[]): string | null {
  try {
    return execFileSync("git", ["-C", dir, ...args], { encoding: "utf-8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch (err) {
    if (typeof (err as { status?: unknown }).status === "number") return null; // no repo, no branch, no upstream
    throw new Error("git didn't say which branch is the current one, so this push can't be checked");
  }
}

/**
 * The current branch per folder, through one command line: in
 * `git switch -c fix && git push` it is `fix`.
 */
export class Branches {
  private readonly switched = new Map<string, string | null>();

  /** Call this for every git command, in order. */
  follow(dir: string, sub: string, args: string[]): void {
    if (sub !== "checkout" && sub !== "switch") return;
    const made = args.findIndex((a) => /^-[bBcC]$|^--(?:create|force-create|orphan)$/.test(a));
    const inOne = args.map((a) => /^--(?:create|force-create|orphan)=(.+)$/.exec(a)?.[1]).find(Boolean);
    if (made >= 0 || inOne) { this.switched.set(dir, inOne ?? args[made + 1] ?? null); return; }
    if (args.includes("--")) return; // files
    const names = args.filter((a) => a === "-" || !a.startsWith("-"));
    if (names.length !== 1) return;
    const name = names[0] === "-" ? git(dir, ["rev-parse", "--abbrev-ref", "@{-1}"]) : names[0];
    if (args.includes("--detach") || args.includes("-d")) this.switched.set(dir, null);
    // `git checkout x` can also mean the file x.
    else if (name && (sub === "switch" || git(dir, ["for-each-ref", "--format=%(refname)", `refs/heads/${name}`, `refs/remotes/*/${name}`]))) this.switched.set(dir, name);
  }

  /** The branch that is checked out, or null for none. */
  current(dir: string): string | null {
    return this.switched.has(dir) ? this.switched.get(dir)! : git(dir, ["symbolic-ref", "--short", "-q", "HEAD"]);
  }

  /** Where a push without a branch name goes: git's settings can send it to one with another name. */
  pushedTo(dir: string): string | null {
    const branch = this.current(dir);
    if (!branch) return null;
    const ref = git(dir, ["rev-parse", "--symbolic-full-name", `${branch}@{push}`]);
    return /^refs\/remotes\/[^/]+\/(.+)$/.exec(ref ?? "")?.[1] ?? branch;
  }
}
