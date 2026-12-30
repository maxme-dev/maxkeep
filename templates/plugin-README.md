# MaxKeep plugin for Claude Code

You decide which rules Claude Code works with, and risky commands are
stopped before they run. MaxKeep finds rules worth keeping in your finished sessions,
asks you, and gives Claude Code only what you approved, unless you let it add rules from
your own words.

## Install

In Claude Code:

    /plugin marketplace add maxme-dev/maxme
    /plugin install maxkeep@maxme

Restart Claude Code, or run `/reload-plugins`. It needs Claude Code 2.1.295 or later,
and Node 20 or later. It needs no API key and no account. MaxKeep does nothing in a
project until you turn it on there.

## Use

| Type in Claude Code | What it does |
|---|---|
| `/maxkeep:start` | Turns MaxKeep on in this project |
| `/maxkeep:handoff` | Writes a note about where you stopped, for the next session |
| `/maxkeep:dream` | Reads one finished session and proposes rules. `/maxkeep:dream 5` reads five |
| `/maxkeep:review` | Shows the proposals, to accept or reject |
| `/maxkeep:tidy` | Looks for outdated, double or unclear rules and proposes changes. It changes nothing itself |
| `/maxkeep:retire R-001` | Takes a rule out of use |
| `/maxkeep:automatic` | Lets MaxKeep add rules from what you say without asking, or stops that. It shows you each one, and still asks about safety rules |
| `/maxkeep:personal` | Turns your own rules, for every project, on or off |
| `/maxkeep:reminders` | Turns the daily line about what waits for you on or off |
| `/maxkeep:off` | Turns MaxKeep off in this project |

Only a person can turn MaxKeep on or off and approve a rule, so these commands ask you
in a form. The terminal version of Claude Code cuts off long forms. There,
`/maxkeep:review` gives you a line to paste in a terminal instead.

## Three examples

Turn MaxKeep on first with `/maxkeep:start`, then start a new session.

1. **Keep a rule.** Tell Claude: "We store prices in cents, always. Propose that as
   a rule." Then type `/maxkeep:review` and accept it. In the next
   session, ask: "How do we store prices here?"
2. **See a command stopped.** Ask Claude: "Run `npm publish`." The gate blocks it
   before it runs, and Claude says why. Nothing is published.
3. **Find rules in a finished session.** Close a session in which you made a choice.
   Open a new one and type `/maxkeep:dream`. It says how many proposals wait. Type
   `/maxkeep:review` to see each one with the quote it rests on.

## What runs, and what it keeps

The hooks and the tool server start in every session. Where MaxKeep isn't turned on,
they do nothing and keep nothing.

| Hook | What it does in a project where MaxKeep is on |
|---|---|
| `SessionStart` | Tells Claude that MaxKeep is on. Shows you the rules that were added automatically, if you turned that on, and notes that it did |
| `UserPromptExpansion` | Opens a form when you type one of the commands above, also where MaxKeep is off, so that you can turn it on. What you choose is saved without Claude. Claude then gets the outcome, such as "2 accepted", and tells you |
| `PreToolUse` | Checks each tool call against the safety rules and blocks or asks. Notes the session, and what it stopped. If the check itself fails, the call is blocked |
| `PostToolUse` | Notes which file Claude changed |
| `SessionEnd` | Puts the session on the list of those `/maxkeep:dream` can read. Looks in Claude Code's file of this session for rules that loaded and weren't noted |
| `InstructionsLoaded` | Notes which of MaxKeep's rules loaded |

Claude gets three tools: `propose` puts a suggestion in your inbox, or adds it if you
turned on automatic rules, `recall` looks up
approved rules and earlier sessions, and `handoff` leaves a note for the next
session. Two more, `read_session` and `submit_proposals`, are only for the agent
behind `/maxkeep:dream`. That agent, `session-reader`, can't open files, run commands
or go online. The one behind `/maxkeep:tidy`, `rule-checker`, can read files but not
change them. Both start only when you type the command. One more tool, `user_form`,
opens those forms. The gate blocks Claude from calling it.

- **Where it is kept:** in the project's `.maxme/` folder, in `.claude/rules/maxme/`
  (the rules Claude Code loads) and in `~/.maxme/` (your settings, the projects you
  turned on, and your own preferences). All are plain files. Nothing is encrypted.
- **Rules last.** What you approve changes how Claude works in later sessions of that
  project. That is the point of MaxKeep. Your own preferences can load in every
  project, but only after you turn that on.
- **Earlier sessions.** Where MaxKeep is on, Claude can search what you both wrote in
  earlier sessions, also without you asking. It can reach your other projects:
  Claude is told to do so only when you ask, but nothing blocks it. The setting
  `history.skip` leaves folders out completely.
- **What leaves your computer.** There is no MaxKeep server and no tracking. Rules,
  search results, and what `/maxkeep:dream` and `/maxkeep:tidy` read go to Anthropic as
  part of your own Claude Code, and count toward your usage there. With the setting
  `commit_tag`, which is off, the gate runs `gh pr view` to ask GitHub about a pull
  request.

[PRIVACY.md](PRIVACY.md) has the whole list.

## What it can't do

The gate protects against mistakes. It is not a security boundary: a command hidden in
a script gets through, and so does one that no rule names.

## Remove it

Type `/maxkeep:off` in each project where it is on. Otherwise Claude Code keeps loading the approved rules. Then run `/plugin uninstall maxkeep@maxme`. Your
rules stay in `.maxme/`; delete that folder and `~/.maxme/` if you don't want them.
If you also used MaxKeep without the plugin, read the
[guide](https://github.com/maxme-dev/maxkeep/blob/main/GUIDE.md#turning-it-off-or-removing-it)
first.

## Help

- [Guide](https://github.com/maxme-dev/maxkeep/blob/main/GUIDE.md), with
  [what to do if something goes wrong](https://github.com/maxme-dev/maxkeep/blob/main/GUIDE.md#if-something-goes-wrong)
- [Ask a question or report a bug](https://github.com/maxme-dev/maxkeep/issues)
- [Report a security problem in private](https://github.com/maxme-dev/maxkeep/security/advisories/new)

MaxKeep is not made by Anthropic or by AxmeAI. It is based on
[AXME Code](https://github.com/AxmeAI/axme-code) (MIT); see [NOTICE.md](NOTICE.md) and
[LICENSE](LICENSE). It is free to use, but you can't sell it. The code in this folder is built from the
[source](https://github.com/maxme-dev/maxkeep) and is not minified.
[THIRD-PARTY.md](THIRD-PARTY.md) lists the libraries in it.
