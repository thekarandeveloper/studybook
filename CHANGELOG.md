# Changelog

All notable changes to StudyBook. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Revise.** The command *Revise what I ticked* lists what was ticked in the last two sessions, week or
  month, for every book or one, in full screen. The arrow opens the book at the heading;
  marking a topic revised gives it a second tick in the book. Life's Revise task is the everyday way in.
  Life, the planner, shows the same list from the contents file, which now says when each
  topic was ticked and revised, and sends back `do=revised`.
- **Ask, beside the book.** Ask at the foot of the library opens a chat down the right side
  that stays open while pages turn, with the book as one page until it is closed. It knows the notes, what is ticked, the job being
  studied for, highlights and earlier questions; names notes you can press to open; and
  changes a note only with Edit on, with Undo (also the command *Ask beside the book*).
- **Ask about the whole book, or every book.** Ask on the toolbar, with nothing selected,
  asks about the book rather than the open chapter; a pill by the field switches between
  Chapter, Book and All books (also the commands *Ask about this book* and *Ask across all
  books*). Claude gets a short map of where the notes and records are and reads only what
  the question needs, with file tools confined to the book.
- **Auto or Review for changes.** With Edit on, Auto writes a change at once and offers
  Undo; Review shows it first. For a book or the shelf the change is made in a copy and
  written back by StudyBook, never over a note edited meanwhile.

- **Ask runs in the background.** *Keep reading* (or a click on the page) folds the panel
  into the toolbar while a request goes on; Ask's star breathes while it runs, turns green
  when it is done, and a notice opens the answer.

- **Answers come with a picture.** When a picture says it faster, or you ask to be shown,
  Ask adds a figure in the vault's own style (steps, layers, slots, before and after…),
  drawn by StudyBook from a small `figure` block, so it looks like the figures in the book.
  It works in a sticky note or a note too.

### Changed

- The toolbar's Ask opens on the whole book, not the chapter in front of you.

- **Sync with Life replaces Sync with Todoist.** The Job tab's box lists Life's own purposes
  and goals (read from `places.json` in Life's folder); pick one, or name a new goal, and a
  number a day. StudyBook writes the jobs to `.studybook/jobs.json` and Life files them as
  tasks, a few a day. The Todoist token and project are dropped from settings.

## [1.4.0]

### Added

- **Snippets you write yourself.** A `steps` callout above a code fence pairs with it: the
  page shows the plan, the code is clipped to nothing, and an eye in the corner opens it
  (250ms, and nothing moves at all if the system asks for less movement). It is closed
  again every time the book is opened, by design. A snippet with no plan yet shows one
  button instead, which asks Opus for the steps through the Claude CLI and writes them
  into the note above the fence, leaving the code untouched. Only languages people type
  out by hand, and only from four lines up: shell lines, JSON, diagrams and fences inside
  callouts are left as they were. `scripts/write-steps.mts` does a whole note in batches.
- **The records folder is hidden in Obsidian's file explorer.** It is a database every
  book reads, not a book anybody opens. Records still show wherever a note or a book
  embeds them, and the toggle is in settings.

- **Version history, kept in git.** The vault becomes a git repository the first time
  StudyBook loads on a desktop, and every note is committed on its own a couple of seconds
  after it is written to: one word changed is a version you can go back to. The message
  says what happened in words rather than in lines ("Proton Clone: 3 words in, 1 out").
  The panel is in the book's ⋯ menu: the versions down the left, what changed down the
  right, and one button to put a version back, which keeps what it replaced as a version
  of its own. Nothing is ever pushed, pulled, reset or checked out, and a vault that is
  already a repository keeps its own .gitignore, branch and remotes.
- **The highlighter marks what is already selected.** Pressing the highlighter on the bar,
  or H, over words that are selected highlights those words, instead of arming the pen for
  words to be chosen next.
- **Which model answers, beside the question.** Ask starts on Opus every time and the pill
  by the field changes it to Sonnet or Haiku without leaving what is being typed.
- **Chips that reshape an answer.** In one line, for an interview, give an example: each
  asks again in the same thread, so nothing is explained twice.
- **A drawing's notes, beside the drawing.** Opening a diagram full size shows the sticky
  notes written about it in a column of its own.

### Changed

- **The knowledge base folder is called `Knowledge`.** It was `00. Knowledge`, and the
  number was only ever there to sort it to the top of a list it is not part of. A vault
  that still holds the old folder goes on reading it, and the answer is written into the
  setting the first time, so nothing has to be moved and nothing is lost. The setting in
  Appearance still points it anywhere, and an empty one still turns records off.

### Fixed

- **A heading under a diagram opens on its own page.** A link, the contents or Life asked for
  the page before the diagrams above it had taken their room, and the book stopped a page or
  two early. It waits for them now, and follows the heading if one is slow.
- **A change asked for across the whole note.** A long note was sent a chapter at a time,
  so "rename it in every chapter" was answered out of the one chapter in front of you and
  came back saying the words were not in the note. A request about the whole note now
  takes the whole note, a piece at a time when it is too long to send at once, and the
  edits arrive as one plan.

- **The floating book over a full-screen app.** It stayed behind on its own desktop when
  another app went full screen, because the one step macOS asks for was being skipped: the
  app has to be out of the Dock, for a moment, while the window says it belongs on every
  desktop. That step is taken now, the window can no longer go full screen itself (which
  macOS treats as the opposite), and Obsidian's Dock icon is put back straight after,
  without taking the focus from what you went on to. Where a Mac will not keep the book
  there with Obsidian in the Dock, ⋯ → *Keep Obsidian in the Dock* off keeps it there with
  Obsidian out of the Dock and the menu bar until the book goes back.

## [1.3.2]

### Added

- **Feedback, from the page.** A feedback button (a speech bubble with a heart) in the bottom right
  corner, the bar's own height, and *Send feedback* in the ⋯ menu: write it there and press Send, and it
  reaches the developer by email. Only what you write, an optional reply address and the
  versions are sent (see *Network use* in the README).

- **The knowledge base: one topic, written once.** A topic that belongs to several books is
  written as a *record* in `00. Knowledge/records/` — one note per topic, named after it
  (`swift.witness-table.md`), with its `##` headings as its fields: *Definition*, *When we
  use*, *Remember*, *How it works*, *Example*, *Diagram*, *Interview line*. A book asks for one on a line
  of its own:

  ```
  ### Witness tables

  ![[swift.witness-table#Definition]]

  In this app it matters because the vault list holds 5,000 rows.
  ```

  The record's words are laid into the note **before the note is read at all**, so they are
  the note: a heading and a tick of their own, counted in the page count, found by search,
  highlighted and annotated like any other words, and answered about by Ask. `![[id]]`
  without a field lays the whole record out, each field one heading level below the heading
  it sits under. Edit the record and every page that reads it is laid out again at once.

  A shared section wears a thin rule in the margin, so you know before you change anything
  that these words are read elsewhere. Ask says so too — *Shared · swift.witness-table ·
  also read by 4 other notes* — and a change asked for there is written **into the record**,
  not into the book in front of you, so every book changes with it. What the record holds
  goes to Claude as the record's words, to be read and not rewritten.

  Nothing ever vanishes: a record that is not there, a field that is empty, or an embed
  written inside a sentence is left on the page exactly as it was written. The folder is in
  no book, on no shelf and in no page count; its name is in Settings, and emptying it turns
  records off.

  `scripts/kb.py` is the tool — `kb find` before writing anything, `kb report` for the
  topics the vault explains more than once, `kb cards` to turn a vault's revision cards into
  records both its views read, `kb adopt` to move one passage in, `kb link` to fill each
  record's relations from the links already written in its note, `kb index` for who reads
  what, and `kb check` to say that every embed in every book still resolves. Everything that
  writes is a dry run unless `--apply`, backs every file up first, checks the pages read as
  they did before it keeps anything, and is walked back one change at a time by `kb undo`.
- **Stop.** While Ask is working, its send button is a stop button: the run is ended,
  and what was typed goes back in the field to be changed and sent again.
- **A sticky note on a diagram or a picture.** Rest the pointer on one and the selection
  bar comes up over it: five colours, *Note*, *Ask* — the same bar words get, about the
  whole picture. An embedded image is held by its own block key, a drawn diagram by its
  place among the note's diagrams.
  Right-click offers *Note on this diagram* too. There are no words under a picture to
  highlight, so the note is pinned to the drawing itself: the drawing is outlined in the
  note's colour, and once there is something written or said about it, a numbered dot sits
  on its corner, counted in reading order with the notes around it. It is listed under
  **Notes** by the drawing's name and takes a recording like any other note.
- **The book in a window of its own.** *Float the book, or put it back* — **⌘H**, the
  command palette, the book's ⋯ menu, and the library's right-click menu — opens the book over
  other applications, full-screen ones included, at the very paragraph that was being
  read. The book moves rather than being copied: its tab in Obsidian waits under a card
  that says the book is in a floating window, with *Bring it back here*. Closing the floating window any way at all gives the book back to that tab, at
  the page the floating window had got to. At rest the window is the page and nothing else: it keeps the page's shape at any
  size it is dragged to, and the page fills it edge to edge, rings and all. The pointer
  brings the controls — the system's three buttons, a strip at the top with the book's
  name, a button to put the book back in Obsidian and the pin in the corner, and the bar
  at the foot. It is read the way a phone reads the book, a page at a time: next moves the
  notebook across to its other page, spiral and all, and next again turns the page. It
  opens where it was left; everything in the book works in it, because every part of the
  reader now asks its own window rather than the main one.
- **Go to a page.** Double-click the page number in the bar and type the page.
- **A note from the right-click menu.** The page menu now offers *Note on these words* when
  something is selected, and otherwise *Note on this passage* — or callout, table, code,
  list, heading, diagram, picture — for the block under the pointer, highlighted under the note the
  way the selection bar would highlight it.

### Fixed

- **One library in the sidebar.** Reloading the plugin could leave a second library tab
  beside the first; the extra one is now closed.

- **The floating book, the same every time.** It opens at one size (402 × 508) in the
  bottom right corner of the screen, rather than wherever and however large it was last
  left, and can be made no smaller than a page with its whole bar. **⌘H** floats the book,
  and in the floating book puts it back. Resizing it, the page follows the window as it is
  dragged: the floating window now watches its own size and keeps its own time, where it
  had been relying on the main window's, which never saw it resize and, hidden behind a
  full-screen app, ran its timers once a second. Coming back to the window no longer
  shows the page zoomed in for an old size. Made very narrow, the bar keeps only *Ask*, the page
  and ⋯, and the rest moves into ⋯. Its counter names the one page in view, not the pair.

- **A note on the next point is its own.** A highlight laid on one point of a list joined
  the highlight on the point above, because only a line break lay between them, so its
  *Note* opened the note above. Highlights now join only what they overlap, or words beside
  them in the same paragraph or point.

- **A thread at a passage can always be asked at again.** A session id is the CLI's for
  ever once it has been given it, even when that turn failed or was stopped, so the next
  question at that passage came back as "Session ID … is already in use" — and so did
  every one after it. A session that is begun now is begun with an id of its own, and a
  turn whose session is refused or has gone is asked again in a new one.
- **A bookmark opens on the piece, not on a blurred page.** The card of an opened bookmark
  is drawn empty and fades in, and nothing in the stylesheet ever faded it back in, so the
  card could stay invisible over the blurred page. On top of that, laying out the part of a
  note a bookmark sits in runs the reader's layout again, and that shut the card while its
  piece was still being cut — which is why bookmarks deep in a long note, diagrams
  especially, showed nothing at all.
- **A thread is one conversation, and costs like one.** A thread now keeps one CLI session
  and carries it on, the way a Claude Code conversation does, so each turn sends only what
  is new over a history the API has cached. A change asked for after a question stays in
  the same session, with the new rules said in that message; it used to start afresh. The
  note is sent once and again only when it has changed, where every edit turn used to
  send it whole, up to 40,000 characters. A follow-up question sends the question, not
  the passage, the page around it and its picture again.
- **Ask remembers what it is about.** A change asked for on selected words goes with those
  words, so "use a callout here" has a "here", and "now do" makes the change just offered
  instead of coming back "that names no change". A thread whose session the CLI has
  cleared out starts a new one with everything, and what was said before it. "Karlo",
  "laga do", "bana do", "replace", "now do" and the like are read as changes, so the bar
  offers to allow editing instead of answering in prose.
- **A change asked for with Edit off is offered, not claimed.** The answer says in one line
  what it would change and one button allows editing and makes it; the switch is still the
  reader's. It used to answer as a question, and the answer could claim "Removed the …"
  over a note nobody had touched. A question is now told never to say it changed the note,
  and a change's line no longer offers *Save as a note* or *Put this in notebook*.
- **A note on a picture is outlined round the picture**, not round the column it is
  centred in.
- **A section named by its code is sent to Claude.** A note too long to send whole goes a
  section at a time: the ones the request names, and the one in front of the reader. A
  heading only counted as named when its whole title was typed, so "nothing in S03 says
  how" sent no S03 and the answer came back "that section is not in the note". A code a
  heading carries — S03, 7.2.3 — now names it, a title the note repeats under every
  session ("Steps") names nothing, and the page being read goes along with what was named.

- **The Edit switch is listened to, on and off.** The CLI keeps the instructions a session
  was started with and ignores the ones passed on a resume, so a thread that started as
  questions went on answering "I can make that change as soon as you allow editing" with
  editing already on, and a thread that had made one change went on rewriting the note
  after Edit was switched off. A turn of a different kind — a question, a chapter, a
  change — now begins a session of its own, sent what was said earlier in the thread.
  The bar no longer turns Edit on by itself either: with the switch off, "ise chhota karo"
  is answered with the change on offer, not with the change made.
- **A diagram bookmark kept before a note was read in parts opens again.** Its number
  counts the drawings of the whole note, and each part counts its own, so the part it was
  looked for in had no such drawing. The parts are walked, counting, until the number is
  reached, and the bookmark is then kept on that part so the next click is straight there.
- **A bookmark that is slow or will not open no longer leaves a blurred page and nothing
  else.** The card came up only once the piece had been cut out of the note; it now comes
  up at once, with its name and a placeholder, and the piece drops in when it is ready.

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

[Unreleased]: https://github.com/thekarandeveloper/studybook/compare/1.4.0...HEAD
[1.4.0]: https://github.com/thekarandeveloper/studybook/releases/tag/1.4.0
[1.3.2]: https://github.com/thekarandeveloper/studybook/releases/tag/1.3.2
[1.3.1]: https://github.com/thekarandeveloper/studybook/releases/tag/1.3.1
[1.3.0]: https://github.com/thekarandeveloper/studybook/releases/tag/1.3.0
[1.1.0]: https://github.com/thekarandeveloper/studybook/releases/tag/1.1.0
[1.0.0]: https://github.com/thekarandeveloper/studybook/releases/tag/1.0.0
