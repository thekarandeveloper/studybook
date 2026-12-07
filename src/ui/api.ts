// The way in from outside.
//
// StudyBook is read by a person, but what it keeps (which topics are done, which books
// exist, where the reading stopped) is worth asking about from elsewhere: another plugin,
// a script, an agent working in the vault. Three doors, all onto the same facts.
//
//   1. `app.plugins.plugins.studybook.api` for anything running inside Obsidian.
//   2. `obsidian://studybook?action=…` for anything outside it that can open a URL.
//   3. `.studybook/status.json`, rewritten whenever the answer changes, for anything that
//      can only read files, including when Obsidian is not running.
//
// Nothing here writes to a note. Reads are cheap and always safe; everything that changes
// something says so in its name, and goes through the same undo history a person's own
// clicks do.

import { Notice, type App } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { ReaderView } from './reader.ts';
import { buildBook, filesUnder, type BookNode } from '../core/book.ts';
import { addStats, fileStats, isDone, WHOLE, type Stats } from '../core/progress.ts';

export const API_VERSION = 1;
export const STATUS_FILE = '.studybook/status.json';

export interface BookInfo {
  /** The folder the book is made of. '' is the whole vault. */
  root: string;
  title: string;
  notes: number;
  /** Topics are headings: what a tick is made against. */
  topics: number;
  done: number;
  archived: boolean;
}

export interface TopicInfo { heading: string; level: number; done: boolean }
export interface NoteInfo { path: string; title: string; done: number; topics: number }

export interface Where {
  root: string;
  /** The note on the page being read, when the page is a note. */
  note?: string;
  page: number;
  total: number;
  /** True while the page count is still being worked out. */
  counting: boolean;
  revise: boolean;
}

/** The last thing the reader asked for that did not work, so a person or an agent can see
 *  why without opening the console. */
export interface Trouble {
  /** What was being done: "bookmark", say. */
  what: string;
  /** Why it did not work, in one line. */
  why: string;
  when: string;
}

export interface Status {
  version: number;
  written: string;
  reading: Where | null;
  books: BookInfo[];
  /** Absent while nothing has gone wrong this session. */
  trouble?: Trouble;
}

export class StudyBookApi {
  readonly version = API_VERSION;

  constructor(private app: App, private plugin: StudyBookPlugin) {}

  // ── reading ───────────────────────────────────────────────────────────

  /** Every folder the library shows as a book, with how far it has been read. */
  books(): BookInfo[] {
    const s = this.plugin.data.settings;
    const shelf = buildBook(
      this.app.vault.getMarkdownFiles().map(f => f.path),
      { root: '', exclude: [], alwaysSkip: s.alwaysSkip, knowledge: this.plugin.knowledge.where(), order: [] },
      this.app.vault.getName(),
    );
    return shelf.nodes
      .filter(n => n.kind === 'folder')
      .map(n => this.infoOf(n))
      .sort((a, b) => a.root.localeCompare(b.root));
  }

  /** One book's notes, each with how many of its topics are ticked. */
  notes(root: string): NoteInfo[] {
    return this.filesOf(root).map(f => {
      const st = fileStats(this.plugin.data.progress, f.path, this.headings(f.path));
      return { path: f.path, title: f.title || f.name, done: st.done, topics: st.total };
    });
  }

  /** One note's headings, and whether each is ticked. */
  topics(path: string): TopicInfo[] {
    const p = this.plugin.data.progress;
    return this.headings(path).map(h => ({ heading: h.text, level: h.level, done: isDone(p, path, h.key) }));
  }

  /** Where the open book is, or null when no book is open. */
  where(): Where | null {
    const v = this.reader();
    if (!v) return null;
    const at = v.whereNow();
    // A long note read in parts is still one note here, and its page counts through it.
    const inNote = v.whereInNote();
    return {
      root: v.root,
      note: inNote?.path,
      page: (inNote?.local ?? at?.local ?? 0) + 1,
      total: v.map.total,
      counting: !v.counted,
      revise: v.folds.revise,
    };
  }

  /** The whole picture at once: the same thing written to .studybook/status.json. */
  status(): Status {
    const out: Status = { version: API_VERSION, written: new Date().toISOString(), reading: this.where(), books: this.books() };
    if (this.plugin.trouble) out.trouble = this.plugin.trouble;
    return out;
  }

  // ── doing ─────────────────────────────────────────────────────────────

  /** Open a book, at a note and even at one of its headings. */
  async open(root: string, path?: string, heading?: number): Promise<void> {
    await this.plugin.openBook(root, path);
    if (heading === undefined || !path) return;
    await this.reader()?.goToHeading(path, heading);
  }

  /** Tick or untick one heading, or the whole note when no heading is given. */
  async mark(path: string, done: boolean, heading?: number): Promise<void> {
    const headings = await this.headingsNow(path);
    if (heading === undefined) this.plugin.setFiles([{ path, headings }], done);
    else this.plugin.setHeading(path, headings, heading, done);
  }

  /** Revise mode in the open book. Returns whether it is on now. */
  revise(on?: boolean): boolean {
    const v = this.reader();
    if (!v) return false;
    if (on === undefined || on !== v.folds.revise) v.toggleRevise();
    return v.folds.revise;
  }

  /** Turn pages in the open book: 1 onwards, -1 back. */
  turn(by = 1): void {
    this.reader()?.turn(by);
  }

  // ── the bits in common ────────────────────────────────────────────────

  private reader(): ReaderView | null {
    return this.app.workspace.getActiveViewOfType(ReaderView) ?? this.plugin.activeReader();
  }

  private headings(path: string) {
    return this.plugin.index.peek(path) || [];
  }

  private async headingsNow(path: string) {
    const file = this.app.vault.getFileByPath(path);
    return file ? await this.plugin.index.get(file) : [];
  }

  private filesOf(root: string): BookNode[] {
    const s = this.plugin.data.settings;
    const cfg = this.plugin.book(root);
    const book = buildBook(
      this.app.vault.getMarkdownFiles().map(f => f.path),
      { root, exclude: cfg.exclude, alwaysSkip: s.alwaysSkip, knowledge: this.plugin.knowledge.where(), order: cfg.order },
      root ? root.split('/').pop()! : this.app.vault.getName(),
    );
    return book.files;
  }

  private infoOf(node: BookNode): BookInfo {
    const p = this.plugin.data.progress;
    const files = filesUnder(node);
    const st: Stats = files.reduce(
      (a, f) => addStats(a, fileStats(p, f.path, this.headings(f.path))),
      { done: 0, total: 0 },
    );
    return {
      root: node.path,
      title: node.title || node.name,
      notes: files.length,
      topics: st.total,
      done: st.done,
      archived: this.plugin.data.archived.includes(node.path),
    };
  }
}

// ── the door for things outside Obsidian ────────────────────────────────

/**
 * `obsidian://studybook?action=…`. Every action answers by rewriting
 * `.studybook/status.json`, so the caller reads the result from a file rather than needing
 * anything back from the URL.
 *
 *   open    &root=2.%20DSA[&path=…][&heading=3]
 *   mark    &path=…&done=true|false[&heading=3]
 *   revise  [&on=true|false]
 *   turn    [&by=1]
 *   status
 */
export function handleUri(plugin: StudyBookPlugin, params: Record<string, string>): void {
  const api = plugin.api;
  const say = (m: string) => { new Notice(`StudyBook: ${m}`); };
  const after = () => void plugin.writeStatus();
  const bool = (v: string | undefined, fallback: boolean) =>
    v === undefined ? fallback : v !== 'false' && v !== '0' && v !== 'off';
  const num = (v: string | undefined) => (v === undefined || v === '' ? undefined : Number(v));

  switch (params.action) {
    case 'open':
      if (params.root === undefined) return say('open needs a root');
      void api.open(params.root, params.path || undefined, num(params.heading)).then(after);
      return;
    case 'mark':
      if (!params.path) return say('mark needs a path');
      void api.mark(params.path, bool(params.done, true), num(params.heading)).then(after);
      return;
    case 'revise':
      api.revise(params.on === undefined ? undefined : bool(params.on, true));
      after();
      return;
    case 'turn':
      api.turn(num(params.by) ?? 1);
      after();
      return;
    case 'status':
      after();
      return;
    default:
      say(`no such action: ${params.action || '(none)'}`);
  }
}

export { WHOLE };
