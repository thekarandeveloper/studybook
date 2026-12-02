// Undo and redo for everything the reader does to a book: highlights and their notes,
// drawings, ticks.
//
// A step remembers, for each note it touched, that note's part of one store (its
// highlights, its drawings, its ticks) as it was before and as it was after. Undo puts the
// before back, redo the after. Whole lists rather than inverse operations: a merge of three
// highlights into one, an erase, a move, all come back exactly, whatever they were.
//
// Typing into a sticky note saves as it goes; those saves, close together on the same note,
// are one step, so one undo takes back what was typed rather than a letter.

export type Store = 'annotations' | 'ink' | 'tasks' | 'progress';

export interface Change {
  store: Store;
  path: string;
  before: unknown;
  after: unknown;
}

export interface Step {
  /** What the reader would call it: "highlight", "drawing", "tick". */
  label: string;
  changes: Change[];
  /** Saves with the same key, close together, join one step. */
  key?: string;
  /** Where in the book it was made, to go back to before it is undone or redone. */
  where?: unknown;
  at: number;
}

export type Data = Record<Store, Record<string, unknown>>;

const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export class History {
  private done: Step[] = [];
  private undone: Step[] = [];

  private limit: number;
  private joinWithin: number;

  constructor(limit = 200, joinWithin = 2500) {
    this.limit = limit;
    this.joinWithin = joinWithin;
  }

  /** Each store's part for each path, as it is now: the "before" of a step about to happen. */
  snapshot(data: Data, store: Store, paths: string[]): Change[] {
    return [...new Set(paths)].map(path => ({ store, path, before: clone(data[store][path]), after: undefined }));
  }

  /** The step that just happened: the snapshot taken before it, completed with the after. */
  record(data: Data, label: string, changes: Change[], key?: string, now = Date.now(), where?: unknown) {
    for (const c of changes) c.after = clone(data[c.store][c.path]);
    const real = changes.filter(c => !same(c.before, c.after));
    if (!real.length) return;
    const last = this.done[this.done.length - 1];
    if (key && last && last.key === key && now - last.at < this.joinWithin) {
      for (const c of real) {
        const was = last.changes.find(x => x.store === c.store && x.path === c.path);
        if (was) was.after = c.after;
        else last.changes.push(c);
      }
      last.at = now;
    } else {
      this.done.push({ label, changes: real, key, at: now, where });
      if (this.done.length > this.limit) this.done.shift();
    }
    this.undone = [];
  }

  /** The step an undo or a redo would take, without taking it. */
  nextUndo(): Step | null { return this.done[this.done.length - 1] ?? null; }
  nextRedo(): Step | null { return this.undone[this.undone.length - 1] ?? null; }

  canUndo() { return this.done.length > 0; }
  canRedo() { return this.undone.length > 0; }

  /** Puts the last step's before back into `data`; returns it, to say what changed. */
  undo(data: Data): Step | null {
    const step = this.done.pop();
    if (!step) return null;
    for (const c of [...step.changes].reverse()) put(data, c.store, c.path, c.before);
    this.undone.push(step);
    return step;
  }

  redo(data: Data): Step | null {
    const step = this.undone.pop();
    if (!step) return null;
    for (const c of step.changes) put(data, c.store, c.path, c.after);
    this.done.push(step);
    return step;
  }

  clear() { this.done = []; this.undone = []; }
}

function put(data: Data, store: Store, path: string, value: unknown) {
  if (value === undefined) delete data[store][path];
  else data[store][path] = clone(value);
}
