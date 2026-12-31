// Study progress: which headings are done.
//
// Kept in the plugin's own data file (.obsidian/plugins/studybook/data.json), so the notes
// themselves are never written to, and it travels with the vault wherever the vault goes.
//
//   progress["5. SwiftUI/5.1.1 Local State.md"]["state"] = { t: 1795000000000, o: 3 }
//
// A file is keyed by its path, a heading by its key (see headings.ts), and only done
// headings are stored: unchecking removes the entry. `o` is where the heading sat when it
// was ticked, which is how a reworded heading keeps its tick.
//
// A note with no headings at all is one topic, stored under the key "".

import { descendants, keyOf, type KeyedHeading } from './headings.ts';
import { basename } from './names.ts';

export interface Mark {
  t: number;
  o: number;
  /** When it was gone over again, and when its page was opened to look it up: what
   *  core/revise.ts reads how well it is known from. Absent until either happens. */
  r?: number[];
  l?: number[];
}
export type FileProgress = Record<string, Mark>;
export type Progress = Record<string, FileProgress>;

export const WHOLE = '';

export function isDone(progress: Progress, path: string, key: string): boolean {
  return !!progress[path]?.[key];
}

function put(progress: Progress, path: string, key: string, ordinal: number, done: boolean, now: number) {
  if (done) {
    // Ticked already, by itself or under a heading ticked now: it was learnt when it was.
    const fp = progress[path] ||= {};
    fp[key] = { ...fp[key], t: fp[key]?.t ?? now, o: ordinal };
  } else if (progress[path]) {
    delete progress[path][key];
    if (Object.keys(progress[path]).length === 0) delete progress[path];
  }
}

// Ticking a heading ticks what is under it too: a section is done when its parts are.
export function setHeading(progress: Progress, path: string, headings: KeyedHeading[], index: number, done: boolean, now = Date.now()): void {
  const h = headings[index];
  if (!h) return;
  put(progress, path, h.key, h.ordinal, done, now);
  for (const i of descendants(headings, index)) put(progress, path, headings[i].key, headings[i].ordinal, done, now);
}

export function setFile(progress: Progress, path: string, headings: KeyedHeading[], done: boolean, now = Date.now()): void {
  if (headings.length === 0) { put(progress, path, WHOLE, 0, done, now); return; }
  for (const h of headings) put(progress, path, h.key, h.ordinal, done, now);
  // A whole-note tick from before the note had headings no longer means anything.
  put(progress, path, WHOLE, 0, false, now);
}

export interface Stats { done: number; total: number }

export function fileStats(progress: Progress, path: string, headings: KeyedHeading[]): Stats {
  if (headings.length === 0) return { done: isDone(progress, path, WHOLE) ? 1 : 0, total: 1 };
  const fp = progress[path];
  let done = 0;
  if (fp) for (const h of headings) if (fp[h.key]) done++;
  return { done, total: headings.length };
}

export function addStats(a: Stats, b: Stats): Stats {
  return { done: a.done + b.done, total: a.total + b.total };
}

// A file or folder renamed or moved inside Obsidian. Every path under a moved folder moves
// with it.
export function renamePath(progress: Progress, from: string, to: string): boolean {
  let changed = false;
  for (const p of Object.keys(progress)) {
    let target: string | null = null;
    if (p === from) target = to;
    else if (p.startsWith(from + '/')) target = to + p.slice(from.length);
    if (target === null || target === p) continue;
    progress[target] = { ...(progress[target] || {}), ...progress[p] };
    delete progress[p];
    changed = true;
  }
  return changed;
}

export function renameInList(list: string[], from: string, to: string): string[] {
  return list.map(p => (p === from ? to : p.startsWith(from + '/') ? to + p.slice(from.length) : p));
}

// A heading whose text changed. Its old key is gone and a new one appeared; if exactly one
// unticked heading now sits where the old one sat, the tick moves to it. Anything less
// certain is left as it is, so a guess never ticks the wrong topic.
export function reconcileHeadings(progress: Progress, path: string, headings: KeyedHeading[]): boolean {
  const fp = progress[path];
  if (!fp || headings.length === 0) return false;
  const current = new Set(headings.map(h => h.key));
  let changed = false;
  for (const [key, mark] of Object.entries(fp)) {
    if (key === WHOLE || current.has(key)) continue;
    const base = keyOf(key);
    const sameText = headings.filter(h => keyOf(h.key) === base && !fp[h.key]);
    const atPlace = headings.filter(h => h.ordinal === mark.o && !fp[h.key]);
    const target = sameText.length === 1 ? sameText[0] : atPlace.length === 1 ? atPlace[0] : null;
    if (!target) continue;
    fp[target.key] = mark;
    delete fp[key];
    changed = true;
  }
  return changed;
}

function similarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const sa = new Set(a.map(keyOf)), sb = new Set(b.map(keyOf));
  let both = 0;
  for (const k of sa) if (sb.has(k)) both++;
  return both / (sa.size + sb.size - both);
}

// Progress whose note is gone: renamed or moved outside Obsidian (Finder, git, another
// device), or deleted. Each is given to the one existing note that is clearly the same
// note: the same file name, or mostly the same headings. A note that already has progress
// of its own is never given someone else's. Whatever finds no match is kept, untouched,
// in case the note comes back.
export function reconcileOrphans(
  progress: Progress,
  existing: Map<string, KeyedHeading[]>
): { moved: Array<[string, string]>; orphans: string[] } {
  const moved: Array<[string, string]> = [];
  const orphans: string[] = [];
  const free = [...existing.keys()].filter(p => !progress[p]);

  for (const path of Object.keys(progress)) {
    if (existing.has(path)) continue;
    const keys = Object.keys(progress[path]).filter(k => k !== WHOLE);
    const name = basename(path);

    let best: string | null = null;
    const sameName = free.filter(p => basename(p) === name);
    if (sameName.length === 1) {
      const hs = existing.get(sameName[0])!.map(h => h.key);
      if (keys.length === 0 || hs.length === 0 || similarity(keys, hs) >= 0.3) best = sameName[0];
    }
    if (!best && keys.length >= 2) {
      const scored = free
        .map(p => [p, similarity(keys, existing.get(p)!.map(h => h.key))] as const)
        .filter(([, s]) => s >= 0.6)
        .sort((a, b) => b[1] - a[1]);
      if (scored.length === 1 || (scored.length > 1 && scored[0][1] - scored[1][1] >= 0.15)) best = scored[0][0];
    }

    if (best) {
      progress[best] = progress[path];
      delete progress[path];
      free.splice(free.indexOf(best), 1);
      moved.push([path, best]);
      reconcileHeadings(progress, best, existing.get(best)!);
    } else {
      orphans.push(path);
    }
  }
  return { moved, orphans };
}

// Several headings at once, exactly those and nothing under them: "the topics on these pages".
export function setHeadings(progress: Progress, path: string, headings: KeyedHeading[], indices: number[], done: boolean, now = Date.now()): void {
  for (const i of indices) {
    const h = headings[i];
    if (h) put(progress, path, h.key, h.ordinal, done, now);
  }
}
