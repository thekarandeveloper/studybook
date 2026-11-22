# StudyBook

An Obsidian plugin that turns a folder of notes into a book: two facing pages like an open
course book, a tick on every heading, chapter maps drawn from your canvases, and
highlights with sticky notes on any text you select. Your notes are never moved,
renamed or written to.

```
 ┌ SwiftUI ─────────────────────────┬──────────────────────────────── SwiftUI ┐   343 of 842 ▢
 │ 5.1.1                            │ ○ 519. @GestureState                     │
 │ Local State                      │  • Definition: holds a value that's live │
 │ ○ 501. @State                    │    only during an active gesture …       │
 │  • Definition: @State stores …   │                                          │
 │ ● 502. @Binding                  │  ┌──────── mermaid ────────┐             │
 │                                  │  └─────────────────────────┘             │
 │          Local State | 342       │          Local State | 343               │
 └──────────────────────────────────┴──────────────────────────────────────────┘
```

## Install

Into the Study vault (iCloud), from this folder:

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

## Use

**The library.** The book icon in the ribbon opens the library in the left sidebar: every
folder of the vault as a book with its own colour, its notes, and how much of it is
studied. The book you are reading has a ribbon on its cover and *Reading* beside its count. Folders inside a folder open under
it. Click a book to read it. Drag books up and down to arrange the shelf, or right-click a
book for *Move up*, *Move down*, *Move to top*, *Back to name order* and *Colour…*.
*Archive* takes a book off the shelf without touching its folder, notes or progress; it
waits, folded away, under **Archived** at the bottom, where right-click → *Unarchive*
brings it back.

**Open a book.** From the library, or right-click any folder: **Open as StudyBook** (the
vault root is the whole vault). Right-click a note:
**Open in StudyBook** opens its book at that note. Command palette: *StudyBook: Open a
folder as a book…*, *Continue reading*, *Open this note in StudyBook*.

**What is in a book.** Every `.md` note under the folder, at any depth. Left out: hidden
folders (`.trash`, `.obsidian`), file names in *Always leave out* (default `CLAUDE.md`,
`AGENTS.md`), and anything you leave out from the contents (right-click → *Leave out of
this book*) or list in settings.

**How it is arranged.** By depth below the book's folder:

| In the vault | In the book |
|---|---|
| a folder directly inside the book | a **chapter**, with an opening page and its own colour |
| a folder inside that | a **section**, with a smaller opening page |
| a note | read as pages; it starts on a fresh page |
| a heading in a note | a **topic**, with its own tick |
| a canvas whose note cards point into a chapter | that chapter's **map**, right after its opener |

**Order.** Natural name order, so `2.` comes before `10.` and `5.1.1` before `501.`. A note
named like its folder, or `index`/`README`, opens its folder. Filesystem order is never
used. To change it, right-click in the contents: **Move up**, **Move down**, **Back to name
order here**. Those choices are stored as a list; a new note nobody placed lands in its
natural place after the placed ones.

**The toolbar.** A frosted bar floats under the book: contents, the highlighter, annotate,
previous and next with *343 of 842* and a progress line, full screen, and ⋯ for the rest
(text size, one page or two, book colour, mark these pages done, open or edit the note). While the book is still being counted the page shows *≈*;
counting happens quietly in the background and is remembered.

**Turning pages.** Next and previous turn the page over like paper: the page bends as it
goes, its edge leading and the paper curling over the spine, lit by its own curve; with one
page it lifts away. Jumps (contents, scrubber, links) go
straight there. *Turn pages* in settings, or the system's reduced motion, switches the
animation off. Keys: ← → or Page Up/Down or Space, the toolbar, a trackpad swipe or the
scroll wheel (one turn per gesture), a swipe on a phone, or drag the thin scrubber on the
right edge.

**One page or two.** Two facing pages when the pane is wide enough for two readable
ones, otherwise one, shown as a spiral-bound pad (a phone always gets one). The cover is a
right-hand page on its own; every chapter then opens a fresh spread on its left-hand page,
with a blank page before it when needed (one at most). In a folder read as a book each
note counts as a chapter; *Every note opens a fresh spread* in settings turns that off.

**Fixed pages.** The book is laid out once on a page of fixed size and never reflows:
resizing the pane, switching one page or two, or making it bigger or smaller only changes
how large the pages are shown, so page numbers and the learning order never move. Bigger
and smaller (⋯ menu, or *Size* in settings) zoom the pages; zoomed past the pane, scroll
to move around and turn with the arrows or the toolbar.

**Contents sidebar.** In a wide pane the contents are docked as a sidebar beside the
book and stay there; its button or × puts it away and brings it back. In full screen
or a narrow pane it slides over the book instead.

**Full screen.** *F*, or the toolbar. Obsidian's window goes full screen with only the
book in it: sidebars, tabs, ribbon and status bar are hidden until you leave (*F* or Esc).

**Ticks.** Every heading has a faint circle in the margin. Tick it and a red pen tick is
drawn over it, each leaning its own way, so what is done stands out at a glance. Ticking
a heading ticks the headings under it too, and the note's own title stands for the whole
note. In the contents a chapter or
note shows full, partly done, or empty, and its circle ticks everything inside it. The
cover, chapter openers and maps show progress as you go; map cards fill in as their notes
are done.

**Highlighter.** *H*, or the marker in the toolbar, picks up a yellow highlighter; click the
marker again for its other colours. Every selection is highlighted the moment you let go, with a pen-like sweep.
*H*, Esc or the marker again puts it down.

**Annotate.** *A*, or the pen in the toolbar (it starts with the Arrow, in blue; click it again for its
menu of tools, colours, undo and stop): **Pen** draws freehand, **Arrow** draws an
arrow by dragging, or with a click where it starts and a click where it points, then opens
a box at its tip for a label, **Text** writes words where you click
(click them again to edit, Enter to finish), **Eraser** removes what it touches. Four ink
colours, and ⌘Z or the undo button takes back the last thing drawn. Drawings are pinned
to the paragraph they start on, so they move with it when the text reflows. *A* or Esc
puts the pen down.

**Highlights and sticky notes.** Without the highlighter, select any text. A bar appears with five colours and
**Note**. A colour highlights; Note highlights and opens a sticky card to write on. A
note shows as a small numbered dot where its highlight ends. Click a highlight or dot to
edit, recolour or remove it. All of them are listed under **Notes** in the contents
drawer, in reading order, with *Copy all as Markdown*. Choosing one turns to it and makes it
blink for two seconds; a topic chosen from the contents blinks the same way.

**Diagrams, images and maps.** Mermaid diagrams render as Obsidian draws them, fitted to
the page. Click any diagram, image or chapter map to open it full screen. Drag to move,
pinch or ⌘-scroll to zoom, double-click or *0* to fit, *+* and *−* to zoom, Esc to close; the
bar at the bottom does the same. In a full-screen map each note card lists
its topics with their ticks; click a card to read that note.

**Back to the source.** The pencil in the view header opens the current note beside the
book for editing; the page icon opens it in a tab. Links between notes in the book turn
to the linked note (and heading); anything else opens in a new tab. Hover shows Obsidian's
page preview. Edits redraw the page within a moment and keep your place.

**Cover and contents.** A book opens on its cover, the whole page in its colour with its
number and title, and then a contents page set like a printed one: numbers in the book's
colour, dotted leaders to page numbers, and a red tick on what is finished.

**Book colours.** Every book has a colour: its cover in the library, the band across the
top of its pages, its title and top headings (H1, H2). Headings inside them are black. In
the whole vault each chapter keeps its own folder's colour. Choose one with ⋯ → *Book
colour…* in the reader, or right-click the book in the library.

**Look.** The toolbar's ⋯ menu holds the look of the book: typeface (*Default*, Apple's
system face; *Serif*; *Handwriting*, Kalam, chosen for reading at length and bundled, so it
works offline), binding (*Spiral*, the default: rings down the spine, or *Normal*, a sewn
fold), one page or two or fit, size, and the book's colour. A new typeface sets the text
again, so the book is counted again for it; nothing else ever moves the pages.

**Moving what you added.** Double-click a drawing or written words to pick them up, and
drag them anywhere; Esc or a click elsewhere puts them down. Double-click a highlight for a
handle at each end, and drag them to lay it over other words.

**Settings.** Size, typeface, binding, one page / two / fit, justified text, whether every
note opens a fresh spread, page turning, and what is left out of each book.

## Where your data is

Everything StudyBook stores is in `<vault>/.obsidian/plugins/studybook/data.json`, which
travels with the vault through iCloud:

```json
{
  "version": 1,
  "settings": { "fontSize": 18, "font": "book", "layout": "auto", "justify": false, "alwaysSkip": ["CLAUDE.md", "AGENTS.md"] },
  "books": { "": { "exclude": [], "order": [], "position": { "id": "5. SwiftUI/5.1.1 Local State.md", "local": 2 } } },
  "progress": { "5. SwiftUI/5.1.1 Local State.md": { "@state": { "t": 1795850000000, "o": 2 } } },
  "annotations": { "1. Concurrency/101-GCD.md": [ { "id": "…", "quote": "the system picks the workers", "prefix": "…", "suffix": "…", "color": "green", "note": "", "created": 0, "updated": 0 } ] },
  "ink": { "5. SwiftUI/5.1.1 Local State.md": [ { "id": "…", "kind": "arrow", "color": "red", "block": { "i": 4, "q": "Definition: @State stores my value outside" }, "pts": [3.1, 0.4, 0.2, -0.3], "created": 0 } ] },
  "colors": { "5. SwiftUI": "#7448b0" },
  "shelf": ["1. Concurrency", "5. SwiftUI"]
}
```

Page counts are a cache kept on each device (Obsidian's local storage), never in the vault.

**How progress survives changes**

| You… | What happens |
|---|---|
| rename or move a note in Obsidian | its ticks and notes follow it immediately |
| rename it outside Obsidian (Finder, git, Claude, another device) | the next time the book opens, they are given to the one note with the same file name or mostly the same headings |
| reorder notes | nothing: ticks are keyed by note and heading, not position |
| renumber a heading (`501.` → `505.`) | nothing: numbering is not part of the key |
| reword a heading | the tick moves to the heading now in its place, when that is certain; otherwise it waits |
| delete a note | its ticks and notes are kept, in case it comes back |
| edit text around a highlight | it finds its words again from the words and their surroundings; if the words are gone, the Notes list says so |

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

To publish: bump `version` in `manifest.json` and `package.json` and add it to
`versions.json`, run `npm run package`, and attach `main.js`, `manifest.json` and
`styles.css` to a GitHub release tagged with the version. Submitting to the community list
is a pull request to `obsidianmd/obsidian-releases`.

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
