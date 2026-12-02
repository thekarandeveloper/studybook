// Searching the book: a note's title, its headings, and the words on its pages.
//
// The question a reader asks is never "which file", it is "where was that". So one hit is
// one place: the note it is in, the topic it falls under, and the line it was found on,
// which is what the reader is then carried to.
//
// Nothing here touches Obsidian: the caller reads the notes, this ranks them, and the
// tests exercise the ranking.

import { cleanInline } from './headings.ts';

export interface FindDoc {
  path: string;
  title: string;
  /** The note's headings, in order, with the line each one sits on. */
  headings: Array<{ text: string; line: number }>;
  /** Every line of the note's Markdown. */
  lines: string[];
}

export type HitKind = 'title' | 'heading' | 'body' | 'code';

export interface Hit {
  path: string;
  /** The note. */
  title: string;
  /** The topic it falls under: the nearest heading above it, or '' for the note itself. */
  heading: string;
  /** Which of the note's headings that is, or -1 for none. */
  headIndex: number;
  line: number;
  kind: HitKind;
  /** What to show: the line, as it reads once the Markdown is gone. */
  text: string;
  /** The words to look for in the laid-out page, so the reader lands on them. */
  quote: string;
  score: number;
}

/** Longest snippet shown for one hit. */
const SNIPPET = 150;

export function terms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Where every term sits in a line, or null when one of them is missing. */
function hitsIn(text: string, words: string[]): number[] | null {
  const low = text.toLowerCase();
  const at: number[] = [];
  for (const w of words) {
    const i = low.indexOf(w);
    if (i < 0) return null;
    at.push(i);
  }
  return at;
}

// A match on a whole word is worth more than one inside a word, so "state" finds @State
// before it finds "statement", and a match near the start of the line more than one at
// its end.
function quality(text: string, words: string[], at: number[]): number {
  let score = 0;
  for (let i = 0; i < words.length; i++) {
    const start = at[i], end = start + words[i].length;
    const before = text[start - 1] || ' ', after = text[end] || ' ';
    const word = /[^\p{L}\p{N}]/u.test(before) && /[^\p{L}\p{N}]/u.test(after);
    score += word ? 14 : 4;
    score += Math.max(0, 10 - Math.floor(start / 12));
  }
  // The whole phrase, in the order it was typed, beats the same words scattered about.
  if (words.length > 1 && text.toLowerCase().includes(words.join(' '))) score += 20;
  return score;
}

/** Fenced code blocks, so a hit can say it is in code and frontmatter can be left out. */
function fences(lines: string[]): boolean[] {
  const inCode: boolean[] = [];
  let fence: string | null = null;
  for (const line of lines) {
    const edge = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      inCode.push(true);
      if (edge && edge[1][0] === fence[0] && edge[1].length >= fence.length) fence = null;
    } else {
      inCode.push(!!edge);
      if (edge) fence = edge[1];
    }
  }
  return inCode;
}

/** The part of a long line that holds the words, with whole words at either end. */
export function snip(text: string, words: string[]): string {
  if (text.length <= SNIPPET) return text;
  const at = hitsIn(text, words);
  const first = at ? Math.min(...at) : 0;
  let start = Math.max(0, first - 40);
  if (start > 0) { while (start > 0 && !/\s/.test(text[start - 1])) start--; }
  const cut = text.slice(start, start + SNIPPET).trimEnd();
  const tail = start + SNIPPET < text.length ? cut.replace(/\s+\S*$/, '') : cut;
  return (start > 0 ? '…' : '') + tail + (start + SNIPPET < text.length ? '…' : '');
}

/** A line of Markdown as it reads on the page: no markers, no stars, no inline syntax. */
export function plain(raw: string): string {
  const bare = raw
    .replace(/^\s*>\s?\[![a-z]+\][-+]?\s*/i, '')
    .replace(/^\s*>\s?/, '')
    .replace(/^#+\s*/, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
    .replace(/^\s*\|/, '')
    .replace(/\|\s*$/, '')
    .replace(/\s*\|\s*/g, '  ');
  // Code spans are held back while the rest is stripped: Swift is full of underscores and
  // asterisks, and `.cornerRadius(_:)` must not come out as `.cornerRadius(:)`.
  const code: string[] = [];
  // A private-use character stands in for each code span while the prose around it is
  // cleaned, and is put back afterwards. Not NUL: a control character in a pattern reads
  // as a mistake, and this one cannot appear in anybody's notes either.
  const held = bare.replace(/`([^`]*)`/g, (_m, c: string) => { code.push(c); return `\uE000${code.length - 1}\uE000`; });
  return cleanInline(held)
    .replace(/\uE000(\d+)\uE000/g, (_m, i: string) => code[Number(i)] ?? '')
    .replace(/★/g, '')
    .trim();
}

export function search(docs: FindDoc[], query: string, limit = 60, perNote = 4): Hit[] {
  const words = terms(query);
  if (words.length === 0) return [];
  const out: Hit[] = [];

  for (const doc of docs) {
    const mine: Hit[] = [];
    const inCode = fences(doc.lines);
    const headLine = new Map(doc.headings.map((h, i) => [h.line, i]));

    const titleAt = hitsIn(doc.title, words);
    if (titleAt) {
      mine.push({
        path: doc.path, title: doc.title, heading: '', headIndex: -1, line: 0, kind: 'title',
        text: doc.title, quote: '', score: 1000 + quality(doc.title, words, titleAt),
      });
    }

    let head = -1;
    for (let n = 0; n < doc.lines.length; n++) {
      const hi = headLine.get(n);
      if (hi !== undefined) head = hi;
      const raw = doc.lines[n];
      if (!raw.trim()) continue;
      // The note's own frontmatter and the reader's marks are not its text.
      if (/^\s*(---|%%)/.test(raw) && !inCode[n]) continue;
      const code = inCode[n];
      const text = code ? raw.replace(/^ {0,3}(`{3,}|~{3,}).*$/, '').trim() : plain(raw);
      if (!text) continue;
      const at = hitsIn(text, words);
      if (!at) continue;
      const isHead = hi !== undefined && !code;
      mine.push({
        path: doc.path,
        title: doc.title,
        heading: isHead ? '' : head >= 0 ? doc.headings[head].text.replace(/★/g, '').trim() : '',
        headIndex: isHead ? hi : head,
        line: n,
        kind: isHead ? 'heading' : code ? 'code' : 'body',
        text: snip(text, words),
        quote: isHead ? '' : text.slice(0, 90),
        score: (isHead ? 600 : code ? 150 : 250) + quality(text, words, at),
      });
    }

    mine.sort((a, b) => b.score - a.score || a.line - b.line);
    // One note cannot fill the whole list: a wide search should show the book, not a page.
    out.push(...mine.slice(0, perNote));
  }

  out.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path) || a.line - b.line);
  return out.slice(0, limit);
}
