// The knowledge base: one record per topic, read by every book that needs it.
//
// A topic is explained once, in a record under the knowledge folder, and a book that needs
// it embeds the field it wants:
//
//     ![[swift.witness-table#Definition]]      one field
//     ![[swift.witness-table]]                 the whole record, field by field
//
// Obsidian draws those embeds as cards. StudyBook does something stronger: before a note
// is parsed at all, every record embed is replaced by the record's own Markdown, so the
// words are simply *in* the note. Headings, ticks, page counts, highlights, search and
// Ask then all work on them exactly as they work on words typed into the note, because by
// the time anything looks, that is what they are.
//
// Two rules hold this together:
//
//   1. Expansion happens once, in one place, on the text everything else is built from
//      (see `knowledgeText` in main.ts). A heading index built from unexpanded text and a
//      page built from expanded text would disagree about every tick on the page.
//   2. Nothing is ever dropped. A record that cannot be found, or a field that is not in
//      it, is left on the page as it was written and reported as missing. A silent
//      disappearance is the one failure this must never have.
//
// Nothing here touches Obsidian: the caller hands in the records, this does the text.

/**
 * The fields a record holds, in the order a whole-record embed lays them out.
 *
 * The first three are this vault's own flashcard: what the thing is, when it is reached
 * for, and the one thing that bites. They are written as the vault writes them, label and
 * all, so a card that reads all three looks exactly as it did when it was typed by hand.
 */
export const FIELDS = [
  'Definition',
  'When we use',
  'Remember',
  'How it works',
  'Example',
  'Diagram',
  'Interview line',
  'To merge',
] as const;

export type FieldName = (typeof FIELDS)[number];

/** Laid out by a whole-record embed. `To merge` is working space, not reading matter. */
export const LAID_OUT: readonly string[] = FIELDS.filter(f => f !== 'To merge');

/** The one field every record must have something in. */
export const REQUIRED: readonly string[] = ['Definition'];

export const KB_FOLDER = 'Knowledge';
/** What the folder was called before. A vault that still has it keeps working:
 *  see `resolveKnowledge` in main.ts. */
export const KB_FOLDER_LEGACY = '00. Knowledge';
/**
 * Which folder the records live in. An explicit setting always wins, even an empty one,
 * which turns records off. With no setting, a vault that still holds only the old
 * `00. Knowledge` folder goes on using it, so a rename is never a silent loss.
 */
export function knowledgeFolder(set: string | undefined, has: (path: string) => boolean): string {
  if (set !== undefined) return set;
  return has(KB_FOLDER) || !has(KB_FOLDER_LEGACY) ? KB_FOLDER : KB_FOLDER_LEGACY;
}

/**
 * A string as a CSS quoted value: the records folder can be called anything, and its name
 * goes into a selector, so a quote or a backslash in it must not end the string early.
 */
export function cssQuoted(text: string): string {
  return `"${text.replace(/[\\"]/g, m => `\\${m}`)}"`;
}

/**
 * The rules that keep the records folder out of Obsidian's own file explorer.
 *
 * It is a database, not reading matter: 186 rows under one folder sit in the explorer
 * above everything actually being read, and a row of it is never opened by hand. What is
 * hidden is the folder's own row and the folder note beside it, and nothing else: every
 * embed in a note or a book is laid out exactly as before, because the records are read
 * from the vault, not from the explorer. An empty folder name hides nothing.
 */
export function hideRules(folder: string): string {
  if (!folder) return '';
  const here = cssQuoted(folder);
  const note = cssQuoted(`${folder}.md`);
  return [
    `.nav-folder:has(> .nav-folder-title[data-path=${here}]),`,
    `.nav-file:has(> .nav-file-title[data-path=${note}]) {`,
    '  display: none;',
    '}',
  ].join('\n');
}

/** The folder inside it that holds the rows. */
export const RECORDS = 'records';
export const KB_RECORDS = `${KB_FOLDER}/${RECORDS}`;

export interface KnowledgeField {
  name: string;
  /** The field's Markdown, without its own heading, blank lines trimmed off both ends. */
  body: string;
}

export interface KnowledgeRecord {
  /** The key. Unique in the vault, and the file's own name: `swift.witness-table`. */
  id: string;
  title: string;
  /** Vault-relative path of the file the record is kept in. */
  path: string;
  /** Other names the same topic is written under, so a search finds it. */
  aliases: string[];
  /** Records this one assumes you have read. */
  needs: string[];
  /** Records worth reading next. */
  related: string[];
  /** When its contents were last checked, as written: `2026-12-05`. */
  verified: string;
  fields: KnowledgeField[];
  /** Whatever else the frontmatter says, untouched. */
  meta: Record<string, string | string[]>;
}

/** A record embed found in a note's text. */
export interface Ref {
  /** What was written between the brackets, before any `#`. */
  target: string;
  /** The field named after `#`, or '' for the whole record. */
  field: string;
  /** Zero-based line it sits on in the text it was found in. */
  line: number;
  /** The embed exactly as written, so it can be put back. */
  raw: string;
  /** false when it is written inside a line of prose rather than alone on its own line. */
  alone: boolean;
}

/** Where a record's words ended up in the expanded text. Lines, zero-based, `to` included. */
export interface Span {
  id: string;
  field: string;
  from: number;
  to: number;
}

export interface Expansion {
  text: string;
  spans: Span[];
  /** Embeds that named a record or field which is not there. Left on the page untouched. */
  missing: Ref[];
  /** The records this note's text now holds, each once, in the order they first appear. */
  used: string[];
}

const EMBED = /!\[\[([^\]|#]+?)(?:#([^\]|]*?))?(?:\|[^\]]*)?\]\]/g;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Whether a path is in the knowledge base at all: its records, and whatever else it keeps
 *  beside them (its own front page, the template a new record is copied from). */
export function isRecordPath(path: string, folder: string = KB_FOLDER): boolean {
  return !!folder && (path === `${folder}.md` || path.startsWith(`${folder}/`));
}

/** Whether a path is a record: one of the rows, in the folder the rows live in. Only these
 *  are read as records, so the base can keep notes about itself without becoming one. */
export function isRecordFile(path: string, folder: string = KB_FOLDER): boolean {
  return !!folder && path.startsWith(`${folder}/${RECORDS}/`) && /\.md$/i.test(path);
}

/** The id a record file is known by: its own name, without folders or extension. */
export function idOfPath(path: string): string {
  return (path.split('/').pop() || path).replace(/\.md$/i, '');
}

export function pathOfId(id: string, folder: string = KB_FOLDER): string {
  return `${folder}/${RECORDS}/${id}.md`;
}

/** A record's id as it is written, or '' for anything that cannot be one. */
export function cleanId(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9.\-_]+/g, '-').replace(/^-+|-+$/g, '');
}

// ── reading a record ────────────────────────────────────────────────────────

/** Every line of a note that is not inside a fenced code block. */
function outsideFences(lines: string[]): boolean[] {
  const out: boolean[] = [];
  let fence: string | null = null;
  for (const line of lines) {
    if (fence) {
      out.push(false);
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      continue;
    }
    const open = FENCE.exec(line);
    if (open) { fence = open[1]; out.push(false); continue; }
    out.push(true);
  }
  return out;
}

/** The frontmatter block's lines, and the line the body starts on. */
function frontmatter(lines: string[]): { yaml: string[]; body: number } {
  if (lines[0] === undefined || !/^---\s*$/.test(lines[0])) return { yaml: [], body: 0 };
  for (let i = 1; i < lines.length; i++) {
    if (/^(---|\.\.\.)\s*$/.test(lines[i])) return { yaml: lines.slice(1, i), body: i + 1 };
  }
  return { yaml: [], body: 0 };
}

function unquote(value: string): string {
  const v = value.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  return v;
}

/** The small part of YAML this vault's frontmatter uses: `a: b`, `a: [b, c]`, and `- b` lists. */
export function parseMeta(yaml: string[]): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  let key = '';
  for (const line of yaml) {
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && key) {
      const had = out[key];
      const list = Array.isArray(had) ? had : had ? [had] : [];
      list.push(unquote(item[1]));
      out[key] = list;
      continue;
    }
    const pair = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!pair) continue;
    key = pair[1];
    const value = pair[2].trim();
    if (value === '') { out[key] = []; continue; }
    if (value.startsWith('[') && value.endsWith(']')) {
      out[key] = value.slice(1, -1).split(',').map(unquote).filter(Boolean);
      continue;
    }
    out[key] = unquote(value);
  }
  return out;
}

function asList(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  if (Array.isArray(value)) return value.map(v => v.trim()).filter(Boolean);
  return value.split(',').map(v => v.trim()).filter(Boolean);
}

function asText(value: string | string[] | undefined): string {
  if (value === undefined) return '';
  return Array.isArray(value) ? value.join(', ') : value;
}

/** Blank lines off both ends, and nothing else: a field is kept as it was written. */
export function trimBlank(text: string): string {
  return text.replace(/^(?:[ \t]*\r?\n)+/, '').replace(/(?:\r?\n[ \t]*)+$/, '');
}

/**
 * A record read out of its file. The `##` headings are its fields, in the order they are
 * written; a `#` title line is the record's title when the frontmatter has none.
 */
export function parseRecord(path: string, text: string): KnowledgeRecord {
  const lines = text.split(/\r?\n/);
  const { yaml, body } = frontmatter(lines);
  const meta = parseMeta(yaml);
  const open = outsideFences(lines);

  const fields: KnowledgeField[] = [];
  let title = '';
  let current: { name: string; from: number } | null = null;
  const close = (end: number) => {
    if (!current) return;
    fields.push({ name: current.name, body: trimBlank(lines.slice(current.from, end).join('\n')) });
    current = null;
  };
  for (let i = body; i < lines.length; i++) {
    if (!open[i]) continue;
    const head = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/.exec(lines[i]);
    if (!head) continue;
    if (head[1].length === 1) { close(i); if (!title) title = head[2].trim(); continue; }
    close(i);
    current = { name: head[2].trim(), from: i + 1 };
  }
  close(lines.length);

  const id = asText(meta.id) || idOfPath(path);
  return {
    id,
    title: asText(meta.title) || title || id,
    path,
    aliases: asList(meta.aliases),
    needs: asList(meta.needs),
    related: asList(meta.related),
    verified: asText(meta.verified),
    fields,
    meta,
  };
}

export function fieldOf(record: KnowledgeRecord, name: string): KnowledgeField | undefined {
  const want = name.trim().toLowerCase();
  return record.fields.find(f => f.name.toLowerCase() === want);
}

/** Every name a record answers to, lowercased: its id, its title, its aliases. */
export function namesOf(record: KnowledgeRecord): string[] {
  return [record.id, record.title, ...record.aliases]
    .map(n => n.trim().toLowerCase())
    .filter(Boolean);
}

/** The records a lookup by one written name should find, keyed by every name they answer to. */
export function nameIndex(records: Iterable<KnowledgeRecord>): Map<string, KnowledgeRecord> {
  const out = new Map<string, KnowledgeRecord>();
  for (const r of records) for (const n of namesOf(r)) if (!out.has(n)) out.set(n, r);
  return out;
}

// ── finding the embeds ─────────────────────────────────────────────────────

/**
 * Every embed in a note that names a record. `lookup` says which target is a record and
 * which is a picture or an ordinary note, so this stays pure.
 */
export function recordRefs(text: string, lookup: (target: string) => KnowledgeRecord | undefined): Ref[] {
  const lines = text.split(/\r?\n/);
  const open = outsideFences(lines);
  const out: Ref[] = [];
  lines.forEach((line, i) => {
    if (!open[i]) return;
    for (const m of line.matchAll(EMBED)) {
      const target = m[1].trim();
      if (!lookup(target)) continue;
      out.push({
        target,
        field: (m[2] || '').trim(),
        line: i,
        raw: m[0],
        alone: line.trim() === m[0],
      });
    }
  });
  return out;
}

// ── putting the record's words in ───────────────────────────────────────────

/** The heading level a whole-record embed's fields are laid out at: one below the heading
 *  the embed sits under, so the record's fields read as sections of that section. */
function levelAt(lines: string[], open: boolean[], line: number, fallback: number): number {
  for (let i = line - 1; i >= 0; i--) {
    if (!open[i]) continue;
    const head = /^ {0,3}(#{1,6})[ \t]+\S/.exec(lines[i]);
    if (head) return Math.min(6, head[1].length + 1);
  }
  return fallback;
}

/** A whole record as Markdown, its fields under headings of their own. */
export function layOut(record: KnowledgeRecord, level: number): Array<{ field: string; text: string }> {
  const hashes = '#'.repeat(Math.min(6, Math.max(2, level)));
  const out: Array<{ field: string; text: string }> = [];
  for (const name of LAID_OUT) {
    const field = fieldOf(record, name);
    if (!field || !field.body.trim()) continue;
    out.push({ field: field.name, text: `${hashes} ${field.name}\n\n${field.body}` });
  }
  return out;
}

/**
 * The note as it is read: every record embed replaced by the record's own words.
 *
 * Only an embed alone on its line is replaced. One written inside a sentence stays a link,
 * because a field is a block of Markdown and cannot be poured into the middle of a line.
 */
export function expandRecords(
  text: string,
  lookup: (target: string) => KnowledgeRecord | undefined,
  depth = 4
): Expansion {
  const spans: Span[] = [];
  const missing: Ref[] = [];
  const used: string[] = [];
  const out: string[] = [];

  const walk = (source: string, left: number, within: Set<string>, base: number) => {
    const lines = source.split(/\r?\n/);
    const open = outsideFences(lines);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!open[i]) { out.push(line); continue; }
      const m = line.trim().match(new RegExp(`^${EMBED.source}$`));
      const record = m ? lookup(m[1].trim()) : undefined;
      if (!m || !record) { out.push(line); continue; }

      const field = (m[2] || '').trim();
      const ref: Ref = { target: m[1].trim(), field, line: i, raw: m[0], alone: true };

      // A record that holds itself, directly or round a ring of records, is written out
      // once and then left as a link. Expanding it again would never end.
      if (left <= 0 || within.has(record.id)) { out.push(line); missing.push(ref); continue; }

      const pieces = field
        ? (() => {
            const f = fieldOf(record, field);
            return f && f.body.trim() ? [{ field: f.name, text: f.body }] : null;
          })()
        : (() => {
            const laid = layOut(record, levelAt(lines, open, i, base));
            return laid.length ? laid : null;
          })();

      if (!pieces) { out.push(line); missing.push(ref); continue; }

      const inner = new Set(within).add(record.id);
      pieces.forEach((piece, n) => {
        if (n > 0) out.push('');
        const at = out.length;
        // The piece may itself embed records: lay it out through the same walk, then claim
        // every line it produced for this field.
        walk(piece.text, left - 1, inner, levelAt(lines, open, i, base));
        spans.push({ id: record.id, field: piece.field, from: at, to: out.length - 1 });
        if (!used.includes(record.id)) used.push(record.id);
      });
    }
  };

  walk(text, depth, new Set(), 2);
  return { text: out.join('\n'), spans: tidySpans(spans), missing, used };
}

/** Spans sorted and with the ones a nested expansion made inside another folded in. */
function tidySpans(spans: Span[]): Span[] {
  return spans
    .filter(s => s.to >= s.from)
    .sort((a, b) => a.from - b.from || b.to - a.to);
}

// ── who owns what, once it is on the page ──────────────────────────────────

export interface Owner {
  id: string;
  field: string;
  /** false when the heading has words of the note's own under it as well. */
  whole: boolean;
}

/**
 * Which record a heading's words came from, if any: for a tick on a shared section, and so
 * that a change asked for there is written where the words actually live.
 *
 * `headings` are the lines the headings sit on in the *expanded* text, in order.
 */
export function ownerOf(
  spans: Span[],
  headings: Array<{ line: number }>,
  index: number,
  lines: string[]
): Owner | null {
  const head = headings[index];
  if (!head) return null;
  const from = head.line;
  const to = (headings[index + 1]?.line ?? lines.length) - 1;
  if (to < from) return null;
  const mine = spans.filter(s => s.to >= from && s.from <= to);
  if (!mine.length) return null;
  // The outermost span wins: a field laid out inside a whole-record embed answers for it.
  const best = mine.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
  const covered = new Set<number>();
  for (const s of mine) for (let l = Math.max(s.from, from); l <= Math.min(s.to, to); l++) covered.add(l);
  // Words of the note's own under the same heading: then the section is only partly shared,
  // and a change asked for there may belong to either side.
  let own = 0;
  for (let l = from + 1; l <= to; l++) if (!covered.has(l) && (lines[l] || '').trim()) own++;
  return { id: best.id, field: best.field, whole: own === 0 };
}

/** Which records a note's text holds, each with the fields it takes. */
export function fieldsUsed(spans: Span[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const s of spans) {
    const had = out.get(s.id) || [];
    if (!had.includes(s.field)) had.push(s.field);
    out.set(s.id, had);
  }
  return out;
}
