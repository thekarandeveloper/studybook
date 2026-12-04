// Bookmarks: a line, a picture or a page kept to come back to.
//
// A line or a picture is kept by the same key its tick is kept by (its own first words, or
// for a drawing its own labels), so a bookmark stays on the right thing when the note is
// edited around it. A page has no words of its own that last, so it is kept by where it
// is in its note, with the first words on it to show in the list.
//
// Nothing here touches the DOM.

export type BookmarkKind = 'line' | 'image' | 'page';

export interface Bookmark {
  id: string;
  kind: BookmarkKind;
  /** The note it is in. */
  path: string;
  /** The block's key, or `page:N` for a page. */
  key: string;
  /** What the list shows for it. */
  label: string;
  /** For a page: which page of its note (of its part, in a note read in parts). */
  local?: number;
  /** In a note read in parts (core/parts.ts), which part it is in. Absent means the first,
   *  or that it was kept before the note was cut. */
  part?: number;
  created: number;
}

export function bookmarkId(path: string, key: string): string {
  return `${path}::${key}`;
}

/** A page's key. Pages of a note read in parts are numbered within their part, so a later
 *  part's page carries the part's number too: page 3 of part 2 is not page 3 of part 0. */
export function pageKey(local: number, part = 0): string {
  return inPart(`page:${local}`, part);
}

/** A key that is numbered within its part (a page, a drawing), made to name the part. */
export function inPart(key: string, part = 0): string {
  return part > 0 ? `${key}@${part}` : key;
}

/** The part a numbered key names, and the key without it. */
export function keyPart(key: string): { key: string; part: number } {
  const m = /^(.*)@(\d+)$/.exec(key);
  return m ? { key: m[1], part: Number(m[2]) } : { key, part: 0 };
}

export function isMarked(list: Bookmark[], path: string, key: string): boolean {
  const id = bookmarkId(path, key);
  return list.some(b => b.id === id);
}

/** On if it was off, off if it was on. Gives back whether it is now on. */
export function toggleBookmark(list: Bookmark[], b: Omit<Bookmark, 'id' | 'created'>, now = Date.now()): boolean {
  const id = bookmarkId(b.path, b.key);
  const i = list.findIndex(x => x.id === id);
  if (i >= 0) { list.splice(i, 1); return false; }
  list.push({ ...b, id, created: now });
  return true;
}

export function dropBookmark(list: Bookmark[], id: string): void {
  const i = list.findIndex(x => x.id === id);
  if (i >= 0) list.splice(i, 1);
}

/** The words to show for it: the start of the line, without its spacing. */
export function labelOf(text: string, max = 80): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** Bookmarks follow their note when it is renamed or moved. */
export function renameBookmarks(list: Bookmark[], from: string, to: string): boolean {
  let changed = false;
  for (const b of list) {
    if (b.path === from) {
      b.path = to;
      b.id = bookmarkId(to, b.key);
      changed = true;
    }
  }
  return changed;
}

/** The bookmarks of one book, in the order the book reads: by note, then by page, then by
 *  when they were kept. `order` is each note's place in the book; a bookmark whose note is
 *  not in this book is left out. */
export function sortBookmarks(list: Bookmark[], order: Map<string, number>, q = ''): Bookmark[] {
  const want = q.trim().toLowerCase();
  return list
    .filter(b => order.has(b.path) && (!want || b.label.toLowerCase().includes(want)))
    .sort((a, b) => (order.get(a.path)! - order.get(b.path)!) || ((a.local ?? 0) - (b.local ?? 0)) || (a.created - b.created));
}

/** How a kept piece is shown in the small box on its row in the list.
 *
 *  Fitting the whole of it in is what a thumbnail usually means, and here it does not
 *  work: a page or a flowchart shrunk that far is sub-pixel strokes and type a pixel and
 *  a half tall, which the screen draws as nothing at all. So each one is shown at a size
 *  its own lines survive and the box crops the rest — the top left of a page or a line,
 *  because that is where reading starts, and the middle of a drawing, because that is
 *  where a drawing is. Only something small enough to fit whole is shown whole. */
export function thumbAt(piece: { w: number; h: number; kind: BookmarkKind }, boxW: number, boxH: number): { k: number; x: number; y: number } {
  const fit = Math.min(boxW / piece.w, boxH / piece.h);
  const least = piece.kind === 'page' ? 0.22 : piece.kind === 'image' ? 0.34 : 0.3;
  const k = Math.min(0.46, Math.max(fit, least));
  const w = piece.w * k, h = piece.h * k;
  // A drawing is looked at from its middle; writing from its first words.
  const centred = piece.kind === 'image';
  return {
    k,
    x: centred ? Math.min(0, (boxW - w) / 2) : 0,
    y: centred ? Math.min(0, (boxH - h) / 2) : 0,
  };
}
