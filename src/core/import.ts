// Starting a book from notes that already exist.
//
// Somebody has a folder of Markdown already: a repo with a README and a docs folder, notes
// exported from somewhere else, a course they downloaded. The book is made out of those
// files rather than written from nothing, and the text itself is never touched — it is
// copied in, in a sensible order, with the folders it was in becoming chapters.
//
// Nothing here reads a disk or a vault: it decides what to take and where each thing goes,
// and the caller does the reading and the writing.

/** What the reader is given a book from: one file found inside the chosen folder. */
export interface FoundFile {
  /** Its path inside the chosen folder, with '/' separators. */
  rel: string;
  bytes: number;
}

/** A file worth bringing in: notes, not code. */
const READABLE = ['.md', '.markdown', '.txt', '.mdx'];

/** Folders nothing is ever taken from: machinery, not notes. */
const SKIP = new Set([
  'node_modules', '.git', '.obsidian', '.github', '.vscode', 'dist', 'build', 'out',
  'target', 'vendor', 'venv', '__pycache__', '.next', '.cache', 'coverage',
]);

export function readable(name: string): boolean {
  const lower = name.toLowerCase();
  return READABLE.some(e => lower.endsWith(e)) && !lower.startsWith('.');
}

export function skipDir(name: string): boolean {
  return SKIP.has(name) || (name.startsWith('.') && name !== '.');
}

/** The words in a file or folder name, as a title: no numbers in front, no extension. */
export function titleOf(name: string): string {
  const base = name.replace(/\.(md|markdown|mdx|txt)$/i, '');
  const words = base
    .replace(/^\d+[-_. ]+/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!words) return base;
  if (/^(readme|index|_index|home)$/i.test(words)) return 'Start here';
  // ALLCAPS and all-lowercase names read better with one capital; anything already mixed
  // is left as its author wrote it.
  if (words === words.toUpperCase() || words === words.toLowerCase()) {
    return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
  }
  return words;
}

export interface ImportedNote {
  /** Where it came from, inside the chosen folder. */
  rel: string;
  title: string;
}

export interface ImportedChapter {
  title: string;
  notes: ImportedNote[];
  /** True of the chosen folder's own notes, the ones that were in no subfolder. */
  top?: boolean;
}

export interface ImportPlan {
  title: string;
  chapters: ImportedChapter[];
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** A README or an index: whatever the folder meant to be read first. */
function firstOfAll(rel: string): boolean {
  const name = rel.slice(rel.lastIndexOf('/') + 1).toLowerCase();
  return /^(readme|index|_index|home)\./.test(name);
}

/**
 * The files, in the order a book would read them: the folder's own notes first, then each
 * subfolder as a chapter of its own. A folder with nothing in it but files is one chapter.
 */
export function arrange(files: FoundFile[], folderName: string): ImportPlan {
  const title = titleOf(folderName) === 'Start here' ? folderName : titleOf(folderName);
  const groups = new Map<string, FoundFile[]>();
  for (const f of files) {
    const cut = f.rel.lastIndexOf('/');
    const dir = cut < 0 ? '' : f.rel.slice(0, cut);
    const at = groups.get(dir);
    if (at) at.push(f);
    else groups.set(dir, [f]);
  }
  // The notes loose at the top come first, then the folders by name: the order somebody
  // numbering their own folders already meant.
  const dirs = [...groups.keys()].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : byName(a, b)));
  const chapters: ImportedChapter[] = [];
  for (const dir of dirs) {
    const notes = (groups.get(dir) as FoundFile[])
      .sort((a, b) => Number(firstOfAll(b.rel)) - Number(firstOfAll(a.rel)) || byName(a.rel, b.rel))
      .map(f => ({ rel: f.rel, title: titleOf(f.rel.slice(f.rel.lastIndexOf('/') + 1)) }));
    chapters.push({
      title: dir === '' ? title : dir.split('/').map(titleOf).join(' · '),
      notes,
      ...(dir === '' ? { top: true } : {}),
    });
  }
  return { title, chapters };
}

/** How many notes would be brought in. */
export function importCount(plan: ImportPlan): number {
  return plan.chapters.reduce((a, c) => a + c.notes.length, 0);
}

/** Where each file goes: its path in the vault, numbered in the order the book reads. */
export function importFiles(plan: ImportPlan, root: string): Array<{ from: string; to: string }> {
  const out: Array<{ from: string; to: string }> = [];
  const two = (i: number) => String(i + 1).padStart(2, '0');
  const taken = new Set<string>();
  plan.chapters.forEach((c, ci) => {
    // A folder of loose notes and nothing else is a book with no parts: those notes sit at
    // the top rather than in a folder of one. A single subfolder keeps its name, because
    // that name is what the notes in it were called as a set.
    const flat = plan.chapters.length === 1 && c.top === true;
    const dir = flat ? root : `${root}/${two(ci)}-${safe(c.title)}`;
    c.notes.forEach((n, ni) => {
      let to = `${dir}/${two(ni)}-${safe(n.title)}.md`;
      for (let n2 = 2; taken.has(to.toLowerCase()); n2++) {
        to = `${dir}/${two(ni)}-${safe(n.title)} ${n2}.md`;
      }
      taken.add(to.toLowerCase());
      out.push({ from: n.rel, to });
    });
  });
  return out;
}

/** A title as a name a vault will take. The same rule the planned books use. */
function safe(title: string): string {
  return title
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .replace(/[. ]+$/, '') || 'Note';
}
