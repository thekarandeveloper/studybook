# StudyBook

Obsidian plugin: a folder of notes read as a two-page book, with per-heading ticks,
chapter maps from canvases, and highlights with sticky notes. README.md says what it does,
docs/DESIGN.md says why.

- `src/core/` is pure TypeScript with no `obsidian` import, tested by `npm test`
  (Node's own runner). Keep decisions there; keep imports there with `.ts` extensions
  and type-only imports as `import type`, because Node runs these files directly.
- The plugin never writes to a note. Everything it keeps is in the plugin's `data.json`;
  page counts are a device-local cache.
- `npm run check` before calling anything done. `npm run install-vault` installs into
  the Study vault in iCloud (copied, not linked: iCloud does not sync symlinks).
- Do not relaunch or drive the user's Obsidian; ask them to reload it.
