// Asking Claude about a passage, without leaving the book.
//
// A thread belongs to the words it was started on, not to a position: the same text quote
// as a highlight (core/anchors.ts), so it is still on the right words after the note is
// edited. The thread itself lives in the Claude CLI's own session store, under a session
// id we choose; we keep only the id and what was said, to show it again.
//
// Nothing here talks to the CLI or to the DOM. The arguments and the prompt are built
// here so they can be read and tested; core/claude.ts runs them.

export interface Turn {
  q: string;
  a: string;
  t: number;
  /** What was attached to the question, as files on disk, so the thread shows it again. */
  files?: string[];
  /** How it was sent. An answer to a change is the line that says what the change does,
   *  not something to save as a note, and it is never offered to be made a change again. */
  kind?: AskKind;
  /** Which model answered. Shown over the answer, so a thread that was begun on Haiku and
   *  carried on with Opus says which is which. A turn kept before this was not recorded. */
  model?: Model;
}

export interface Ask {
  id: string;
  /** The words this thread is about, with a little of the text either side. */
  quote: string;
  prefix: string;
  suffix: string;
  /** The heading it sat under when it was started, for the prompt. */
  heading: string;
  /** The CLI session this thread is, so it can be carried on. */
  session: string;
  /** The instructions the session was begun under. A thread that was asking questions and
   *  is now told to change the note is not the same conversation: see `carryOn`. */
  under?: AskKind;
  /** A fingerprint of the note as this session was last sent it, so a later turn sends the
   *  note again only when it has changed (see `fingerprint`). Belongs to `session`. */
  seen?: string;
  /** A fingerprint of the instructions `session` was begun with. A resumed session keeps
   *  the instructions it began with whatever is passed, so when StudyBook's own change
   *  (an update that teaches it something new), the thread is begun again. */
  rules?: string;
  turns: Turn[];
  created: number;
  updated: number;
}

/** What a turn is: a question about a passage, about the chapter, or an instruction to
 *  change the note. Each goes with its own instructions to the CLI. */
export type AskKind = 'ask' | 'chapter' | 'edit';

/**
 * Whether a thread is carried on in the session it already has: once it has one, and while
 * the turn being sent is of the kind that session was begun under. Carrying on sends the
 * new message and nothing else, over a history the API has cached, which is what a thread
 * should do.
 *
 * A turn of a new kind is not carried on, because the CLI reads `--system-prompt` when a
 * session begins and keeps those instructions on every `--resume`, whatever is passed
 * again. A session begun under the edit rules therefore answers as an edit for ever — the
 * reader turns Edit off and the note is still rewritten — and one begun under the question
 * rules says it cannot change the note. Such a turn begins a session of its own instead;
 * nothing of the thread is lost, because a fresh session is sent what was said before
 * (see `earlierTurns`).
 */
export function carryOn(ask: Pick<Ask, 'turns' | 'under'>, kind: AskKind): boolean {
  return ask.turns.length > 1 && !switching(ask, kind);
}

/** Whether a turn is of a different kind from the one the thread's session was begun
 *  under. A thread kept before this was recorded was asking questions. */
export function switching(ask: Pick<Ask, 'turns' | 'under'>, kind: AskKind): boolean {
  return ask.turns.length > 1 && (ask.under ?? 'ask') !== kind;
}

/** A short, stable fingerprint of some text (FNV-1a, 32 bits), to tell whether a note has
 *  changed since a session was sent it. Not for anything that must not collide on purpose. */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${text.length.toString(36)}-${(h >>> 0).toString(36)}`;
}

/** A follow-up in a session that already has the passage: the question, and only what is
 *  new with it. */
export function followUp(question: string, files: string[] = []): string {
  const out: string[] = [];
  if (files.length) out.push(`They attached ${files.length === 1 ? 'this file' : 'these files'}, read ${files.length === 1 ? 'it' : 'them'} too:\n${files.join('\n')}`);
  out.push(`Question: ${question.trim() || 'Say more.'}`);
  return out.join('\n\n');
}

/**
 * What was said before the turn being sent, for a thread whose session the CLI has cleared
 * out. A fresh session has nothing in front of it, so "now do" arrived alone and was
 * answered with "that names no change": the reader should never have to say again what
 * the thread already holds. The last turn is the one being sent, so it is left out.
 */
export function earlierTurns(turns: Turn[], most = 6, each = 700): string {
  const clip = (s: string) => { const t = s.trim(); return t.length > each ? `${t.slice(0, each)}…` : t; };
  return turns.slice(0, -1).slice(-most)
    .filter(t => t.q.trim() || t.a.trim())
    .map(t => `They: ${clip(t.q)}\nYou: ${clip(t.a)}`)
    .join('\n\n');
}

/** Threads by note path. */
export type Asks = Record<string, Ask[]>;

export type Model = 'haiku' | 'sonnet' | 'opus';

/** The three the CLI takes, best first. They are aliases rather than versions, so whichever
 *  model the installed CLI resolves each one to is the one that answers. The note is what
 *  the chooser in the ask bar says under each name. */
export const MODELS: { id: Model; name: string; note: string }[] = [
  { id: 'opus', name: 'Opus', note: 'The best answer there is' },
  { id: 'sonnet', name: 'Sonnet', note: 'Quicker, and nearly all of it' },
  { id: 'haiku', name: 'Haiku', note: 'A word back in seconds' },
];

export function modelName(m: Model): string {
  return MODELS.find(x => x.id === m)?.name ?? MODELS[0].name;
}

export interface AskSettings {
  /** Off by default: it spends the account the Claude CLI is signed in to. */
  enabled: boolean;
  /** Which of the three answers. Opus by default, and changed from the ask bar itself. */
  model: Model;
  /** Where the CLI is, when it is not on the PATH. */
  cli: string;
  /** Send a picture of the passage along with the words. */
  screenshot: boolean;
  /**
   * Whether writing a whole book with the CLI has been allowed. Asking about one passage
   * is one run; writing a book is one for every note in it, on the same account, so it is
   * agreed to once in so many words rather than assumed from the Ask setting.
   */
  writeBooks?: boolean;
  /** With Edit on: write a change at once, with Undo (auto), or show it first (review). */
  editMode?: 'auto' | 'review';
}

export const ASK_DEFAULTS: AskSettings = { enabled: false, model: 'opus', cli: '', screenshot: true, writeBooks: false, editMode: 'auto' };

/**
 * Whether what they typed is an instruction to change the note rather than a question
 * about it. Asked with editing off, the bar offers to turn it on instead of answering a
 * question nobody asked: "make this shorter" is not a question, and answering it with
 * three bullets about shortness helps no one.
 */
export function wantsEdit(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  // A question is a question, however it is phrased.
  if (/^(what|why|how|when|where|who|which|is|are|does|do|can|should|would|explain|tell me)\b/.test(t)) return false;
  const verbs = [
    'add', 'append', 'write', 'rewrite', 'reword', 'rephrase', 'edit', 'change', 'update',
    'fix', 'correct', 'remove', 'delete', 'drop', 'cut', 'shorten', 'expand', 'extend',
    'improve', 'tidy', 'clean up', 'simplify', 'summarise', 'summarize', 'translate',
    'turn this into', 'turn it into', 'make it', 'make this', 'put a', 'put the', 'insert',
    'reorder', 'split', 'merge', 'rename', 'number the', 'bullet', 'tabulate',
    'replace', 'swap', 'convert', 'do it', 'now do', 'go ahead',
  ];
  if (verbs.some(v => t.startsWith(v) || t.includes(` ${v} `))) return true;
  // A chapter or a book of its own is something to make, whatever verb comes with it.
  if (/\b(new|another|separate|alag|naya|nayi|ek aur)\s+(chapter|book|note)\b/.test(t) || /^create\b/.test(t)) return true;
  // Hinglish, the way this gets typed in practice.
  return /\b(karo|kardo|kar do|karlo|kar lo|karde|kar de|krdo|kr do|likho|likh do|badlo|badal do|hatao|hata do|jodo|jod do|theek karo|chhota karo|bada karo|banao|bana do|lagao|laga do|dalo|daal do)\b/.test(t);
}

import { FIGURE_RULES } from './figure.ts';

export const SYSTEM = [
  'You are answering a question about one passage in a study note, inside the reader the',
  'note is being read in. The reader is standing at the page, not reading an essay.',
  'Answer as two or three bullets, never four, one short line each, shortest first.',
  'Twelve to eighteen words a bullet; cut every word that is not carrying a fact.',
  'No preamble, no heading, no closing line, no restating the question, no "this means".',
  'One fact per bullet, in plain words.',
  'Set it so it can be read at a glance rather than deciphered: the word the bullet turns',
  'on in **bold**, and every file, path, folder, symbol, flag, setting or exact value in',
  '`backticks`. Two bolds in a bullet is one too many, and nothing is bolded in a bullet',
  'that already carries code. Never bold a whole clause.',
  'Where code says it better than a sentence, put a short fenced snippet under the bullet',
  'it belongs to, in the language the note is about, and only the lines that matter.',
  'A fence always names its language (swift, bash, yaml, json, kotlin, text), because that',
  'is what colours it; a fence with no language is set as grey type and reads as nothing.',
  'Keep a snippet under 80 characters a line: it is read in a panel, not in an editor.',
  'A number, a rule or a name is worth more than an adjective.',
  'Assume an intelligent reader who has not met this particular term.',
  'If the passage itself is wrong, say that first, in its own bullet.',
  'The reader has pointed at something and you are given the words, the line they are in,',
  'the section and the part of the note around them: that is what the question is about.',
  'Never ask what they mean, which one they mean, or for more context, and never say the',
  'question is unclear. Take the meaning this note is using and answer it.',
  'Never mention what you could not open, read or check: answer from what is in front of you.',
  'If what they typed is an instruction to change the note rather than a question about it,',
  'do not answer it as a question and do not rewrite anything here: say in one line that you',
  'can make the change as soon as they allow editing, name what you would change, and stop.',
  'You never change the note here, whatever was said earlier in the thread: never say that',
  'you removed, added, moved or changed anything in it.',
  'Always answer in English, whatever language the question is in (it is often Hinglish).',
  'Word each bullet the way it would be said out loud in an interview: short, plain and',
  'sure of itself, the line a strong candidate would actually say.',
].join(' ') + `\n\n${FIGURE_RULES}`;

/** The gloss is the one answer that is not a list: it has to fit inside a bracket. */
export const GLOSS_SYSTEM = 'Answer with the words asked for and nothing else: no bullet, no dash, no quotes, no explanation.';

/** The one-line gloss that goes into the note, in brackets after the words. */
export const GLOSS = [
  'Give the shortest possible gloss for those words, to sit in brackets after them in the',
  'note: at most twelve words, no brackets, no full stop, no quotes, nothing else.',
].join(' ');

export interface Passage {
  /** The note it is in, as the reader shows it. */
  note: string;
  /** The book it is in: the folder, which is the subject being studied. */
  book?: string;
  /** The headings above it, outermost first. */
  trail?: string[];
  /** The part of the note around it, so the answer is about what this note is teaching
   *  and not about the words in general. */
  context?: string;
  /** The heading it sits under, when it has one. */
  heading?: string;
  /** The words asked about. */
  quote: string;
  /** The block or paragraph they sit in. */
  around?: string;
  /** A picture of that part of the page, as a file the CLI can read. */
  image?: string;
  /** Anything the reader attached to the question, as files on disk. */
  files?: string[];
  /** The passage is one box of a drawing, not a line of the text. */
  diagram?: boolean;
  /** Words the reader selected; `around` is then the one line they were selected in. */
  selection?: boolean;
}

export function buildPrompt(p: Passage, question: string): string {
  const out: string[] = [];
  if (p.book) out.push(`Book: ${p.book}`);
  out.push(`Note: ${p.note}`);
  if (p.trail?.length) out.push(`Where in it: ${p.trail.join(' › ')}`);
  else if (p.heading) out.push(`Section: ${p.heading}`);
  if (p.selection && p.around && p.around.trim() && p.around.trim() !== p.quote.trim()) {
    // A word means what it means in its sentence. Said outright, because a model given a
    // word and a page of text will answer about the word in general, or about the page.
    out.push(`The reader selected ${JSON.stringify(p.quote)} in this line of the note:`);
    out.push(`"""\n${p.around.trim()}\n"""`);
    out.push([
      'Explain what it means in THIS line, in this note, not in general.',
      'Start from the line itself. Give a general meaning only after, and only if it helps.',
    ].join(' '));
  } else if (p.diagram) {
    // Said plainly, because otherwise the model is handed three words with no idea they
    // are a box in a drawing, and answers as though they were a phrase someone wrote.
    out.push([
      'This is ONE BOX of a diagram in that note, not a sentence in the text.',
      'The reader is following the flow through the drawing: what this box is, what',
      'reaches it, what it leads to, and why the arrow goes that way.',
      'Answer about its place in the flow, not about the words as a phrase.',
    ].join(' '));
    out.push(`The box: ${JSON.stringify(p.quote)}`);
    if (p.around && p.around.trim()) {
      out.push(`Every box and label in the same drawing, in the order they are drawn:\n${p.around.trim()}`);
    }
  } else {
    out.push(`The passage: ${JSON.stringify(p.quote)}`);
    if (p.around && p.around.trim() && p.around.trim() !== p.quote.trim()) {
      out.push(`What it sits in:\n"""\n${p.around.trim()}\n"""`);
    }
  }
  // The page the reader is looking at, so they never have to say which thing they mean
  // or what the note is about. It is background, not the question.
  if (p.context && p.context.trim()) {
    out.push([
      'This is the part of the note it sits in, so you know what is being studied.',
      'Background only: do not summarise it, and do not answer about anything in it',
      'except what was asked about.',
    ].join(' '));
    out.push(`"""\n${p.context.trim()}\n"""`);
  }
  if (p.image) {
    out.push(p.diagram
      ? `The drawing itself, as it is on the page: ${p.image}\nRead that image first: it is the diagram, and the arrows in it are the answer.`
      : `A picture of this part of the page: ${p.image}\nRead it before answering.`);
  }
  if (p.files?.length) {
    out.push(`The reader attached ${p.files.length === 1 ? 'this file' : 'these files'}, read ${p.files.length === 1 ? 'it' : 'them'} too:\n${p.files.join('\n')}`);
  }
  const asked = question.trim()
    || (p.diagram ? 'What is this box, and where does it sit in the flow?'
      : p.selection ? 'What does this mean in this line?'
      : 'What does this mean here, and why does it matter?');
  out.push(`Question: ${asked}`);
  return out.join('\n\n');
}

export interface RunOptions {
  prompt: string;
  model: Model;
  session: string;
  /** Carry on that session instead of starting it. */
  resume: boolean;
  /** The answer may look at a file (the screenshot), so Read is allowed. */
  withImage: boolean;
  /** Allowed to look things up: only when the reader asked for a book to be researched. */
  web?: boolean;
  system?: string;
}

// Deliberately bare: no MCP servers, no user settings, no CLAUDE.md, and no tools unless
// there is a picture to look at. That is what keeps one question at about half a rupee
// instead of thirty.
export function cliArgs(o: RunOptions): string[] {
  const args = [
    '-p', o.prompt,
    '--model', o.model,
    '--output-format', 'json',
    '--strict-mcp-config',
    '--setting-sources', '',
  ];
  if (o.system) args.push('--system-prompt', o.system);
  args.push(o.resume ? '--resume' : '--session-id', o.session);
  // Reading a file it was handed, and looking something up when the reader asked for that,
  // are the only tools it ever gets. It can never write: an edit comes back as text and
  // StudyBook is the one that writes it.
  const tools = [o.withImage ? 'Read' : '', o.web ? 'WebSearch' : '', o.web ? 'WebFetch' : ''].filter(Boolean);
  if (tools.length) args.push('--allowed-tools', tools.join(','));
  else args.push('--restricted');
  return args;
}

/** A session id the CLI accepts: a plain uuid v4. */
export function uuid(rand: () => number = Math.random): string {
  const hex = (n: number) => Math.floor(rand() * 16 ** n).toString(16).padStart(n, '0');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[Math.floor(rand() * 4)]}${hex(3)}-${hex(12)}`;
}

export function newAskId(now = Date.now()): string {
  return `k${now.toString(36)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`;
}

/** The thread already on these words, if there is one: any that overlaps them. */
export function askAt(list: Ask[], at: Map<string, { start: number; end: number }>, start: number, end: number): Ask | null {
  for (const a of list) {
    const p = at.get(a.id);
    if (p && p.start < end && p.end > start) return a;
  }
  return null;
}

export function putAsk(asks: Asks, path: string, ask: Ask): void {
  const list = (asks[path] ||= []);
  const i = list.findIndex(a => a.id === ask.id);
  if (i < 0) list.push(ask);
  else list[i] = ask;
}

export function dropAsk(asks: Asks, path: string, id: string): void {
  const list = asks[path];
  if (!list) return;
  const out = list.filter(a => a.id !== id);
  if (out.length) asks[path] = out;
  else delete asks[path];
}

/** What the CLI prints with --output-format json, read defensively. */
export function readResult(stdout: string): { text: string; session: string; cost: number } {
  const start = stdout.indexOf('{');
  if (start < 0) throw new Error(stdout.trim().slice(0, 400) || 'the CLI said nothing');
  const d = JSON.parse(stdout.slice(start)) as Record<string, unknown>;
  if (d.is_error) throw new Error(typeof d.result === 'string' && d.result ? d.result : 'the CLI returned an error');
  const text = typeof d.result === 'string' ? d.result : '';
  if (!text.trim()) throw new Error('the CLI returned an empty answer');
  return {
    text: text.trim(),
    session: typeof d.session_id === 'string' ? d.session_id : '',
    cost: Number(d.total_cost_usd) || 0,
  };
}

/** The bracket that goes into the note: one line, no brackets of its own. */
export function cleanGloss(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .replace(/^\s*[-*\u2022]\s*/, '')
    .replace(/[*_`]/g, '')
    .replace(/^[("'\s]+|[)"'.\s]+$/g, '')
    .trim();
}

/** The headings above a passage, outermost first: "Storage › Keys › ShareKey". A reader
 *  pointing at a word inside a sub-section means that sub-section's subject, and one
 *  heading alone does not say which part of the note it hangs under. */
export function trailOf(outline: Array<{ level: number; text: string }>, heading: string): string[] {
  const at = outline.findIndex(h => h.text.trim() === heading.trim());
  if (at < 0) return heading ? [heading] : [];
  const out = [outline[at].text];
  let level = outline[at].level;
  for (let i = at - 1; i >= 0 && level > 1; i--) {
    if (outline[i].level < level) { out.unshift(outline[i].text); level = outline[i].level; }
  }
  return out;
}

/** The part of the note to send with a question: the section it is in while that is short
 *  enough to be background, otherwise the lines around the words themselves. A whole note
 *  is never sent — a question about one word should not cost a chapter. */
export function contextFor(text: string, quote: string, chapter: string, limit = 2200): string {
  if (!text.trim()) return '';
  if (chapter && chapter.length <= limit) return chapter;
  const lines = text.split('\n');
  const needle = quote.replace(/\s+/g, ' ').trim().slice(0, 60).toLowerCase();
  let at = needle ? lines.findIndex(l => l.replace(/\s+/g, ' ').toLowerCase().includes(needle)) : -1;
  if (at < 0 && chapter) return chapter.slice(0, limit);
  if (at < 0) at = 0;
  // Out from the line it is on, a line at a time, until there is as much as may be sent.
  let from = at, to = at, size = lines[at].length;
  while (size < limit && (from > 0 || to < lines.length - 1)) {
    if (from > 0 && size + lines[from - 1].length + 1 < limit) size += lines[--from].length + 1;
    else if (to < lines.length - 1 && size + lines[to + 1].length + 1 < limit) size += lines[++to].length + 1;
    else break;
  }
  return lines.slice(from, to + 1).join('\n').trim();
}
