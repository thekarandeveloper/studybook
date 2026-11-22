// Pages: turning "entry 12, its page 3" into "page 343 of 842" and back, and walking
// spread by spread.
//
// Every entry (cover, chapter opener, note) is laid out on its own and has a page count.
// The reader's place is kept as (entry, page within it), never as a global number: when a
// note is measured again and its count changes, everything after it renumbers, but the
// reader stays exactly where they were.
//
// Two pages are paired the way a printed book pairs them: the first page is a right-hand
// page on its own, with nothing to its left, and then 2-3, 4-5 and so on face each other.
//
// A chapter always opens on a left-hand page, so it starts a fresh spread with its first two
// pages side by side. When the chapter before it ends on a left-hand page, the right-hand
// page beside that is left blank; never more than one blank page.

export interface Pos { entry: number; local: number }

export interface Slot {
  entry: number;
  /** First page of the entry shown in this slot. */
  local: number;
  /** How many consecutive pages of that entry the slot shows: 1 or 2. */
  pages: number;
  /** Which page of the spread the slot starts on: 0 left, 1 right. */
  side: number;
  /** Global index of the slot's first page. */
  global: number;
}

export class PageMap {
  readonly counts: number[];
  readonly offsets: number[];
  readonly total: number;
  /** Blank pages put in so a chapter opens on the left. */
  readonly pads = new Set<number>();

  /** `fresh[i]`: entry i must open a fresh spread, on its left-hand page (an odd global index). */
  constructor(counts: number[], fresh: boolean[] = []) {
    this.counts = counts.map(c => Math.max(1, Math.floor(c) || 1));
    this.offsets = [];
    let acc = 0;
    this.counts.forEach((c, i) => {
      if (fresh[i] && acc % 2 === 0) { this.pads.add(acc); acc++; }
      this.offsets.push(acc);
      acc += c;
    });
    this.total = acc;
  }

  isPad(global: number): boolean {
    return this.pads.has(global);
  }

  clamp(pos: Pos): Pos {
    if (this.counts.length === 0) return { entry: 0, local: 0 };
    const entry = Math.max(0, Math.min(this.counts.length - 1, pos.entry));
    const local = Math.max(0, Math.min(this.counts[entry] - 1, pos.local));
    return { entry, local };
  }

  toGlobal(pos: Pos): number {
    const p = this.clamp(pos);
    return (this.offsets[p.entry] ?? 0) + p.local;
  }

  fromGlobal(global: number): Pos {
    let g = Math.max(0, Math.min(this.total - 1, global));
    // A blank page belongs to nobody: it reads as the start of the chapter after it.
    if (this.pads.has(g)) g++;
    let lo = 0, hi = this.offsets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.offsets[mid] <= g) lo = mid; else hi = mid - 1;
    }
    return { entry: lo, local: Math.min(this.counts[lo] - 1, g - (this.offsets[lo] ?? 0)) };
  }

  /**
   * Global index of the left page of the spread showing `pos`. With two pages the first
   * page is a right-hand page, so the first spread starts at -1: a left page that does
   * not exist.
   */
  spreadStart(pos: Pos, double: boolean): number {
    const g = this.toGlobal(pos);
    if (!double) return g;
    const v = g + 1;
    return v - (v % 2) - 1;
  }

  /** The slots of the spread showing `pos`: pages of one entry side by side share a slot. */
  spread(pos: Pos, double: boolean): Slot[] {
    const start = this.spreadStart(pos, double);
    const slots: Slot[] = [];
    const n = double ? 2 : 1;
    for (let side = 0; side < n; side++) {
      const g = start + side;
      if (g < 0 || this.pads.has(g)) continue;
      if (g >= this.total) break;
      const p = this.fromGlobal(g);
      const last = slots[slots.length - 1];
      if (last && last.entry === p.entry && last.local + last.pages === p.local) last.pages++;
      else slots.push({ entry: p.entry, local: p.local, pages: 1, side, global: g });
    }
    return slots;
  }

  /** One spread forward (+1) or back (-1). Stays put at either end. */
  step(pos: Pos, dir: number, double: boolean): Pos {
    const start = this.spreadStart(pos, double);
    let next = start + dir * (double ? 2 : 1);
    // One page at a time, a blank page is simply skipped.
    while (!double && this.pads.has(next)) next += dir;
    const last = next + (double ? 1 : 0);
    if (last < 0 || next >= this.total) return this.clamp(pos);
    // A spread is turned to by its first real page.
    let g = Math.max(0, next);
    if (double && (g < next + 1) && this.pads.has(g)) g++;
    return this.fromGlobal(g);
  }
}

// How many pages a note is likely to take before it has been laid out, from its size and
// what has been measured so far.
export function estimatePages(chars: number, charsPerPage: number): number {
  return Math.max(1, Math.ceil(chars / Math.max(200, charsPerPage)));
}
