# StudyBook

[![Check](https://github.com/thekarandeveloper/studybook/actions/workflows/ci.yml/badge.svg)](https://github.com/thekarandeveloper/studybook/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/thekarandeveloper/studybook?sort=semver&display_name=tag)](https://github.com/thekarandeveloper/studybook/releases)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

**Your notes, read as a book.** A folder of notes becomes two facing pages with a tick on
every heading, so what you have studied is on the page rather than in your memory.

Your notes are never moved, renamed or written to.

<!-- The hero goes here the moment docs/images/shots/spread.png exists:
     node scripts/graphics.mjs  →  ![](docs/images/hero.png) -->

![Mark it up](docs/images/marks.png)

![Ask about the page](docs/images/ask.png)

![Start a new book](docs/images/newbook.png)

## Install

**From Obsidian.** Settings → Community plugins → Browse → search *StudyBook* → Install,
then Enable. Updates arrive the same way.

**From a release.** Download `main.js`, `manifest.json` and `styles.css` from the
[latest release](https://github.com/thekarandeveloper/studybook/releases/latest) into
`<vault>/.obsidian/plugins/studybook/`, then enable it under Community plugins.

**From source**, into the Study vault (iCloud), from this folder:

```sh
npm install
npm run install-vault          # builds, copies main.js, manifest.json and styles.css,
                               # and switches the plugin on in community-plugins.json
```

Then reload Obsidian (Command palette: **Reload app without saving**, or quit and reopen)
and check **Settings → Community plugins → StudyBook** is on.

Another vault: `STUDYBOOK_VAULT="/path/to/vault" npm run install-vault`. The script copies
rather than links, because iCloud Drive does not sync a symlink. It never touches the
plugin's `data.json`, so progress and notes survive a reinstall.

By hand: copy `main.js`, `manifest.json` and `styles.css` (or unzip a release) into
`<vault>/.obsidian/plugins/studybook/` and switch it on in Community plugins.

Needs Obsidian 1.8.7 or later. It works on desktop and on iPhone and iPad.


## What it does

- **Reads a folder as a book.** Covers, a printed contents, chapter openers, page numbers,
  one page or two, and a page that never reflows, so the page a thing is on stays the page
  it is on.
- **Tracks what you have studied.** A tick on every heading, and progress on every chapter,
  every note and the shelf.
- **Revises.** One press closes the sections you have ticked; a second closes every answer
  in the book.
- **Marks up.** Five highlighters, a pen, arrows, text on the page, sticky notes, and
  bookmarks you can look at without leaving the page you are on.
- **Draws your canvases** as chapter maps, and opens any diagram whole.
- **Asks.** About the chapter, a passage, or a block, answered by the Claude CLI on your own
  machine.
- **Makes a book.** Say what it is about and how you want to study it, and the chapters,
  notes and headings are planned for you to agree with before a file is made.

The whole of it, feature by feature, is in [the guide](docs/GUIDE.md).

## Asking Claude

Asking is the one part of StudyBook that is not wholly local, and it is entirely optional:
nothing is sent anywhere until you press Ask.

- It runs the `claude` command-line tool that is already installed and signed in on your
  machine. StudyBook has no API key, no account and no server of its own, and asks for no
  credentials.
- **Desktop only.** A phone has no process to spawn, so the Ask button is not shown there
  and nothing else changes.
- **No CLI, no feature.** With `claude` not installed, the button stays hidden; the rest of
  the book works exactly as it does now.
- **What is sent** is only what the question needs: the passage or the chapter you asked
  about, the note's name, where you are in the book, and any file you attached yourself.
  Never the whole vault.
- **It cannot write to your notes.** The CLI is run with read-only tools. A change it
  proposes comes back as text, is shown to you as the note would read, and is written by
  StudyBook itself only when you press the button that applies it.
- **What it costs** is whatever your own Claude plan charges for those tokens. StudyBook
  takes nothing and adds nothing.

## Talking to it from outside

Another plugin, a script, or an agent working in the vault can ask StudyBook what it knows
and tell it what to do: an `api` object inside Obsidian, an `obsidian://studybook?…` URL
from outside it, and a `.studybook/status.json` report that can be read with Obsidian shut.
See [docs/API.md](docs/API.md).

## Develop

```sh
npm install
npm run dev             # rebuild main.js on every save
npm run install-vault   # build and copy into the vault
npm run check           # typecheck, tests, production build
npm test                # the core tests only (Node's own runner, no framework)
```

Node 22.6 or later runs the TypeScript tests directly. The code:

| Path | What |
|---|---|
| `src/core/` | Pure TypeScript, no Obsidian: names and natural order, headings and their keys, what is in a book, progress, highlight anchoring, canvas placement, page arithmetic. All tested. |
| `src/ui/reader.ts` | The view: spreads, page counting, navigation, links, live updates |
| `src/ui/flow.ts` | Lays one note out as a row of pages (CSS columns) and measures it |
| `src/ui/contents.ts` | Contents and Notes drawer |
| `src/ui/annotate.ts` | Selection bar, highlights, sticky cards |
| `src/ui/canvasmap.ts`, `viewer.ts` | Chapter maps and the full-screen viewer |
| `src/main.ts` | Data, commands, menus, vault events |
| `docs/DESIGN.md` | Why it is built the way it is |

Dependencies are development only: `obsidian` (the API types), `typescript`, `esbuild`.
Nothing is bundled into the plugin but its own code.

## Packaging

```sh
npm run package         # check, then release/studybook-<version>/ and a .zip
```

To publish a version:

```sh
npm version patch        # or minor / major: writes package.json, manifest.json, versions.json
git push --follow-tags   # the tag builds on CI and leaves a draft release
```

The tag is the bare version (`0.1.1`, never `v0.1.1`), because Obsidian installs the
release whose tag matches `manifest.json`. The workflow attaches `main.js`,
`manifest.json` and `styles.css` and leaves the release as a draft; add the notes from
[`CHANGELOG.md`](CHANGELOG.md) and publish it.

A plugin is listed by submitting the repository at
[community.obsidian.md](https://community.obsidian.md) with a linked GitHub account; the
review is automatic and reports back there.

## Similar plugins

None of these pages notes into facing pages or tracks study progress per heading, which
is why this one exists. The closest:

- **BookNav**: previous / next links you write in each note. Navigation only, no pages.
- **Vault 2 Book**: compiles linked notes into one long file.
- **Book Smith**, **Writing**, **Bindery**, **Book Exporter**: for writing and exporting
  a manuscript, not reading notes.
- **Awesome Reader**, **Book Reader**: read EPUB and PDF files, with progress, not notes.
- **SoftView**: a calmer reading view for a single note.
- **Next TOC**, **Note Reading Progress**: a contents panel and scroll progress for one
  note.

## Contributing

Issues and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md) for how the
code is laid out and what a change is expected to come with. Security reports go the way
[SECURITY.md](SECURITY.md) describes, not into a public issue.

## Licence

[MIT](LICENSE). The bundled handwriting face is Kalam, Copyright (c) 2014 Indian Type
Foundry, under the SIL Open Font License 1.1 — see
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
