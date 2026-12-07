// Highlights and sticky notes: where they are, in words rather than positions.
//
// A highlight remembers the text it covers and a little of the text either side of it
// (a "text quote", the way web annotation tools anchor). Positions would break at the
// first edit above it; words survive the note being edited, renumbered or reflowed, and
// the few characters of context pick the right one when the same words appear twice.
//
// Annotations live in the plugin's data, keyed by note path. The note itself is never
// written to.

import type { Spoken } from './audio.ts';

export type Color = 'yellow' | 'green' | 'blue' | 'pink' | 'purple';
export const COLORS: Color[] = ['yellow', 'green', 'blue', 'pink', 'purple'];

export interface Annotation {
  id: string;
  quote: string;
  prefix: string;
  suffix: string;
  color: Color;
  /** The sticky note. Empty for a plain highlight. */
  note: string;
  /**
   * A note pinned to a whole drawing rather than to words: its place among the note's
   * drawings, as `dia:3` (and `dia:3@2` in a later part, as a bookmark writes it). There
   * are no words to anchor to — the picture is an SVG — so `quote` holds what the drawing
   * is called, for the lists and the card.
   */
  on?: string;
  /** The recordings pinned to the same words, oldest first. */
  voices?: Spoken[];
  /** The one recording a note could hold before it could hold several. Read through
   *  voicesOf(), and folded into `voices` the next time the note's recordings change. */
  audio?: Spoken;
  created: number;
  updated: number;
}

export type Annotations = Record<string, Annotation[]>;

const CONTEXT = 32;

export function describe(text: string, start: number, end: number): Pick<Annotation, 'quote' | 'prefix' | 'suffix'> {
  return {
    quote: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - CONTEXT), start),
    suffix: text.slice(end, end + CONTEXT),
  };
}

function commonSuffix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

function commonPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

// Where an annotation's words are in the note's text now, or null when they are gone.
// Exact words first; failing that, the same words with the spacing changed (a line
// rewrapped, a double space). Among several matches, the one whose surroundings agree most.
export function locate(text: string, a: Pick<Annotation, 'quote' | 'prefix' | 'suffix'>): { start: number; end: number } | null {
  if (!a.quote) return null;
  const exact = allIndexes(text, a.quote).map(i => ({ start: i, end: i + a.quote.length }));
  const found = exact.length ? exact : looseMatches(text, a.quote);
  if (found.length === 0) return null;
  if (found.length === 1) return found[0];
  let best = found[0], bestScore = -1;
  for (const m of found) {
    const score = commonSuffix(text.slice(0, m.start), a.prefix) + commonPrefix(text.slice(m.end), a.suffix);
    if (score > bestScore) { best = m; bestScore = score; }
  }
  return best;
}

function allIndexes(text: string, needle: string): number[] {
  const out: number[] = [];
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) out.push(i);
  return out;
}

function looseMatches(text: string, quote: string): Array<{ start: number; end: number }> {
  const words = quote.trim().split(/\s+/).filter(Boolean).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (words.length === 0) return [];
  const re = new RegExp(words.join('\\s+'), 'g');
  const out: Array<{ start: number; end: number }> = [];
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out.push({ start: m.index, end: m.index + m[0].length });
    if (m[0].length === 0) re.lastIndex++;
  }
  return out;
}

export function newId(now = Date.now()): string {
  return now.toString(36) + Math.random().toString(36).slice(2, 7);
}

// A note renamed or moved inside Obsidian takes its annotations along.
export function renameAnnotations<T>(all: Record<string, T[]>, from: string, to: string): boolean {
  let changed = false;
  for (const p of Object.keys(all)) {
    const target = p === from ? to : p.startsWith(from + '/') ? to + p.slice(from.length) : null;
    if (target === null || target === p) continue;
    all[target] = [...(all[target] || []), ...all[p]];
    delete all[p];
    changed = true;
  }
  return changed;
}

// Every annotation as Markdown, for pasting into a note of your own.
export function toMarkdown(items: Array<{ title: string; annotations: Annotation[] }>): string {
  const out: string[] = [];
  for (const it of items) {
    if (it.annotations.length === 0) continue;
    out.push(`## ${it.title}`, '');
    for (const a of it.annotations) {
      out.push(`> ${a.quote.replace(/\s+/g, ' ').trim()}`);
      if (a.note.trim()) out.push('', a.note.trim());
      out.push('');
    }
  }
  return out.join('\n').trim() + '\n';
}

// A highlight covers whole words: a selection that stops part way into a word is carried to
// its end, and one that starts part way back to its start. Spaces at either end are left
// out, so the ink starts and stops on letters.
const WORD = /[\p{L}\p{N}_'’]/u;
export function snapToWords(text: string, start: number, end: number): { start: number; end: number } {
  let s = Math.max(0, start), e = Math.min(text.length, end);
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  if (s >= e) return { start, end };
  while (s > 0 && WORD.test(text[s - 1]) && WORD.test(text[s])) s--;
  while (e < text.length && WORD.test(text[e]) && WORD.test(text[e - 1])) e++;
  return { start: s, end: e };
}
