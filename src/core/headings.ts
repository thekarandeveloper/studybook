// Headings: found in the Markdown text itself, and given a key that survives small edits.
//
// The reader puts a checkbox on every heading Obsidian draws. The two lists have to agree,
// so the rules here follow what Obsidian renders as a heading in a note's own body:
// ATX ("## Title") and setext ("Title\n---") headings, but nothing inside a fenced code
// block, the frontmatter, or a blockquote / callout.

export interface Heading {
  level: number;
  /** Readable text, with inline Markdown removed. */
  text: string;
  /** Zero-based line in the source. */
  line: number;
}

export interface KeyedHeading extends Heading {
  /** Stable id inside its file: normalised text, plus "~2", "~3" for repeats. */
  key: string;
  /** Position among the file's headings. */
  ordinal: number;
}

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const SETEXT_1 = /^ {0,3}=+[ \t]*$/;
const SETEXT_2 = /^ {0,3}-+[ \t]*$/;

export function parseHeadings(markdown: string): Heading[] {
  const lines = markdown.split(/\r?\n/);
  const out: Heading[] = [];
  let i = 0;

  // Frontmatter only counts on the very first line.
  if (lines[0] !== undefined && /^---\s*$/.test(lines[0])) {
    for (let j = 1; j < lines.length; j++) {
      if (/^(---|\.\.\.)\s*$/.test(lines[j])) { i = j + 1; break; }
    }
  }

  let fence: string | null = null;
  let prevParagraph: { text: string; line: number } | null = null;

  for (; i < lines.length; i++) {
    const line = lines[i];

    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      continue;
    }
    const open = FENCE.exec(line);
    if (open) { fence = open[1]; prevParagraph = null; continue; }

    if (/^ {0,3}>/.test(line)) { prevParagraph = null; continue; }

    const atx = ATX.exec(line);
    if (atx) {
      out.push({ level: atx[1].length, text: cleanInline(atx[2] || ''), line: i });
      prevParagraph = null;
      continue;
    }

    if (prevParagraph && (SETEXT_1.test(line) || SETEXT_2.test(line))) {
      out.push({ level: SETEXT_1.test(line) ? 1 : 2, text: cleanInline(prevParagraph.text), line: prevParagraph.line });
      prevParagraph = null;
      continue;
    }

    if (line.trim() === '') { prevParagraph = null; continue; }
    // Only a plain paragraph line can become a setext heading. Lists, tables, indented
    // code and HTML cannot, and treating them as one would invent headings.
    const plain = !/^\s*([-*+]\s|\d+[.)]\s|\||<|\t| {4})/.test(line) && !SETEXT_2.test(line);
    prevParagraph = plain ? { text: line.trim(), line: i } : null;
  }
  return out;
}

// Inline Markdown removed, the way it reads once rendered.
export function cleanInline(text: string): string {
  return text
    .replace(/!\[\[[^\]]*\]\]/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, (_, t: string) => t.split('#').pop() || t)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?!\s)(.+?)\*(?!\w)/g, '$1$2')
    .replace(/(^|\W)_(?!\s)(.+?)_(?!\w)/g, '$1$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/==(.+?)==/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

// The part of a heading that identifies it. Hand numbering ("501.", "5.1.1", "001-") is
// dropped, because renumbering a topic should not lose its progress; so are case and
// punctuation, because fixing a typo in "Async/Await" should not either.
export function baseKey(text: string): string {
  const t = cleanInline(text).toLowerCase();
  const unnumbered = t.replace(/^\s*(?:\d+(?:\.\d+)*[.):-]?|[ivxlc]+[.)])\s+/, '');
  const key = unnumbered.replace(/[^\p{L}\p{N}@#+]+/gu, ' ').trim().replace(/\s+/g, ' ');
  return key || t.trim() || '-';
}

// A note that opens with its own name gives the contents list two rows saying the same
// thing: the note, then a heading under it with the same words. The second one is the
// echo, and the list leaves it out. Only when it is the note's single top-level heading,
// because then nothing moves: everything under it simply sits one step higher.
export function titleEcho(headings: Heading[], title: string): number | null {
  if (!headings.length) return null;
  const top = Math.min(...headings.map(h => h.level));
  if (headings[0].level !== top) return null;
  if (headings.filter(h => h.level === top).length !== 1) return null;
  return baseKey(headings[0].text) === baseKey(title) ? 0 : null;
}

export function keyHeadings(headings: Heading[]): KeyedHeading[] {
  const seen = new Map<string, number>();
  return headings.map((h, ordinal) => {
    const base = baseKey(h.text);
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return { ...h, key: n === 1 ? base : `${base}~${n}`, ordinal };
  });
}

export function keyOf(key: string): string {
  return key.replace(/~\d+$/, '');
}

// The headings that belong under heading `index`: every later one that is deeper, up to
// the next heading at the same level or above.
export function descendants(headings: Heading[], index: number): number[] {
  const out: number[] = [];
  const level = headings[index]?.level;
  if (level === undefined) return out;
  for (let i = index + 1; i < headings.length && headings[i].level > level; i++) out.push(i);
  return out;
}

// The headings a heading sits under, nearest first: each earlier one that is shallower
// than every heading between.
export function ancestors(headings: Heading[], index: number): number[] {
  const out: number[] = [];
  let level = headings[index]?.level;
  if (level === undefined) return out;
  for (let i = index - 1; i >= 0 && level > 1; i--) {
    if (headings[i].level < level) { out.push(i); level = headings[i].level; }
  }
  return out;
}

/** How a heading's tick is drawn: ticked itself, or not but with some of the headings
 *  under it ticked, which the contents show as a half-filled circle. */
export function headingState(headings: Heading[], index: number, done: (i: number) => boolean): 'done' | 'partial' | 'none' {
  if (done(index)) return 'done';
  return descendants(headings, index).some(done) ? 'partial' : 'none';
}
