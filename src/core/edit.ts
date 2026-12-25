// Changing the note from the book: what is asked for, and what comes back.
//
// The reader talks to the chapter in front of them ("make the slab table a list", "add a
// line about the cess"), and the answer is not prose: it is a small set of exact
// find-and-replace edits, which this file reads and applies. That is deliberate. An agent
// let loose on the file could rewrite anything; an edit that must quote the note exactly,
// once, can be shown before it is made and refused when it does not fit.
//
// Nothing here writes a file or draws anything.

import { FIGURE_RULES } from './figure.ts';

export interface Edit {
  find: string;
  replace: string;
}

/** A chapter of its own: a new note in the same folder, read right after `after`. */
export interface NewChapter {
  title: string;
  /** The file name of the chapter it is read after, as the list it was given names it.
   *  Empty: at the end of the book. */
  after: string;
  text: string;
}

/** A new book asked for from inside one: what it is about, to plan as any book is planned. */
export interface NewBookAsk {
  topic: string;
}

export interface EditPlan {
  why: string;
  edits: Edit[];
  /** New notes, made beside this one. Never written over a note that is there. */
  chapters?: NewChapter[];
  book?: NewBookAsk;
}

/** Whether a plan has anything in it to say yes to. */
export function hasChange(plan: EditPlan | null): plan is EditPlan {
  return !!plan && (plan.edits.length > 0 || !!plan.chapters?.length || !!plan.book);
}

/**
 * How a diagram is drawn, wherever asking writes one into a note. A diagram is the one
 * thing in a note that is looked at rather than read, so a row of grey boxes joined by
 * arrows, each holding the sentence it came from, is worse than no diagram: it is the
 * theory again, sideways. These rules are the difference between that and a drawing.
 */
export const DIAGRAMS = [
  'DIAGRAMS. A drawing is made with mermaid, in a ```mermaid fence, and only where a thing',
  'really has parts, steps or layers. One drawing says one thing. Never draw a sentence.',
  '- Colour it, always. Declare two to four classDef roles and put every node in one:',
  '  `classDef in fill:#dbeafe,stroke:#2563eb,stroke-width:1.5px,color:#0b2447;`. Pastel',
  '  fill, a darker stroke of the same hue, dark text. A diagram left in default grey is',
  '  not finished. Colour has to mean something: one role, one colour, said in the labels.',
  '- Shape it in two directions. `flowchart LR` with subgraphs that run `direction TB`',
  '  inside them (or the other way round), so the drawing is a shape and not one long',
  '  line. Group what belongs together in a named subgraph. Never a chain of ten boxes.',
  '- Give the arrows words: what passes along them, `A -->|token| B`, not "then" or',
  '  "next". An arrow with nothing to say means the two boxes are one box.',
  '- Node labels are three or four real words from the note, names and numbers included,',
  '  never a restated line of prose. Eleven nodes at the most.',
  '- Let the shapes carry meaning: `[step]`, `(thing)`, `{choice}`, `[(store)]`,',
  '  `>note]`. Keep it to the ones mermaid draws well.',
  '- It is read on paper, light and dark: no black fills, no hairline strokes, no colour',
  '  that carries meaning on its own without a label saying the same thing.',
].join('\n');

export const CHAPTER_SYSTEM = [
  'You are beside someone reading one note of their own study book. They are asking a',
  'question about the chapter in front of them.',
  '',
  'Answer as two or three bullets, one short line each, shortest first: twelve to eighteen',
  'words a bullet. No preamble, no heading, no closing line, and no restating the question.',
  'Set it so it can be read at a glance: the word the bullet turns on in **bold**, and every',
  'file, path, folder, symbol, flag or exact value in `backticks`. A short fenced snippet',
  'only where code says it better, and the fence always names its language (swift, bash,',
  'yaml, json, text), because that is what colours it. Under 80 characters a line.',
  '',
  'You are NOT editing the note here. Editing is a switch the reader holds, and it is off:',
  'never reply with json, never with edits, never rewrite the chapter, and never say that',
  'you have changed anything. If what they typed is an instruction to change the note, say',
  'in one line what you would change and that you can make it as soon as they allow editing,',
  'and stop there.',
  '',
  'When they selected words before asking, the question is about those words unless they',
  'name something else. Never ask what they mean, which one they mean, or for more context,',
  'and never say the question is unclear: take the meaning this note is using and answer it.',
  'Never mention what you could not open, read or check.',
  '',
  DIAGRAMS,
  '',
  'In an answer (not a change to the note), prefer a figure to a mermaid drawing:',
  FIGURE_RULES,
].join('\n');

/** What the reader has already put in front of the request: the words they selected
 *  before asking, and what was said earlier in the thread when this turn starts afresh. */
export interface EditContext {
  selected?: string;
  earlier?: string;
  /** The session was already sent this note, and it has not changed since: it is not sent
   *  again. A 40,000-character note on every turn is most of what a thread costs. */
  unchanged?: boolean;
  /** What the note's `![[…]]` lines hold: words kept once in the knowledge base and read by
   *  every book that needs them. They are on the page, so the model has to see them to
   *  answer about the chapter at all — and it must not rewrite them here, because they are
   *  not in this file and changing them would change every other book too. */
  shared?: string;
  /** The chapters of the book this note is in, by file name, in reading order: where a new
   *  chapter can go. */
  chapters?: string[];
}

/** What the shared lines hold, and the one rule about them. */
function sharedBlock(shared: string): string {
  return [
    'Some of this chapter is not written in this note. Each `![[id#Field]]` line above stands',
    'for a record in the knowledge base, and its words are what the reader sees in its place.',
    'Here they are, so you can answer about the chapter as it reads:',
    '',
    shared,
    '',
    'Those words belong to the record, not to this note. Never put them in `find` and never',
    'rewrite them here: the same record is read by other books, and this file does not hold',
    'them. If what they ask for is a change to those words, say which record it is and that',
    'they should ask again with that section of the page open.',
  ].join('\n');
}

export function buildEditPrompt(note: string, chapter: string, text: string, request: string, headings: string[] = [], about: EditContext = {}): string {
  const fence = '"""';
  return [
    `Note: ${note}`,
    chapter ? `The chapter open in front of them: ${chapter}` : '',
    about.unchanged ? '' : headings.length ? `Every heading in the note, in order:\n${headings.join('\n')}` : '',
    about.unchanged
      ? 'The note is as you were last sent it in this thread: it has not changed since.'
      : `The note as it is now, between the markers:\n\n<<<NOTE\n${text}\nNOTE>>>`,
    about.selected?.trim()
      ? `The words they selected before asking. "This", "it" and "here" mean these words:\n${fence}\n${about.selected.trim()}\n${fence}`
      : '',
    about.earlier?.trim()
      ? `Earlier in this thread, which they may be referring back to:\n${fence}\n${about.earlier.trim()}\n${fence}`
      : '',
    about.shared?.trim() ? sharedBlock(about.shared.trim()) : '',
    about.chapters?.length ? `The chapters of this book, in reading order (file names):\n${about.chapters.join('\n')}` : '',
    `They say: ${request.trim()}`,
  ].filter(Boolean).join('\n\n');
}

/** The first balanced object in what came back, braces inside strings ignored.
 *  A fenced block is no help: a note's own ``` fences land inside `find`, and matching
 *  the fence lazily stops at the first of them, cutting the json in half. */
function carve(out: string): string | null {
  const start = out.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < out.length; i++) {
    const c = out[i];
    if (esc) { esc = false; continue; }
    if (inStr) {
      if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return out.slice(start, i + 1);
  }
  return null;
}

/** The same object with the newlines and tabs that were left bare inside its strings
 *  escaped, which is the one thing a model gets wrong often enough to be worth mending. */
function loosen(body: string): string {
  let out = '', inStr = false, esc = false;
  for (const c of body) {
    if (esc) { out += c; esc = false; continue; }
    if (inStr) {
      if (c === '\\') { out += c; esc = true; continue; }
      if (c === '"') { out += c; inStr = false; continue; }
      if (c === '\n') { out += '\\n'; continue; }
      if (c === '\r') { out += '\\r'; continue; }
      if (c === '\t') { out += '\\t'; continue; }
      out += c;
      continue;
    }
    if (c === '"') inStr = true;
    out += c;
  }
  return out;
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** The edits in what came back, or null when it was an ordinary answer. */
export function parseEdits(out: string, most = 8): EditPlan | null {
  const body = carve(out);
  if (!body) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    try {
      raw = JSON.parse(loosen(body));
    } catch {
      return null;
    }
  }
  const o = raw as { why?: unknown; edits?: unknown; chapters?: unknown; book?: unknown };
  const chapters = chaptersIn(o.chapters);
  const book = bookIn(o.book);
  if (!Array.isArray(o.edits) && !chapters.length && !book) return null;
  const edits: Edit[] = [];
  for (const e of Array.isArray(o.edits) ? o.edits : []) {
    const x = e as Record<string, unknown>;
    // The names a model reaches for when it does not use ours.
    const find = str(x.find) ?? str(x.old_str) ?? str(x.old) ?? str(x.search);
    const replace = str(x.replace) ?? str(x.new_str) ?? str(x.new) ?? str(x.with);
    if (!find || replace === null) continue;
    edits.push({ find, replace });
  }
  // No edits is still an answer: the reason says why nothing was changed, and that is
  // what is shown, rather than the json it came in.
  const plan: EditPlan = { why: typeof o.why === 'string' ? o.why.trim() : (edits.length || chapters.length || book ? 'Changed the note.' : 'Nothing was changed.'), edits: edits.slice(0, most) };
  if (chapters.length) plan.chapters = chapters;
  if (book) plan.book = book;
  return plan;
}

/** New chapters in a reply: each needs a title and its words; at most three at a time. */
function chaptersIn(v: unknown): NewChapter[] {
  if (!Array.isArray(v)) return [];
  const out: NewChapter[] = [];
  for (const c of v) {
    const x = (c || {}) as Record<string, unknown>;
    const title = (str(x.title) ?? str(x.name) ?? '').trim();
    const text = str(x.text) ?? str(x.body) ?? str(x.content) ?? '';
    if (!title || !text.trim()) continue;
    out.push({ title, after: (str(x.after) ?? '').trim(), text: text.trim() + '\n' });
  }
  return out.slice(0, 3);
}

function bookIn(v: unknown): NewBookAsk | undefined {
  const x = (v || {}) as Record<string, unknown>;
  const topic = (str(x.topic) ?? str(x.title) ?? '').trim();
  return topic ? { topic } : undefined;
}

export interface Applied {
  text: string;
  done: Edit[];
  /** Edits whose words were not in the note, or were in it more than once. */
  missed: Edit[];
}

export function applyEdits(text: string, edits: Edit[]): Applied {
  let out = text;
  const done: Edit[] = [], missed: Edit[] = [];
  for (const e of edits) {
    const n = count(out, e.find);
    if (n !== 1) { missed.push(e); continue; }
    out = out.replace(e.find, () => e.replace);
    done.push(e);
  }
  return { text: out, done, missed };
}

/** Whether the words are in the text exactly once: the one thing an edit must be true of
 *  before it is worth offering, since applyEdits refuses anything else. */
export function onlyOnce(hay: string, needle: string): boolean {
  return count(hay, needle) === 1;
}

function count(hay: string, needle: string): number {
  let n = 0, i = hay.indexOf(needle);
  while (i >= 0) { n++; i = hay.indexOf(needle, i + needle.length); }
  return n;
}

/** The chapter the reader is in: its heading, and the lines under it. */
export function chapterOf(text: string, heading: string): string {
  if (!heading) return '';
  const lines = text.split('\n');
  const start = lines.findIndex(l => /^#{1,6}\s/.test(l) && l.replace(/^#{1,6}\s+/, '').trim() === heading.trim());
  if (start < 0) return '';
  const level = (lines[start].match(/^#+/) || ['#'])[0].length;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s/);
    if (m && m[1].length <= level) { end = i; break; }
  }
  return lines.slice(start, end).join('\n');
}

/** Every heading in the note, in order, with its level. */
export function outline(text: string): { level: number; text: string }[] {
  const out: { level: number; text: string }[] = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) continue;
    const m = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (m) out.push({ level: m[1].length, text: m[2].trim() });
  }
  return out;
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The codes a heading carries: "S03", "7.2.3", "Step 4" — the short, distinctive names a
 *  reader actually types. A number on its own ("3") is not one: it is in every request. */
function tagsOf(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b([a-z]{1,3}\d{1,3}[a-z]?|\d+(?:[.-]\d+)+)\b/gi)) out.add(plain(m[1]));
  return [...out].filter(Boolean);
}

/** The headings a request names: "simplify the Plan section" names Plan, and "nothing in
 *  S03 says how" names every heading carrying S03 — the whole title is rarely typed. */
export function namedHeadings(text: string, request: string, most = 4): string[] {
  const asked = ` ${plain(request)} `;
  const word = (w: string) => !!w && asked.includes(` ${w} `);
  const all = outline(text);
  // A title the note uses over and over ("Steps", once under every session) names nothing:
  // the section it would send is whichever came first, which is rarely the one meant.
  const once = new Map<string, number>();
  for (const h of all) once.set(h.text, (once.get(h.text) || 0) + 1);
  return all
    .filter(h => once.get(h.text) === 1)
    .map(h => {
      const bare = plain(h.text.replace(/^\d+[.)]\s*/, ''));
      return { ...h, bare, tags: tagsOf(h.text).filter(word), titled: bare.length >= 3 && word(bare) };
    })
    .filter(h => h.tags.length > 0 || h.titled)
    // A code is the sharpest thing a heading has ("S03" is one section, "steps" is forty),
    // then the whole title, then the shallower heading: it is the one that carries the rest.
    .sort((a, b) => b.tags.length - a.tags.length || Number(b.titled) - Number(a.titled)
      || a.level - b.level || b.bare.length - a.bare.length)
    .slice(0, most)
    .map(h => h.text);
}

/**
 * Whether the change asked for is to the whole note rather than to the chapter in front
 * of them. A long note is sent a chapter at a time, so "rename it everywhere" answered
 * from one chapter says the words are not there: true here means the note is gone through
 * from end to end instead. English and the Hinglish the reader actually types.
 */
export function wholeNote(request: string): boolean {
  const t = ` ${plain(request)} `;
  return / (whole|entire|complete|full) (note|book|file|document|thing|chapter) /.test(t)
    || / (every|each|all) (chapter|section|note|page|place|occurrence|instance|heading) /.test(t)
    || / (everywhere|throughout) /.test(t)
    || / (poore|poora|pura|puri|poori|saare|sare|sari|sabhi|har|hr) (note|book|chapter|section|jagah|page|file) /.test(t)
    || / (sab|sabhi) (jagah|chapter|section|note) /.test(t);
}

/**
 * A long note cut into pieces to be gone through one at a time, each piece starting at a
 * heading so no section is split down the middle. A section longer than the limit on its
 * own is cut at a line, because something has to give.
 */
export function slicesOfNote(text: string, limit = 40_000): string[] {
  if (text.length <= limit) return [text];
  // The note as its sections: a heading and everything under it, fences left alone, so a
  // piece never begins in the middle of a paragraph or of a block of code.
  const secs: string[][] = [];
  let cur: string[] = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (!fenced && /^#{1,6}\s/.test(line) && cur.length) { secs.push(cur); cur = []; }
    cur.push(line);
  }
  if (cur.length) secs.push(cur);

  const out: string[] = [];
  const width = (a: string[]) => a.reduce((n, l) => n + l.length + 1, 0);
  let buf: string[] = [];
  let size = 0;
  const flush = () => { if (buf.length) { out.push(buf.join('\n')); buf = []; size = 0; } };
  for (const sec of secs) {
    const w = width(sec);
    if (size && size + w > limit) flush();
    // One section longer than the limit has to be cut inside itself; a line is the only
    // place left to cut it.
    if (w > limit) {
      flush();
      let part: string[] = [];
      let got = 0;
      for (const line of sec) {
        if (got && got + line.length + 1 > limit) { out.push(part.join('\n')); part = []; got = 0; }
        part.push(line);
        got += line.length + 1;
      }
      if (part.length) out.push(part.join('\n'));
      continue;
    }
    buf.push(...sec);
    size += w;
  }
  flush();
  return out;
}

/** What of the note to send: all of it while it is small, else the chapters the request
 *  names and the one in front of the reader, as many as fit. */
export function noteForPrompt(text: string, heading: string, limit = 40_000, request = ''): { text: string; whole: boolean; named: string[] } {
  if (text.length <= limit) return { text, whole: true, named: [] };
  const named = request ? namedHeadings(text, request) : [];
  // What was named, and where they are standing: a request about another section is still
  // asked from this page, and "this one too" means nothing without it.
  const want = [...named, ...(heading && !named.includes(heading) ? [heading] : [])];
  const sent: string[] = [];
  const used: string[] = [];
  let room = limit;
  for (const h of want) {
    const part = chapterOf(text, h);
    if (!part) continue;
    // The first one goes in whatever its size: a section longer than the limit is still
    // the section they asked about, cut to fit.
    if (!sent.length) { sent.push(part.slice(0, limit)); used.push(h); room -= Math.min(part.length, limit); continue; }
    if (part.length + 2 > room) continue;
    sent.push(part);
    used.push(h);
    room -= part.length + 2;
  }
  if (sent.length) return { text: sent.join('\n\n'), whole: false, named: used };
  return { text: text.slice(0, limit), whole: false, named: [] };
}

/** The reader has turned edit on: whatever they say is a change to make to the note. */
export const EDIT_SYSTEM = [
  'You are editing one note of someone\'s study book, beside them, while they read it.',
  'Everything they say is an instruction to change the note. Never answer in prose.',
  '',
  'Reply with one fenced json block and nothing else:',
  '```json',
  '{"why":"one line, what you changed","edits":[{"find":"exact text from the note","replace":"what it becomes"}]}',
  '```',
  'Rules for edits:',
  '- `find` is copied exactly from the note as it was given, punctuation and case and all,',
  '  and appears exactly once in it. Take enough of the line around it to be unique.',
  '- A section is a heading and everything under it until the next heading of the same',
  '  level or higher. "Simplify the Plan section" means rewrite what is under that heading.',
  '- Keep the note\'s own voice, heading levels, table style and spelling. Keep every fact',
  '  unless told to drop it: simpler means fewer words, not less truth.',
  '- Change only what was asked for. Never tidy what you were not asked about.',
  '- Rewriting a whole section is allowed: one edit whose `find` is the section\'s body.',
  '- At most eight edits.',
  '- The json must parse on its own: a newline inside `find` or `replace` is written',
  '  \\n, and a ``` fence copied out of the note is fine inside a string.',
  '- If what they name is not in the note, return no edits and say in `why` which',
  '  sections do exist, by name.',
  '',
  'You have no tools here and you are not the one writing the file: this reply IS the',
  'change. The reader is shown it as the note would read, presses one button, and their',
  'own program makes the edit. Never say you cannot edit the note, cannot open it, or',
  'lack permission, and never ask for write access: answer with the edits.',
  '',
  'When they selected words before asking, the change is to those words unless they name',
  'something else. A short reply such as "do it" or "now do" means: make the change the',
  'thread was last about. Never ask them to repeat what the selection or the thread says.',
  '',
  'The chapter in front of them is where they are standing, not the edge of the change.',
  'When they say the whole note, every chapter, everywhere, poore note mein or har chapter',
  'mein, go through all of the text you were sent and change it wherever it applies, not',
  'only under that heading. Where the text sent is part of a longer note, say so in `why`',
  'and change what is in front of you: never answer that the words are not in the note',
  'when what you were given is a part of it.',
  '',
  'A NEW CHAPTER. When they ask for a chapter, lesson or note of its own (alag chapter,',
  'separate chapter, naya chapter), never put it into this note: give it in "chapters",',
  'with no edits unless they also asked to change this note (a link to it, say):',
  '{"why":"…","edits":[],"chapters":[{"title":"Actor and MainActor","after":"045-Structured Concurrency.md","text":"# Actor and MainActor\\n\\n…"}]}',
  '- `title` is the chapter\'s name, without a number: the file is numbered for you.',
  '- `after` is copied exactly from the list of this book\'s chapters: the one it belongs',
  '  right after, where it fits in the order of the subject. Empty means the end.',
  '- `text` is the whole chapter, written the way this note is written: the same heading',
  '  levels, question style, tables, callouts and code fences. A full chapter, not a stub.',
  '- If the list already has a chapter on it, say so in `why` and offer edits to that one',
  '  only if they asked for more in it; never write the same chapter twice.',
  '',
  'A NEW BOOK. When they ask for a whole new book (naya book, a separate book on …), give',
  'only {"why":"…","edits":[],"book":{"topic":"what it is about, in their words"}}. The',
  'book is planned with them afterwards; never write its chapters here.',
  '',
  DIAGRAMS,
].join('\n');

/** A line of the shape "3 added, 1 removed", for the card above the Apply button. */
export function shapeOf(edits: Edit[]): string {
  let added = 0, removed = 0;
  for (const e of edits) {
    const a = e.replace.split('\n').filter(l => l.trim()).length;
    const b = e.find.split('\n').filter(l => l.trim()).length;
    if (a > b) added += a - b;
    if (b > a) removed += b - a;
  }
  const parts = [`${edits.length} change${edits.length === 1 ? '' : 's'}`];
  if (added) parts.push(`${added} line${added === 1 ? '' : 's'} in`);
  if (removed) parts.push(`${removed} line${removed === 1 ? '' : 's'} out`);
  return parts.join(' · ');
}
