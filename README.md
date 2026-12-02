# StudyBook

[![Check](https://github.com/thekarandeveloper/studybook/actions/workflows/ci.yml/badge.svg)](https://github.com/thekarandeveloper/studybook/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/thekarandeveloper/studybook?sort=semver&display_name=tag)](https://github.com/thekarandeveloper/studybook/releases)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

**Your notes, read as a book.** A folder of notes becomes two facing pages with a tick on
every heading, so what you have studied is on the page rather than in your memory.

Your notes are never moved, renamed or written to.

![StudyBook](docs/images/hero.png)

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

- **Any folder is a book.** Covers, a printed contents, chapter openers, page numbers, one
  page or two, your diagrams and canvases drawn in, and a page that never reflows, so the
  page a thing is on stays the page it is on.
- **A tick on every heading.** Progress on every chapter, every note and the whole shelf,
  and one press folds away what you have already studied, so the page becomes the questions
  and you answer them.
- **Mark the page up.** Five highlighters, a pen, arrows, text on the page, sticky notes,
  and bookmarks you can read without leaving the page you are on.
- **Ask the Claude on your own machine.** About the chapter or a passage you point at, and
  a whole new book planned chapter by chapter for you to agree with before a file is made.

![Ticks](docs/images/ticks.png)

![Mark it up](docs/images/marks.png)

![Ask](docs/images/ask.png)

The whole of it, feature by feature, is in [the guide](docs/GUIDE.md).
