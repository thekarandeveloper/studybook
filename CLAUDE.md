# StudyBook

Obsidian plugin: a folder of notes read as a two-page book, with per-heading ticks,
chapter maps from canvases, and highlights with sticky notes. README.md says what it does,
docs/DESIGN.md says why.

- `src/core/` is pure TypeScript with no `obsidian` import, tested by `npm test`
  (Node's own runner). Keep decisions there; keep imports there with `.ts` extensions
  and type-only imports as `import type`, because Node runs these files directly.
- What the plugin keeps is in its own `data.json`, never in a note: ticks, highlights,
  sticky notes, positions, threads. Page counts are a device-local cache. It writes to a
  note only where the reader asked for words to go into it, and each of those places says
  so: a gloss in brackets, an edit Ask was told to make, and the steps above a snippet
  (`writeSteps`). Nothing else may start writing to notes.
- `npm run check` before calling anything done. `npm run install-vault` installs into
  the Study vault in iCloud (copied, not linked: iCloud does not sync symlinks).
- Do not relaunch or drive the user's Obsidian; ask them to reload it.
- Other plugins, scripts and agents talk to StudyBook through `plugin.api`, the
  `obsidian://studybook?do=…` URL (never `action` or `path`: both are Obsidian's own, see `docs/API.md`), and the `.studybook/status.json` report. That
  surface is documented in `docs/API.md`; keep the two in step when you change it.
- Life (`~/Documents/Life`) keeps tasks in step with books: it reads `.studybook/contents.json`
  and ticks through the `mark` URL. It also files the jobs for you from `.studybook/jobs.json`,
  and writes `places.json` (its purposes and goals) in its own folder for the Job tab to offer. Changing that file's shape, or what `mark` does, breaks
  Life: change both together (docs/API.md, "The contents file").
