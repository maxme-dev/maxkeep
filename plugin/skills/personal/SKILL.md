---
name: personal
description: Turn your own rules, which count in every project, on or off
disable-model-invocation: true
---

The user wants to turn their own rules on or off (for off, the line ends with off). The form for it didn't open. Only a person may do this, so don't run it. Reply with only this: they can paste this line in their own terminal.

```bash
node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" personal on
```
