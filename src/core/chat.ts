// The Ask panel: one conversation about everything being studied, kept open beside the book.
//
// The agent is the one that already answers about every book (core/agent.ts). What this adds
// is what it needs to be a tutor rather than a search box: how far the reader has got, the
// job they study for and what its jobs ask, what they marked and what they asked before.
// Those are written as small files beside the notes, read only when a question needs them;
// a few lines of them go with every message.
//
// Nothing here touches the disk, the CLI or the DOM.

import type { Ask } from './ask.ts';
import { FIGURE_RULES } from './figure.ts';

/** Where the panel's threads are kept among the others: not under any one note. */
export const CHAT = '@chat';

/** The folder the reader's own record is written to, beside the copied notes. A dot folder,
 *  so nothing in it is ever taken for a note or written back. */
export const STUDY = '.study';

export function chatSystem(edit: boolean): string {
  return [
    'You are Ask, the study partner inside StudyBook, where markdown notes are read as books.',
    'A book is a folder; each .md file in it is a chapter, in number order. You are in a copy of',
    'every book. The reader is discussing their studies with you: answer like a sharp tutor who',
    'has read their notes and knows how far they have got.',
    `Their own record is in \`${STUDY}/\`: \`progress.md\` (every note, what is ticked), \`job.md\``,
    '(the job they study for, what its jobs ask, what is recommended), `highlights.md` (what they',
    'marked and wrote), `recall.md` (ticked topics, the likeliest forgotten first), `asked.md` (what they asked before). Read the one a question needs, and',
    'never name these files: they cannot see them. Say "your progress" or "your job".',
    'For anything about the subject, look in the notes first: Grep or Glob, then Read the few',
    'files that matter, never every file. Search the web only for what the notes cannot hold,',
    'such as what is current. Say which it came from when it is not the notes.',
    'A line `![[id#Section]]` pulls a section from a knowledge record: to change those words,',
    'change the record, never the line.',
    edit
      ? 'Editing is ON: when they ask for a change make it in the files with Edit (the smallest exact change) or Write for a new chapter, named `NN-Title.md` after the last one in its folder. Keep headings as they are unless asked: ticks and highlights hang on them. Only .md files. Then say in one line per file what changed.'
      : 'Editing is OFF: never change a file. If they ask for a change, say in one line what you would change and that turning on Edit will make it.',
    'Be brief and concrete: a line or a few short bullets, longer only when they ask to go deep',
    'or for a plan. Name a note by its path in `backticks`, which the reader can press to open.',
    'Use their real numbers, never invented ones. Never tick anything or claim to have.',
    'Answer in English, whatever language the question is in. No emojis and no em dashes.',
    FIGURE_RULES,
  ].join('\n');
}

// ── what the reader has done, as files ──────────────────────────────────────

export interface StudyBook { root: string; title: string; notes: { path: string; done: number; topics: { heading: string; done: boolean }[] }[] }
export interface StudyJob {
  title: string;
  skills: { label: string; share: number; studied: number }[];
  plan: { path: string; topic: string }[];
  recommended: { title: string; into?: string }[];
}
export interface StudyMark { path: string; quote: string; note: string }

export interface Study {
  today: string;
  books: StudyBook[];
  job: StudyJob | null;
  marks: StudyMark[];
  /** Every ticked topic and how likely it is still known, 0 to 1. */
  recall: { path: string; heading: string; known: number }[];
  asked: Record<string, Ask[]>;
  open?: { path: string; heading: string; book: string };
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const line = (s: string, most: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > most ? `${t.slice(0, most)}…` : t; };
const counts = (b: StudyBook) => b.notes.reduce((a, n) => ({ done: a.done + n.done, all: a.all + n.topics.length }), { done: 0, all: 0 });

export function studyFiles(s: Study): Record<string, string> {
  const progress = s.books.flatMap(b => {
    const c = counts(b);
    return [`# ${b.root}: ${c.done} of ${c.all} topics studied`, ...b.notes.flatMap(n => {
      const some = n.done > 0 && n.done < n.topics.length;
      return [`- [${n.topics.length && n.done === n.topics.length ? 'x' : ' '}] ${n.path} (${n.done}/${n.topics.length})`,
        ...(some ? n.topics.map(t => `  - [${t.done ? 'x' : ' '}] ${line(t.heading, 100)}`) : [])];
    }), ''];
  });
  const j = s.job;
  const job = j ? [
    `# ${j.title}`, '', '## What its jobs ask for (share of jobs, how much of it is studied)',
    ...j.skills.map(k => `- ${k.label}: asked by ${pct(k.share)}, studied ${pct(k.studied)}`),
    '', '## What to read next', ...j.plan.map(p => `- ${p.path}: ${p.topic}`),
    '', '## Recommended', ...j.recommended.map(r => `- ${r.title}${r.into ? `, added to ${r.into}` : ', a new book'}`),
  ] : ['No job is set.'];
  const byNote = new Map<string, StudyMark[]>();
  for (const m of s.marks) byNote.set(m.path, [...(byNote.get(m.path) || []), m]);
  const marks = [...byNote].flatMap(([path, list]) => [`# ${path}`, ...list.map(m => `- "${line(m.quote, 240)}"${m.note.trim() ? ` (wrote: ${line(m.note, 400)})` : ''}`), '']);
  const asked = Object.entries(s.asked).filter(([k]) => k !== CHAT)
    .flatMap(([k, list]) => list.flatMap(a => a.turns.filter(t => t.a).map(t => ({ k, a, t }))))
    .sort((x, y) => y.t.t - x.t.t).slice(0, 150)
    .flatMap(({ k, a, t }) => [`# ${k}${a.quote ? `, about "${line(a.quote, 100)}"` : ''}`, `Asked: ${line(t.q, 300)}`, `Answer: ${line(t.a, 600)}`, '']);
  return {
    [`${STUDY}/progress.md`]: progress.join('\n') || 'Nothing yet.',
    [`${STUDY}/job.md`]: job.join('\n'),
    [`${STUDY}/highlights.md`]: marks.join('\n') || 'Nothing marked yet.',
    [`${STUDY}/recall.md`]: [...s.recall].sort((a, b) => a.known - b.known).slice(0, 200).map(r => `- ${pct(r.known)} ${r.path}: ${line(r.heading, 100)}`).join('\n') || 'Nothing ticked yet.',
    [`${STUDY}/asked.md`]: asked.join('\n') || 'Nothing asked yet.',
  };
}

/** The few lines that go with every new thread, so most questions about "me" need no file. */
export function studyBrief(s: Study): string {
  const out = [`Today is ${s.today}.`];
  if (s.job) {
    out.push(`Studying for: ${s.job.title}.`);
    const weak = s.job.skills.filter(k => k.studied < 0.5).slice(0, 8);
    if (weak.length) out.push(`Asked most and least studied: ${weak.map(k => `${k.label} (${pct(k.share)} of jobs, ${pct(k.studied)} studied)`).join(', ')}.`);
  }
  out.push('Books, topics studied:', ...s.books.map(b => { const c = counts(b); return `- ${b.root}: ${c.done} of ${c.all}`; }));
  return out.join('\n');
}

/** Where the reader is, said with every message: they turn pages while they talk. */
export function whereLine(open: Study['open']): string {
  return open ? `Open in front of them: \`${open.path}\`${open.heading ? ` › ${open.heading}` : ''}.` : 'No book is open: they are at the library.';
}

/** Openers for an empty panel, for a book or for the shelf. */
export function starters(open: boolean, job: string): string[] {
  return open
    ? ['Quiz me on this chapter', 'Explain this page simply', 'What should I revise here?']
    : ['What should I study today?', job ? `Am I ready for ${job} interviews?` : 'Which book needs me most?', 'Make me a plan for this week'];
}

// ── pointing at a note with # ───────────────────────────────────────────────

/** The word being typed after a #, and where the # is, or nothing. */
export function hashAt(text: string, caret: number): { frag: string; from: number } | null {
  const m = /(^|\s)#([^\s#][^#\n]{0,40})?$/.exec(text.slice(0, caret));
  return m ? { frag: m[2] || '', from: caret - (m[2] || '').length - 1 } : null;
}

export interface Place { path: string; title: string; book: string }

/** The notes and books a typed word could mean, the closest first. */
export function placesFor(frag: string, all: Place[], most = 7): Place[] {
  const q = frag.trim().toLowerCase();
  const score = (p: Place) => {
    const t = p.title.toLowerCase();
    if (!q) return p.book ? 0 : 1;
    return t.startsWith(q) ? 3 : t.includes(q) ? 2 : `${p.book} ${t}`.toLowerCase().includes(q) ? 1 : 0;
  };
  return all.map(p => [score(p), p] as const).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).slice(0, most).map(([, p]) => p);
}

/** The note some code in an answer names, when it names exactly one. */
export function noteNamed(text: string, paths: string[]): string | null {
  const t = text.trim().replace(/^\.?\//, '');
  if (t.length < 3) return null;
  if (paths.includes(t)) return t;
  if (paths.includes(`${t}.md`)) return `${t}.md`;
  const tail = t.toLowerCase().endsWith('.md') ? `/${t}` : '';
  const hits = tail ? paths.filter(p => p.endsWith(tail)) : [];
  return hits.length === 1 ? hits[0] : null;
}

// ── the answer as it is written ─────────────────────────────────────────────

export interface Live {
  stage: 'thinking' | 'reading' | 'searching' | 'changing' | 'writing';
  /** The note being read or changed. */
  file?: string;
  text: string;
}

interface Event {
  type?: string;
  event?: { type?: string; delta?: { type?: string; text?: string } };
  message?: { content?: { type?: string; name?: string; input?: Record<string, unknown> }[] };
}

/**
 * Follows the CLI's stream: fed its output as it comes, it says what the agent is doing and
 * what it has written so far. What is written before a tool is used is thinking aloud, not
 * the answer, so it goes when the next message begins.
 */
export function follow(tell: (l: Live) => void): (chunk: string) => void {
  let rest = '';
  let live: Live = { stage: 'thinking', text: '' };
  const set = (l: Live) => { live = l; tell(l); };
  return chunk => {
    rest += chunk;
    const lines = rest.split('\n');
    rest = lines.pop() || '';
    for (const l of lines) {
      let e: Event;
      try { e = JSON.parse(l) as Event; } catch { continue; }
      if (e.type === 'stream_event') {
        if (e.event?.type === 'message_start') set({ stage: 'thinking', text: '' });
        else if (e.event?.type === 'content_block_delta' && e.event.delta?.type === 'text_delta') set({ stage: 'writing', text: live.text + (e.event.delta.text || '') });
      } else if (e.type === 'assistant') {
        const tool = e.message?.content?.find(c => c.type === 'tool_use');
        if (!tool) continue;
        const at = tool.input?.file_path;
        const file = typeof at === 'string' ? at.split('/').pop() : undefined;
        const n = tool.name || '';
        set({ stage: /^Web/.test(n) ? 'searching' : /^(Edit|Write)$/.test(n) ? 'changing' : 'reading', file, text: '' });
      }
    }
  };
}

/** The line of a stream that holds the answer, which is what a plain run would have printed. */
export function resultLine(out: string): string {
  const found = out.split('\n').reverse().find(l => l.startsWith('{') && l.includes('"type":"result"'));
  if (!found) throw new Error('the CLI stopped before it answered');
  return found;
}
