# Contributing

MAXME Keep changes often. Open an issue before you start on
something large, so that you don't build what won't be merged. Report security
problems as [SECURITY.md](SECURITY.md) says, not in an issue.

MAXME Keep is under the [Sustainable Use License](LICENSE). By contributing, you agree
that your own work is available under the MIT License, so that it can be part of
MAXME Keep and of paid MAXME products.

## Set up

You need Node 20 or newer.

```bash
npm ci
npm run lint
npm test
npm run build
```

`npm run lint` checks the types. All of these must pass; they also run on Linux,
macOS and Windows for each pull request.

**Run the tests with `npm test`.** It uses a temporary home folder. A test file
started directly can change your real `~/.maxme/` and Claude Code settings.

`npm run build` makes your own build in `dist/`, and `npm link` puts it on your
PATH as `maxme`. `npm run build:plugin` makes the plugin in `plugin/`, the way it
is published. Don't commit that folder; a release does.

To try a change by hand, use a throwaway project, and point `HOME` and
`CLAUDE_CONFIG_DIR` at a temporary folder. `maxme init` adds hooks to whichever
Claude Code settings it finds.

## Make a change

- One fix per commit, each with a test. Write the failing test first.
- If the safety gate gives a wrong answer, add the command to the table in
  `test/gate-cases.test.ts` with the answer it should give. Add a harmless
  command that looks like it too, so that the fix doesn't block too much.
- Update [GUIDE.md](GUIDE.md) when a command, a file location or a
  network call changes, and the README if it mentions it too. Add a line to [CHANGELOG.md](CHANGELOG.md).
- Don't put real keys, session text or personal paths in tests or issues.

## Rules the project keeps

- **Only a person approves.** No tool for the agent may change a rule, a setting
  or a safety rule. It can only propose. The one exception is a person's own choice:
  where they turned on `/maxme:automatic`, `propose` may add a new rule. It stays marked
  as automatic, and never replaces one or touches the gate.
- **The gate has no model in it,** and it blocks when it can't check.
- **No usage tracking.** `test/no-telemetry.test.ts` fails on a new network call
  that isn't on its list.
- **The product name is spelled only in `src/brand.ts`** within `src/`.
  `test/brand.test.ts` checks that.
- **Keep `LICENSE` and `NOTICE.md` in every copy.**
- One plugin serves Claude Code, Codex and Cursor. What differs is in `src/hooks/adapters/`
  and `src/utils/ide-detect.ts`. Say in the docs what was tried in the real app and what wasn't.

## Style

Functions are `camelCase` and start with a verb. Types are `PascalCase`. Files
are `kebab-case.ts`.
