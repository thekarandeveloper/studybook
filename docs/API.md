# Talking to StudyBook

StudyBook keeps what it knows in the plugin's `data.json`, with a copy in the vault at
`.studybook/data.json`. This page is about asking it things, and telling it to do things,
from outside the reader.

There are three doors onto the same facts. Pick by where the caller runs.

| Caller | Door |
|---|---|
| Another Obsidian plugin, Templater, DataviewJS | `app.plugins.plugins.studybook.api` |
| A script, a shell, an agent that can open a URL | `obsidian://studybook?do=…` |
| Anything that can only read files, Obsidian open or not | `.studybook/status.json`, and `.studybook/contents.json` for every heading |

Nothing here writes to a note. StudyBook never edits your Markdown; ticks, highlights and
drawings live in its own data. Every call that changes something goes through the same
undo history a person's clicks do, so `Ctrl/Cmd+Z` in the reader undoes it.

---

## 1. The api object

```js
const sb = app.plugins.plugins.studybook.api;
sb.version;                       // 1
```

### Reading

```js
sb.books()
// [{ root: "2. DSA", title: "DSA", notes: 16, topics: 243, done: 71, archived: false }, …]

sb.notes("2. DSA")
// [{ path: "2. DSA/901-The Pattern List.md", title: "The Pattern List", done: 3, topics: 19 }, …]

sb.topics("2. DSA/905-Binary Search.md")
// [{ heading: "The three templates", level: 2, done: true }, …]

sb.where()
// { root: "1. Swift", note: "1. Swift/014-Optionals.md", page: 37, total: 288,
//   counting: false, revise: true }
// null when no book is open.

sb.market()
// { updated: "…", jobs: 16, counted: 142, interviews: 12,
//   job: { title: "iOS Developer", from: "ios", search: "normal" },
//   target: { levels: ["junior", "mid"], regions: ["india", "remote"] },
//   skills: [{ skill: "swiftui", label: "SwiftUI", share: 0.35, stars: 3, studied: 0.1 }, …],
//   plan: [{ skill: "system-design", path: "8. System Design/…", heading: 0, topic: "System Design" }, …],
//   gaps: ["git", "computer-networks"] }
// null while the job market is off or has not been read yet.

sb.status()
// { version: 1, written: "…", reading: <where()>, books: [<books()>], market: <market()> }
```

`market` is the job market read against the vault, for the job set in the goal box: `job.from`
says where its profile came from (`ios` and `built-in` are hand-made, `esco` is the EU's
list of occupations, `typed` is a title on no list, `ai` was written by the Claude CLI from
real postings). `share` is the part of matching jobs (the reader's levels and places; other
jobs of the kind count a fifth) that ask for the skill,
`stars` is 0 to 3, `studied` the share of the notes and headings teaching it that are
ticked. `plan` is what the contents mark to read today; `gaps` are skills wanted that no note
teaches. The jobs and interview write-ups themselves are in `.studybook/market/feed.json`,
a line a day in `.studybook/market/history.json`; both are rewritten by each run. A job other
than iOS keeps its own pair, `feed-<job>.json` and `history-<job>.json`, so going back to a
job finds its list again.

`topics` are headings: one tick each. `done` counts the ticked ones. A note with no
headings counts as a single topic, the note itself.

`note` is always a note's own path, and `page` counts through the whole note, even when a
very long note is read in parts.

`counting: true` means the page count is still being worked out in the background, so
`total` is an estimate. The reader shows `≈` while that is true.

### Doing

```js
await sb.open("2. DSA");                                  // open a book
await sb.open("2. DSA", "2. DSA/905-Binary Search.md");   // at a note
await sb.open("2. DSA", "2. DSA/905-Binary Search.md", 4) // at its 5th heading

await sb.mark("1. Swift/014-Optionals.md", true);         // tick the whole note
await sb.mark("1. Swift/014-Optionals.md", true, 2);      // tick its 3rd heading only

sb.revise();        // revise mode on or off, returns whether it is on now
sb.revise(true);    // make sure it is on
sb.turn(1);         // next page; -1 for back
await sb.refreshMarket();   // read the job market again now
```

Heading numbers are positions in the note, from 0, in the order they appear. `sb.topics()`
returns them in that same order, so index 2 there is index 2 here.

---

## 2. The URL

For anything that cannot run JavaScript inside Obsidian. On macOS:

```bash
open "obsidian://studybook?do=open&root=2.%20DSA"
open "obsidian://studybook?do=open&root=2.%20DSA&note=2.%20DSA/905-Binary%20Search.md&heading=4"
open "obsidian://studybook?do=mark&note=1.%20Swift/014-Optionals.md&done=true&heading=2"
open "obsidian://studybook?do=revise&on=true"
open "obsidian://studybook?do=turn&by=1"
open "obsidian://studybook?do=market"
open "obsidian://studybook?do=market&refresh=true"
open "obsidian://studybook?do=status"
```

On Linux use `xdg-open`, on Windows `start`. Add `&vault=Study` (the vault's folder name)
when more than one vault is open.

**`do` and `note`, never `action` and `path`.** Both of those are Obsidian's: it replaces
`action` with the handler's name, so the plugin never sees `open` or `mark`, and it reads `path`
as a file on disk to choose the vault, so a vault-relative path stops the URL with
"Vault not found" before StudyBook runs. Until 2026-12-18 this page said `action` and `path`,
and no URL that used them ever worked.

| do | takes | does |
|---|---|---|
| `open` | `root`, optional `note`, optional `heading` | opens a book, at a note, at a heading |
| `mark` | `note`, `done` (default true), optional `heading` | ticks or unticks |
| `revise` | optional `on` | revise mode on, off, or toggled |
| `turn` | optional `by` (default 1) | turns pages |
| `market` | optional `refresh` | opens the Job tab of the contents, or reads the market again |
| `recommend` | optional `skill` | opens the recommended books, at the one for a skill |
| `status` | nothing | rewrites `.studybook/status.json` |

A URL cannot hand anything back, so **every action rewrites `.studybook/status.json`**.
Read that file for the result. Obsidian must be running for a URL to do anything.

Remember to percent-encode: spaces become `%20`, and folder names here usually have one.

---

## 3. The status file

`.studybook/status.json`, in the vault, next to the notes:

```json
{
  "version": 1,
  "written": "2026-11-26T11:20:05.412Z",
  "reading": { "root": "1. Swift", "note": "1. Swift/014-Optionals.md",
               "page": 37, "total": 288, "counting": false, "revise": true },
  "books": [ { "root": "1. Swift", "title": "Swift", "notes": 105,
               "topics": 892, "done": 311, "archived": false } ],
  "market": { "updated": "2026-12-08T04:30:00.000Z", "jobs": 16, "counted": 142, "interviews": 12,
              "job": { "title": "iOS Developer", "from": "ios", "search": "normal" },
              "target": { "levels": ["junior", "mid"], "regions": ["india", "remote"] },
              "skills": [ { "skill": "swiftui", "label": "SwiftUI", "share": 0.35, "stars": 3, "studied": 0.1 } ],
              "plan": [ { "skill": "swiftui", "path": "4. Swift UI/001-@State & @Binding.md", "topic": "@State & @Binding" } ],
              "gaps": [ "git" ] },
  "trouble": { "what": "bookmark", "why": "Diagram: You press Save — \"dia:1\" is not in 001-Proton Clone.md any more",
               "when": "2026-11-26T11:19:58.004Z" }
}
```

`trouble` is the last thing the reader asked for that did not work, and why, in one line.
It is absent until something does. It is there so a person — or an agent helping them —
can see what happened without opening the developer console.

Rewritten when progress changes, when the plugin loads, on any URL action, and when
something goes wrong. It is a
**report, not a source of truth**: delete it and nothing is lost, it comes back. Never
write to it, and never write to `data.json` while Obsidian is running, because the plugin
keeps its own copy in memory and will overwrite yours.

If you want to read the full picture rather than the summary, read
`.studybook/data.json`. Its shape is `Data` in `src/main.ts`.

---

## 3a. The contents file

`.studybook/contents.json`: every book, every note in reading order, and every heading with
its tick. It is written with the status file, but only when something in it changed (a
tick, a note, a heading), so a file watcher can read each new copy as news.

```json
{ "version": 1, "written": "…",
  "books": [ { "root": "12. Projects", "title": "Projects", "archived": false,
    "notes": [ { "path": "12. Projects/001-Proton Clone.md", "title": "Proton Clone", "done": false,
      "topics": [ { "heading": "S01 Teardown", "key": "s01 teardown", "level": 1, "done": true,
                    "ticked": 1798600000000, "revised": [1798900000000] } ] } ] } ] }
```

`ticked` is when it was ticked and `revised` each time it was gone over again, both in
milliseconds and absent until they happen. A note with no headings carries them itself.

`key` is the heading's id inside the note, the one its tick is kept under. Match headings by
`key`, not by text or position; ask for a tick by position (`heading=` in the URL), working the
position out from the latest copy. A note's `done` is true when every topic is ticked. Ticking a
heading ticks the headings under it.

Like the status file it is a report: never write to it.

### Life reads it

Life (Karan's planner, `~/Documents/Life`) keeps a task in step with a book. A task's menu has
**Link to a book**: a book makes the task's sub-tasks its chapters (notes), a chapter makes them
its headings, the note's top level only. From then on:

- a tick in Life is sent here as `obsidian://studybook?do=mark…` (whole note for a chapter,
  `heading=<position>` for a heading), opened in the background;
- a tick here reaches Life through this file: Life watches it and ticks or unticks the task;
- a chapter or heading added to the book is added to the task; one renamed is renamed. One that
  goes away is left in Life as it was: nothing a person ticked is deleted.

A change to the shape of this file breaks Life. Change both together, and say so in both
repos' notes.

Life shows the Revise list too, from the times above, worked out with this repo's own
`src/core/revise.ts` (copied there by Life's `npm run sync:market`). The record stays here:

- marked revised in Life: `do=revised&note=…[&heading=<position>,<position>…]&on=true|false`, one or several at once;
- a topic pressed in Life: `do=open&root=…&note=…&heading=<position>`, the book at that page and nothing beside it.

## 3b. The job in Life

Karan's planner, Life (`~/Documents/Life`), can connect one of its purposes to a job. It then
owns the job: it reads the job market with this repo's own engine (`src/core/market`, which Life
builds from here), files the applying and studying as its tasks, and says so in two files in
`iCloud Drive/Life`, or in `~/Library/Application Support/Rachna Labs/Life` when Life is kept on
this Mac alone (`places.json` beside it says so). StudyBook reads both and writes neither.

`studying.json`, every purpose with a job:

```json
{ "version": 1, "studying": [ { "purpose": "<id>", "name": "Top iOS Developer",
    "job": { "id": "ios", "title": "iOS Developer", "how": "ios", "…": "RoleProfile, roles.ts" },
    "target": { "roles": ["ios"], "levels": ["junior", "mid"], "regions": ["india", "remote"] },
    "feed": "feed-ios.json", "last": 1798600000000 } ] }
```

`market/<feed>`: a `FeedFile` (`src/core/market/run.ts`): the jobs, the interview write-ups,
how each source answered, and the history. `last` changes with every new one.

While a job is there it is the one the stars, the day's plan and the recommended books are for:
the Job tab is gone from the contents, the library says the job is set in Life, and StudyBook
reads no job board. With no job there, or `market.life.follow` false in the settings, StudyBook
keeps to its own. More than one: `market.life.purpose` picks, else the first.

A change to either file's shape, or to the engine, is a change to both repos.

---

## 4. The knowledge base

A topic that belongs to several books is written once, as a **record**, and read from there
by every book that needs it. The records are notes in `Knowledge/records/`, one per
topic, named after it: `swift.witness-table.md`. Their `##` headings are the fields.

A book asks for one on a line of its own:

```
![[swift.witness-table#Definition]]      one field
![[swift.witness-table]]                 every field, each under a heading
```

StudyBook replaces those lines with the record's own Markdown **before it reads the note at
all**, so what follows is true of a record's words exactly as it is of words typed into the
note: they have a heading and a tick, they are counted in the page count, search finds
them, a highlighter marks them, and Ask answers about them.

### What that means for a script or an agent

- **Read the note, not the page.** `app.vault.read(file)` gives you the note as it is on
  disk, with the `![[…]]` lines. What the reader sees is
  `app.plugins.plugins.studybook.knowledge.text(file)`.
- **`sb.topics(path)` counts a record's fields as topics of the note**, because they are:
  each one has a tick. The order is the order on the page.
- **Write a change where the words live.** A change to a shared section belongs in the
  record's file, not in the book that reads it. Writing it into the book would put a second
  copy of the topic back in the vault, which is the thing the base exists to stop.
- **The folder is not a book.** It is in no book, on no shelf, and in no page count. Rename
  it in Settings; empty the setting and records are off.
- **Nothing disappears.** A record that is not there, a field that is empty, an embed
  written inside a sentence: each is left on the page exactly as it was written. `kb check`
  lists them.

### The tool

`scripts/kb.py` in this repo, against the vault at `$STUDY_VAULT` (or the Study vault in
iCloud by default):

| Command | What it does |
|---|---|
| `kb find <words>` | what the base already says. **Run this before writing anything** |
| `kb show <id> [--field F]` | a record, whole or one field |
| `kb new <id> --title …` | an empty record from the template |
| `kb check [--strict]` | ids, fields, needs, and every embed in every book |
| `kb index` | writes `used_by` back into each record's frontmatter |
| `kb link` | fills each record's `related` from its own note's *Linked concepts* line |
| `kb report [--term …]` | topics explained in more than one note |
| `kb cards` | turns this vault's revision cards into records both views read |
| `kb adopt --id … --field … --from "note#heading"` | moves a passage into a record |
| `kb undo [--list]` | puts the last change back |

`cards` is the one that built this vault's base. A chapter's overview note holds a flashcard
per topic — *Definition*, *When we use*, *Remember* — and the topic has a long note of its
own; those three lines are general truths, so they become the record and both notes read it.
The three lines go into the record **exactly** as they were typed, bullet and bold label
included, so a card page is character for character the page it was, and the proof is that
`cards` checks precisely that before it keeps anything: it reads every note it touched with
the records laid back in and compares. If one has changed, every file goes back.

`adopt` is a dry run unless you pass `--apply`. When it does write, it copies both files
into `~/Backups/Study-vault/kb/<when>/` first, writes the record, checks the record holds
the passage **character for character**, and only then replaces the passage with the embed.
If any of that fails, both files are put back as they were. A field that is already written,
differently, is never overwritten: the second version goes under `To merge` with a line
saying where it came from, and `kb undo` walks the changes back one at a time.

### In the plugin

```ts
const kb = app.plugins.plugins.studybook.knowledge;
kb.on                       // false when the setting is empty
kb.where()                  // "Knowledge"
kb.all()                    // every record, by id
kb.get("swift.witness-table")
await kb.text(file)         // the note as it is read
kb.usedBy("swift.witness-table")   // the notes that embed it
```

---

## Notes for agents working in a vault

- **Moving notes.** Move them with Obsidian open if you can, because StudyBook follows a
  rename it is told about. If you move them with a script while Obsidian is shut, the
  plugin repairs what it can on next load: a stranded note whose file name points at
  exactly one note in the vault is matched back to it, and anything ambiguous is left
  alone. You will see a notice saying how many came back.
- **Renaming a heading** keeps its tick: headings are matched by normalised text, and
  small edits survive.
- **Paths are vault-relative**, with `/`, and no leading slash. The root `""` means the
  whole vault read as one book.
- **Ask before ticking.** `done` is a record of what a person has studied. Writing to it
  on their behalf, without being asked to, makes their own progress a lie.
- **Look a topic up before writing it.** `kb find <topic>`. A topic the knowledge base
  already holds is embedded, not retyped; see section 4.
