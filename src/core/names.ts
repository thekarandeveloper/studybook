// Names: how a file or folder name sorts, and how it reads on a page.
//
// Study notes are numbered by hand ("2. Networking", "10. Machine Coding", "5.1.1 Local
// State", "001-Let vs Var"), so plain string order puts 10 before 2. Every comparison here
// is a natural one: runs of digits compare as numbers.

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function naturalCompare(a: string, b: string): number {
  const c = collator.compare(a, b);
  if (c !== 0) return c;
  // Equal ignoring case and accents: fall back to a strict compare so the order is total
  // and never depends on what the filesystem happened to return.
  return a < b ? -1 : a > b ? 1 : 0;
}

export function basename(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? path : path.slice(i + 1);
}

export function dirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

export function stripExtension(name: string): string {
  return name.replace(/\.md$/i, '');
}

export interface ParsedName {
  /** The leading number as written, "5", "5.1.1", "001". Empty when there is none. */
  num: string;
  /** What is left, made readable. */
  title: string;
}

// "5. SwiftUI" -> 5 / SwiftUI, "5.1.1 Local State" -> 5.1.1 / Local State,
// "001-Let vs Var" -> 001 / Let vs Var, "501.state-property-wrapper" -> 501 / State property wrapper.
export function parseName(name: string): ParsedName {
  const stem = stripExtension(name).trim();
  const m = /^(\d+(?:\.\d+)*)(?:[.)\-_:]\s*|\s+)(.+)$/.exec(stem);
  const num = m ? m[1] : '';
  let title = (m ? m[2] : stem).trim();
  // A slug ("state-property-wrapper") reads better as words. A name that already has
  // spaces was written to be read, so it is left exactly as it is.
  if (!/\s/.test(title) && /[-_]/.test(title)) {
    title = title.replace(/[-_]+/g, ' ').trim();
    title = title.charAt(0).toUpperCase() + title.slice(1);
  }
  return { num, title: title || stem };
}

// The names a shelf of numbered folders takes in a new order: "3. Memory" moved to the top
// becomes "0. Memory" (or "1." if the shelf starts at 1). Each keeps its own separator and
// zero padding; a folder with no number keeps its name and takes no number. A shelf with
// no numbered folder is left as it is.
export function renumber(names: string[]): string[] {
  const re = /^(\d+)((?:[.)\-_:]\s*|\s+)\S[\s\S]*)$/;
  const parts = names.map(n => re.exec(n));
  const nums = parts.filter(Boolean).map(m => Number(m![1]));
  if (!nums.length) return names.slice();
  let next = Math.min(...nums);
  return names.map((n, i) => {
    const m = parts[i];
    if (!m) return n;
    const pad = m[1].length > 1 && m[1].startsWith('0') ? m[1].length : 0;
    return String(next++).padStart(pad, '0') + m[2];
  });
}
