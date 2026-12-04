// A very long note, read in parts.
//
// The reader lays a note out as one run of CSS columns, every page of it, and the browser
// pays for every page whenever anything on screen changes: a 350 KB note is some four
// hundred pages kept laid out, restyled and composited on each frame, and the reader
// stalls. So a note past a size is read as several parts, each its own run of pages, cut
// at its own top-level headings. Only the parts near the page being read are laid out.
//
// A part is a range of the note's text. Nothing is written back to the note: ticks,
// highlights and positions still belong to the note, and a part carries the range of the
// note's headings it holds so a tick on a heading means the same heading as before.

import type { Heading } from './headings.ts';

export interface NotePart {
  /** 0 for the first part. */
  index: number;
  count: number;
  /** Character range of the note's text, end exclusive. */
  from: number;
  to: number;
  /** Range of the note's headings (indices into parseHeadings), end exclusive. */
  headFrom: number;
  headTo: number;
}

export interface PartLimits {
  /** A note is cut only when it is longer than this. */
  above: number;
  /** About how long a part is. */
  target: number;
  /** No part is cut shorter than this, the last one included. */
  least: number;
}

/** Notes up to about 25 pages are read whole, as they always were. */
export const PART_LIMITS: PartLimits = { above: 48_000, target: 24_000, least: 8_000 };

/** The id a part is read under: the note's own path for the first, so positions and
 *  bookmarks kept before a note was cut still find it. Obsidian does not allow "#" in a
 *  file name, so the suffix cannot meet a real path. */
export function partId(path: string, index: number): string {
  return index === 0 ? path : `${path}#${index}`;
}

/** The note and part an id names. */
export function parsePartId(id: string): { path: string; index: number } {
  const m = /^(.*)#(\d+)$/.exec(id);
  return m ? { path: m[1], index: Number(m[2]) } : { path: id, index: 0 };
}

const ATX_LINE = /^ {0,3}#{1,6}(?:[ \t]|$)/;

/** Where the note is cut: before a heading, the shallowest one near the target length.
 *  Only "#" headings are cut before: a setext heading's text can run over lines the
 *  parser does not keep. A section longer than a part stays whole when it has no heading
 *  inside it, as the note would have read anyway. */
export function splitNote(text: string, headings: Heading[], limits: PartLimits = PART_LIMITS): NotePart[] {
  const whole = (): NotePart[] => [{ index: 0, count: 1, from: 0, to: text.length, headFrom: 0, headTo: headings.length }];
  if (text.length <= limits.above || headings.length < 2) return whole();

  const lineStart = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) lineStart.push(i + 1);
  const lines = text.split('\n');

  // Candidates: every "#" heading but the first line of the note, at the start of its line.
  const cand: Array<{ at: number; level: number }> = [];
  for (const h of headings) {
    const at = lineStart[h.line];
    if (at === undefined || at === 0 || !ATX_LINE.test(lines[h.line] ?? '')) continue;
    cand.push({ at, level: h.level });
  }

  const cuts: number[] = [];
  let start = 0;
  for (;;) {
    if (text.length - start <= limits.target + limits.least) break;
    // Within the window a part may end in, the shallowest heading wins, and of those the
    // latest, so parts come out near the target and begin with a real section.
    const lo = start + limits.least, hi = start + limits.target;
    let pick: { at: number; level: number } | null = null;
    for (const c of cand) {
      if (c.at < lo || c.at > hi) continue;
      if (text.length - c.at < limits.least) continue;
      if (!pick || c.level < pick.level || (c.level === pick.level && c.at > pick.at)) pick = c;
    }
    // Nothing in the window: one long section. The next heading after it ends the part.
    if (!pick) pick = cand.find(c => c.at > hi && text.length - c.at >= limits.least) ?? null;
    if (!pick) break;
    cuts.push(pick.at);
    start = pick.at;
  }
  if (!cuts.length) return whole();

  const bounds = [0, ...cuts, text.length];
  const count = bounds.length - 1;
  const parts: NotePart[] = [];
  let h = 0;
  for (let k = 0; k < count; k++) {
    const from = bounds[k], to = bounds[k + 1];
    const headFrom = h;
    while (h < headings.length && (lineStart[headings[h].line] ?? text.length) < to) h++;
    parts.push({ index: k, count, from, to, headFrom, headTo: h });
  }
  return parts;
}

const LINK_DEF = /^ {0,3}\[([^\]^][^\]]*)\]:[ \t]+\S/;
const FOOTNOTE_DEF = /^ {0,3}\[\^([^\]]+)\]:/;

/** The text one part is drawn from. Link definitions and footnotes kept elsewhere in the
 *  note are carried along, so a link or a footnote in this part still works. */
export function partSource(text: string, part: NotePart): string {
  const body = text.slice(part.from, part.to);
  if (part.count === 1) return body;
  const extra: string[] = [];
  const outside = text.slice(0, part.from) + '\n' + text.slice(part.to);
  for (const line of outside.split('\n')) {
    if (LINK_DEF.test(line)) { extra.push(line); continue; }
    const fn = FOOTNOTE_DEF.exec(line);
    if (fn && body.includes(`[^${fn[1]}]`)) extra.push(line);
  }
  return extra.length ? `${body}\n\n${extra.join('\n')}\n` : body;
}

/** The part a heading is in, by its index among the note's headings. */
export function partOfHeading(parts: readonly NotePart[], index: number): number {
  const k = parts.findIndex(p => index >= p.headFrom && index < p.headTo);
  return k < 0 ? 0 : k;
}

/** A part's start can sit inside a section that began in an earlier part. When a heading
 *  over it there is folded, its fold runs on into this part: the level of the shallowest
 *  such heading, or null. Its ancestors are the headings before `start` that are shallower
 *  than everything between them and it. */
export function inheritedFold(headings: readonly Pick<Heading, 'level'>[], start: number, folded: (index: number) => boolean): number | null {
  let floor = headings[start]?.level ?? 7;
  let out: number | null = null;
  for (let i = start - 1; i >= 0 && floor > 1; i--) {
    const level = headings[i].level;
    if (level >= floor) continue;
    floor = level;
    if (folded(i)) out = level;
  }
  return out;
}
