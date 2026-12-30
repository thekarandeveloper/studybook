// Where a topic the jobs want belongs on the shelf, worked out from the books already there.
//
// A gap is a skill the jobs ask for that no note teaches. Before it is called a book, every
// book on the shelf is read for what it teaches:
//
//   add    a book already teaches the same kind of thing (two notes or more on it, and enough
//          of the book is about it), or is named for it: the topic is a chapter of that book.
//   deepen the topic is on the shelf, but only as a heading or two, and the jobs want it badly:
//          it needs notes of its own, in the book that mentions it.
//   fresh  no book is near it. Gaps of one kind are one new book, not a book each.

import type { Market, SkillStat } from './insight.ts';

export interface ShelfBook { root: string; title: string; archived?: boolean; notes: { path: string; title: string }[] }
export interface Addition { skill: SkillStat; book: ShelfBook; deepen: boolean; near: string[] }
export interface Fresh { title: string; skills: SkillStat[]; share: number }
export interface ShelfPlan { add: Addition[]; fresh: Fresh[] }

/** Notes of the same kind a book needs before a topic is at home in it. */
const KIN = 2;
/** And the part of the book they have to be: two notes in a book of a hundred are a mention. */
const PART = 0.08;
/** Headings at or under this, with no note of its own, is a mention and not a lesson. */
const THIN = 2;

/** A kind that holds unlike things: sharing it with a book says nothing about being at home there. */
const MIXED = new Set(['Fundamentals', 'Product']);
/** Words in the name of half the books there are. */
const PLAIN = new Set(['and', 'the', 'for', 'of', 'in', 'to', 'with', 'app', 'code', 'tool', 'data', 'design', 'system', 'software', 'development', 'basic', 'fundamental', 'platform', 'product', 'how', 'work', 'advanced', 'machine', 'computer']);
/** The words of a name, "networks" and "networking" the same one. */
const wordsIn = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9+#]{2,}/g) || [])
  .map(w => (w.length > 5 ? w.replace(/(?:ing|s)$/, '') : w.replace(/s$/, ''))).map(w => (w === 'coding' || w === 'cod' ? 'code' : w)).filter(w => !PLAIN.has(w)));

/** What each book teaches: for each kind of skill, the notes on it and the skills they cover. */
function kinds(m: Market, books: ShelfBook[]) {
  const home = new Map<string, ShelfBook>();
  for (const b of books) for (const n of b.notes) home.set(n.path, b);
  const out = new Map<string, Map<string, { notes: Set<string>; skills: Map<string, number> }>>();
  for (const k of m.skills) {
    if (k.soft) continue;
    for (const t of k.topics) {
      const b = home.get(t.path);
      if (!b) continue;
      let of = out.get(b.root);
      if (!of) out.set(b.root, of = new Map<string, { notes: Set<string>; skills: Map<string, number> }>());
      let g = of.get(k.group);
      if (!g) of.set(k.group, g = { notes: new Set(), skills: new Map() });
      g.notes.add(t.path);
      g.skills.set(k.label, (g.skills.get(k.label) || 0) + 1);
    }
  }
  return { home, out };
}

export function shelfPlan(m: Market, books: ShelfBook[], min = 0.06): ShelfPlan {
  const open = books.filter(b => !b.archived && b.notes.length);
  const { home, out } = kinds(m, open);
  const add: Addition[] = [];
  const left: SkillStat[] = [];
  const wanted = m.skills.filter(k => !k.soft && !k.baseline && !k.side && k.score >= min);

  for (const k of wanted) {
    const mine = k.topics.filter(t => home.has(t.path));
    if (mine.length) {
      // A note named for it teaches it; so do three headings or more.
      if (k.tier < 2 || mine.length > THIN || mine.some(t => t.heading === undefined)) continue;
      const count = new Map<ShelfBook, number>();
      for (const t of mine) { const b = home.get(t.path)!; count.set(b, (count.get(b) || 0) + 1); }
      const book = [...count].sort((a, b) => b[1] - a[1])[0][0];
      add.push({ skill: k, book, deepen: true, near: [...new Set(mine.map(t => t.text))] });
      continue;
    }
    // Taught only in a book put away: it is known, and not a gap to fill.
    if (k.topics.length) continue;
    const want = new Set([...wordsIn(k.label), ...wordsIn(k.group)]);
    let best: { book: ShelfBook; score: number; near: string[] } | null = null;
    for (const b of open) {
      const g = out.get(b.root)?.get(k.group);
      const named = [...wordsIn(b.title)].some(w => want.has(w));
      const notes = g?.notes.size || 0, part = notes / b.notes.length;
      if (!named && (MIXED.has(k.group) || notes < KIN || part < PART)) continue;
      const score = (named ? 1 : 0) + part + Math.min(notes, 10) / 20;
      if (best && best.score >= score) continue;
      const near = [...(g?.skills || [])].sort((x, y) => y[1] - x[1]).slice(0, 3).map(x => x[0]);
      best = { book: b, score, near };
    }
    if (best) add.push({ skill: k, book: best.book, deepen: false, near: best.near });
    else left.push(k);
  }

  const by = new Map<string, SkillStat[]>();
  for (const k of left) by.set(k.group, [...(by.get(k.group) || []), k]);
  const fresh = [...by].map(([group, skills]) => {
    skills.sort((a, b) => b.score - a.score);
    return { title: skills.length > 1 ? group : skills[0].label, skills, share: skills[0].share };
  }).sort((a, b) => b.skills[0].score - a.skills[0].score);
  add.sort((a, b) => b.skill.score - a.skill.score);
  return { add, fresh };
}

/** Why it goes there, in a line. */
export function whyThere(a: Addition): string {
  if (a.deepen) return `Only mentioned, in ${a.near.slice(0, 2).join(' and ')}`;
  return a.near.length ? `Beside ${a.near.join(', ')}` : `${a.book.title} is about this`;
}
