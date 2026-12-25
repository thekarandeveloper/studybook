# The guide

Everything StudyBook does, in the order you meet it. The front page is
[README.md](../README.md); this is the manual.

## Use

**The library.** The book icon in the ribbon opens the library in the left sidebar: every
folder of the vault as a book with its own colour, its notes, and how much of it is
studied. The book you are reading has a ribbon on its cover and *Reading* beside its count. Folders inside a folder open under
it. Click a book to read it. Drag books up and down to arrange the shelf, or right-click a
book for *Move up*, *Move down*, *Move to top*, *Back to name order* and *Colour…*.
*Archive* takes a book off the shelf without touching its folder, notes or progress; it
waits, folded away, under **Archived** at the bottom, where right-click → *Unarchive*
brings it back.

**What it is all for.** The library is headed by the vault's name. Click the pencil beside
it, double-click the name, or press *Edit* by the jobs count, and the goal box opens. At its
top, *Studying for*: **Knowledge** or **A job**. Knowledge asks what you are learning —
*Computer science*, *Finals* — and which books it covers, and the library's percentage then
counts those books alone. A job asks *which job*: search any job and pick it — iOS and ten
other software jobs are hand-made, and every other occupation comes from ESCO, the EU's
list, with its names and skills — then the level, the places, and how to search. *Normal*
reads the job boards by itself. *AI* also lets the Claude CLI read real postings to learn a
job that is on no hand-made list, search LinkedIn, Naukri and careers pages for openings,
and find interview write-ups (it needs Ask turned on, and asks once that you agree to it
using the Claude account signed in on your computer). Save, and the shelf is headed
**🎯 Goal** with that name, on every device. Right-click the name for *Clear the goal* to have the vault's name back.

**A new book.** The plus beside **Books** in the library. The first page asks which way:

- *Make one for me* — say what you want to study and answer three short questions (what you
  need it for, how much of it, how the notes should read). The chapters, the notes in each
  and the headings inside them come back as a plan, and nothing is created until that plan
  is on the screen and you agree with it.
- *Start empty* — a folder with one note in it, for you to write.
- *From notes I already have* — below.

Each page asks one thing, and choosing an answer moves on by itself; the arrow at the top
left goes back. On the last page: what the book is **called**, and what it **looks like** —
*Notebook* (handwriting on a spiral pad), *Textbook* (serif, sewn spine) or *Plain*. The
look belongs to that book alone.

**Bring in notes you already have.** *From notes I already have* on the first page: choose
a folder on this machine — a repo with a README, a docs folder, notes written somewhere
else — and the book is made from the Markdown in it. Subfolders become chapters, a README
is read first, and the text is copied in exactly as it was written. Nothing in the folder
you chose is changed, and only `.md`, `.markdown`, `.mdx` and `.txt` are taken;
`node_modules`, `.git` and the rest are passed over. Desktop only, because a phone has no
folder to read.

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

**Search.** ⌘F (or */*, the magnifier in the toolbar, or *Search this book* in the command
palette) opens one box in the middle of the desk. It searches every page of the book: note
titles, headings and the words and code on the pages. Each result says the line it found and
the note and topic it is in; ↑ ↓ move, ⏎ turns the pages to it and pulses the line, Esc
closes. The notes are read once and kept until they change, so typing is instant.

**The toolbar.** A frosted bar floats under the book, in dark glass in every theme:
**Find**, **Bookmarks** and **Ask** on the left; **Mark up** next; previous and next with
*343 of 842* and a progress line in the middle; full screen, revise mode and ⋯ on the
right. Each button is one thing, and anything further in is one press away under it. While
the book is still being counted the page shows *≈*; counting happens quietly in the
background and is remembered.

**Find.** One panel answers every "where is that": the contents, the notes, the bookmarks,
and the words on the pages, with the cursor already in its field.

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

**Full screen.** *F*, or the toolbar. It happens in three movements, so the eye can follow
it: the sidebars slide away, the book grows into the pane they leave, and then the window
takes the screen and the book grows again into that. Leaving runs the same three
backwards. Only the book is left in it: sidebars, tabs, ribbon and status bar are hidden
until you leave (*F* or Esc).

**Ticks.** Every heading has a faint circle in the margin. Tick it and a red pen tick is
drawn over it, each leaning its own way, so what is done stands out at a glance. Ticking
a heading ticks the headings under it too, and the note's own title stands for the whole
note. In the contents a chapter or
note shows full, partly done, or empty, and its circle ticks everything inside it. The
cover, chapter openers and maps show progress as you go; map cards fill in as their notes
are done.

**Mark up.** *H*, or the marker in the toolbar, picks up a yellow highlighter, and every
selection is highlighted the moment you let go, with a pen-like sweep. Press it again with
something in hand and the pencil case opens: the highlighter, the pen, an arrow and text on
one row, the eraser and undo beside them, and under it the colours of whatever is in hand —
five for the highlighter, five inks for the pen. *H*, Esc, or *Put everything down* in that
case clears the lot.

**Drawing on the page.** From the same case: **Pen** draws freehand, **Arrow** draws an
arrow by dragging, or with a click where it starts and a click where it points, then opens
a box at its tip for a label, **Text** writes words where you click
(click them again to edit, Enter to finish), **Eraser** removes what it touches. Four ink
colours, and ⌘Z or the undo button takes back the last thing drawn. Drawings are pinned
to the paragraph they start on, so they move with it when the text reflows. Esc puts the
pen down.

**Highlights and sticky notes.** Without the highlighter, select any text. A bar appears with five colours
and **Note**. A colour highlights; Note highlights and opens a sticky card to write on. A
note shows as a small numbered dot where its highlight ends. Click a highlight or dot to
edit, recolour or remove it. All of them are listed under **Notes** in the contents
drawer, in reading order, with *Copy all as Markdown*. Choosing one turns to it and makes it
blink for two seconds; a topic chosen from the contents blinks the same way.

**Feedback.** The feedback button (a speech bubble with a heart) in the bottom right corner (or ⋯ → *Send feedback*
when the pane is too narrow for it) opens a box: pick what kind it is, write it, and press
**Send** (or ⌘↵). It reaches the developer by email, with your address if you want a reply.

**Reading beside your work.** *Float the book, or put it back* (**⌘H**, the command
palette, the ⋯ menu in the bar, or right-click a book in the library) puts the book, open
at the paragraph you were reading, in a small window of its own in the bottom right corner
of the screen, that stays above other applications — above a full-screen editor too,
which is the point. **⌘H** in the floating book puts it back. At rest the window is just
the page; drag its edge and the page grows or shrinks with it as you drag, keeping its
shape. Made very narrow, the bar keeps only *Ask*, the page number and ⋯; turning,
bookmarks and find move into ⋯, and the arrow keys still turn. Move the
pointer in and the controls come: the window's own buttons, a strip at the top to drag it
by with the book's name, *back into Obsidian* and the pin, and the bar at the foot. On a Mac, Obsidian's Dock icon
blinks once as the book takes its place over full-screen apps. If the book still stays
behind when an app goes full screen, turn off ⋯ → *Keep Obsidian in the Dock*: Obsidian then
leaves the Dock and the menu bar while the book floats, and both come back with the book. It
reads a page at a time, like a phone: → moves the notebook across to its other page, → again
turns it. The tab you floated it from waits, saying the book is in a floating window, with
a button to bring it back there; closing the floating window brings it back too, at the
page you had reached.

**Go to a page.** Double-click the page number in the bar, type the page, press Enter.

**A note without selecting first.** Right-click anywhere on a page: *Note on these words*
when something is selected, and otherwise *Note on this passage* (or callout, table, code,
list, heading) writes a sticky on the whole block under the pointer.

**A note on a diagram or a picture.** A drawing and an embedded image have no words to
select, so rest the pointer on one and the same bar comes up over it: the five colours mark the drawing, **Note** pins a
sticky to it, **Ask** puts the whole diagram to Claude. (Right-click still offers *Note on
this diagram* as well.) A marked drawing is outlined in its colour, and once something is
written or said about it, it carries a numbered dot on its corner, counted in with the
notes around it; clicking the dot, or Note again, reopens it. It is listed under **Notes**
like the rest, under the drawing's own name, and it can hold a recording as any other note
can.

**Say it instead of writing it.** The microphone at the bottom of an open note records
into that note. *Stop* keeps it, and the note then plays it back where it sits. A note
holds as many recordings as you make, each on its own row with its own play and delete;
the microphone stays there for the next one. The
first recording asks for the microphone, which macOS grants to Obsidian itself in System
Settings → Privacy & Security → Microphone. Recordings are kept as files in
`.studybook/audio/` beside the plugin's own data, and are deleted with the highlight they
belong to. Nothing is written into the note's own text. Desktop and mobile both, wherever
the microphone can be reached.

**Revise mode.** The mortarboard in the toolbar, or *R*. The first press closes only the
sections you have ticked, so the book reads as the list of what it still asks of you; the
second closes every heading in it; the third puts them all back. Any heading can still be
opened by hand without leaving the mode.

**Bookmarks.** Right-click a line, a picture, a diagram or a page to keep it, and give it a
name there and then. The bookmark button opens the list, each row with a small picture of
the thing itself; choose one and that piece is shown large where you are reading, without
turning a single page. Close it and the list is still there. *Turn the book to this* goes to
it properly.

**Ask.** Desktop only, and only with the `claude` CLI installed: see
[Asking Claude](#asking-claude) for what it sends. Press **Ask** and the toolbar becomes the
window, grown out of the button. With nothing selected it asks about the **whole book**;
the pill by the field narrows it to the **chapter** in front of you or widens it to **all
books**. Select words, or right-click a block, and it asks about that — the passage, the
note, and where you are in the book go with the question, so there is nothing to explain
twice. A book or the shelf is not pasted into the question: Claude is told where the notes
and the knowledge records are and reads only what it needs, so a big book costs about what
a chapter does. The chevron in its head folds it back into the toolbar with the thread
kept; the cross puts it away. **Edit** turns the field into a request to change the book,
and the pill beside it says how the change lands: **Auto** writes it at once and offers
**Undo**, **Review** shows each change first and writes it only when you say so. For a book
or the shelf Claude edits a copy of the notes outside the vault, and StudyBook writes back
what changed; a note you changed while it worked is left alone, and Undo puts a note back
only while it is still as the change left it (a note it made goes to the trash).
A long request runs in the background: press *Keep reading* under it, or click anywhere
on the page, and the panel folds into the toolbar while the work goes on. The star on Ask
breathes while it runs and its dot turns green when it is done; a notice says what came
back, and a click on it opens the answer. Only the stop button ends a request.

**Job.** The contents' third tab, after *Contents* and *Saved* (your bookmarks
and every highlight and sticky note, in one list). Turn it on and StudyBook reads open
jobs for the job in your goal from about 85 companies' job boards, Amazon's and Atlassian's
careers sites, six remote job boards and Hacker News's "Who is hiring?", and interview
write-ups from LeetCode, once a day while it is open. It starts on iOS Developer; *Change*
opens the goal box, where any job can be picked, as can the library's *Edit*.
The first search shows as it goes, the boards answering one by one. After that the tab is
the jobs: the chips at the top narrow them, *Jobs for you* says how ready you are for each
and what to study for it, *Asked in interviews* has the questions by round.
*Sync with Life*, at the top of the tab, lists Life's purposes and their goals: pick the
purpose, then a goal of it or *New goal…* with a name, and how many jobs a day. With its
switch on, Life makes a task for each job in that goal, its title linking to the posting,
that many to a day from today and never more than three days ahead; more come as you apply
or as postings close. Off, Life puts them in its bin; on again, they come back. A task you
tick in Life counts as applied, and one you delete there is not wanted: neither comes back.
It is sent after every read of the market, so the list is fresh each morning.
What the market says about a topic is on the topic itself. In the contents a topic it wants
carries a star, one to three by how much, and the share of matching jobs that ask for it;
*Today* marks the five topics to read today. Click the star to open the lines from the
jobs, the questions asked in interviews, and the other notes that teach it. The page
carries the same stars in its margin, and a click there opens the topic in the contents.
At the foot of the contents, *Not in this book* is what is wanted that no note of the book
teaches, with where else in the vault it is taught; *Recommended*, the warm banner at the top
of the library's Books, is what nothing teaches yet: click it and each is a book to write,
most asked for first. Click one and it opens over the list: its cover, how many jobs ask
for it, what it is about, what the jobs say and what interviews ask. *Add book* opens the
new-book window on one page with everything already set from that — the name, what it
covers, and what it is for, how big and how it reads, each with the reason it was chosen
(asked in interviews: for an interview; a third of the jobs: the whole subject) — to
review and create. *Not
interested* puts one away (one a fifth of the jobs or more ask for warns first); put-away
books wait at the foot of that window to be brought back, and once every one is put away
the banner becomes a quiet *Recommended* line over Archived. Settings → *Job market* chooses the sources, adds a folder of
your own interview notes, lets the Claude CLI search the web for interview experiences when
Ask is on, and takes Adzuna or JSearch keys for Naukri, LinkedIn and Indeed listings.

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

The typeface and the binding belong to **the book you are in**, not to the app: the menu
says *Type and paper, this book*, and a book that has never been told stays on whatever the
settings say. A new book is given its paper when it is made (*Notebook*, *Textbook* or
*Plain*), which is the same two values set together.

**Moving what you added.** Double-click a drawing or written words to pick them up, and
drag them anywhere; Esc or a click elsewhere puts them down. Double-click a highlight for a
handle at each end, and drag them to lay it over other words.

**Snippets you write yourself.** Reading code teaches nothing; writing it does. So a code
block that has a plan above it is drawn as one block with the code closed, and an eye in
the top and bottom corners say *Show code*. You write the snippet from the plan, then press
it (or tap the steps): the steps and the code open full screen side by side. Blur (B, hold
Space to peek) and Copy sit in the code's bottom right corner; Esc or a click outside
closes it. Select words in the steps and the book's own bar comes up: a colour highlights
them on the page, Note writes a note on them there, Ask asks about just those words, coding
questions only. Select lines of the code and the same bar offers Ask. The code never opens on the page itself. The plan is a `steps` callout directly above the fence:

```
> [!steps] Write it yourself
> **Struct**
> - A value type for one saved login, identified by its own id
> - Holds only what a row shows
>
> **Body**
> - A list over the items, one small view a row

```swift
…
```
```

Nothing but blank lines may sit between the callout and the fence: that is what pairs the
two. A bullet says **what** a part has to do, never how it is written — no names, no types,
no syntax — or there is nothing left to work out. The code is closed again every time the
book is opened, and nothing about that is remembered: a button that stopped asking would
stop teaching.

Only the languages somebody types out by hand are hidden this way (Swift, Kotlin, Java,
TypeScript, Python and the rest), and only from four lines up. A shell line, a JSON payload,
a Mermaid diagram and a fence inside a callout are left exactly as they were.

**A snippet with no plan** shows that instead, with one button: *Generate instructions*.
It asks Claude (Opus, through the CLI this machine is signed in to, the same one Ask uses)
for the plan and writes it into the note above the fence, so it is asked once and read for
ever after. The code itself is never touched. It needs Ask turned on in settings, because
it spends the account the CLI is signed in to. A whole note at once is the job of
`scripts/write-steps.mts`, which does the same thing in batches and commits after each one.

**The knowledge base.** A topic that belongs to several books is written once, as a
*record*, and every book reads it from there. A record is a note in `Knowledge/records/`
named after the topic (`swift.witness-table.md`), whose `##` headings are its fields:
*Definition*, *When we use*, *Remember*, *How it works*, *Example*, *Diagram*,
*Interview line*. A book
asks for one on a line of its own:

```
### Witness tables

![[swift.witness-table#Definition]]

In this app it matters because the vault list holds 5,000 rows.
```

What you read is the record's words *as part of the note*: the same type, a tick of its
own, highlighters and sticky notes on it, counted in the page count, found by search. The
only sign is a thin rule in the margin, which says these words are read by other books too.
Edit the record and every page that reads it is laid out again, at once.

`![[id]]` without a field lays the whole record out, each field under a heading one level
below the heading above it. An embed written inside a sentence stays a link: a field is a
block, so it needs a line of its own. A field that is empty, or a record that is not there,
is **left on the page exactly as you wrote it** — nothing disappears quietly.

**Changing a shared section.** Ask with the words of a shared section selected and the
panel says *Shared · swift.witness-table · also read by 4 other notes* before you type.
Turn Edit on, ask for the change, and it is written into the record, not into the book in
front of you — so every book that reads it changes with it, which is the whole point. A
section that is partly shared (the record's words, then your own) is changed in the note as
usual; the record's words go to Claude as the record's, to read and not to rewrite.

The folder itself is never a book: it holds no cover, stands on no shelf, and is read only
through the pages that lay it in. `Knowledge/Knowledge.base` is the table of every
record, and `scripts/kb.py` is the tool — `kb find` before writing anything, `kb check`
after. Settings has the folder's name, and emptying it turns records off altogether.

**Settings.** Size, typeface, binding, one page / two / fit, justified text, whether every
note opens a fresh spread, page turning, what is left out of each book, and where the
knowledge base keeps its records.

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

