// Revising: what was ticked lately, how much of it is likely still known, and the second
// tick for having gone over it again.
//
// Nothing is asked of the reader but what they do anyway. A tick says it was learnt; going
// back to the page (the arrow in the list) says it had to be looked up; marking it revised
// says it was known. Those three, and the days between them, are the whole estimate.
//
// Kept on the tick itself (`Mark.r`, `Mark.l`), so it moves with a renamed note or a
// reworded heading, and goes when the tick goes.

import { ancestors, descendants, type KeyedHeading } from './headings.ts';
import { WHOLE, type Mark, type Progress } from './progress.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A pause this long ends a session of ticking. */
const PAUSE = 3 * HOUR;

/** What is taken as known on the day of the tick, and the days in which half of it goes. */
const LEARNT = 0.85;
const HALF = 14;

/**
 * How likely a ticked topic is still known, 0 to 1.
 *
 * It halves with time, sooner for what had to be looked up and later for what was revised.
 * Every look at the page takes a fifth off; every revision closes most of the gap to full,
 * and less of it when the page was opened to do it, because reading is not remembering.
 */
export function known(m: Mark, now = Date.now()): number {
  const acts = [...(m.l || []).map(t => ({ t, look: true })), ...(m.r || []).map(t => ({ t, look: false }))]
    .filter(a => a.t >= m.t && a.t <= now).sort((a, b) => a.t - b.t);
  let k = LEARNT, half = HALF, at = m.t, looked = false;
  const fade = (to: number) => { k *= 2 ** (-Math.max(0, to - at) / (half * DAY)); at = to; };
  for (const a of acts) {
    fade(a.t);
    if (a.look) { k *= 0.8; half = Math.max(3, half * 0.85); looked = true; }
    else { k += (1 - k) * (looked ? 0.5 : 0.75); half *= looked ? 1.4 : 2; looked = false; }
  }
  fade(now);
  return Math.max(0.02, Math.min(0.99, k));
}

/** The days a revision holds before the topic is asked for again: longer each time. */
const HOLDS = [3, 7, 16, 35, 90];

/** Whether it was revised and need not be yet again: ticked off in the list. */
export function isFresh(m: Mark | undefined, now = Date.now()): boolean {
  const r = m?.r;
  if (!r?.length) return false;
  return now - r[r.length - 1] < HOLDS[Math.min(r.length, HOLDS.length) - 1] * DAY;
}

/** Whether the page shows the second tick: revised at least once. */
export function isTwice(m: Mark | undefined): boolean { return !!m?.r?.length; }

/** The page was opened to look it up. Two presses in a moment are one look. */
export function look(progress: Progress, path: string, key: string, now = Date.now()): void {
  const m = progress[path]?.[key];
  if (!m) return;
  const l = m.l || [];
  if (l.length && now - l[l.length - 1] < 3000) return;
  m.l = [...l, now].slice(-20);
}

/**
 * Marks a topic revised, or takes that back. What is ticked under it goes with it, and a
 * heading over it follows once everything ticked under that one has been revised.
 */
export function revise(progress: Progress, path: string, headings: KeyedHeading[], key: string, on: boolean, now = Date.now()): void {
  const fp = progress[path];
  if (!fp?.[key]) return;
  const i = key === WHOLE ? -1 : headings.findIndex(h => h.key === key);
  const mark = (n: number) => fp[headings[n].key] as Mark | undefined;
  const below = i < 0 ? [] : descendants(headings, i).map(mark);
  const over = i < 0 ? [] : ancestors(headings, i);
  if (on) {
    for (const m of [fp[key], ...below]) if (m && !isFresh(m, now)) m.r = [...(m.r || []), now].slice(-20);
    for (const a of over) {
      const m = mark(a);
      if (m && !isFresh(m, now) && descendants(headings, a).map(mark).every(d => !d || isFresh(d, now))) m.r = [...(m.r || []), now].slice(-20);
    }
    return;
  }
  const last = fp[key].r?.[fp[key].r.length - 1];
  if (last === undefined) return;
  // Taken back with it: what was marked by the same press, and headings over it that were
  // only revised because this was.
  const back = (m: Mark | undefined, hit: (t: number) => boolean) => {
    if (!m?.r?.length || !hit(m.r[m.r.length - 1])) return;
    if (m.r.length === 1) delete m.r; else m.r = m.r.slice(0, -1);
  };
  for (const m of [fp[key], ...below]) back(m, t => t === last);
  for (const a of over) back(mark(a), t => t >= last);
}

// ── the list ────────────────────────────────────────────────────────────────

export type Span = 'sessions' | 'week' | 'month' | 'all';

export const SPANS: { id: Span; name: string }[] = [
  { id: 'sessions', name: 'Last 2 sessions' },
  { id: 'week', name: 'Last week' },
  { id: 'month', name: 'Last month' },
  { id: 'all', name: 'All time' },
];

/** When the span begins, given when things were ticked. */
export function since(span: Span, times: number[], now = Date.now()): number {
  if (span === 'week') return now - 7 * DAY;
  if (span === 'month') return now - 30 * DAY;
  if (span === 'all' || !times.length) return 0;
  const t = [...times].sort((a, b) => b - a);
  let sessions = 1;
  for (let i = 1; i < t.length; i++) {
    if (t[i - 1] - t[i] > PAUSE && ++sessions > 2) return t[i - 1];
  }
  return t[t.length - 1];
}

export interface Topic { key: string; index: number; text: string; known: number; fresh: boolean }
export interface Group { path: string; topics: Topic[] }

/**
 * What was ticked in the span, note by note in the order given. A heading with ticked
 * headings of its own under it is left out: they are what there is to revise.
 */
export function toRevise(progress: Progress, notes: { path: string; headings: KeyedHeading[] }[], span: Span, now = Date.now()): Group[] {
  const all = notes.map(n => {
    const fp = progress[n.path] || {};
    const list = n.headings.length
      ? n.headings.map((h, index) => ({ key: h.key, index, text: h.text, m: fp[h.key] }))
      : [{ key: WHOLE, index: -1, text: '', m: fp[WHOLE] as Mark | undefined }];
    return { ...n, list };
  });
  const from = since(span, all.flatMap(n => n.list.flatMap(x => (x.m ? [x.m.t] : []))), now);
  return all.map(n => {
    const inSpan = new Set(n.list.filter(x => x.m && x.m.t >= from).map(x => x.index));
    return {
      path: n.path,
      topics: n.list
        .filter(x => inSpan.has(x.index) && (x.index < 0 || !descendants(n.headings, x.index).some(d => inSpan.has(d))))
        .map(x => ({ key: x.key, index: x.index, text: x.text, known: known(x.m!, now), fresh: isFresh(x.m, now) })),
    };
  }).filter(g => g.topics.length);
}

export function average(topics: Topic[]): number {
  return topics.length ? topics.reduce((a, t) => a + t.known, 0) / topics.length : 0;
}
