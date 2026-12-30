# Changelog

## Unreleased

### Added

- `/maxkeep:handoff` writes a note about where you stopped. In a new session, "continue"
  is enough. In Codex and Cursor, write `maxkeep handoff`.
- A new session is told which day the note is from, so that an old one doesn't look current.
  Codex and Cursor sessions are now told that there is a note. Before, they weren't.
- "Continue" also works if you just closed the window. When the last session changed files
  and left no note, Claude reads the end of that session, once you want to continue.
- A daily reminder. At the start of a session, one line says how many suggestions and
  finished sessions wait, at most once a day in each project. `/maxkeep:reminders` turns it off.

### Changed

- After a form, such as the one of `/maxkeep:start`, the outcome now comes as a normal reply
  from Claude. Before, Claude Code showed it under "A hook blocked your prompt" with a warning
  sign, which looked like a failed install. What you choose in the form still goes straight to
  the plugin. Claude gets only the outcome, and passing it on uses a little of your Claude
  limit.

### Fixed

- The plugin has no `bin` folder any more. Claude on the web and Cowork refuse to install a
  plugin that has one. Inside Claude Code, Claude can no longer run `maxkeep` as a bare
  command in its shell; the `/maxkeep:` commands and the line with `node` work as before.
- Of the older notes, the five newest stay. Before, a random ID decided, so the newest copy
  could be deleted. The current note was never affected.
- A note has the day on your computer's clock. Before, it could be the next day's.

## [0.7.0-beta.2] - 2026-12-30

- **MAXME Keep is now MaxKeep.** To move over, type `/plugin marketplace update maxme` in
  Claude Code, then `/reload-plugins`. Without the second line, the first session after an
  update can run without the plugin, and so without the safety gate. Three things change:
  - The commands start with `/maxkeep:`, so `/maxme:review` is now `/maxkeep:review`. The old
    ones stop working.
  - The install name is `maxkeep@maxme`. In a terminal the command is `maxkeep`, and `maxme`
    still works there.
  - If you allowed one of the plugin's tools yourself, such as
    `mcp__plugin_maxme_maxme__recall`, allow it again under
    `mcp__plugin_maxkeep_maxkeep__recall`.

  Your rules, settings and the folders they are in, `.maxme/` and `.claude/rules/maxme/`,
  stay as they are.

- New licence: the Sustainable Use License instead of MIT. MaxKeep stays free to use,
  also at work, but nobody may sell it. The parts from AXME Code and everything published
  before this change stay under MIT.
- The repo is now `maxme-dev/maxkeep`. The old addresses forward to it, also in the install
  line, so you don't need to do anything.
- The marketplace also offers [MaxWatch](https://github.com/maxme-dev/maxwatch), a
  separate plugin.

### Added

- **Approving no longer needs a terminal** in the Claude app. `/maxkeep:review` opens
  one short form with a list for each kind of proposal, so that you can accept new rules
  together or go through them one by one. No choice is filled in for you.
  `/maxkeep:start` and `/maxkeep:off` ask in a form too. New are `/maxkeep:retire` and
  `/maxkeep:personal`. The answers go straight to the plugin and never through Claude.
  The terminal commands still work, and the terminal version of Claude Code, which cuts
  off long forms, still gives you the line for the review.
- The gate blocks Claude from opening these forms or answering them for you.
- **Rules without asking, if you want.** After `/maxkeep:automatic`, rules that Claude
  suggests while you work are added when plain code finds your own words behind them and
  no reason to ask. A rule that says more than you did always asks, and so does one from
  a script. The next session shows them (in the Claude app, Claude tells you in its first
  reply), and `/maxkeep:review` lets you approve, change or remove each one. Safety rules
  and changes to rules you have always ask. It goes back to asking when you keep less
  than 75% of the last 20. It is off by default.
- **First steps towards Codex and Cursor** (Cursor's product is now called Grok Build).
  The same plugin sees which app it runs in. In Codex, the gate checks commands and
  file changes, your approved rules are given at the start of a session, and `recall`,
  `propose` and `handoff` work. Type `maxkeep start` or `maxkeep review` there, and a form opens.
  Codex can't open one by itself, or turn the plugin off in its own settings file.
  `/maxkeep:dream` in Claude Code also reads the project's Codex sessions, and sends them to
  Anthropic like its own. It was tried in Codex 0.180 with a stand-in for the model. The
  part for Cursor follows its documentation and has not been tried in the app. See the
  [guide](GUIDE.md#codex-and-cursor).
- The review points out a proposal that `CLAUDE.md`, Claude's own memory or AXME Code's
  notes already seem to say.

### Fixed

- Cursor can load Claude Code plugins by itself, but calls its shell by another name. The
  gate let every command through there without a word. Now it knows that name.
  This was tested with messages in Cursor's format, not in the app.
- In Cursor, the gate now answers when a command is fine. Cursor takes silence for a
  failed check, so after `maxkeep init --ide=cursor` it would have blocked every command.
  That setup now also starts the tools with full paths, so an app opened from the Dock
  finds them.
- The review no longer offers to replace a rule only because it shares two common words
  with the proposal.
- The plugin's server finishes sending its last answer before it stops. On a Mac, a long
  one could be cut off if the connection closed at that moment.
- In the terminal, `r` rejects a proposal and nothing else. Replacing a rule is now `p`.

- `maxkeep log` also shows the rules that loaded at the start of a session in script
  mode (`claude -p`). There, Claude Code can load them before it runs the plugin's
  hooks. They are added when the session ends, from the file that Claude Code keeps
  about it, so not with `--no-session-persistence`.

## [0.7.0-beta.1] - 2026-12-26

First version of MAXME. It is built from AXME Code at commit 7ab78f2 (v0.6.3 plus
five commits), and the entries below are the changes since then. For earlier
versions, see [AXME Code's changelog](https://github.com/AxmeAI/axme-code/blob/7ab78f231bd7975c8c7f01c38529bfe5ea0a8b31/CHANGELOG.md).

### Added

- The plugin's README says what each hook, tool and agent runs, reads, keeps and
  sends, with three examples to try. `PRIVACY.md` sums up the data side, and
  `THIRD-PARTY.md` in the plugin has the licences of the libraries in it.
- Every tool has a title and says whether it only reads, adds or replaces.
- The published plugin no longer contains the code that signs in or starts a model.
  It never used it. Its files are also split, so each can be read and scanned.
- `maxme import echomem <export.json>` proposes the preferences and lessons in an
  EchoMem export, for you to approve. The rest is kept in a copy that `recall`
  searches when asked about all projects. It runs a model, so it needs a build from
  source.
- `recall` can search past sessions: this project's by default, all projects when
  asked. It reads the files Claude Code keeps and searches only what you and Claude
  wrote, without secrets and `<private>` text. Results are marked as history, with
  the date, and an id to read on from. The setting `history.skip` leaves folders
  out completely.
- Preferences and lessons work in every project. Accepted ones are entries in
  `~/.maxme/` with ids such as `P-001` and `L-001`, and never go into a repo.
  `maxme personal on` lets Claude Code load them, `maxme personal off` stops that,
  and they are off until you turn them on. When you accept one, you choose whether
  it loads in every session or only through `recall`. Those for every session get
  2,000 characters together, next to a project's 10,000. They show up in
  `maxme rules`, and `maxme retire` takes one out. What an earlier version put on
  the list `accepted-personal.jsonl` comes back once as proposals, in
  `maxme personal review`.
- `scripts/release.mjs` prepares a release, checks it and prints the commands that
  a person runs. With `--rehearse` it does so in a temporary copy.
  The release is the plugin only, and all tests run on GitHub before the tag.
  It stops in a repo that holds the old private history.
- The gate also blocks a push to a protected branch when the command doesn't name
  it: `git push` or `git push origin HEAD` while `main` is checked out, and
  `git push --all`. It follows a branch switch in the same command line.
- The npm package and the plugin can be installed together without doing the work
  twice. `maxme init` adds no hooks of its own when the plugin is on, and the
  plugin's hooks step aside where those in your settings already run.
- The repo is a plugin marketplace: `.claude-plugin/marketplace.json` offers the
  plugin in `plugin/`, which `npm run build:plugin` makes for a release. The npm
  package no longer carries a second copy of the app for the plugin.
- `/maxme:dream` in Claude Code, with the plugin: reads finished sessions inside
  your own Claude Code and puts proposals in your inbox. It needs no API key. Only
  you can start it. The subagent that reads has two tools and can't open files, run
  commands or go online, and code checks every quote against the session.
- `/maxme:start`, `/maxme:review` and `/maxme:off` give you the line to paste in
  your terminal, for people who have only the plugin.
- The published packages never start a model themselves, so they need no key and no
  login. `maxme dream`, `propose`, `audit-kb` and `auth` work only in a build from
  source, where they can still use the Claude Code login.
- A session is no longer queued twice when it ends.
- With only the plugin, messages name what works there, such as `/maxme:review`, or
  the full line for a terminal, instead of a `maxme` command that isn't there.
- `self-test` works from the plugin.
- `scripts/clean-machine.mjs` tries the plugin in an empty home folder with the real
  Claude Code, from installing to uninstalling, and checks what is left behind.
- `maxme trust [path]`: a `.maxme/` folder that came with a cloned project is
  ignored until you say on this computer that you trust it. Before you answer, it
  shows what the project changes in the safety gate and the settings. Projects
  where you ran `maxme init` first are trusted. `trust` can't stop the rule files
  in `.claude/rules/maxme/`: Claude Code loads those by itself.
- The hooks for Claude Code go into your own settings, once for all projects.
  They do nothing where MAXME isn't turned on, also after it was removed. They
  start through a small file in `~/.maxme/`. `maxme init` takes the older hooks
  out of a project. A session started in a folder inside a project, or in a git
  worktree of it, is covered too.
- The safety gate can ask. Commands under `askedPrefixes` in `rules.yaml` show
  you a prompt first: `git tag v1` and `gh repo delete` by default. Where nobody
  can answer, as in `claude -p`, the command doesn't run. Older rules files still
  load; one that lists `git tag` under `deniedPrefixes` keeps blocking it.
- `maxme hook test "<command>"` shows what the gate would answer and why, without
  running anything.
- `maxme dream [path]` reads the queued sessions and adds proposals to
  `.maxme/inbox/proposals.jsonl`. It never changes memory. Each session is read
  once and gets two attempts, a resumed session continues where the last audit
  stopped, and a run stops at its budget ($5 unless `--budget` says otherwise).
- `maxme review [path]` shows each proposal with its evidence, to accept, edit,
  reject or skip. Accepted ones become entries, and can replace an older one. It needs a terminal, and the gate blocks agents from running
  it. Rejected proposals don't come back under the same title, and unreviewed
  gotchas that rest on tool output alone expire after 30 days.
- `maxme propose <session.jsonl> --out <file>` does the same for one file.
- Setting `model.analyze`, the model that reads the sessions.

- Approved entries reach Claude Code. Each one gets a file in
  `.claude/rules/maxme/`, which Claude Code loads when a file under its paths is
  opened, or in every session if it has none. `maxme review` and `maxme init`
  write these files, and remove them when an entry is replaced, retired or past
  its last day. Entries in the older format get one once they are converted.
- `maxme review` shows the exact text Claude will get, and when it loads, before
  you accept. What is written is what was shown, or nothing is saved.
- Rules that load in every session get 10,000 characters together. When a new one
  doesn't fit, `maxme review` asks which to drop or give a path. One written by
  hand that doesn't fit isn't loaded, and the review says which. `maxme status`
  shows how much is used.
- `maxme off` turns a project off: it removes the rule files, hooks and tool
  server, and keeps the approved rules. `maxme init` turns it on again. It counts
  on this machine only.
- `maxme check` finds rule files that were edited, are missing or belong to no
  approved rule, and entries that can't be read. It exits with 1 if there are any,
  and works in CI without a login.
- `maxme log` shows which rules Claude Code loaded and what the safety gate
  blocked or asked about, newest first.
- `maxme retire <ID>` takes out one rule. It shows the rule, asks why, removes its
  rule file and keeps the original in the archive. Agents can't run it.
- `maxme rules` lists the approved rules: where each applies, whose words it rests
  on, when it was approved, and when Claude Code last loaded it. `maxme rules <ID>`
  shows one with its quote, history, loads and files, also after it was retired.
- Each time Claude Code loads one of the rule files, `.maxme/log/loads.jsonl` gets
  a line: which entry, when, why, the file that was opened, and the session. The
  log stays on this machine and keeps about 2 MB. Run `maxme init` once in a
  project that is already turned on, to add the hook.
- Setting `git`. With `on`, the default, git sees the approved entries, the gate's
  rules, the settings and the rule files, and working files such as the inbox
  stay local. With `off`, nothing of it shows up in git. If you turn it off with
  `--user`, no project can turn it on.

### Changed

- GitHub's test machines run only for a release or by hand while the repo is
  private, and without macOS, so they stay within the free allowance. A public
  repo tests every pull request on Linux, macOS and Windows, which is free.
- The README is short and written for newcomers. `GUIDE.md` has the details: all
  commands, what is written where, what leaves the computer, and how to remove it.
  `SECURITY.md` is new, and `CONTRIBUTING.md` says more.
- `maxme init` no longer adds `.maxme/` to your `.gitignore`. A line that is
  already there stays and keeps your rules out of git; `maxme init` tells you so.
- `maxme review` shows entries that look like the one you accept, and you choose:
  update it (it keeps its id), replace it, or keep both. Before, it only noticed
  an entry with the same title.
- `maxme review` offers to convert decisions and memories from an older version,
  one at a time. You choose what each becomes and where it applies, or edit or
  retire it. A decision keeps its id, level, reason and date, and the original
  goes to `archive/`. They kept no quote, so the entry says that.
- What you accept in `maxme review` is saved as an entry: one text file per rule,
  decision or gotcha (`rules/R-001-….md`), with its quote, where it applies and
  the day you approved it. An agent's quote is marked as not checked. Decisions
  and memories from before stay as they are: `recall` still finds them, and you
  can replace or retire them. Nothing new is written in that format.
- Safety rules are not entries. They stay in `safety/rules.yaml`, where the gate
  reads them, and an entry file that says `kind: safety` is refused.
- `review` points out an email address or a path in someone's home folder,
  because project memory is meant to be shared.
- `status` counts entries, and names a file that is not in use because it has a
  mistake, with what to fix.
- An agent's proposal can only name paths inside the project.
- `status` says when a newer version is out. The check used to run when a session
  started, and 1.3 left nothing that showed its answer.
- `maxme audit-kb` no longer rewrites approved entries. It looks for outdated,
  double or unclear ones and proposes changes, which you accept or reject in the
  review. With the plugin, `/maxme:tidy` does the same inside Claude Code.
- An agent can't run `audit-kb`.
- `maxme init` turns a project on, in place of `setup`, which still works and
  says so. It creates `.maxme/` and adds the tools and hooks. It runs no model,
  needs no login, and starts with no rules: the ready-made decisions, memories
  and checklists are gone, and so is the `presets` setting. The gate's standard
  rules still count. `--force` is gone, because there is no scan to repeat.
- Nothing writes to `CLAUDE.md` or `AGENTS.md` any more. If an older version left
  a block there, `init` shows it and offers to remove it.
- The plugin does nothing in a folder that isn't turned on. Before, opening a
  folder added a block to its `CLAUDE.md`. It also no longer installs a package
  when a session starts: an audit that needs it prints the command.
- In a folder that holds several projects, `init` turns on only that folder.
- Agents have three tools instead of 23. `propose` suggests a new entry, a
  replacement or a removal, `recall` lists, searches and fetches approved
  entries, and `handoff` notes where the session stopped. None of them can
  change a rule, a decision, a memory or a safety rule. Project context is no
  longer loaded with a tool call at the start of a session.
- `maxme review` marks what an agent proposed and says that its quote hasn't been
  checked. It shows the entry that a proposal would replace or retire.
- An accepted safety proposal becomes a rule that the gate applies. You choose
  the rule: block or ask before a command, close a path, make it read-only, or
  protect a branch. Before, it was saved as a decision that blocked nothing.
- Accepted preferences and lessons go to `~/.maxme/inbox/accepted-personal.jsonl`,
  which isn't loaded anywhere yet, and no longer into the project.
- Cursor's SDK is no longer installed by default, because it depends on
  libraries with known vulnerabilities. To run setup and audits through Cursor,
  install `@cursor/sdk@1.0.12` yourself; without it they use Claude and say so.
- Libraries updated to versions without known vulnerabilities.
- When a session ends it is only added to the audit queue. Before, a background
  worker started and wrote what it found straight into memory.
- Only you can change a safety rule. The `update_safety` tool and the
  `safety_rules` input of `finalize_close` are gone. Before, closing a session
  could remove a rule without asking.
- Agents can't write to `.maxme/`, `.claude/rules/maxme/` or this app's hook
  entries in Claude Code's settings, with an edit or from the shell. Reading
  still works, and so do settings edits that leave those entries alone.
- Agents can't run `setup`, `init`, `retire`, `off`, `audit-session` or
  `config set`, as was already so for `review`. The block prints the command for
  you to run.
- The setting `model` is now `model.scan`.
- The commit tag on `git commit` and `git push` is off by default. Turn it on
  with `config set commit_tag true`; if you do so with `--user`, no project can
  turn it off. The instructions mention it only when it is on.
- Renamed. Command `maxme`, storage `.maxme/`, user files in `~/.config/maxme/`,
  environment variables `MAXME_*`. MCP tool names lost their `axme_` prefix.
  The name lives in `src/brand.ts`.
- Re-running setup replaces only hooks this app wrote. Before, any hook that
  mentioned the product name was removed, the user's own included.
- Updates are announced, never installed, and only for our own releases.
- Settings live in `~/.maxme/config.yaml` and a project's own file overrides
  single values. Project files list only what differs, `maxme config` shows
  where each value comes from, and a broken file is an error, not a silent
  return to defaults.
- Setup scans and `audit-kb` use the configured model.
- Pushes to `phase-*` branches run the tests on Linux, macOS and Windows.

### Fixed

- The gate blocks what slipped through: `rm -rf ~` and `rm -rf .`, `git restore
  .`, deleting a protected branch, publishing through `pnpm`, `yarn`, `bun` or
  `npx`, running a download with `bash <(curl ...)` or `curl -o a ... && sh a`,
  and reading `.env` or key files with `cat`, `grep`, `source` and the like.
- The gate allows what it blocked by mistake: `git tag -l`, `npm publish
  --dry-run`, `docker push --help`, `git clean -n -f`, `rm -rf /tmp/build`,
  `cat /etc/passwd` and `git checkout -- .gitignore`.
- The gate takes about half as long, because a hook no longer loads the MCP
  server's code.
- Notebook edits are checked against the protected paths. They were skipped.
- A path in `rules.yaml` that is relative to the project, such as `gen/**`, now
  works. It never matched, because tools give absolute paths.
- On Windows the gate blocks reading and changing files in closed folders such as
  `~/.ssh`. It compared `/` with `\`, so only shell commands were stopped.
- On Windows an audit no longer fails by counting every part of a session as
  skipped.
- An audit that changes a decision now replaces it, and the old text stays on
  file. Before, a change under the same title was logged as saved but dropped.
  A repo's decision is looked up in that repo, not in the workspace, where the
  same number is another decision.
- An audited memory no longer overwrites another one with the same file name.
- Setup and audits survive `claude` exiting early. The failed write crashed
  them and left a lock that blocked setup for 15 minutes. A run that ends
  without a result is an error, not an empty answer, and a lock whose process
  is gone no longer counts.
- Setup keeps your text in `CLAUDE.md` and `AGENTS.md`. Re-running it deleted
  everything after our section in `CLAUDE.md`, and in `AGENTS.md` everything up
  to the next `##` heading. Markers now show where the section starts and ends.
- Saves are checked. Other common field names are accepted, tool-call text that
  leaked into a field goes back where it belongs, and errors name what is
  missing. Keys, tokens and passwords are refused in memories, decisions,
  oracle sections and handoffs.
- Saves no longer lose data: two titles with the same file name keep separate
  files, non-Latin titles are told apart, and a revoked decision's id is not
  reused. A decision whose title is taken is reported as not saved. Closing a
  session checks all entries first, and removes an old memory only after its
  replacement is stored.
- The safety gate blocks when it cannot check: a crash, a timeout, unreadable
  input or a broken `rules.yaml` used to let the call through. The message says
  what to fix. Blocking on a hook that cannot start needs Claude Code 2.1.295
  or later. A broken `rules.yaml` is no longer replaced by the defaults.
- Deny rules match the commands a line would run, not text. "asphalt" and a
  commit message about `npm publish` are no longer blocked. Quoted names,
  `sudo`, `bash -c`, `$(...)`, `ssh`, `find -exec` and reordered or split
  options (`rm -r -f /`, `git push origin feat --force`) no longer slip by.
  Not seen: aliases, variables, script files, and text piped into a shell
  from `echo`.
- `setup` and `audit-kb` ask Claude Code whether it is logged in, in the same
  environment the model runs get, and stop with the command to run if not.
  Before, an installed but logged-out Claude Code counted as signed in.
  `auth status` shows the same check.
- `config set` no longer rewrites the whole settings file.

### Removed

- The old session audit (`audit-session`), which wrote to memory without asking.
  `dream` replaced it.
- The backlog, workspace merging, the project scan, search by meaning
  (`reindex`), plans, the test plan, the deploy checklist and open questions,
  with the commands and settings that used them (`context.mode`, `model.scan`,
  `review_enabled`). Files they left in `.maxme/` stay where they are.
- `extension/`, `docs/` and `benchmarks/`, which came from AXME Code.
- Telemetry, including the machine ID and the calls to `cloud.axme.ai`.
- The installers, Docker image and workflows that fetched or published AXME builds.
- The feedback and star request shown at session close.
