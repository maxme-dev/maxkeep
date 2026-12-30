---
name: retire
description: Take an approved rule out of use
argument-hint: "[ID of the rule, such as R-001]"
disable-model-invocation: true
---

The user wants to take a rule out of use. The form for it didn't open. Only a person may do this, so don't run it. Reply with only this: they can paste this line in their own terminal.

```bash
node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" retire $ARGUMENTS "${CLAUDE_PROJECT_DIR}"
```
