# Contributing to StudyBook

Thank you for looking. StudyBook is a reading tool first: the test of any change is whether
someone studying from their own notes is better off, not whether the feature is clever.

## Getting set up

```sh
npm install
npm run dev                     # rebuild main.js on every save
npm run install-vault           # build and copy into the vault
STUDYBOOK_VAULT=/path/to/vault npm run install-vault
npm run check                   # typecheck, tests, production build: run this before a PR
```

Node 22.6 or later, because the tests are TypeScript run directly by Node's own test
runner. There is no test framework and no linter config to fight with.

## How the code is laid out

| Path | What belongs there |
|---|---|
| `src/core/` | Pure TypeScript with no DOM and no Obsidian import: names, ordering, headings, progress, page arithmetic, highlight anchoring, prompt building. Every file here has tests. |
| `src/ui/` | Everything that touches the DOM or Obsidian: the reader view, the flow that lays a note out as pages, the panels, the toolbar. |
| `src/main.ts` | The plugin: data, commands, menus, vault events. |
| `src/styles.css` | All of the look. `styles.css` at the root is built from it; never edit that one. |
| `docs/DESIGN.md` | Why it is built the way it is. Read this before a structural change. |

A rule worth knowing: logic goes in `src/core/` where it can be tested without a browser.
If a bug is in arithmetic or in matching, the fix belongs there with a test, not in the view.

## What a change should come with

- `npm run check` passing: typecheck, tests, build.
- A test for anything in `src/core/`, and for any bug that could come back.
- No `innerHTML`, no `as any`, no `console.log` left behind, and no styles written in
  TypeScript that could be a class in `src/styles.css`.
- Notes are sacred: nothing may write to a note except the two actions that already do, and
  both show the change first. A pull request that writes to a note silently will not be
  merged, however useful it is.
- A line in `CHANGELOG.md` under *Unreleased*, in the voice of the entries around it.

## Reporting something

Use the issue templates. For anything that looks like a security or privacy problem, read
[SECURITY.md](SECURITY.md) first and do not open a public issue.
