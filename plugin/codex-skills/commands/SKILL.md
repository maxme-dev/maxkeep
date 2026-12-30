---
name: commands
description: How the user turns maxkeep on or off in a project, reviews the rules that wait for them, lists the rules or takes one out. Use it when they ask for one of these.
---

Only the user can do these. They type one as a message of its own, and a form opens. If a message told you
that they just did, call the tool `user_form` once. Otherwise tell them what to type. Never answer for them.

| The user wants to | They type | Or in their own terminal |
|---|---|---|
| Turn it on | `maxkeep start` | `node "<plugin>/cli.mjs" init "<project>"` |
| Review the rules that wait | `maxkeep review` | `node "<plugin>/cli.mjs" review "<project>"` |
| Take a rule out | `maxkeep retire <ID>` | `node "<plugin>/cli.mjs" retire <ID> "<project>"` |
| Turn their own rules on or off | `maxkeep personal` | `node "<plugin>/cli.mjs" personal on` |
| Turn it off | `maxkeep off` | `node "<plugin>/cli.mjs" off "<project>"` |

For a terminal line, write out the full path of the project, and of cli.mjs, which is two folders above this
file's folder. Never run one yourself: the safety gate blocks it.

You may run `node "<plugin>/cli.mjs" rules "<project>"` and `log "<project>"` yourself: they only read.

The gate works in Codex only after the user has trusted its hooks, with /hooks. Say so when they turn it on.
New rules count from the next session.
