# StudyBook

[![Check](https://github.com/thekarandeveloper/studybook/actions/workflows/ci.yml/badge.svg)](https://github.com/thekarandeveloper/studybook/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/thekarandeveloper/studybook?sort=semver&display_name=tag)](https://github.com/thekarandeveloper/studybook/releases)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

**Your notes, read as a book.** A folder of notes becomes two facing pages with a tick on
every heading, so what you have studied is on the page rather than in your memory.

Your notes are never moved, renamed or written to.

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
- **Ask the Claude on your own machine.** About a passage you point at, the chapter, the
  whole book or every book, and have it make the change you ask for, at once with Undo or
  shown first; and a whole new book planned chapter by chapter for you to agree with
  before a file is made.
- **Study for the job you want.** The contents' Job tab reads open iOS jobs from about 85
  companies' job boards (Swiggy, Paytm, CRED, Amazon, Atlassian, Airbnb…), remote job boards
  and Hacker News, and interview write-ups from LeetCode, once a day. It stars the topics
  they ask for in the contents and on the page, with the share of jobs beside each, marks
  today's reads, and lists at the foot of a book, and in the library, what is wanted that
  your notes do not teach yet. Off until you turn it on.
- **One topic, written once.** A topic several books need is kept as a record in
  `Knowledge/`, and a book reads it with `![[swift.witness-table#Definition]]`. The
  words arrive as part of the note — a tick of their own, counted in the page count, found
  by search — and a change asked for there is written into the record, so every book that
  reads it changes with it.

The whole of it, feature by feature, is in [the guide](docs/GUIDE.md).

## Network use

StudyBook reads and keeps everything on your own device. It uses the network for two
things only:

- When you press **Send** in *Feedback*, the words in that box, the reply email if you
  typed one, and the StudyBook and Obsidian versions are sent to the developer by email
  through [Formspree](https://formspree.io). Nothing is sent unless you press Send.
- When you turn on the **job market** (off by default), StudyBook reads public job
  listings once a day: the job board APIs of Greenhouse, Lever, Ashby, SmartRecruiters,
  Workday and Recruitee for the companies listed in `src/core/market/sources.ts`, the
  careers sites of Amazon and Atlassian, Himalayas, Remotive, RemoteOK, Jobicy, We Work
  Remotely, Arbeitnow, Hacker News (through Algolia) and LeetCode Discuss; and Adzuna or
  JSearch only if you give them a key of your own. These are requests for listings: they
  carry the job you study for as a search word, nothing about you and nothing from your
  vault. What comes back is kept in `.studybook/market/` in the vault. Choosing a job in
  the goal box searches [ESCO](https://esco.ec.europa.eu), the EU's open list of
  occupations, with the words you type. With **AI search** on, the Claude command-line tool
  on your machine is also asked, once a day, to describe the job from real postings, look
  for openings and find interview write-ups; it is told the job, the levels and the places,
  and nothing from your vault.
- With **Sync with Life** on in the Job tab, StudyBook writes the jobs for you (title,
  company, place, link) to `.studybook/jobs.json` in the vault, and reads Life's list of
  purposes and goals from Life's own folder on this Mac. Nothing leaves the machine.

Nothing from your vault is ever sent.

*Ask* runs the Claude command-line tool installed on your own machine; what it sends is
between you and that tool.
