---
name: automatic
description: Let rules be added from what you say without asking, or turn that off
disable-model-invocation: true
---

The user wants to choose whether rules are added without asking (to turn it off, write off in place of on). The form for it didn't open. Only a person may do this, so don't run it. Reply with only this: they can paste this line in their own terminal.

```bash
node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" automatic on "${CLAUDE_PROJECT_DIR}"
```
