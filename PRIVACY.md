# Privacy

**We collect nothing.** MaxKeep runs on your computer. It has no server, no account
and no usage tracking, and we never receive your code, sessions or rules.

This page is about the MaxKeep plugin for Claude Code. The
[guide](https://github.com/maxme-dev/maxkeep/blob/main/GUIDE.md) has the details.

## What it reads

Only in projects where you turned MaxKeep on:

- **Tool calls.** Before Claude runs a command or opens a file, a hook checks it
  against the safety rules. This happens on your computer.
- **Earlier sessions of the project**, which Claude Code keeps on your computer.
  `/maxkeep:dream` reads finished ones when you type it, also those from Codex if you
  used it there with MaxKeep. The `recall` tool searches
  them when Claude looks something up, also without you asking. It can search your
  other projects too: Claude is told to do that only when you ask, but nothing
  blocks it. The setting `history.skip` leaves folders out completely.
- **What you typed in the session that is open,** on your computer only, and only if you
  turned on automatic rules: to check that a rule rests on your own words. Then also
  `CLAUDE.md` and Claude's own notes about the project, to spot repeats.
- **The session that just ended,** on your computer only, to note which rules
  loaded. While your own rules are on, this happens in every project.
- **The end of your last session in the project**, when it left no note and you ask to
  continue. Claude Code keeps that session on your computer.
- **Your approved rules and the project's files**, when you type `/maxkeep:tidy`.

These can contain personal data, if you or your files do.

## What it keeps

Everything is a plain file on your computer, not encrypted:

- **In the project's `.maxme/` folder:** what you approved, with the quote it rests
  on; the same for rules that were added automatically, which stay out of git; proposals that wait for you; Claude's note for the next session; which
  sessions there were, with their times, the files Claude changed and where Claude
  Code keeps the session; which rules loaded; and what the safety gate stopped.
- **In the project's `.claude/rules/maxme/` folder:** the rules Claude Code loads.
- **In `~/.maxme/`:** the projects you turned on, your settings, and your own
  preferences and lessons if you approved any. In Codex also a note of the form you
  asked for, until it opens.

MaxKeep makes no copy of your sessions. It keeps these files until you delete them.
Approved rules, their quotes and the settings can go into the project's git
repository when you commit them, unless you set `git` to `off`.

## What leaves your computer

- **To Anthropic, through your own Claude Code and under your agreement with
  them:** the rules Claude loads, what `recall` finds, the finished session that
  `/maxkeep:dream` reads, also one from Codex, and the rules and files that `/maxkeep:tidy` reads.
- **To OpenAI or Cursor (Grok Build), if you use the plugin in their app:** your
  approved rules, your own rules if they are on, and what `recall` finds.
- **To GitHub, only if you turn on the setting `commit_tag`:** the number of a pull
  request, to ask whether it was merged. This uses your own `gh` command.

Before session text goes to Claude, MaxKeep replaces what looks like a key or
password and removes text inside `<private>` tags. No filter catches everything.

MaxKeep sells and shares nothing, and builds no profile of you.

## Delete it

Follow [Turning it off or removing it](https://github.com/maxme-dev/maxkeep/blob/main/GUIDE.md#turning-it-off-or-removing-it).
Since we have none of your data, there is nothing for us to delete.

## Children

MaxKeep is a tool for software developers. It isn't meant for people under 18.

## Questions

Open an [issue](https://github.com/maxme-dev/maxkeep/issues), without private
details, or use the private form in
[SECURITY.md](https://github.com/maxme-dev/maxkeep/blob/main/SECURITY.md). If this
page changes, the changelog says so.
