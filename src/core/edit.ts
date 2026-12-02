// Changing the note from the book: what is asked for, and what comes back.
//
// The reader talks to the chapter in front of them ("make the slab table a list", "add a
// line about the cess"), and the answer is not prose: it is a small set of exact
// find-and-replace edits, which this file reads and applies. That is deliberate. An agent
// let loose on the file could rewrite anything; an edit that must quote the note exactly,
// once, can be shown before it is made and refused when it does not fit.
//
// Nothing here writes a file or draws anything.

export interface Edit {
  find: string;
  replace: string;
}

export interface EditPlan {
  why: string;
  edits: Edit[];
}

export const CHAPTER_SYSTEM = [
  'You are beside someone reading one note of their own study book. They will either ask',
  'a question about it, or ask for the note itself to be changed.',
  '',
  'A QUESTION is answered as two or three bullets, one short line each, shortest first:',
  'twelve to eighteen words a bullet. No preamble, no heading, no closing line, and no',
  'restating the question. A short fenced snippet only where code says it better.',
  '',
  'A CHANGE is not answered in prose. Reply with one fenced json block and nothing else:',
  '```json',
  '{"why":"one line, what you changed","edits":[{"find":"exact text from the note","replace":"what it becomes"}]}',
  '```',
  'Rules for edits:',
  '- `find` is copied exactly from the note as it was given, punctuation and case and all,',
  '  and must appear exactly once in it. Take enough of the line around it to be unique.',
  '- Keep the note\'s own voice, its heading levels, its table style, its spelling.',
  '- Change only what was asked for. Never tidy what you were not asked about.',
  '- To add something, `find` the line it goes after and `replace` with that line and the',
  '  new text under it.',
  '- To remove something, replace it with an empty string.',
  '- At most six edits, and no edit longer than it has to be.',
  '- The json must parse on its own: a newline inside `find` or `replace` is written',
  '  \\n, and a ``` fence copied out of the note is fine inside a string.',
  '',
  'You have no tools here and you are not the one writing the file: this reply IS the',
  'change. The reader is shown it as the note would read, presses one button, and their',
  'own program makes the edit. Never say you cannot edit the note, cannot open it, or',
  'lack permission, and never ask for write access: answer with the edits.',
].join('\n');

export function buildEditPrompt(note: string, chapter: string, text: string, request: string, headings: string[] = []): string {
  return [
    `Note: ${note}`,
    chapter ? `The chapter open in front of them: ${chapter}` : '',
    headings.length ? `Every heading in the note, in order:\n${headings.join('\n')}` : '',
    'The note as it is now, between the markers:',
    `<<<NOTE\n${text}\nNOTE>>>`,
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
export function parseEdits(out: string): EditPlan | null {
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
  const o = raw as { why?: unknown; edits?: unknown };
  if (!Array.isArray(o.edits)) return null;
  const edits: Edit[] = [];
  for (const e of o.edits) {
    const x = e as Record<string, unknown>;
    // The names a model reaches for when it does not use ours.
    const find = str(x.find) ?? str(x.old_str) ?? str(x.old) ?? str(x.search);
    const replace = str(x.replace) ?? str(x.new_str) ?? str(x.new) ?? str(x.with);
    if (!find || replace === null) continue;
    edits.push({ find, replace });
  }
  // No edits is still an answer: the reason says why nothing was changed, and that is
  // what is shown, rather than the json it came in.
  return { why: typeof o.why === 'string' ? o.why.trim() : (edits.length ? 'Changed the note.' : 'Nothing was changed.'), edits: edits.slice(0, 8) };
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

/** The headings a request names: "simplify the Plan section" names Plan. */
export function namedHeadings(text: string, request: string): string[] {
  const asked = ` ${plain(request)} `;
  return outline(text)
    .map(h => ({ ...h, bare: plain(h.text.replace(/^\d+[.)]\s*/, '')) }))
    .filter(h => h.bare.length >= 3 && asked.includes(` ${h.bare} `))
    .sort((a, b) => a.level - b.level || b.bare.length - a.bare.length)
    .slice(0, 2)
    .map(h => h.text);
}

/** What of the note to send: all of it while it is small, else the chapters the request
 *  names, else the chapter in front of the reader. */
export function noteForPrompt(text: string, heading: string, limit = 40_000, request = ''): { text: string; whole: boolean; named: string[] } {
  if (text.length <= limit) return { text, whole: true, named: [] };
  const named = request ? namedHeadings(text, request) : [];
  const parts = (named.length ? named : [heading]).map(h => chapterOf(text, h)).filter(Boolean);
  if (parts.length) return { text: parts.join('\n\n'), whole: false, named };
  return { text: text.slice(0, limit), whole: false, named };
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
