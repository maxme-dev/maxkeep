# Security

MAXME Keep is a beta. Only the newest version gets fixes.

## Report a problem

Report it privately on GitHub: open the repository's **Security** tab and choose
**Report a vulnerability**, or use
[this form](https://github.com/maxme-dev/maxme-keep/security/advisories/new). Don't
put details of a security problem in a public issue.

<!-- AT LAUNCH: turn on private vulnerability reporting in the repository's
settings. Until then the form doesn't work. If the public repository has another
address, change the link. -->

Please include:

- the version, from `/plugin` or `maxme --version`, and your operating system
- what you did, what happened, and what you expected
- for a command the gate should have stopped, the output of
  `maxme hook test "<command>"`, which runs nothing

Leave out real keys, passwords and private session text.

## What counts as a security problem

Report these privately:

- Claude can approve a proposal, or change MAXME's rules, settings or hooks, in
  a way the gate is meant to stop
- a rule is added without asking although you never turned that on, or an automatic
  rule replaces another one or changes the gate
- a cloned project's `.maxme/` counts before you trusted it
- MAXME sends data somewhere the
  [guide](GUIDE.md#what-leaves-your-computer) doesn't list
- a secret ends up in a saved rule although it has a common, recognizable form
- Claude can start `/maxme:dream` or its reader without you
- the gate fails and lets the command through

A plain command that the gate should know, or a harmless one it blocks, is an
ordinary bug. If you aren't sure, report it privately.

## What the safety gate covers

In a project where MAXME is on, a hook checks tool calls before Claude Code runs
them. The answer comes from fixed rules, with no model involved.

- **Shell commands.** It splits the line into commands and checks each one. It
  sees through common wrappers such as `sudo` and `bash -c`.
- **Files that Claude reads, edits or writes** with its own file tools, checked
  against the closed and read-only paths.
- **MAXME's own files and hooks.** It blocks Claude from changing them, and from
  running the commands that are meant for you.

If the check itself fails, the call is blocked. This needs Claude Code 2.1.295
or newer.

## What it doesn't cover

The gate protects against mistakes. It is not a security boundary.

- **Disguised commands.** A command built from variables, decoded from other
  text, set up as an alias, or run by a script or another program can get
  through. The gate sees `npm run release`, not what that script does. A push to
  `main` from inside a script, or set up in git's own config, gets through too.
- **Commands with no rule.** Anything the rules don't name is allowed, such as
  `rm -rf src`.
- **Secrets by another route.** Closed paths such as `.env` are checked when
  Claude names the file. A search through a whole folder can still show what is
  in it.
- **Other tools.** Closed paths aren't checked for tools from other MCP servers.
- **Projects where it isn't on.** That includes a cloned project until you run
  `maxme trust`, and a trusted one after you move it.
- **Rule files in a cloned project.** Claude Code loads `.claude/rules/` by
  itself. MAXME can't stop that, so read those files first.
- **Automatic rules, if you turn them on.** MAXME checks that you typed the words a rule
  is based on. It can't check that the rule means the same, and text you pasted can look
  like yours. Read what the next session shows you.
- **You.** The gate checks Claude, not what you type yourself.
- **Your forms, in every case.** The gate stops Claude from opening the approval
  forms, from starting the plugin's server or a second Claude Code to answer them,
  and from adding a hook in Claude Code's settings that would. A disguised command
  can get past that. So can a hook of another plugin, and an agent that you let
  control your screen.

For real isolation, run Claude Code in a container or a virtual machine. Keep
branch protection on, and give Claude only the credentials it needs.

## Your data

- Rules, logs and session records are plain files on your computer. MAXME doesn't
  encrypt them.
- `/maxme:dream` sends a trimmed copy of finished sessions to Anthropic, through
  your own Claude Code. It replaces what looks like a key or password and removes
  `<private>` text. That filter can miss things.
- Where MAXME is on, Claude can search past sessions with `recall`, also without
  being asked. What it finds goes to Anthropic as part of the open session, after
  the same filter. The setting `history.skip` leaves folders out completely.
- Your own preferences and lessons are in `~/.maxme/`, never in a repo. They load
  nowhere until you turn them on with `/maxme:personal`.
- The agent that `/maxme:dream` uses has two tools. It can't open files, run
  commands or go online, and a person still approves what it proposes.
- `/maxme:tidy` sends your approved entries and the project files it opens the
  same way. It can read files, but not change them or run commands.
- Approved rules and their quotes are shared through git unless you run
  `maxme config set git off`.
