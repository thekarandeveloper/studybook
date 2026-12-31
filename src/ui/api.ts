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

import { RecommendModal } from './recommend.ts';
import { gapsOf } from '../core/market/insight.ts';
import { Notice, type App } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { ReaderView } from './reader.ts';
import { buildBook, filesUnder, type BookNode } from '../core/book.ts';
import { addStats, fileStats, isDone, WHOLE, type Mark, type Stats } from '../core/progress.ts';
import { revise, SPANS, type Span } from '../core/revise.ts';

export const API_VERSION = 1;
export const STATUS_FILE = '.studybook/status.json';
/** Every book's notes and headings with their ticks, for an app outside Obsidian that keeps
 *  its own tasks in step with them (Life does: see docs/API.md, "The contents file"). */
export const CONTENTS_FILE = '.studybook/contents.json';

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

/** A heading as the contents file lists it: `key` is its stable id inside the note, the
 *  same one a tick is kept under, so a renamed heading is still recognised. */
export interface ContentsTopic extends Ticked { heading: string; key: string; level: number; done: boolean }
/** `done` is true when every topic of the note is ticked (a note with no headings: when it is).
 *  The times are the note's own only when it has no headings; else they are on its topics. */
export interface ContentsNote extends Ticked { path: string; title: string; done: boolean; topics: ContentsTopic[] }
/** When it was ticked, and each time it was revised since. Absent while it is not ticked. */
export interface Ticked { ticked?: number; revised?: number[] }
export interface ContentsBook { root: string; title: string; archived: boolean; notes: ContentsNote[] }
export interface Contents { version: number; written: string; books: ContentsBook[] }

const times = (m: Mark | undefined): Ticked => (m ? { ticked: m.t, ...(m.r?.length ? { revised: m.r } : {}) } : {});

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

/** What the job market wants, in short: absent while it is off or has not been read. */
export interface MarketInfo {
  updated: string;
  /** Jobs on the reader's target, and jobs of that kind counted in all. */
  jobs: number;
  counted: number;
  interviews: number;
  /** The job studied for: its title, where its profile came from, and how it is searched. */
  job: { title: string; from: string; search: 'normal' | 'ai' };
  target: { levels: string[]; regions: string[] };
  /** The skills wanted most: share of matching jobs, 0 to 1, stars 0 to 3, share studied. */
  skills: { skill: string; label: string; share: number; stars: number; studied: number }[];
  /** What to read today. */
  plan: { skill: string; path: string; heading?: number; topic: string }[];
  /** Wanted, and no note teaches it. */
  gaps: string[];
}

export interface Status {
  version: number;
  written: string;
  reading: Where | null;
  books: BookInfo[];
  market?: MarketInfo;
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

  /** What the job market wants, read against the vault; null while it is off or unread. */
  market(): MarketInfo | null {
    const m = this.plugin.market;
    if (!m.on || !m.last) return null;
    const { market, plan } = m.read();
    const t = m.target;
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      updated: new Date(m.last).toISOString(),
      jobs: market.jobs.length, counted: market.counted, interviews: m.experiences.length,
      job: { title: m.profile.title, from: m.profile.how, search: this.plugin.data.settings.market.search },
      target: { levels: [...t.levels], regions: [...t.regions] },
      skills: market.skills.filter(k => !k.soft && !k.side).slice(0, 25)
        .map(k => ({ skill: k.id, label: k.label, share: round(k.share), stars: k.tier, studied: round(k.done) })),
      plan: plan.map(p => ({ skill: p.skill, path: p.topic.path, heading: p.topic.heading, topic: p.topic.text })),
      gaps: gapsOf(market).map(k => k.id),
    };
  }

  /** Read the job market again now. Resolves when the run is over. */
  async refreshMarket(): Promise<void> {
    await this.plugin.market.refresh();
  }

  /** The whole picture at once: the same thing written to .studybook/status.json. */
  status(): Status {
    const out: Status = { version: API_VERSION, written: new Date().toISOString(), reading: this.where(), books: this.books() };
    const market = this.market();
    if (market) out.market = market;
    if (this.plugin.trouble) out.trouble = this.plugin.trouble;
    return out;
  }

  /** Every book, every note in reading order, every heading, each with its tick. Read
   *  from the heading index rather than its cache, so a note not opened yet is whole too. */
  async contents(): Promise<Contents> {
    const p = this.plugin.data.progress;
    const books: ContentsBook[] = [];
    for (const b of this.books()) {
      const notes: ContentsNote[] = [];
      for (const f of this.filesOf(b.root)) {
        const hs = await this.headingsNow(f.path);
        const st = fileStats(p, f.path, hs);
        notes.push({
          path: f.path, title: f.title || f.name, done: st.total > 0 && st.done === st.total,
          ...(hs.length ? {} : times(p[f.path]?.[WHOLE])),
          topics: hs.map(h => ({ heading: h.text, key: h.key, level: h.level, done: isDone(p, f.path, h.key), ...times(p[f.path]?.[h.key]) })),
        });
      }
      books.push({ root: b.root, title: b.title, archived: b.archived, notes });
    }
    return { version: API_VERSION, written: new Date().toISOString(), books };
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

  /** The second tick: ticked headings gone over again, all in one step, or a note with none. */
  async revised(path: string, on: boolean, at: number[] = []): Promise<void> {
    const headings = await this.headingsNow(path);
    const keys = at.length ? at.flatMap(i => headings[i]?.key ?? []) : [WHOLE];
    this.plugin.trackProgress([path], () => { for (const k of keys) revise(this.plugin.data.progress, path, headings, k, on); });
  }

  /** The book at a heading, to look it up, with the revise list down the side. */
  async lookUp(path: string, heading?: number, span?: Span): Promise<void> {
    await this.plugin.revise.lookUp(path, heading, span);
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

  filesOf(root: string): BookNode[] {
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
 * `obsidian://studybook?do=…`. Every action answers by rewriting
 * `.studybook/status.json`, so the caller reads the result from a file rather than needing
 * anything back from the URL.
 *
 * Two names are Obsidian's, not ours: it overwrites `action` with the handler's own name
 * ("studybook"), and it reads `path` as a file on disk to find the vault, so a vault-relative
 * path there fails with "Vault not found" before the plugin sees anything. The action is
 * `do` and the note is `note`; the old names are still read where Obsidian lets them through.
 *
 *   open    &root=2.%20DSA[&note=…][&heading=3]
 *   mark    &note=…&done=true|false[&heading=3]
 *   revise  [&on=true|false]
 *   revised &note=…[&heading=3,4][&on=true|false]
 *   lookup  &note=…[&heading=3][&span=sessions|week|month|all]
 *   turn    [&by=1]
 *   market  [&refresh=true]
 *   status
 */
export function handleUri(plugin: StudyBookPlugin, params: Record<string, string>): void {
  const api = plugin.api;
  const say = (m: string) => { new Notice(`StudyBook: ${m}`); };
  const after = () => void plugin.writeStatus();
  const bool = (v: string | undefined, fallback: boolean) =>
    v === undefined ? fallback : v !== 'false' && v !== '0' && v !== 'off';
  const num = (v: string | undefined) => (v === undefined || v === '' ? undefined : Number(v));
  const act = params.do || (params.action !== 'studybook' ? params.action : '');
  const note = params.note ?? params.path;

  switch (act) {
    case 'open':
      if (params.root === undefined) return say('open needs a root');
      void api.open(params.root, note || undefined, num(params.heading)).then(after);
      return;
    case 'mark':
      if (!note) return say('mark needs a note');
      void api.mark(note, bool(params.done, true), num(params.heading)).then(after);
      return;
    case 'revise':
      api.revise(params.on === undefined ? undefined : bool(params.on, true));
      after();
      return;
    case 'revised':
      if (!note) return say('revised needs a note');
      void api.revised(note, bool(params.on, true), params.heading ? params.heading.split(',').map(Number) : []).then(after);
      return;
    case 'lookup':
      if (!note) return say('lookup needs a note');
      void api.lookUp(note, num(params.heading), SPANS.find(s => s.id === params.span)?.id).then(after);
      return;
    case 'turn':
      api.turn(num(params.by) ?? 1);
      after();
      return;
    case 'market':
      if (bool(params.refresh, false)) void api.refreshMarket().then(after);
      else void plugin.showJob().then(after);
      return;
    case 'recommend':
      new RecommendModal(plugin, params.skill).open();
      after();
      return;
    case 'status':
      after();
      return;
    default:
      say(`no such action: ${act || '(none)'}`);
  }
}

export { WHOLE };
