# The pictures

`node scripts/graphics.mjs` draws every card in `src/cards.json` into this folder, at 1280
wide and twice the pixels, which is what GitHub's README width needs to stay sharp. Run it
again after any change to the stylesheet or to a screenshot.

## How a card is made

A card is one backdrop, one product shot, and as few words as the thing can be introduced
with (`src/card.html`). The shot comes from `shots/`, and there are two kinds:

| Kind | Where it comes from | Marked |
|---|---|---|
| **Drawn** | the plugin's own `styles.css`, rendered on nothing by `src/ui.html` | `"drawn": true` in its receipt |
| **Photographed** | a real screenshot of the running plugin, dropped into `shots/` | no `drawn` flag |

A drawn shot is the real stylesheet, so it is accurate about the look, and it is **not** a
photograph of the running plugin. A real screenshot is always better. The script never
overwrites one: put `shots/spread.png` in place and the next run uses it.

## Still wanted

Take these on a real book of notes, light theme, window about 1600 x 1000, and crop to the
book rather than to the whole app:

| File | What it shows |
|---|---|
| `shots/spread.png` | Two facing pages mid-book: a chapter band, ticks in the margin, a table or diagram in view. |
| `shots/revise.png` | Revise mode with the ticked sections closed, so the page reads as a list of questions. |
| `shots/library.png` | The library in the sidebar: several books with their colours, one of them reading. |
