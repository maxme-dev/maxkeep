<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/logo-dark.svg">
    <img src="images/logo-light.svg" width="280" alt="MAXME">
  </picture>
</h1>

# MaxKeep

**You decide which rules Claude Code works with, and risky commands are stopped
before they run.**

You tell Claude the same things again and again: prices are stored in cents, never
touch the old API, don't push to `main`. MaxKeep is a Claude Code plugin that turns
those moments into rules. Claude suggests one, you read the exact text, and only
what you approve is used in later sessions. If you'd rather not approve each one, you
can [let it add rules from your own words](GUIDE.md#adding-rules-without-asking) and
change them afterwards.

A separate safety gate stops commands such as a push to `main` before they run, even if
Claude forgets a rule.

## How it looks

While you work, you say something worth keeping:

> We store prices in cents, always.

Claude can propose it as a rule. Nothing changes yet. When you're ready, you review
it. In the Claude app a form opens. In a terminal it looks like this (shortened):

```text
[1 of 1] New rule
Store prices in cents

  Store prices as whole cents, never as decimals.

  Applies to: src/billing/**

  Quoted by the agent: "we store prices in cents, always"

[a]ccept  [e]dit  [r]eject  [s]kip  [q]uit: a
Saved as R-001.
```

From the next session on, Claude Code loads that rule when it opens a file in
`src/billing/`. You can always see where a rule came from, and take it out again.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/how-it-works-dark.svg">
  <img src="images/how-it-works-light.svg" width="440" alt="How MaxKeep works. Rules: 1. You work with Claude Code. 2. Suggestions wait in an inbox. 3. You accept, edit or reject each one. 4. Each accepted rule becomes a small file that later sessions load, and the loop starts again. Safety gate, separate from the rules: when Claude wants to run a command or open a file, fixed rules allow it, ask you, or block it.">
</picture>

MaxKeep does two separate jobs. The rules guide Claude, and only you decide which ones
count. The gate stops commands it knows are risky, even if Claude forgets a rule.

## What you get

**Only rules you approved,** unless you turn on automatic rules. Each one is a small
text file in your project, with its source and date. MaxKeep never writes to your
`CLAUDE.md`.

**Rules you forgot to write down.** Type `/maxkeep:dream`, and it reads a finished
session and suggests what is worth keeping. You approve those the same way.

**A safety gate.** Before Claude runs a command or opens a file, fixed rules check
it. No AI is involved in the answer.

| Claude tries | The gate |
|---|---|
| `git push` while on `main` | blocks it |
| `git push --force` | blocks it |
| `npm publish` | blocks it |
| `cat .env` | blocks it |
| `git tag v1.0.0` | asks you |
| `npm test` | lets it through |

**A memory of past sessions.** Ask "what did we decide about the checkout?", and
Claude can search what you both wrote in this project's earlier sessions.

**A note for the next session,** from the next version on. Type `/maxkeep:handoff` before
you stop. Claude writes down what is done, what is open and what comes next. In a new
session, write "continue". If you forgot the note, Claude reads the end of the last
session instead. In 0.7.0-beta.2, ask Claude for a handoff.

**A record.** You can list every rule, see when it last loaded, and see what the
gate stopped.

## Get started

You need [Claude Code](https://code.claude.com/docs) 2.1.295 or newer, Node 20 or
newer, and git. You don't need an API key or an account.

**1. Install the plugin.** Type this in Claude Code, then restart it:

```text
/plugin marketplace add maxme-dev/maxme
/plugin install maxkeep@maxme
```

Its rules and settings are kept in folders named `maxme`, after MAXME, which makes it.

> **If you had MAXME Keep:** it is now called MaxKeep. To move over, type
> `/plugin marketplace update maxme` in Claude Code, then `/reload-plugins`. After that,
> type `/maxkeep:` in place of `/maxme:`. Your rules and settings stay. The
> [guide](GUIDE.md#moving-from-maxme-keep) says more.

**2. Turn it on in one project.** Open the project in Claude Code and type:

```text
/maxkeep:start
```

A form asks you to confirm. The safety gate works from then on, and new sessions
load your rules.

**3. Make your first rule.** Tell Claude: "Propose a rule: use British spelling in
`docs/`." Then type `/maxkeep:review` and answer in the form.

Only a person may turn MaxKeep on or off, or approve a rule. The form comes from
the plugin and your answer goes straight back to it, so Claude takes no part.

## The commands

| In Claude Code | What it does |
|---|---|
| `/maxkeep:start` | Turns MaxKeep on in this project |
| `/maxkeep:review` | Shows the suggestions, for you to accept, edit or reject |
| `/maxkeep:handoff` | Writes a note about where you stopped, for the next session. Comes with the next version |
| `/maxkeep:dream` | Reads a finished session and suggests rules |
| `/maxkeep:tidy` | Finds outdated, double or unclear rules and suggests changes |
| `/maxkeep:retire R-001` | Takes a rule out of use |
| `/maxkeep:automatic` | Lets it add rules from what you say without asking, or stops that |
| `/maxkeep:personal` | Turns your own rules, for every project, on or off |
| `/maxkeep:reminders` | Turns the daily line about what waits for you on or off. Comes with the next version |
| `/maxkeep:off` | Turns MaxKeep off in this project and keeps your rules |

The terminal version of Claude Code cuts off long forms. There, `/maxkeep:review` gives
you a line to paste in a terminal instead. The [guide](GUIDE.md#commands) has the rest, such as listing rules, reading the
log, and rules of your own for every project.

## Limits

- **The gate stops mistakes, not attacks.** A disguised command, or one inside a
  script, can get through. So can ordinary ones that no rule names, such as
  `rm -rf src`. Keep backups and branch protection.
- **Rules guide, the gate blocks.** Claude loads your rules but can still ignore one.
  The gate checks a command either way.
- **A project you cloned starts unprotected.** If it brings its own MaxKeep rules, the
  gate stays off until you say you trust them.
  [Read this first](GUIDE.md#projects-you-cloned).
- **It is made for Claude Code.** In Codex you get the gate, your rules and the forms, but
  not every command. In Cursor it hasn't been tried in the app. The guide says
  [what works where](GUIDE.md#codex-and-cursor).

[SECURITY.md](SECURITY.md) explains what the gate covers and how to report a problem.

## Your data

MaxKeep has no server, no account and no tracking. Your rules and logs are plain files
on your computer. Rules are saved in the project, so they go into git with it unless
you [switch that off](GUIDE.md#what-it-writes-and-where).

Claude Code sends Anthropic what it works with, and that includes the rules it loads,
the sessions `/maxkeep:dream` reads and what a search of past sessions finds. Text that
looks like a key or password is taken out of those sessions first, but no filter
catches everything. The guide lists
[everything that leaves your computer](GUIDE.md#what-leaves-your-computer), and
[PRIVACY.md](PRIVACY.md) sums up what is read and kept.

## Remove it

1. Type `/maxkeep:off` in each project where it is on.
2. In Claude Code, type `/plugin uninstall maxkeep@maxme`, then
   `/plugin marketplace remove maxme`. Skip the second one if you installed MaxWatch
   from here too, because it would remove that as well.
3. Delete `~/.maxme/`, and `.maxme/` in each project if you don't want to keep your
   rules.

If you turned on rules for every project, or built MaxKeep from source, follow the
[full steps](GUIDE.md#turning-it-off-or-removing-it) instead. The order matters.

## Also from MAXME

MaxKeep looks after what comes from your own work. MaxWatch looks after what
changes from outside.

[MaxWatch](https://github.com/maxme-dev/maxwatch) reports updates, retiring AI
models and known vulnerabilities in your Claude setup and projects, and holds plugin
updates until you approve them. It is a separate plugin in the same marketplace, and
each works without the other:

```text
/plugin install maxwatch@maxme
```

If you already installed Watch from its own marketplace, keep that one. You don't
need both.

## More

- [Guide](GUIDE.md): all commands, settings and files
- [Contributing](CONTRIBUTING.md): build it, test it, change it
- [Changelog](CHANGELOG.md)

MaxKeep is inspired by and built from [AXME Code](https://github.com/AxmeAI/axme-code);
I made my own because I wanted to see and control which rules Claude gets, with none
changing without my approval. The [notice](NOTICE.md) says what comes from AXME Code.

## Licence

MaxKeep is free to use, also at work, and you can change it for your own use. You
can share it free of charge for non-commercial purposes, but you can't sell it. The
[licence](LICENSE) has the exact terms. The parts from AXME Code, and versions already
published under the MIT licence, stay under MIT.
