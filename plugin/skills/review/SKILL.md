---
name: review
description: Accept or reject the rules that wait for you, in a form
disable-model-invocation: true
---

The user wants to review the proposals that wait for them. The form for it didn't open. Only a person may do this, so don't run it. Reply with only this: they can paste this line in their own terminal.

```bash
node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" review "${CLAUDE_PROJECT_DIR}"
```
