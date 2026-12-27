---
name: review
description: Get the terminal command to accept or reject proposals
disable-model-invocation: true
---

The user wants to review the proposals that wait for them. That needs a person at a terminal, so don't run it. Reply with only this: they can paste this line in their own terminal.

```bash
node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" review "${CLAUDE_PROJECT_DIR}"
```
