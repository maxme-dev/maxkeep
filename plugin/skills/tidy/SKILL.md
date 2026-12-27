---
name: tidy
description: Check the approved rules for outdated, double or unclear ones, and propose changes for your review
context: fork
agent: maxme:rule-checker
background: false
allowed-tools: Read, Grep, Glob, mcp__plugin_maxme_maxme__recall, mcp__plugin_maxme_maxme__propose
disable-model-invocation: true
---

Check the approved entries of the project in ${CLAUDE_PROJECT_DIR} and propose changes where they are needed.
