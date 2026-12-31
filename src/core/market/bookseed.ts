// A recommended book, worked out from what the jobs ask for: what it is called, what it
// covers, and how it should be written, each choice with the reason for it, so making it
// is reviewing one page.
//
//   For    asked in interviews → to get through an interview; wanted by a fifth of the
//          jobs or more → to actually do it; less → the big picture.
//   Size   a third of the jobs or more → everything; a sixth → normal; less → small.
//   Reads  ideas with parts (architecture, fundamentals) → with diagrams; code and tools
//          → examples first; the rest → straight explanations.

import type { BookWish } from '../newbook.ts';
import type { SkillStat } from './insight.ts';

export interface Seed {
  wish: Partial<BookWish>;
  why: Partial<Record<'depth' | 'length' | 'style', string>>;
  from: string;
}

const DRAWN = new Set(['Architecture', 'Fundamentals', 'Infrastructure', 'Design', 'Data']);
const CODE = new Set(['Swift', 'UI', 'Concurrency', 'Networking', 'Testing', 'Tooling', 'Languages', 'Backend', 'Performance', 'Platform', 'ML', 'AI', 'Cross-platform']);

/** A line lifted from a list in a job, without the list's own bullet. */
const bare = (q: string) => q.replace(/^[\s•·▪◦●*–—-]+/, '').trim();

/** The book for a skill the jobs want, for the job studied for. `quotes` are lines from the
 *  jobs that ask for it; `asked` are interview questions that test it. */
export function seedFor(k: SkillStat, job: string, quotes: string[], asked: string[], also: SkillStat[] = []): Seed {
  const pct = Math.round(k.share * 100);
  const depth: BookWish['depth'] = k.asked > 0 ? 'interview' : k.share >= 0.2 ? 'practical' : 'overview';
  const length: BookWish['length'] = k.share >= 0.33 ? 'deep' : k.share >= 0.15 ? 'normal' : 'short';
  const style: BookWish['style'] = DRAWN.has(k.group) ? 'visual' : CODE.has(k.group) ? 'examples' : 'plain';
  const topic = [
    also.length ? `${[k, ...also].map(x => x.label).join(', ')}, as ${job} jobs ask for them.` : `${k.label}, as ${job} jobs ask for it.`,
    quotes.length ? `The jobs say: ${quotes.slice(0, 2).map(q => `“${bare(q)}”`).join(' ')}` : '',
    asked.length ? `Interviews ask: ${asked.slice(0, 3).join(' · ')}` : '',
  ].filter(Boolean).join('\n');
  return {
    wish: { name: also.length ? k.group : k.label, topic, depth, length, style, web: true, write: true },
    why: {
      depth: depth === 'interview' ? `It came up in ${k.asked} interview ${k.asked === 1 ? 'write-up' : 'write-ups'}.`
        : depth === 'practical' ? `${pct}% of the jobs want you to use it.`
        : `Only ${pct}% of the jobs ask for it: the big picture is enough.`,
      length: length === 'deep' ? `${pct}% of the jobs ask for it: worth knowing whole.`
        : length === 'normal' ? `${pct}% of the jobs ask for it.`
        : `${pct}% of the jobs ask for it: a short book will do.`,
      style: style === 'visual' ? 'It is about how parts fit together.' : style === 'examples' ? 'It is learnt by writing it.' : undefined,
    },
    from: `Asked by ${pct}% of ${job} jobs`,
  };
}
