# Changelog

All notable changes to StudyBook. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.3.1]

### Changed

- The contents sidebar has no progress bar: the line under the book's name already says
  how far through it you are, and the panel is there for the chapters.

### Fixed

- **Pages turn again.** A turn draws the pages it is turning to one frame after it starts,
  through the same redraw as anywhere else — and that redraw lands a page still in the air
  before going anywhere, so the turn cut itself short on its second frame. The book changed
  pages with no paper moving. A redraw that belongs to the turn now leaves it alone.

## [1.3.0]

### Added

- **A goal over the library.** The library was headed by the vault's name; now the pencil
  beside it (or a double-click) writes what the reading is for — *iOS Developer*, *Finals*
  — and the heading becomes 🎯 **Goal** with that name. Right-click it for *Clear the
  goal*. It is kept with the settings, so every device shows the same one.

### Fixed

- **A very long note no longer stalls the reader.** A note past about 48 KB (some 25 pages)
  is read in parts, cut at its own top-level headings, and only the parts near the page in
  front are laid out. A 350 KB note had been kept laid out as one run of about 450 pages,
  and the browser restyled, laid out and composited all of them on every frame: opening it
  froze Obsidian. Ticks, highlights, sticky notes, ink, bookmarks, folds, search, links to
  a heading and the contents all work across parts; the note itself is never changed.
- **Voice notes play back.** A recording was saved, but looked up through the vault, which
  keeps no record of the `.studybook` folder, so the note said it was no longer there.
  Recordings are now written, played and deleted on the disk itself.
- **The microphone comes back after a recording is deleted.** It was drawn only when the
  note had no recording, and deleting one redrew the recording but not the microphone.

### Changed

- Opening a note measures every table, callout and diagram before changing any of them,
  rather than one at a time. Each change between two measurements made the browser lay the
  whole note out again; in a note of tables and diagrams that was most of the cost.
- The selection bar no longer has *Say*. A voice note is recorded with the microphone
  inside the note's own card.
- **A note holds several recordings.** Each has its own row, oldest first, to play or
  delete; playing one pauses any other. A note's single recording from before is kept and
  shown as the first of its list.
- **The sticky note is redrawn.** One card instead of stacked rows: the highlighted words
  on top, the note in handwriting below, each recording as a pill with its own waveform
  that fills as it plays, and one quiet foot with the colours, the date, the microphone and
  delete. Recording shows a live waveform and a single stop button.

## [1.1.0]

### Added

- **Say it instead of writing it.** A highlight's sticky note can hold a recording: *Say*
  on the selection bar highlights the words and starts listening, and the microphone on an
  open note records into it. Recordings are kept in the plugin's own folder, play back in
  the note itself, and go when the highlight does. The note's file is never touched.
- **A new book, one question to a page.** The window asks what kind of book it is, then one
  thing at a time — what you want to study, what you need it for, how much, how it should
  read — and choosing an answer turns the page by itself. Three ways in: StudyBook writes
  it, you write it, or it is made from notes you already have.
- **Empty states.** A shelf with no books on it, and a book with no notes in it, now say
  what they are for and offer the way out of them.

### Changed

- New book is a plus on the library's own *Books* heading, not a dashed button under it.
- A book's colour rides on the elements that wear it rather than on a stylesheet the plugin
  adds, which is what a plugin is allowed to do and one fewer thing in the document.
- Asking before the one thing that writes into a note is a window of Obsidian's own, not
  the browser's confirm box, which blocks the app and cannot be styled.

### Fixed

- Every finding of the plugin directory's automated review that was an error: styles set by
  hand where a class belongs, and the stylesheet the reader used to add for book colours.
  The same checks now run here, as `npm run lint`, so the next release is seen before it is
  published rather than after.
- Promises nobody waited for, assertions that asserted nothing, escapes that escaped
  nothing, a control character in a pattern, `setTimeout` where `window.setTimeout` belongs,
  and `document` where `activeDocument` belongs, so the book works in a popped-out window.
- A hard-coded `.obsidian`: the configuration folder is whatever the vault says it is.

## [1.0.0]

First public release.

### The book

- A folder of notes read as two facing pages, paginated by real measurement, with covers,
  bands, running feet and page numbers.
- One page or two, by pane width or by choice; a phone reads one page and swipes.
- Full screen in three movements: the sidebars slide away, the book takes the pane, the
  window takes the screen.
- Chapter maps drawn from the vault's own canvases.
- Diagrams and pictures open whole, at a readable size.

### Studying

- A tick on every heading, with progress per note and per book.
- Revise mode in two strengths: close the sections already ticked, or every answer in the
  book.
- Highlights in five colours, a pen, an arrow and text on the page, and an eraser for both.
- Bookmarks with a thumbnail of the thing kept, shown large where you are reading, without
  turning the page.
- Search across the book's text, its contents, its notes and its bookmarks, in one panel.
- The library is a tab of the sidebar, beside the files and the search, and stays there.

### Making a book

- **New book** in the library: say what it is about, how much of it, what it is for and how
  it should read, and the chapters, notes and headings come back as a plan to agree with.
- What it is called and where it goes are yours to set; left blank, the name is the title
  that was planned.
- The paper it is read on is chosen when it is made — a notebook in handwriting on a spiral
  pad, a textbook in serif on a sewn spine, or plain — and is kept with that book alone,
  changeable afterwards from the book's own menu.
- **Bring in notes you already have**: choose a folder on this machine — a repo with a
  README, a docs folder, notes written elsewhere — and the book is made from those files,
  in the order their own folders put them. The text is copied in exactly as it was
  written, and nothing where it came from is read a second time or changed.
- Nothing is created until the plan is on the screen. Every path it makes is a new one.
- With the web turned on, the plan is looked up rather than remembered.
- Each note can be drafted as the book is made, or left as headings to fill in.

### Asking

- Ask about the chapter, a selected passage, or a block, answered by the Claude CLI the
  machine is already signed in to. Desktop only, and entirely optional.
- Edit mode: the answer is a change to the note, shown as the note would read, applied only
  when you press the button.
- Asked to change the note with editing off, it asks for editing instead of answering a
  question nobody asked: one button turns it on and sends the same request again.

### Your notes

- Nothing is written to a note except the two explicit actions above, both previewed first.
- Progress, highlights, drawings and bookmarks live in the plugin's own data, with a
  rolling backup and a restore picker.

[Unreleased]: https://github.com/thekarandeveloper/studybook/compare/1.3.1...HEAD
[1.3.1]: https://github.com/thekarandeveloper/studybook/releases/tag/1.3.1
[1.3.0]: https://github.com/thekarandeveloper/studybook/releases/tag/1.3.0
[1.1.0]: https://github.com/thekarandeveloper/studybook/releases/tag/1.1.0
[1.0.0]: https://github.com/thekarandeveloper/studybook/releases/tag/1.0.0
