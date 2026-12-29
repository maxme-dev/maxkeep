import { spawnSync } from "node:child_process";

/** AXME Code's commit that MAXME started from. Only the old private repo has it, and that history must never be public. */
export const OLD_BASE = "7ab78f231bd7975c8c7f01c38529bfe5ea0a8b31";

/** Why this repo must not be released, or "" when it is the fresh one. */
export function oldHistory(dir, base = OLD_BASE) {
  const git = (...args) => spawnSync("git", args, { cwd: dir, encoding: "utf-8" });
  const shallow = git("rev-parse", "--is-shallow-repository");
  if (shallow.status !== 0 || shallow.stdout.trim() !== "false") return "the full history of this repo can't be read";
  return git("cat-file", "-e", `${base}^{commit}`).status === 0 ? "this repo holds the old history, with private email addresses on its commits" : "";
}

/** How to get from the old repo to a fresh one with the same name. */
export function freshRepoSteps(version) {
  return `The release starts from a fresh repo that takes over the name maxme-dev/maxme-keep. Make the fresh copy from
the latest code first: one commit, scanned, in its own folder. Then, in this folder:

  gh repo rename maxme-old --repo maxme-dev/maxme-keep
  git remote set-url origin https://github.com/maxme-dev/maxme-old.git

And in the folder with the fresh copy:

  gh repo create maxme-dev/maxme-keep --private --source . --remote origin --push
  npm ci
  node scripts/release.mjs ${version}`;
}

/** The commands that scripts/release.mjs prints for a person to run. The release is the plugin only: nothing goes to npm. */
export function releaseSteps({ version, rehearse, notes, old = false }) {
  const repo = "--repo maxme-dev/maxme-keep";
  return `
${rehearse ? "The rehearsal passed, and nothing was changed here. For the release, after the steps above are settled:" : "Ready. Now, one at a time:"}

${old ? `${freshRepoSteps(version)}\n\nThat last line checks everything again. Then, still in the fresh copy:\n\n` : rehearse ? `  node scripts/release.mjs ${version}\n` : ""}  git switch -c release/${version}
  git add -A && git commit -m "Release ${version}"
  git push -u origin release/${version}
  gh pr create ${repo} --base main --title "Release ${version}" --body-file ${notes}

After that pull request is merged into main, make sure that GitHub doesn't have the old history under this name.
This must say "No commit found". If it says anything else, stop:

  gh api repos/maxme-dev/maxme-keep/commits/${OLD_BASE} --jq .sha

From here on it is public, and can't be taken back.
People can add the marketplace as soon as the repo is public: it reads plugin/ on main.

  git switch main && git pull && npm ci
  gh repo edit maxme-dev/maxme-keep --visibility public --accept-visibility-change-consequences

Then run every test on Linux, macOS and Windows, which is free for a public repo:

  gh workflow run ci.yml ${repo} --ref main
  gh workflow run clean-machine.yml ${repo} --ref main
  gh run list ${repo} --branch main --event workflow_dispatch --limit 2

Repeat the last line until both have finished. Only if both say "success":

  git tag v${version} && git push origin v${version}
  gh release create v${version} ${repo} ${version.includes("-") ? "--prerelease " : ""}--title "MAXME ${version}" --notes-file ${notes}`;
}
