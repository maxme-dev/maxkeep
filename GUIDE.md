# MaxKeep guide

The details behind the [README](README.md) of MaxKeep: every command, what is
stored where, and how to remove everything.

- [Commands](#commands)
- [Finding rules in finished sessions](#finding-rules-in-finished-sessions)
- [Adding rules without asking](#adding-rules-without-asking)
- [Your own rules, for every project](#your-own-rules-for-every-project)
- [A note for the next session](#a-note-for-the-next-session)
- [The daily reminder](#the-daily-reminder)
- [Searching past sessions](#searching-past-sessions)
- [Changing the safety rules](#changing-the-safety-rules)
- [Projects you cloned](#projects-you-cloned)
- [What it writes, and where](#what-it-writes-and-where)
- [What leaves your computer](#what-leaves-your-computer)
- [Moving from MAXME Keep](#moving-from-maxme-keep)
- [Turning it off or removing it](#turning-it-off-or-removing-it)
- [Codex and Cursor](#codex-and-cursor)
- [If something goes wrong](#if-something-goes-wrong)
- [Moving from EchoMem](#moving-from-echomem)

## Commands

> Until version 0.7.0-beta.1 this was MAXME Keep, and the commands started with `/maxme:`.
> See [moving from MAXME Keep](#moving-from-maxme-keep).

**In Claude Code**, with the plugin:

| Type | What it does |
|---|---|
| `/maxkeep:start` | Turns MaxKeep on in this project |
| `/maxkeep:handoff` | Writes a note about where you stopped, for the next session. Comes with the next version |
| `/maxkeep:dream` | Reads one finished session and proposes rules. `/maxkeep:dream 5` reads up to five |
| `/maxkeep:review` | Goes through the proposals in one short form, or one by one |
| `/maxkeep:tidy` | Looks for outdated, double or unclear entries and proposes changes. It changes nothing itself |
| `/maxkeep:retire R-001` | Takes out one rule. Without an ID, you choose from a list |
| `/maxkeep:automatic` | Lets MaxKeep add rules from what you say without asking, or stops that |
| `/maxkeep:personal` | Turns your own rules, for every project, on or off |
| `/maxkeep:reminders` | Turns the daily line about what waits for you on or off. Comes with the next version |
| `/maxkeep:off` | Turns MaxKeep off in this project |

All but `dream`, `handoff` and `tidy` ask you in a form. It comes from the plugin, and your
answer goes straight back to it, not through Claude. Nothing changes until you
submit, and no choice is filled in for you, so you pick one in each list.

The review starts with one short form that has a list for each kind of proposal. New
rules can be accepted together. Safety rules, your own rules, long ones and anything
that looks like a rule you have can't: "Choose one by one" shows everything about each.
Replacing a rule moves the old one to the archive.

The forms need Claude Code 2.1.295 or later. Its terminal version cuts off long
forms, so there `/maxkeep:review` gives you a line to paste in a terminal instead.

**In your terminal.** The plugin doesn't put a `maxkeep` command there. To run one
of these, type `node "<plugin folder>/cli.mjs"` in the project's folder, and then what
follows `maxkeep` in this table. The plugin folder is in the line that you get when you
decline a form:

| Command | What it does |
|---|---|
| `maxkeep init`, `maxkeep review`, `maxkeep off` | The same as in Claude Code, as questions in the terminal |
| `maxkeep rules`, `maxkeep rules R-001` | List the rules, or show one with its quote and history |
| `maxkeep retire R-001` | Take out one rule. The original goes to an archive |
| `maxkeep personal` | Your own preferences and lessons, for every project. See below |
| `maxkeep automatic` | Whether rules are added without asking here, which ones were, and how many you kept |
| `maxkeep log` | Which rules loaded, and what the gate blocked or asked about. With `claude -p`, rules that loaded at the start can appear only once the session has ended, and not at all with `--no-session-persistence` |
| `maxkeep check` | Check that the rule files match what you approved. Exits with 1 if not, and needs no login, so it works in CI |
| `maxkeep hook test "npm publish"` | Show what the gate would answer. Runs nothing |
| `maxkeep status` | A short overview |
| `maxkeep config` | Show the settings |
| `maxkeep self-test` | Check that the installation works. Needs no login |
| `maxkeep trust` | Let a cloned project's own `.maxme/` count |

If you use these often, a build from source gives you a real `maxkeep` command. See
[CONTRIBUTING.md](CONTRIBUTING.md#set-up). Install the plugin first: `maxkeep init`
then leaves the hooks and tools to it.

## Finding rules in finished sessions

In Claude Code, in a project where MaxKeep is on:

```text
/maxkeep:dream
```

It looks for rules only when you type this. It reads one session, or as many as
you ask for, and puts proposals in your inbox. It changes no rules.

- **No API key.** It runs inside your own Claude Code, on a Haiku model, and
  counts toward your usage there.
- **Only you can start it.** The gate blocks Claude from doing so.
- **What the reader can do.** It is a separate agent with two tools: get the next
  session, and hand in proposals. It can't open files, run commands or go online.
  MaxKeep checks that it read every part, and drops a proposal if its quote isn't
  in the session.
- **What is left out.** Long output is cut, anything that looks like a key or
  password is replaced, and text inside `<private>` tags is removed. No filter
  catches everything.

The plugin never starts a model itself. Only a build from source has
`maxkeep dream`, `propose`, `audit-kb` and `import echomem`, which do, and
`maxkeep auth`, which sets how they sign in.

## Adding rules without asking

This is **off** until you type `/maxkeep:automatic` in a project. It counts for that
project only, on this computer. MaxKeep then adds a rule by itself when Claude suggests
one while you work, and shows it to you at the start of your next session. In the
Claude app, Claude tells you in its first reply. If the rule is right, you don't have to
do anything. To approve, change or remove it, type
`/maxkeep:review`.

**It still asks you** when any of this is true. Plain code decides, not a model:

- Your exact words aren't in what you typed in that session, are shorter than three
  words, share too few words with the rule, or are in a long message, which can hold
  text you pasted.
- It says more than you did: more than six of its words aren't in your message.
- It is a safety rule, a rule of your own for every project, or it changes a rule you
  have.
- It looks like a rule you have, removed or rejected, or like something in `CLAUDE.md`,
  Claude's own memory or AXME Code's folder in the project.
- Its words suggest more freedom for Claude, such as "without asking" or "skip", or
  something risky, such as "deploy" or "delete". This is a list of English words, so it
  misses some. A rule in another script than Latin always waits for you.
- Five were added from that session already, or the 2,000 characters for automatic
  rules that load in every session are full.

The review tells you which of these it was. What `/maxkeep:dream` finds always waits for
you.

**What is different about these rules.** Their ID starts with A, such as `A-001`. They
stay out of git, and Claude is told that nobody reviewed them when it looks one up. If
you approve one, it gets a normal ID and is shared like the others. One that only loads
with certain files, and hasn't for 30 days, is taken out.

**It stops by itself.** MaxKeep looks at the last 20 suggestions of this kind, those you
were asked about included. If you kept less than 75% of them unchanged, it asks you about
every rule again, and tells you so. A rule counts as kept when you approve it, or when it
is still there 14 days after you were shown it.

Turning it off leaves the rules that were added in use, until you remove them.

## Your own rules, for every project

Preferences and lessons are about you, not about one project. They are kept in
`~/.maxme/` and never go into a repo. They have a switch of their own, which is
**off** until you turn it on with `/maxkeep:personal`:

- **On** lets Claude Code load them in every project, also where
  MaxKeep isn't turned on. The rule files go into `rules/maxme/` in your Claude
  folder: `~/.claude/`, or the one that `CLAUDE_CONFIG_DIR` names.
- **Off** takes those files away and keeps what you approved.
- `maxkeep personal` shows what there is. `/maxkeep:review` also goes through proposals
  that came from no project.

When you accept one, you choose whether it loads in every session or only when
Claude looks it up. Those for every session get 2,000 characters together.

## A note for the next session

> The command, the day of the note and "continue" without a note come with the next version.
> In 0.7.0-beta.2, ask Claude for a handoff.

Type `/maxkeep:handoff` before you stop, or ask Claude for a handoff. Claude notes what
is done, what is still open, what comes next and what is in the way. You can add what the
note must mention: `/maxkeep:handoff the Windows test still fails`. In Codex and Cursor,
write `maxkeep handoff`.

The next session is told that there is a note and which day it is from, not what it
says. Write "continue", and Claude reads it and checks it against the project first. If you
start something else, the note stays unread.

**If you forget the note,** write "continue" all the same. When the last finished session
changed files and left no note, the new one is told so, and Claude reads the end of that
session: what you asked for first, the last messages and the files it changed. That text
goes to Anthropic as part of the new session. This works for sessions in Claude Code whose
files still exist, and not for folders in `history.skip`. Files that were changed only by
commands don't count.

- There is one current note, and a new one replaces it. The notes of the last five
  sessions stay in `.maxme/plans/`, which doesn't go into git. Delete that folder to
  remove them.
- Claude can also write one by itself when you end a session or long work stops half way.
- A note holds no rules. It is refused if it contains something that looks like a key.

## The daily reminder

> This comes with the next version, after 0.7.0-beta.2.

At the start of a session in Claude Code, MaxKeep can say in one line what waits for you:
suggestions to review, five or more finished sessions to read, and once a month, from 20
rules on, that a check for old or double rules is worth it. It says so at most once a day
in each project. It starts nothing and approves nothing.

To stop it everywhere, type `/maxkeep:reminders`.

## Searching past sessions

Ask Claude something like "what did we say about the checkout last month?".
`recall` then searches what you and Claude wrote in this project's earlier
sessions, which Claude Code keeps on your computer. MaxKeep makes no copy or index.

This works in every project where MaxKeep is on, and has no switch of its own.
Claude can also search by itself when you mention something from before. What it
finds becomes part of the session you are in, and so goes to Anthropic.

- **Other projects** are for when you ask about them. Claude is told so, but
  nothing blocks it. To be sure, leave a folder out.
- **To leave a folder out completely**, with everything in it:
  `maxkeep config set --user history.skip "/path/to/client, ~/private"`. A project
  can't change this.
- Anything that looks like a key or password is replaced, and text inside
  `<private>` tags is removed. No filter catches everything.
- Results are marked as history. An approved rule always wins.
- It goes from new to old and stops after 20 seconds. It then says how many older
  sessions it didn't reach.

## Changing the safety rules

Add a rule by accepting a safety proposal in `maxkeep review`, or edit
`.maxme/safety/rules.yaml` yourself. **A list in that file replaces the standard
list of the same name.** If you write `deniedPrefixes` by hand, include the
standard entries you want to keep. Adding a rule through the review does that
for you.

Test the result with `maxkeep hook test "<command>"`. It runs nothing.

## Projects you cloned

A cloned project can bring its own `.maxme/` folder. MaxKeep ignores that folder
until you trust the project on your computer. `/maxkeep:start` shows what
the project changes and then asks. So does `maxkeep trust`.
Two things to know:

- **Until you do, there is no safety gate in that project,** not even with the
  standard rules.
- **Rule files load anyway.** Claude Code reads `.claude/rules/maxme/` by
  itself. Look at those files before you work in a project you don't know.

Trust covers later changes too, such as those from a `git pull`. After you move
or rename a project, you have to trust it again.

## What it writes, and where

**In a project where you turned it on:**

| Path | Holds | In git? |
|---|---|---|
| `.maxme/rules/`, `decisions/`, `gotchas/`, `archive/` | What you approved, and what you retired | Yes |
| `.maxme/safety/rules.yaml` | The project's own gate rules, once you add one | Yes |
| `.maxme/config.yaml` | Settings | Yes |
| `.maxme/automatic/` and the files `A-….md` in `.claude/rules/maxme/` | Rules that were added without asking | No |
| Everything else in `.maxme/` | Inbox, queue, logs and session records | No |
| `.claude/rules/maxme/` | The files Claude Code loads. Don't edit them | Yes |
| `.mcp.json` | One added server, `maxkeep`. Not with the plugin | Up to you |

Approved rules contain the quote they rest on, so read them before you push. To
keep all of it out of git, run `maxkeep config set git off`. That covers
`.maxme/` and the rule files, but not `.mcp.json`.

**In your home folder:**

| Path | Holds |
|---|---|
| `~/.maxme/` | Your trusted projects, those with automatic rules, your settings, your own preferences and lessons, and the copy of your memories if you imported from EchoMem. Without the plugin, also the file the hooks start |
| `~/.claude/rules/maxme/` | Your own rules, only while `maxkeep personal` is on. If you set `CLAUDE_CONFIG_DIR`, they go there |
| `~/.claude/settings.json` | Without the plugin: four hooks, added once for all projects. They do nothing where MaxKeep isn't on. If you set `CLAUDE_CONFIG_DIR`, they go there |

Claude Code keeps the plugin itself, with its hooks and tools, in its own plugin
folder.

## What leaves your computer

There is no MaxKeep server, no account and no usage tracking.
[PRIVACY.md](PRIVACY.md) sums up what is read and kept. This is all that goes out:

- `/maxkeep:dream` sends the trimmed text of a finished session to Anthropic,
  through your own Claude Code. If you also use Codex with MaxKeep in the project, that
  includes its sessions there.
- `/maxkeep:tidy` sends your approved entries, and the project files it opens to
  check them, the same way.
- What `recall` finds in past sessions goes to Anthropic as part of the session you
  are in, and so do your own rules while `maxkeep personal` is on.
- With the setting `commit_tag` on, the gate may run `gh pr view` when you
  commit or push. It is off by default.
- `maxkeep status` can ask GitHub for a newer version. This is off for now.

Rules that Claude loads become part of your Claude Code session, like any other
file it reads. In a build from source, `maxkeep dream`, `propose`, `audit-kb`
and `import echomem` also send session text, project files or your EchoMem
memories to the model provider you sign in with.

## Moving from MAXME Keep

In Claude Code, type these two lines:

```text
/plugin marketplace update maxme
/reload-plugins
```

The first one may say that plugins failed to update, because it looks for the old name.
The second loads MaxKeep.

**Type the second line also if the update came some other way**, by itself or from a
terminal. Claude Code then starts once without the plugin and doesn't say so. In that one
session the safety gate doesn't run. Later sessions are fine.

- The commands start with `/maxkeep:`. The old ones are unknown to Claude Code.
- Your rules, settings and waiting proposals stay, in the same folders.
- In a project that turns the plugin on for everyone, Claude Code changes the name in
  `.claude/settings.json`. Commit that change.
- If you allowed one of the plugin's tools yourself, allow it again under its new name, such
  as `mcp__plugin_maxkeep_maxkeep__recall`.
- In a terminal, `maxme` still works.

## Turning it off or removing it

To turn it off in one project, type `/maxkeep:off`, or run `maxkeep off`. This
removes the rule files and stops the gate there. Your approved
rules stay in `.maxme/`, and `/maxkeep:start` turns it on again.

**There is no uninstall command yet.** To remove MaxKeep completely, keep to this
order:

1. Turn it off in each project where it is on, and turn your own rules off with
   `/maxkeep:personal`.
   Otherwise Claude Code keeps loading the rule files. `~/.maxme/trusted` lists the
   projects you turned on or trusted.
2. Remove the plugin and its marketplace, in Claude Code:
   `/plugin uninstall maxkeep@maxme`, then `/plugin marketplace remove maxme`.
   Skip the second one if you installed MaxWatch from here too, because it would
   remove that as well.
   An unused copy of the plugin can stay behind in Claude Code's own cache.
3. If you ever ran `maxkeep init` without the plugin, open
   `~/.claude/settings.json` and delete the four hooks whose command contains
   `maxme.mjs`. They are under `PreToolUse`, `PostToolUse`, `SessionEnd` and
   `InstructionsLoaded`. Leave your other hooks.
4. If you built it from source and ran `npm link`: `npm uninstall -g maxkeep`.
5. Delete `~/.maxme/`. It holds your accepted preferences and lessons, so copy
   those first if you want them. A build from source may also have made
   `~/.config/maxme/`.
6. In each project, delete `.maxme/` if you don't want to keep your rules.

**Don't delete `~/.maxme/` before step 3.** Those hooks start a file in it. If
that file is missing, Claude Code blocks every tool call, in every project.

## Codex and Cursor

> **This is new.** The Codex part was tried in Codex 0.180,
> with a stand-in for the model. The Cursor part follows its documentation and hasn't been
> tried in the app yet. Cursor's product is now called Grok Build.

The same plugin works in these apps, with less than in Claude Code:

| | Claude Code | Codex | Cursor |
|---|---|---|---|
| Safety gate | yes | yes, after you trust its hooks with `/hooks` | written, not tried |
| When the gate would ask you | asks | blocks, and says how to run it yourself | blocks, the same |
| Approved rules | each loads when it is needed | all at the start of a session, up to about 9,000 characters. The rest is named, for `recall` | the same as Codex |
| `recall`, `propose`, `handoff` | yes | yes | not tried |
| Turning on, reviewing | in a form | in a form, or in a terminal | in a terminal |
| `/maxkeep:dream` | yes | not in Codex itself, but in Claude Code it reads the project's Codex sessions too | no |
| `/maxkeep:tidy`, `/maxkeep:automatic`, the daily reminder, the log of loaded rules | yes | no | no |

To install it in Codex:

```bash
codex plugin marketplace add maxme-dev/maxkeep
codex plugin add maxkeep@maxme
```

Start Codex, type `/hooks` and trust the MaxKeep hooks. **Until you do, Codex skips them
silently and nothing is checked.** After an update you may have to trust them again.
Then type `maxkeep start` as a message, and a form asks if you want to turn MaxKeep on. In the
same way, `maxkeep review` shows the rules that wait for you, and `maxkeep retire R-001`,
`maxkeep personal` and `maxkeep off` do what they do in Claude Code. A form opens only when
you typed one of these as the whole message, so Codex can't open one by itself.

Codex hides the end of a long text in a small window without saying so. That is why a long
review comes in short pages there. Each one says at the top which last line you should see.

The gate also stops Codex from turning the plugin or its hooks off in `config.toml`.
Other changes to that file go through if they are made as a file edit, not by a command.

`/maxkeep:dream` only takes your own words from a Codex session. The prompt of `codex exec` or
of another agent doesn't count as yours. `recall` doesn't search Codex sessions yet.

In these apps, the approved rules and what `recall` finds go to the company behind the
app, and that includes your own rules for every project if you turned them on.

## If something goes wrong

- **Every command is blocked.** The message says why. Often `rules.yaml` has a
  mistake: fix the file. If you use MaxKeep without the plugin, its folder may have
  moved: install it again and run `maxkeep init`.
- **A rule wasn't added automatically.** `/maxkeep:review` says why, next to the rule.
- **Claude doesn't have the `propose` tool.** Check that the plugin is on in
  `/plugin`, then start a new session. Without the plugin, check that
  `maxkeep --version` works in a new terminal.
- **You aren't sure what is wrong.** `maxkeep self-test` checks the installation. It
  needs no login.
- **The tools are listed twice.** The project was set up before you installed the
  plugin. Delete the `maxkeep` entry, or an older `maxme` one, from its `.mcp.json`.

## Moving from EchoMem

**This needs a build from source** ([CONTRIBUTING.md](CONTRIBUTING.md#set-up)). It
runs a model, and the plugin never starts one, so the plugin can't import.

`maxkeep import echomem <export.json>` goes once through an EchoMem export: a JSON
list in which each memory has a `title`, a `text`, and if known an `id` and a `time`.

- Haiku picks the preferences and lessons that hold in every project, in your own
  Claude Code. Each pick has to quote its memory. What one of your projects already
  has, and what you rejected before, is left out.
- They wait for you in `maxkeep personal review`. Nothing is in force before that. Two
  runs don't pick exactly the same, so look at the list yourself.
- The history of your projects isn't proposed. A copy of all memories, without secrets,
  goes to `~/.maxme/history/`, and `recall` searches it when you ask about all your
  projects. `history.skip` can't leave out parts of it, because a memory doesn't
  say which folder it was about. Delete the file if you don't want it searched.
