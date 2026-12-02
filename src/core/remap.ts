// Notes that moved while Obsidian was closed.
//
// Obsidian tells the plugin about a rename it sees. A folder renamed in Finder, by a
// script, or by another tool is not a rename it sees: the old note is simply gone and a new
// one has appeared. Everything StudyBook kept for that note (ticks, highlights, sticky
// notes, ink) is then stranded on a path that no longer exists.
//
// Matching by file name brings them home. It is deliberately timid: a name must point at
// exactly one note in the vault, and no two stranded notes may claim the same one.
//
// Whether the marks actually fit is decided afterwards, one store at a time, because a
// note can hold ticks, highlights, ink and task marks independently: a note already ticked
// at its new path can still take back the highlights stranded at its old one.

export interface Move { from: string; to: string }

export function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** The name without its leading number, so a renumbered note is still recognisable. */
export function bareName(path: string): string {
  return fileName(path).replace(/^\d+[-. ]+\s*/, '').toLowerCase();
}

export function remapMoved(saved: readonly string[], vault: readonly string[]): Move[] {
  const here = new Set(vault);
  const byName = new Map<string, string[]>();
  for (const p of vault) {
    const n = fileName(p);
    const list = byName.get(n);
    if (list) list.push(p); else byName.set(n, [p]);
  }

  // A second index, by the name without its leading number, for notes that were renumbered
  // rather than only moved. Tried only when the name itself finds nothing.
  const byBare = new Map<string, string[]>();
  for (const p of vault) {
    const n = bareName(p);
    const list = byBare.get(n);
    if (list) list.push(p); else byBare.set(n, [p]);
  }

  const out: Move[] = [];
  const taken = new Set<string>();
  for (const from of saved) {
    if (here.has(from)) continue;                    // still where it was
    const hits = byName.get(fileName(from)) ?? byBare.get(bareName(from));
    if (!hits || hits.length !== 1) continue;        // gone, or the name is ambiguous
    const to = hits[0];
    if (here.has(to) && taken.has(to)) continue;     // another stranded note claimed it
    if (taken.has(to)) continue;
    taken.add(to);
    out.push({ from, to });
  }
  return out;
}

// When both ends hold the same kind of mark, nothing has to be thrown away. Highlights and
// ink are lists of items that each carry their own id; ticks and task marks are keyed by
// heading. So the two sets join: whatever is already at the new path stays exactly as it
// is, and anything stranded that is not already there is added beside it.

export function mergeLists<T extends { id: string }>(keep: readonly T[], add: readonly T[]): T[] {
  const seen = new Set(keep.map(i => i.id));
  return [...keep, ...add.filter(i => !seen.has(i.id))];
}

export function mergeMaps<T>(keep: Readonly<Record<string, T>>, add: Readonly<Record<string, T>>): Record<string, T> {
  const out: Record<string, T> = { ...keep };
  for (const [k, v] of Object.entries(add)) if (!(k in out)) out[k] = v;
  return out;
}
