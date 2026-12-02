// Folding: a heading's content tucked away, so a book can be read as a list of what it
// asks rather than what it answers.
//
// Two ways in, and they mean different things. The chevron on one heading folds that
// whole section, sub-headings and all, the way an outline does. Revise mode folds every
// heading in the book, but only as far as the next heading of any level, so every
// question stays in view and only the answers go.

/** How much revise mode puts away: the sections already ticked off, or all of them. */
export type ReviseScope = 'done' | 'all';

export interface Folds {
  /** Revise mode: folded unless it was opened again. */
  revise: boolean;
  /** Which headings it folds. The one reached for most is `done`: what you have already
   *  learnt closes up, and what is left to learn stays open in front of you. */
  scope: ReviseScope;
  /** Headings folded by hand, as "path\nkey". Read when revise mode is off. */
  shut: Set<string>;
  /** Headings opened by hand while revising. */
  open: Set<string>;
  /** Headings shut by hand while revising. Kept apart from `shut` so that revising does
   *  not quietly rewrite how the book is folded when you leave it. */
  closed?: Set<string>;
}

/** How far a fold reaches: its whole section, or only up to the next heading. */
export type Reach = 'section' | 'own';

export function newFolds(): Folds {
  return { revise: false, scope: 'done', shut: new Set(), open: new Set(), closed: new Set() };
}

export function foldId(path: string, key: string): string {
  return `${path}\n${key}`;
}

export function isFolded(f: Folds, path: string, key: string, done = false): boolean {
  const id = foldId(path, key);
  if (!f.revise) return f.shut.has(id);
  if (f.open.has(id)) return false;
  if (f.closed?.has(id)) return true;
  return f.scope === 'all' || done;
}

/** Flips one heading. Returns whether it is folded now. */
export function toggleFold(f: Folds, path: string, key: string, done = false): boolean {
  const id = foldId(path, key);
  const was = isFolded(f, path, key, done);
  if (f.revise) {
    f.closed ||= new Set();
    if (was) { f.open.add(id); f.closed.delete(id); } else { f.open.delete(id); f.closed.add(id); }
  } else {
    if (was) f.shut.delete(id); else f.shut.add(id);
  }
  return !was;
}

/** Turning revise mode on, or changing how much it hides, starts it over. */
export function setRevise(f: Folds, on: boolean, scope: ReviseScope = 'done') {
  f.revise = on;
  f.scope = scope;
  f.open.clear();
  f.closed?.clear();
}

export function reachOf(f: Folds): Reach {
  return f.revise ? 'own' : 'section';
}

export function anyFolded(f: Folds): boolean {
  return f.revise || f.shut.size > 0;
}

/** Forget every fold in one note, or in the whole book. */
export function clearFolds(f: Folds, path?: string) {
  if (path === undefined) { f.shut.clear(); f.open.clear(); f.closed?.clear(); return; }
  for (const set of [f.shut, f.open, f.closed ?? new Set<string>()]) {
    for (const id of [...set]) if (id.slice(0, id.indexOf('\n')) === path) set.delete(id);
  }
}

// A note's pages are counted and cached against a version string. Folded pages are not the
// same pages, so the version carries how this note is folded; a note with nothing folded
// tags as "" and keeps the page count it already had.
export function foldTag(f: Folds, path: string, keys: readonly string[], done: (key: string) => boolean = () => false): string {
  const marked = keys.filter(k => isFolded(f, path, k, done(k)));
  if (!f.revise && marked.length === 0) return '';
  return (f.revise ? `r${f.scope[0]}` : 'f') + hash(marked.join('\u0000')).toString(36);
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}
