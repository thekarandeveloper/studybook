// Making a new book.
//
// A book is a folder of notes, so making one is making a folder and the notes in it. The
// reader says what it is about and how they want to study it — short or long, theory or
// practice, with drawings or without — and that becomes a plan: chapters, the notes in
// each, and the headings inside each note. The plan is shown before a single file is
// written, because everything here creates files in somebody's vault.
//
// Nothing in this file touches the vault or the DOM. It builds the prompt, reads the
// answer, and turns it into a list of files to write; main.ts does the writing.

/**
 * What kind of book it is. This is not decoration: it is the paper and the face the book
 * is read on, kept with the book rather than with the app, so one book being a notebook
 * does not make every other book one.
 */
export type BookKind = 'notes' | 'textbook' | 'plain';

/** The paper and the face each kind is read on. */
export const KIND_LOOK: Record<BookKind, { font: 'default' | 'serif' | 'hand'; binding: 'spiral' | 'normal' }> = {
  notes: { font: 'hand', binding: 'spiral' },
  textbook: { font: 'serif', binding: 'normal' },
  plain: { font: 'default', binding: 'normal' },
};

/** What the reader asked for. */
export interface BookWish {
  /** What the book is about, in their words. */
  topic: string;
  /** What it is called, and so the folder it is made in. Empty: the planned title. */
  name: string;
  /** The paper it is read on. */
  kind: BookKind;
  /** How much of it: a weekend, a term, or everything. */
  length: 'short' | 'normal' | 'deep';
  /** What it is for. */
  depth: 'overview' | 'theory' | 'interview' | 'practical';
  /** How it should read. */
  style: 'plain' | 'examples' | 'visual';
  /** Whether the CLI should look things up rather than answer from memory. */
  web: boolean;
  /** Whether each note is written out, or left as headings to fill in. */
  write: boolean;
}

export interface PlannedNote {
  /** The note's title, as it is read. */
  title: string;
  /** The headings inside it: what this note asks of the reader. */
  headings: string[];
}

export interface PlannedChapter {
  title: string;
  notes: PlannedNote[];
}

export interface BookPlan {
  /** The book's own name, which is its folder. */
  title: string;
  /** One line on what it covers, for the reader to check the plan is the right one. */
  about: string;
  chapters: PlannedChapter[];
}

/** One file to create, with the text to put in it. */
export interface PlannedFile {
  path: string;
  markdown: string;
  /** Which note of the plan it is, so its body can be written afterwards. */
  at?: { chapter: number; note: number };
}

const HOW_MANY: Record<BookWish['length'], string> = {
  short: '4 to 6 chapters, 2 or 3 notes in each: a weekend of study.',
  normal: '7 to 10 chapters, 3 or 4 notes in each: a term of study.',
  deep: '12 to 16 chapters, 4 to 6 notes in each: the whole subject, nothing left out.',
};

const WHAT_FOR: Record<BookWish['depth'], string> = {
  overview: 'An overview: the shape of the subject and the words it uses, enough to follow a conversation about it.',
  theory: 'The theory: why each thing is the way it is, the rules under it, where they break.',
  interview: 'Interview preparation: the questions this subject is asked in interviews, and what a good answer contains.',
  practical: 'Practical: how it is done, in the order it is done, with the mistakes that are made on the way.',
};

const HOW_IT_READS: Record<BookWish['style'], string> = {
  plain: 'Plain prose. Short paragraphs, no filler, no lists of adjectives.',
  examples: 'Lead with examples. Every idea arrives as a worked example first and the rule after it.',
  visual: 'Visual. Where a thing has parts or steps, draw it as a mermaid diagram in a fenced block, and keep the prose around it short.',
};

export const OUTLINE_SYSTEM = [
  'You are planning a study book: a folder of Markdown notes somebody will read as a book',
  'and tick off heading by heading as they learn it.',
  'Answer with one JSON object and nothing else: no greeting, no explanation, no code fence',
  'around it other than ```json.',
  'The shape is {"title": string, "about": string, "chapters": [{"title": string,',
  '"notes": [{"title": string, "headings": [string]}]}]}.',
  'Titles are what a reader reads, not file names: no numbers in front, no extensions, no',
  'slashes, no colons.',
  'A note is one sitting of study. Its headings are the things it teaches, in the order they',
  'make sense, four to eight of them, each a noun phrase or a question, never "Introduction"',
  'or "Conclusion".',
  'Order the chapters so that nothing needs something that comes later.',
  'about is one sentence, under twenty words.',
].join(' ');

export const NOTE_SYSTEM = [
  'You are writing one note of a study book, in Markdown, for somebody who will read it as',
  'a page of a book and tick each heading off as they learn it.',
  'Answer with the Markdown of the note and nothing else: no greeting, no explanation, no',
  'fence around the whole thing.',
  'Start with "# " and the note title, then the headings you were given as "## ", in that',
  'order, and nothing above the title.',
  'Under each heading: two to five short paragraphs or bullets, every one carrying a fact, a',
  'rule, a number or a name. No filler, no "in this section we will".',
  'Code goes in a fenced block in the language the subject uses, only the lines that matter.',
  'A table where things are being compared. A mermaid block where something has parts or',
  'steps, and only then.',
  'Do not invent APIs, numbers or history: if something is uncertain, say what is certain',
  'and leave the rest out.',
  'Never use an em dash. Where one would go, use a comma, a colon, or two sentences.',
].join(' ');

/** The ask that produces the plan. */
export function buildOutlinePrompt(wish: BookWish): string {
  const lines = [
    `Plan a study book about: ${wish.topic.trim()}`,
    '',
    `How much: ${HOW_MANY[wish.length]}`,
    `What it is for: ${WHAT_FOR[wish.depth]}`,
    `How it reads: ${HOW_IT_READS[wish.style]}`,
  ];
  if (wish.web) {
    lines.push(
      'Look it up before you plan: use the web to see what this subject actually contains now,',
      'what has changed recently, and what the good material on it covers. Plan from that, not from memory.',
    );
  }
  lines.push('', 'Answer with the JSON object only.');
  return lines.join('\n');
}

/** A book already on the shelf that a topic is to be added to. */
export interface Into { root: string; title: string; notes: string[] }

/** The ask that plans a topic as one chapter of a book that is already there. */
export function buildChapterPrompt(wish: BookWish, into: Into): string {
  const lines = [
    `Plan one new chapter for the study book "${into.title}", about: ${wish.topic.trim()}`,
    '',
    'The book already has these notes. Do not plan again what they teach, and write for somebody who has read them:',
    ...into.notes.slice(0, 120).map(n => `- ${n}`),
    '',
    `How much: exactly one chapter, ${wish.length === 'short' ? '1 or 2 notes' : wish.length === 'normal' ? '2 to 4 notes' : '4 to 6 notes'}.`,
    `What it is for: ${WHAT_FOR[wish.depth]}`,
    `How it reads: ${HOW_IT_READS[wish.style]}`,
  ];
  if (wish.web) lines.push('Look it up on the web before you plan, and plan from what it contains now.');
  lines.push('', `The JSON's title is "${into.title}" and its chapters hold the one chapter. Answer with the JSON object only.`);
  return lines.join('\n');
}

/** The ask that writes one note of a planned book. */
export function buildNotePrompt(plan: BookPlan, chapter: PlannedChapter, note: PlannedNote, wish: BookWish): string {
  const lines = [
    `Book: ${plan.title}. ${plan.about}`,
    `Chapter: ${chapter.title}`,
    `Note: ${note.title}`,
    '',
    'Its headings, in this order:',
    ...note.headings.map(h => `- ${h}`),
    '',
    `How it reads: ${HOW_IT_READS[wish.style]}`,
    `What it is for: ${WHAT_FOR[wish.depth]}`,
  ];
  if (wish.web) lines.push('', 'Check anything that may have changed before you write it.');
  lines.push('', 'Answer with the Markdown of this note only.');
  return lines.join('\n');
}

/** A title as a file or folder name: no path separators, nothing a vault will refuse. */
export function safeName(title: string): string {
  return title
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .replace(/[. ]+$/, '');
}

/** Two digits, so the book reads in the order it was planned. */
function numbered(i: number, name: string): string {
  return `${String(i + 1).padStart(2, '0')}-${name}`;
}

/**
 * The number a note added to a book should carry: one past the highest already in that
 * folder. Everything StudyBook makes is numbered, because a book is read in an order and
 * a folder of notes only holds one if its names say so; this is what keeps a note added
 * by hand in that order instead of landing among the first ones.
 */
export function nextNumber(names: string[]): string {
  let top = 0;
  for (const name of names) {
    // One or two digits only: a note called 2026-11-22 is a date, not the 2026th note,
    // and following it would number everything after it 99.
    const m = /^(\d{1,2})[-_. ]/.exec(name);
    if (m) top = Math.max(top, Number(m[1]));
  }
  return String(Math.min(top + 1, 99)).padStart(2, '0');
}

/**
 * The number a note added to a folder by hand takes: one past the highest there, as wide as
 * the widest number already used, so a folder numbered 001, 002 stays three digits. Up to
 * three digits: a note called 2026-11-22 is a date, not a number.
 */
export function numberAfter(names: string[]): string {
  let top = 0, width = 2;
  for (const name of names) {
    const m = /^(\d{1,3})[-_. ]/.exec(name);
    if (!m) continue;
    top = Math.max(top, Number(m[1]));
    width = Math.max(width, m[1].length);
  }
  return String(top + 1).padStart(width, '0');
}

/** Reads the model's answer into a plan, or nothing if it is not one. */
export function parseOutline(text: string): BookPlan | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const o = data as Record<string, unknown>;
  const title = typeof o.title === 'string' ? safeName(o.title) : '';
  if (!title) return null;
  const chapters: PlannedChapter[] = [];
  for (const c of Array.isArray(o.chapters) ? o.chapters : []) {
    if (!c || typeof c !== 'object') continue;
    const co = c as Record<string, unknown>;
    const ct = typeof co.title === 'string' ? safeName(co.title) : '';
    if (!ct) continue;
    const notes: PlannedNote[] = [];
    for (const n of Array.isArray(co.notes) ? co.notes : []) {
      if (!n || typeof n !== 'object') continue;
      const no = n as Record<string, unknown>;
      const nt = typeof no.title === 'string' ? safeName(no.title) : '';
      if (!nt) continue;
      const headings = (Array.isArray(no.headings) ? no.headings : [])
        .filter((h): h is string => typeof h === 'string')
        .map(h => h.replace(/^#+\s*/, '').trim())
        .filter(Boolean)
        .slice(0, 12);
      notes.push({ title: nt, headings });
    }
    if (notes.length) chapters.push({ title: ct, notes });
  }
  if (!chapters.length) return null;
  return {
    title,
    about: typeof o.about === 'string' ? o.about.trim().slice(0, 160) : '',
    chapters,
  };
}

/** How many notes the plan makes, which is how many asks writing them would cost. */
export function noteCount(plan: BookPlan): number {
  return plan.chapters.reduce((a, c) => a + c.notes.length, 0);
}

/** The note as it stands before anything is written into it: its headings, to fill in. */
export function skeleton(note: PlannedNote): string {
  const lines = [`# ${note.title}`, ''];
  for (const h of note.headings) lines.push(`## ${h}`, '', '');
  return lines.join('\n');
}

/**
 * The plan as a list of files to create, under a parent folder ('' is the vault root).
 * Chapters and notes are numbered, which is the order the book reads them in.
 */
export function planFiles(plan: BookPlan, parent = '', name = ''): PlannedFile[] {
  const root = bookFolder(plan, parent, name);
  const files: PlannedFile[] = [];
  plan.chapters.forEach((c, ci) => {
    const dir = `${root}/${numbered(ci, safeName(c.title))}`;
    c.notes.forEach((n, ni) => {
      files.push({
        path: `${dir}/${numbered(ni, safeName(n.title))}.md`,
        markdown: skeleton(n),
        at: { chapter: ci, note: ni },
      });
    });
  });
  return files;
}

/**
 * A planned chapter as files of a book that is there, after everything in it. A book whose
 * notes sit loose in its folder gets loose notes, numbered on as wide as its own; one kept in
 * chapter folders gets a folder.
 */
export function chapterFiles(plan: BookPlan, root: string, name: string, notes: string[], folders: string[]): PlannedFile[] {
  const loose = notes.length > 0 && notes.length >= folders.length;
  const dir = loose ? root : `${root}/${numberAfter(folders)}-${safeName(name) || safeName(plan.chapters[0].title)}`;
  const files: PlannedFile[] = [];
  const names = loose ? [...notes] : [];
  plan.chapters.forEach((c, chapter) => c.notes.forEach((n, note) => {
    const file = `${numberAfter(names)}-${safeName(n.title)}.md`;
    names.push(file);
    files.push({ path: `${dir}/${file}`, markdown: skeleton(n), at: { chapter, note } });
  }));
  return files;
}

/** The folder the book will live in, so the reader can be told before it is made. */
export function bookFolder(plan: BookPlan, parent = '', name = ''): string {
  return [parent, safeName(name) || safeName(plan.title)].filter(Boolean).join('/');
}

/**
 * How a long job says where it has got to: what it is doing, and, where the work can be
 * counted, which one of how many. The window turns that into a line and a bar.
 */
export type Telling = (said: string, at?: number, of?: number) => void;

/**
 * What to tell somebody when the CLI would not answer. Not being signed in is by far the
 * commonest, and it reads as a failure of the book rather than of an account unless it is
 * named, so it is named.
 */
export function whyNot(message: string): string {
  const m = message.toLowerCase();
  if (/log ?in|login|sign ?in|unauthor|authent|api key|credential|oauth|token/.test(m)) {
    return 'Claude Code is not signed in on this machine. Run “claude” once in a terminal and sign in, then ask again.';
  }
  if (/credit|quota|rate limit|usage limit|balance/.test(m)) {
    return `That account cannot answer right now: ${message}`;
  }
  if (/no claude cli|could not start|enoent/.test(m)) {
    return 'The Claude CLI could not be started. Settings has a box for where it is, if it is somewhere unusual.';
  }
  if (/took too long/.test(m)) {
    return 'The CLI took too long to answer. A smaller book, or the same one again, usually comes back.';
  }
  return `It could not be planned: ${message}`;
}
