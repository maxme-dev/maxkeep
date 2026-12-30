---
name: dream
description: Read finished sessions of this project and propose rules for your review
argument-hint: "[how many sessions, 1 if left out]"
context: fork
agent: maxkeep:session-reader
background: false
allowed-tools: mcp__plugin_maxkeep_maxkeep__read_session, mcp__plugin_maxkeep_maxkeep__submit_proposals
disable-model-invocation: true
---

Read finished sessions of the project in ${CLAUDE_PROJECT_DIR} and hand in your proposals. How many sessions the user asked for: "$ARGUMENTS". If that is empty, read one.
