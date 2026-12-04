# Design

Why StudyBook is built the way it is. The README says what it does.

## Where it came from

Design Book (`~/Documents/Rachna-Labs/09-Designbook`) is a VS Code extension: a webview
holding an iframe onto a local Vite and Astro server, with React 18 and puppeteer-core.
None of that runs inside Obsidian, so no code was taken from it. These ideas were:

| Design Book | StudyBook |
|---|---|
| `awake.js`: only frames in view run, a few at most; the rest are pictures or nothing | Only the spread being read is in the page, plus a few laid-out neighbours; the rest of the book is only counted |
| Posters: a picture drawn once and kept in a cache outside the repo | Page counts measured once per page size, kept in device-local storage, never in the vault |
| The board follows the editor's theme | Pages follow Obsidian's light or dark theme |
| Nothing is destroyed: deletes go to `.trash` | Progress and notes of a deleted note are kept |
| `selftest.mjs`: checks in throwaway folders, printing expected against actual | `node --test` over the pure core |
| `chrome.js`: checks renders in headless Chrome | The harness described under Verification |

## Decisions

**No marker folder.** A folder whose name starts with a dot is invisible to Obsidian (no
links, no editing, no events), so a book cannot live inside `.studybook/`. Karan chose no
marker at all: any folder, or the whole vault, opens as a book, and state lives in the
plugin's data file.

**Pages are CSS columns.** One note is laid out as a single column one page tall, and the
browser pours the overflow into further columns one page-stride apart. Showing a page is
a `translateX`; counting pages is reading where an end marker landed. This is how ebook
readers paginate. It uses Obsidian's own Markdown renderer, so Mermaid, MathJax, embeds
and other plugins' code blocks all behave normally. Images and diagrams are capped at
page height so nothing is cut.

**A very long note is read in parts.** Columns cost the browser for every page laid out,
not only the ones on screen: a note is restyled, laid out and composited whole on any
change, so a 350 KB note (about 450 pages) froze the reader on every frame. A note past
48 KB is therefore cut, at its shallowest headings near every 24 KB, into parts that are
entries of their own (`core/parts.ts`); only parts near the page in front are laid out, as
with any other entry. The first part keeps the note's own id, later ones are `path#n`, so
positions kept before a note was cut still find it. A part's flow carries all of the note's
headings and draws only its own, at the note's own indices, so a tick, a fold or a contents
row means the same heading whichever part draws it. A fold over a part's start carries in
from the part before. Link definitions and footnotes are carried into the part that uses
them. Nothing is written to the note.

**Position is (entry, page within it), never a global page number.** When a note is
measured again and its count changes, later pages renumber but the reader does not move.
After a resize or font change, the reader returns to the same paragraph, not the same
page number.

**Counting without rendering the book.** A background pass lays out one note per idle
moment off screen and throws the layout away. To keep that cheap it stands Mermaid
diagrams in with a block of about their size; a note's exact count replaces the
estimate once it is really drawn. Until everything is counted, notes are estimated with
a straight line (pages ≈ a + b × size) fitted to the ones measured, sampling every
tenth entry first. The corner shows `≈` until the count is exact.

**Ticks are per heading, keyed by words.** A heading's key is its text with hand
numbering, case and punctuation removed, plus `~2`, `~3` for repeats. Renumbering costs
nothing. A rename inside Obsidian is followed exactly; anything else is reconciled
conservatively: a guess never ticks the wrong topic.

**Highlights are text quotes.** The words, plus 32 characters either side, as web
annotation tools anchor. Positions would break at the first edit above them.

**Maps come from canvases.** A canvas belongs to the chapter at least 80% of its note
cards point into, or to the book if they spread across chapters. On the page it is
drawn to the column's width and sliced at page height; full screen it is drawn again at
full size, with each card's topics.

**The look** started from Apple's *Develop in Swift* books, from the reference
screenshots, and was then adjusted by Karan: SF Pro, a soft desk in the theme's own
colour (no black), pages flush with a slight gutter shadow, one sheet shadow under the
book, the first page alone on the right, a slim chapter-coloured band across the spread,
top headings blue and inner headings black, a red hand-drawn tick for what is done, gray monospace inline code, Xcode
colours in code blocks, hairline-bordered pictures, and the folio low and centred.
Setting *Typeface: Theme* swaps in the vault's own fonts.

**Full screen.** Obsidian sets `contain: strict` on every pane, so a pane cannot be
lifted over the app with `position: fixed`. Full screen instead makes the window full
screen and hides everything that is not on the path from the window down to this book.
Obsidian's menus, previews, modals and notices keep working because nothing moved.

**The library** builds the whole vault as one book only to get its folders and counts,
and reads every note's headings in the background so its percentages count topics.

## Verification

- `npm run check`: typecheck, 27 core tests, production build.
- A headless harness, kept outside the repo, runs the real `ReaderView` in Chrome against
  a stand-in for Obsidian's API and all 532 Study notes and 5 canvases. It screenshots
  wide, narrow, phone, light and dark, the library, and runs 17 behaviour checks:
  ticking, chapter toggles, links, wheel turns, resize and font changes keeping the place,
  live edits, renumbered headings, leaving a folder out, select-to-note, deleting a note,
  maps, highlighter mode, full screen with the sidebar undocking, and the cover alone on
  the right.
  The stand-in draws Mermaid as placeholder boxes and highlights Swift roughly, so real
  diagrams and Prism colours are only seen in Obsidian itself.
