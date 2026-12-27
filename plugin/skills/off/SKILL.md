---
name: off
description: Get the terminal command to turn maxme off in this project
disable-model-invocation: true
---

The user wants to turn maxme off in this project. That needs a person at a terminal, so don't run it. Reply with only this: they can paste this line in their own terminal.

```bash
node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" off "${CLAUDE_PROJECT_DIR}"
```
