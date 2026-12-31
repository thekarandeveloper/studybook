// Asking about a whole book, or every book, rather than one passage.
//
// A book is too big to paste into a prompt, and it does not need to be: the agent is told
// where everything is (a short map) and given the tools to read what the question needs.
// When it may edit, it edits a staged copy of the notes, never the vault: StudyBook reads
// back what changed and is the one that writes it, at once (auto) or once the reader says
// yes (review). A file the reader changed while it was working is never written over.
//
// Nothing here touches the disk, the CLI or the DOM.

import type { DiffLine } from './git.ts';
import type { Model } from './ask.ts';
import { FIGURE_RULES } from './figure.ts';

/** How far an ask reaches: the note in front, the book it is in, or every book. */
export type Scope = 'chapter' | 'book' | 'all';

/** Whether a change made by asking is written at once or shown first. */
export type EditMode = 'auto' | 'review';

export const SCOPES: { id: Scope; name: string; note: string }[] = [
  { id: 'chapter', name: 'Chapter', note: 'The note in front of you' },
  { id: 'book', name: 'Book', note: 'Every chapter of this book' },
  { id: 'all', name: 'All books', note: 'Every book on the shelf' },
];

export const EDIT_MODES: { id: EditMode; name: string; note: string }[] = [
  { id: 'auto', name: 'Auto', note: 'Changes are written at once, with Undo' },
  { id: 'review', name: 'Review', note: 'See each change before it is written' },
];

/** Where an ask about a book or the shelf keeps its thread: not under any one note. */
export function threadKey(scope: Exclude<Scope, 'chapter'>, root: string): string {
  return scope === 'all' ? '@all' : `@book:${root}`;
}

/** Kept short on purpose: it is sent with every new session. */
export function agentSystem(edit: boolean): string {
  return [
    'You work inside a StudyBook vault: markdown study notes read as books. A book is a folder;',
    'each .md file in it is a chapter, read in number order (01-, 02-). The map in the message',
    'says where things are. Read only what the request needs: Grep or Glob first, then Read the',
    'few files that matter. Never read every file.',
    'A line `![[id#Section]]` pulls a section from a knowledge record in the knowledge folder:',
    'to change those words, change the record, never the line.',
    edit
      ? [
        'Editing is ON: make the change in the files yourself with Edit (smallest exact change,',
        'never rewrite a whole file to change part of it) or Write for a new chapter, named',
        '`NN-Title.md` numbered after the last one in its folder. Keep headings as they are unless',
        'asked: ticks and highlights hang on them. Only .md files, only inside the folders given.',
        'Then answer with one short line per file you changed, saying what changed.',
      ].join(' ')
      : 'Editing is OFF: never change a file. If they ask for a change, say in one line what you would change and that turning on Edit will make it.',
    'Answer in English, as two to five short bullets, no preamble. Paths and exact values in',
    '`backticks`. Never ask what they mean: take the meaning the notes use.',
    FIGURE_RULES,
  ].join('\n');
}

export interface AgentMap {
  scope: Exclude<Scope, 'chapter'>;
  /** The book's folder, vault-relative. Empty for the shelf, or a book that is the vault. */
  root: string;
  /** The chapters of the book, vault-relative, in reading order (book scope). */
  chapters?: string[];
  /** Each book on the shelf and how many notes it has (all scope). */
  books?: { path: string; notes: number }[];
  /** The knowledge folder, vault-relative. */
  knowledge: string;
  /** What the reader has open, so "this chapter" means something. */
  open?: { path: string; heading: string };
  edit: boolean;
}

/** As many names as are worth sending; past that the agent can Glob for the rest. */
const MAX_LISTED = 150;

/**
 * The map: where the book is, what is in it, where the shared records are, and what is
 * open. Names only, never the notes themselves, so asking about a book of 200 chapters
 * costs about what asking about one does until the agent decides what to read.
 */
export function agentMap(m: AgentMap): string {
  const out: string[] = [];
  const rel = (p: string) => (m.root && p.startsWith(`${m.root}/`) ? p.slice(m.root.length + 1) : p);
  if (m.scope === 'book') {
    out.push(`You are in the book ${m.root ? `\`${m.root}\`` : '(the whole vault)'}: paths below are relative to it.`);
    const list = m.chapters || [];
    if (list.length) {
      out.push(`Chapters, in reading order (${list.length}):`);
      out.push(list.slice(0, MAX_LISTED).map(rel).join('\n'));
      if (list.length > MAX_LISTED) out.push(`…and ${list.length - MAX_LISTED} more: Glob for them.`);
    }
  } else {
    out.push('You are at the top of the vault. Each folder below is a book.');
    const list = m.books || [];
    out.push(list.slice(0, MAX_LISTED).map(b => `${b.path}/ (${b.notes} notes)`).join('\n'));
    if (list.length > MAX_LISTED) out.push(`…and ${list.length - MAX_LISTED} more.`);
  }
  if (m.knowledge) {
    out.push(m.scope === 'book'
      ? `Knowledge records: the extra folder you were given, \`${m.knowledge}\`.`
      : `Knowledge records: \`${m.knowledge}/\`.`);
  }
  if (m.open?.path) out.push(`Open in front of them: \`${m.scope === 'book' ? rel(m.open.path) : m.open.path}\`${m.open.heading ? ` › ${m.open.heading}` : ''}.`);
  out.push(m.edit ? 'Editing: ON.' : 'Editing: OFF (read only).');
  return out.join('\n');
}

export interface AgentRun {
  prompt: string;
  model: Model;
  session: string;
  resume: boolean;
  system: string;
  edit: boolean;
  /** Folders outside the working one it may also read (and, editing, write): the
   *  knowledge records, for a book. */
  dirs?: string[];
  /** It may search the web too: the Ask panel, where what is current is part of studying. */
  web?: boolean;
  /** The answer is printed as it is written, a line of JSON at a time. */
  stream?: boolean;
}

/**
 * The CLI, bare as every other run (no MCP, no user settings), with file tools only and
 * confined to the working folders by `--restricted`. Editing adds Edit and Write and lets
 * them through without a prompt inside those folders; anything outside them would need
 * a prompt, and with prompts turned off that is a refusal.
 */
export function agentArgs(o: AgentRun): string[] {
  const args = [
    '-p', o.prompt,
    '--model', o.model,
    '--output-format', o.stream ? 'stream-json' : 'json',
    '--strict-mcp-config',
    '--setting-sources', '',
    '--system-prompt', o.system,
    o.resume ? '--resume' : '--session-id', o.session,
    '--restricted',
    '--tools', `${o.edit ? 'Read,Glob,Grep,Edit,Write' : 'Read,Glob,Grep'}${o.web ? ',WebSearch' : ''}`,
    '--permission-prompts', 'none',
  ];
  if (o.stream) args.push('--verbose', '--include-partial-messages');
  if (o.web) args.push('--allowed-tools', 'WebSearch');
  if (o.edit) args.push('--permission-mode', 'acceptEdits');
  for (const d of o.dirs || []) args.push('--add-dir', d);
  return args;
}

/** One file the agent changed or made, as it was and as it is in the staged copy. */
export interface Change {
  /** Vault-relative. */
  path: string;
  /** Null for a file it made. */
  before: string | null;
  after: string;
}

/** What the agent changed: every .md file whose text differs, and every one it made. */
export function changesBetween(before: Record<string, string>, after: Record<string, string>): Change[] {
  const out: Change[] = [];
  for (const [path, text] of Object.entries(after)) {
    if (!path.toLowerCase().endsWith('.md')) continue;
    const was = Object.prototype.hasOwnProperty.call(before, path) ? before[path] : null;
    if (was !== text) out.push({ path, before: was, after: text });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Whether a staged path may be written back: a plain relative .md path, no climbing out,
 *  nothing under a dot folder. */
export function safeToWrite(path: string): boolean {
  if (!path.toLowerCase().endsWith('.md')) return false;
  if (path.startsWith('/') || path.includes('\\')) return false;
  return path.split('/').every(p => p !== '' && p !== '..' && p !== '.' && !p.startsWith('.'));
}

/**
 * A line diff of two texts, as the history panel draws one: the lines that went and came,
 * with a little of what stayed around them, and a gap between places far apart.
 */
export function lineDiff(before: string, after: string, context = 2): DiffLine[] {
  const a = before.split('\n'), b = after.split('\n');
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const am = a.slice(pre, a.length - suf), bm = b.slice(pre, b.length - suf);
  // Longest common subsequence over the middle only, which is usually a few lines.
  const all: DiffLine[] = a.slice(0, pre).map(text => ({ kind: 'same', text }));
  if (am.length * bm.length > 4_000_000) {
    for (const text of am) all.push({ kind: 'out', text });
    for (const text of bm) all.push({ kind: 'in', text });
  } else {
    const w = bm.length + 1;
    const dp = new Uint32Array((am.length + 1) * w);
    for (let i = am.length - 1; i >= 0; i--) {
      for (let j = bm.length - 1; j >= 0; j--) {
        dp[i * w + j] = am[i] === bm[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < am.length || j < bm.length) {
      if (i < am.length && j < bm.length && am[i] === bm[j]) { all.push({ kind: 'same', text: am[i] }); i++; j++; }
      else if (j < bm.length && (i >= am.length || dp[i * w + j + 1] >= dp[(i + 1) * w + j])) all.push({ kind: 'in', text: bm[j++] });
      else all.push({ kind: 'out', text: am[i++] });
    }
  }
  for (const text of a.slice(a.length - suf)) all.push({ kind: 'same', text });
  // Only the lines near a change, and a gap where the rest was left out.
  const near = new Uint8Array(all.length);
  all.forEach((l, k) => {
    if (l.kind === 'same') return;
    for (let x = Math.max(0, k - context); x <= Math.min(all.length - 1, k + context); x++) near[x] = 1;
  });
  const out: DiffLine[] = [];
  let skipped = false;
  all.forEach((l, k) => {
    if (near[k]) {
      if (skipped && out.length) out.push({ kind: 'gap', text: '' });
      skipped = false;
      out.push(l);
    } else skipped = true;
  });
  return out;
}
