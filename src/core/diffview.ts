// A change shown as the note reads, not as lines of source.
//
// The history panel's lines are what a programmer reads: a plus, a minus and the markdown
// as typed. Most people reading their own notes want the page instead: the words that went
// struck through, the words that came marked in, everything else as it always looks. So
// each stretch of the change is turned back into markdown, with the words that went in a
// <del> and the words that came in an <ins>, and the reader draws it like any note.
//
// Where a mark cannot be laid without breaking what it sits in (inside a code fence, or in
// a line with inline code) the whole line is marked instead, or the new version shown.

import type { DiffLine } from './git.ts';

/** The markdown a line starts with: quote marks, a list marker, a heading's hashes. */
const LEAD = /^(\s*(?:>\s?)*\s*(?:[-*+]\s+(?:\[.\]\s+)?|\d+[.)]\s+|#{1,6}\s+)?)(.*)$/;
const FENCE = /^\s*(?:>\s?)*\s*(```|~~~)/;

type Mark = 'del' | 'ins';

/** One line marked whole: its markdown lead left as it is, its words wrapped. */
export function markLine(line: string, mark: Mark): string {
  const m = LEAD.exec(line);
  const lead = m?.[1] ?? '';
  const rest = m?.[2] ?? line;
  if (!rest.trim()) return line;
  return `${lead}<${mark}>${rest}</${mark}>`;
}

/** Words and the spaces between them, so a line put back together is the same line. */
function tokens(text: string): string[] {
  return text.split(/(\s+)/).filter(t => t.length > 0);
}

/**
 * One line as it was and as it is, as one line with the words that went struck through
 * and the words that came marked. Null when the two have too little in common to read as
 * one line changed, rather than one line replaced.
 */
export function markWords(before: string, after: string): string | null {
  const mb = LEAD.exec(before), ma = LEAD.exec(after);
  const leadB = mb?.[1] ?? '', leadA = ma?.[1] ?? '';
  if (leadB.trim() !== leadA.trim()) return null;
  if (before.includes('`') || after.includes('`')) return null;
  const a = tokens(mb?.[2] ?? before), b = tokens(ma?.[2] ?? after);
  // The longest run the two share, word by word.
  const n = a.length, m = b.length;
  const len: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
    }
  }
  const words = (xs: string[]) => xs.filter(t => t.trim()).length;
  const kept: string[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { kept.push(a[i]); i++; j++; }
    else if (len[i + 1][j] >= len[i][j + 1]) i++;
    else j++;
  }
  if (words(kept) < Math.max(1, Math.min(words(a), words(b)) * 0.4)) return null;

  const out: string[] = [];
  const del: string[] = [], ins: string[] = [];
  const flush = () => {
    if (del.join('').trim()) out.push(`<del>${del.join('').trim()}</del>`, ' ');
    if (ins.join('').trim()) out.push(`<ins>${ins.join('').trim()}</ins>`, ' ');
    del.length = 0;
    ins.length = 0;
  };
  i = 0; j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { flush(); out.push(a[i]); i++; j++; }
    else if (j < m && (i >= n || len[i][j + 1] >= len[i + 1][j])) { ins.push(b[j]); j++; }
    else { del.push(a[i]); i++; }
  }
  flush();
  return leadA + out.join('').replace(/ {2,}/g, ' ').trimEnd();
}

/**
 * The change as stretches of markdown to draw, one for each place in the note that
 * changed. Lines that stayed are kept as they are, around the change, so it is read where
 * it happened.
 */
export function previewOf(lines: DiffLine[]): string[] {
  const hunks: DiffLine[][] = [[]];
  for (const l of lines) {
    if (l.kind === 'gap') hunks.push([]);
    else hunks[hunks.length - 1].push(l);
  }
  return hunks.filter(h => h.some(l => l.kind !== 'same')).map(hunk => {
    const out: string[] = [];
    let fenced = false;
    let k = 0;
    while (k < hunk.length) {
      const l = hunk[k];
      if (l.kind === 'same') {
        if (FENCE.test(l.text)) fenced = !fenced;
        out.push(l.text);
        k++;
        continue;
      }
      // A run of lines that went, then the lines that came in their place.
      const gone: string[] = [], came: string[] = [];
      while (k < hunk.length && hunk[k].kind === 'out') gone.push(hunk[k++].text);
      while (k < hunk.length && hunk[k].kind === 'in') came.push(hunk[k++].text);
      const fences = [...gone, ...came].some(t => FENCE.test(t));
      if (fenced || fences) {
        // Inside code a mark would be printed, not drawn: the code is shown as it is now.
        for (const t of came) { if (FENCE.test(t)) fenced = !fenced; out.push(t); }
        continue;
      }
      if (gone.length === came.length) {
        const paired = gone.map((g, x) => markWords(g, came[x]));
        if (paired.every(p => p !== null)) { out.push(...paired); continue; }
      }
      // Too different to read as one line changed: what went, struck through, then what came.
      for (const t of gone) out.push(markLine(t, 'del'));
      for (const t of came) out.push(markLine(t, 'ins'));
    }
    return out.join('\n');
  });
}
