// StudyBook: a folder of notes, read as a book.
//
// This file is the wiring: what is saved, what Obsidian is told (the view, the commands,
// the menus), and what happens when the vault changes. The reading itself lives in
// ui/reader.ts, and every decision about what is in a book and what is done lives in
// core/, which knows nothing about Obsidian.

import { FileSystemAdapter, FuzzySuggestModal, Notice, Plugin, TFile, TFolder, type App, type TAbstractFile, type WorkspaceLeaf } from 'obsidian';
import { keyHeadings, parseHeadings, type KeyedHeading } from './core/headings.ts';
import { renameInList, renamePath, setFile, setHeading, type Progress } from './core/progress.ts';
import { locate, newId, renameAnnotations, type Annotation, type Annotations, type Color } from './core/anchors.ts';
import { ReaderView, VIEW_TYPE, type Anchor } from './ui/reader.ts';
import { corner, FLOAT_SIZE } from './ui/float.ts';
import { AskBar } from './ui/ask.ts';
import { CHAT_TYPE, Chat, ChatView } from './ui/chat.ts';
import { Revise } from './ui/revise.ts';
import { toRevise } from './core/revise.ts';
import { chatSystem, follow, resultLine, studyBrief, studyFiles, whereLine, type Live, type Study } from './core/chat.ts';
import { recommendations } from './ui/recommend.ts';
import { NewBookModal, type BookSeed } from './ui/newbook.ts';
import { StudyBookSettingTab } from './ui/settings.ts';
import { LIBRARY_TYPE, LibraryView } from './ui/library.ts';
import { buildChapterPrompt, buildNotePrompt, buildOutlinePrompt, chapterFiles, KIND_LOOK, NOTE_SYSTEM, OUTLINE_SYSTEM, parseOutline, planFiles, safeName, bookFolder, nextNumber, numberAfter, type BookKind, type BookPlan, type BookWish, type Into, type PlannedFile, type Telling } from './core/newbook.ts';
import { PALETTE } from './ui/colors.ts';
import { TEXT_SIZES } from './ui/geometry.ts';
import { RenameModal } from './ui/rename.ts';
import { History, type Data as HistoryData, type Step, type Store } from './core/history.ts';
import { buildBook, findAfter, placeAfter, type BookNode } from './core/book.ts';
import { mergeLists, mergeMaps, remapMoved } from './core/remap.ts';
import { CONTENTS_FILE, handleUri, STATUS_FILE, StudyBookApi, type Trouble } from './ui/api.ts';
import type { Ink, InkColor, InkStore } from './core/ink.ts';
import { ASK_DEFAULTS, buildPrompt, carryOn, cleanGloss, earlierTurns, cliArgs, contextFor, fingerprint, followUp, GLOSS, GLOSS_SYSTEM, putAsk, readResult, SYSTEM, trailOf, uuid, type Ask, type AskKind, type AskSettings, type Asks } from './core/ask.ts';
import { FIGURE_RULES, figureSvg, parseFigure, wantsPicture } from './core/figure.ts';
import { cliPath, copyInto, ensureDir, joinPath, readNotes, runClaude, stageNotes, tempDir, wasStopped } from './core/claude.ts';
import { agentArgs, agentMap, agentSystem, changesBetween, safeToWrite, type Change } from './core/agent.ts';
import { spokenPath, voicesOf } from './core/audio.ts';
import { readText, type Scan } from './core/disk.ts';
import { arrange, importFiles, type ImportPlan } from './core/import.ts';
import { dropBookmark, renameBookmarks, toggleBookmark, type Bookmark } from './core/bookmarks.ts';
import { applyEdits, buildEditPrompt, chapterOf, CHAPTER_SYSTEM, EDIT_SYSTEM, noteForPrompt, onlyOnce, outline, parseEdits, slicesOfNote, wholeNote, type Edit, type EditPlan, type NewChapter } from './core/edit.ts';
import { KB_FOLDER, hideRules, knowledgeFolder } from './core/knowledge.ts';
import { aboutFence, askLine, coverAsk, uncovered, CODE_ASK_SYSTEM, codeAskPrompt, hasSteps, insertSteps, readSteps, snippetsOf, STEPS_SYSTEM, stepsPrompt, type CodeQuestion, type Fence } from './core/snippets.ts';
import { parseName } from './core/names.ts';
import type { GenerateRequest } from './ui/snippets.ts';
import { marketSettings, MARKET_DEFAULTS, type MarketSettings } from './core/market/settings.ts';
import { VersionStore } from './ui/vcs.ts';
import { MarketService } from './ui/market.ts';
import { LifeLink } from './ui/life.ts';
import { Knowledge } from './ui/kb.ts';


export interface Settings {
  fontSize: number;
  /** The reading text size on the page, in book pixels; 18 is the book's own. */
  textSize?: number;
  /** The book's typeface: Apple's system face, a serif, or a handwriting face (Kalam). */
  font: 'default' | 'serif' | 'hand';
  /** How the pages are bound: rings down the spine, or a sewn spine. */
  binding?: 'spiral' | 'normal';
  /** Each note at the top of a book opens a fresh spread too, not only folders. */
  freshNotes?: boolean;
  /** How large the pages are shown, over fitting the pane: 1 is fit. The pages never reflow. */
  zoom?: number;
  /** The highlighter's last colour. */
  highlighter?: Color;
  /** Pages turn with an animation unless this is false (or the system asks for less motion). */
  pageTurn?: boolean;
  /** The pen's last colour in annotate mode. */
  inkColor?: InkColor;
  /** false once the contents sidebar has been put away in a wide pane. */
  contentsPinned?: boolean;
  /** Version history: the vault as a git repository, a commit for every change. */
  history?: { enabled: boolean };
  layout: 'auto' | 'single' | 'double';
  justify: boolean;
  /** File names left out of every book. */
  alwaysSkip: string[];
  /** The folder the knowledge base keeps its records in. '' turns records off. */
  knowledge?: string;
  /** Whether the records folder is hidden in Obsidian's file explorer. On by default: it is
   *  a database every book reads, not a book anybody opens. The records themselves go on
   *  showing wherever a note or a book embeds them. */
  hideRecords?: boolean;
  /** Asking Claude about a passage, through the CLI this machine is signed in to. */
  ask: AskSettings;
  /** The job market: what is wanted, read against the vault. */
  market: MarketSettings;
  /** On a phone: the same book as on the desktop (the default), or a page of its own. */
  phone?: 'book' | 'reflow';
  /** What all this reading is for, in the reader's own words: shown over the library in
   *  place of the vault's name. Unset, the library is headed by the vault itself. */
  goal?: string;
  /** What the goal is: knowledge for its own sake, or a job, which the job market reads for. */
  goalKind?: 'knowledge' | 'job';
  /** For a knowledge goal, the books it covers; none means the whole shelf. */
  goalBooks?: string[];
  /** The book read in a window of its own, beside whatever else is being worked on. */
  float?: FloatSettings;
}

export interface FloatSettings {
  /** Whether Obsidian keeps its Dock icon while the book floats (Mac). Off, it leaves the Dock
   *  and the menu bar until the book goes back: the way every Mac keeps a window over another
   *  application's full screen, for a Mac that does not keep it there the other way. */
  keepDock?: boolean;
  /** Whether it is kept over other applications. On by default: that is what it is for. */
  pinned?: boolean;
}

export interface BookState {
  exclude: string[];
  order: string[];
  /** Where the book was left: the note, its page, and the block at the top of that page,
   *  which finds the same words again when the pages come out another size. */
  position?: { id: string; local: number; block?: number };
  /**
   * The paper this one book is read on. A book made as a notebook stays a notebook
   * without making every other book one, and the app's own setting is what a book
   * without this falls back to.
   */
  look?: { font?: Settings['font']; binding?: Settings['binding'] };
  /** What was asked for when it was made, so it can be said again or changed. */
  wish?: BookWish;
}

const BACKUP_DIR = '.studybook';
const BACKUP = `${BACKUP_DIR}/data.json`;
/** This run of the app, so its own writes can be told from another device's. */
const SESSION = Math.random().toString(36).slice(2, 10);
const SNAPSHOTS = `${BACKUP_DIR}/backups`;

// The title a note is given when it was brought in without one: its own file name, as the
// book will show it in the contents.
function titleFor(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
  return name.replace(/^\d+[-_. ]+/, '') || name;
}

// Something worth keeping: any tick, highlight, drawing or colour at all.
function hasWork(d: Data): boolean {
  return [d.progress, d.annotations, d.ink, d.colors, d.tasks, d.asks, d.bookmarks].some(o => Object.keys(o || {}).length > 0);
}

export interface Data {
  version: 1;
  settings: Settings;
  books: Record<string, BookState>;
  progress: Progress;
  /** Highlights and sticky notes, by note path. */
  annotations: Annotations;
  /** Pen strokes, arrows and words drawn on pages, by note path. */
  ink: InkStore;
  /** Book colours chosen by hand, by folder path. */
  colors: Record<string, string>;
  /** The library's shelf order, by folder path; folders not listed follow in name order. */
  shelf: string[];
  /** Books put away: hidden from the shelf, kept under Archived. The folders stay as they are. */
  archived: string[];
  /** Checklist items ticked or unticked in the book, by note path and item text; the
   *  note's own [x] stays as it was written. */
  tasks: Record<string, Record<string, boolean>>;
  /** Threads asked about a passage, by note path. */
  asks: Asks;
  /** Lines, pictures and pages kept to come back to. */
  bookmarks: Bookmark[];
  lastBook?: string;
}

/** A note shorter than this goes to the CLI whole when the change is to the whole note:
 *  one run, and the model sees every chapter at once. */
const WHOLE_AT_ONCE = 120_000;
/** Past that it is gone through a piece at a time, this big, at most this many pieces:
 *  a bound on what one request can spend. */
const WHOLE_SLICE = 45_000;
const WHOLE_PASSES = 8;

const DEFAULTS: Data = {
  version: 1,
  settings: { fontSize: 18, font: 'default', binding: 'spiral', layout: 'auto', justify: false, history: { enabled: true }, alwaysSkip: ['CLAUDE.md', 'AGENTS.md'], knowledge: KB_FOLDER, hideRecords: true, ask: { ...ASK_DEFAULTS }, market: { ...MARKET_DEFAULTS } },
  books: {},
  progress: {},
  annotations: {},
  ink: {},
  colors: {},
  shelf: [],
  archived: [],
  tasks: {},
  asks: {},
  bookmarks: [],
};

// What every note's headings are, read once per change. The reader, the contents and the
// progress counts all ask here, so a note is never parsed twice for the same edit.
//
// The headings are the ones of the note **as it is read**: a section a book takes from the
// knowledge base is a heading of the note like any other, with a tick of its own. So the
// text parsed here is the expanded text, and what the entry is kept under counts the
// records as well as the note, or editing a record would leave every tick a line out.
export class HeadingIndex {
  private items = new Map<string, { tag: string; headings: KeyedHeading[] }>();
  constructor(private kb: Knowledge) {}

  private tagOf(file: TFile): string {
    return `${file.stat.mtime}${this.kb.stamp(file.path)}`;
  }

  peek(path: string): KeyedHeading[] | undefined {
    return this.items.get(path)?.headings;
  }

  async get(file: TFile): Promise<KeyedHeading[]> {
    const have = this.items.get(file.path);
    if (have && have.tag === this.tagOf(file)) return have.headings;
    return this.put(file, await this.kb.text(file));
  }

  put(file: TFile, text: string): KeyedHeading[] {
    const headings = keyHeadings(parseHeadings(text));
    this.items.set(file.path, { tag: this.tagOf(file), headings });
    return headings;
  }

  rename(from: string, to: string) {
    for (const [p, v] of [...this.items]) {
      if (p === from || p.startsWith(from + '/')) {
        this.items.delete(p);
        this.items.set(to + p.slice(from.length), v);
      }
    }
  }

  forget(path: string) { this.items.delete(path); }
}

export default class StudyBookPlugin extends Plugin {
  data: Data = structuredClone(DEFAULTS);
  index!: HeadingIndex;
  /** The knowledge base: one record per topic, laid into every book that asks for it. */
  knowledge!: Knowledge;
  /**
   * What everything else talks to: another plugin, a script, an agent. Reachable as
   * `app.plugins.plugins.studybook.api`, and documented in docs/API.md.
   */
  api!: StudyBookApi;
  market!: MarketService;
  /** The vault's versions: a commit for every change, and the way back to one. */
  vcs!: VersionStore;
  life!: LifeLink;
  private statusTimer: number | null = null;
  private saveTimer: number | null = null;


  /** The one stylesheet StudyBook writes itself: it names the records folder, which can be
   *  renamed, so the rule cannot be a line in styles.css. Adopted by each window rather
   *  than attached as an element, so a popout book hides the folder too. */
  private recordsSheet: CSSStyleSheet | null = null;
  private recordsIn = new Set<Document>();

  /**
   * Keep the records folder out of Obsidian's own file explorer, or put it back.
   *
   * Nothing is read, written or moved here: one rule hides one row. Every record stays
   * where it is and every embed of it is laid into its note and its book exactly as
   * before, which is the whole point of hiding the folder rather than moving it.
   */
  hideRecords() {
    const folder = this.data.settings.hideRecords === false ? '' : this.knowledge.where();
    if (!this.recordsSheet) {
      if (typeof CSSStyleSheet === 'undefined') return;
      this.recordsSheet = new CSSStyleSheet();
      this.adoptRecords(this.app.workspace.containerEl.ownerDocument);
      this.registerEvent(this.app.workspace.on('window-open', win => this.adoptRecords(win.doc)));
      this.register(() => {
        const sheet = this.recordsSheet;
        if (sheet) for (const doc of this.recordsIn) doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(s => s !== sheet);
        this.recordsIn.clear();
        this.recordsSheet = null;
      });
    }
    this.recordsSheet.replaceSync(hideRules(folder));
  }

  /** One window takes the rule. A popout opened later takes it on the way up. */
  private adoptRecords(doc: Document) {
    const sheet = this.recordsSheet;
    if (!sheet || doc.adoptedStyleSheets.includes(sheet)) return;
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
    this.recordsIn.add(doc);
  }

  /** The records folder, with the answer written back so the question is asked once. */
  private resolveKnowledge(): string {
    const folder = knowledgeFolder(
      this.data.settings.knowledge,
      path => !!this.app.vault.getAbstractFileByPath(path)
    );
    if (this.data.settings.knowledge !== folder) {
      this.data.settings.knowledge = folder;
      this.save();
    }
    return folder;
  }

  async onload() {
    this.knowledge = new Knowledge(this.app, KB_FOLDER);
    this.index = new HeadingIndex(this.knowledge);
    this.api = new StudyBookApi(this.app, this);
    this.market = new MarketService(this);
    // What the market says shows in every reader's contents and on its pages, and on the shelf.
    this.market.onChange(() => {
      this.views().forEach(v => v.marketChanged());
      this.libraries().forEach(l => l.refreshSoon());
    });
    this.vcs = new VersionStore(this);
    this.life = new LifeLink(this);
    this.registerObsidianProtocolHandler('studybook', params => handleUri(this, params));
    await this.load_();
    this.knowledge.moveTo(this.resolveKnowledge());
    this.hideRecords();
    this.life.watch();
    // The records folder was opened as a book once, before it was left out of the shelf.
    // It is no book, so it is not what Continue reading comes back to; its reading position
    // is left in place, in case it is ever pointed at a folder that is a book after all.
    if (this.data.lastBook && this.knowledge.holdsFolder(this.data.lastBook)) {
      this.data.lastBook = undefined;
      this.save();
    }
    this.recordPhoneErrors();
    // The copy in the vault is made at once, not only at the next change.
    void this.writeBackup();

    this.registerView(VIEW_TYPE, leaf => new ReaderView(leaf, this));
    this.registerView(LIBRARY_TYPE, leaf => new LibraryView(leaf, this));
    this.registerView(CHAT_TYPE, leaf => new ChatView(leaf, this));

    // A picture in an answer, a sticky note or a note: ```figure holding a small JSON
    // description, drawn in the vault's figure style (core/figure.ts).
    let figures = 0;
    this.registerMarkdownCodeBlockProcessor('figure', (src, el) => {
      const fig = parseFigure(src);
      if (!fig) { el.createEl('pre').createEl('code', { text: src }); return; }
      const svg = new DOMParser().parseFromString(figureSvg(fig, `sbfig${++figures}`), 'image/svg+xml').documentElement;
      el.addClass('sb-figure');
      el.appendChild(el.doc.importNode(svg, true));
    });

    this.registerHoverLinkSource(VIEW_TYPE, { display: 'StudyBook', defaultMod: false });
    this.addSettingTab(new StudyBookSettingTab(this.app, this));

    this.addRibbonIcon('book-open', 'StudyBook library', () => void this.openLibrary());

    this.addCommand({ id: 'new-book', name: 'Make a new book…', callback: () => this.newBook() });
    this.registerEvent(this.app.workspace.on('layout-change', () => { if (!this.revise.beside && !this.app.workspace.getLeavesOfType(CHAT_TYPE).length) this.twoBesideAsk = false; }));
    this.addCommand({ id: 'ask-panel', name: 'Ask beside the book', checkCallback: checking => { if (!AskBar.possible()) return false; if (!checking) void this.toggleChat(); return true; } });
    this.registerDomEvent(this.app.workspace.containerEl.ownerDocument, 'fullscreenchange', () => this.revise.left());
    this.addCommand({ id: 'revise-list', name: 'Revise what I ticked', callback: () => void this.revise.open() });
    this.addCommand({ id: 'open-library', name: 'Open the library', callback: () => void this.openLibrary() });
    this.addCommand({ id: 'continue-reading', name: 'Continue reading', callback: () => this.continueReading() });
    this.addCommand({ id: 'open-book', name: 'Open a folder as a book…', callback: () => new BookPicker(this.app, this).open() });
    this.addCommand({ id: 'restore-backup', name: 'Restore from a backup…', callback: () => void this.snapshots().then(list => list.length ? new SnapshotPicker(this.app, this, list).open() : new Notice('StudyBook: no backups yet')) });
    this.addCommand({
      id: 'open-note-in-book',
      name: 'Open this note as a book',
      checkCallback: checking => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== 'md') return false;
        if (!checking) void this.openBook(this.bookFor(file.path), file.path);
        return true;
      },
    });
    const inReader = (fn: (v: ReaderView) => void) => (checking: boolean) => {
      const view = this.app.workspace.getActiveViewOfType(ReaderView);
      if (!view) return false;
      if (!checking) fn(view);
      return true;
    };
    this.addCommand({
      id: 'float-book',
      name: 'Float the book, or put it back',
      // One key both ways: pressed over a book it floats, pressed in the floating book it
      // goes home.
      hotkeys: [{ modifiers: ['Mod'], key: 'h' }],
      callback: () => {
        const open = this.app.workspace.getActiveViewOfType(ReaderView);
        if (open?.ownWindow) { void this.dockBook(open); return; }
        void this.floatBook(open?.root, open?.here());
      },
    });
    this.addCommand({ id: 'next-page', name: 'Next page', checkCallback: inReader(v => v.turn(1)) });
    this.addCommand({ id: 'previous-page', name: 'Previous page', checkCallback: inReader(v => v.turn(-1)) });
    this.addCommand({ id: 'toggle-contents', name: 'Show or hide contents', checkCallback: inReader(v => v.toggleContents()) });
    this.addCommand({ id: 'search-book', name: 'Search this book', checkCallback: inReader(v => v.find.open()) });
    this.addCommand({ id: 'toggle-layout', name: 'Switch between one and two pages', checkCallback: inReader(v => v.toggleLayout()) });
    this.addCommand({ id: 'undo', name: 'Undo', checkCallback: inReader(() => void this.undo()) });
    this.addCommand({ id: 'redo', name: 'Redo', checkCallback: inReader(() => void this.redo()) });
    this.addCommand({ id: 'text-bigger', name: 'Text bigger', checkCallback: inReader(() => this.stepText(1)) });
    this.addCommand({ id: 'text-smaller', name: 'Text smaller', checkCallback: inReader(() => this.stepText(-1)) });
    this.addCommand({ id: 'zoom-in', name: 'Zoom in', checkCallback: inReader(() => this.setZoom((this.data.settings.zoom ?? 1) * 1.1)) });
    this.addCommand({ id: 'zoom-out', name: 'Zoom out', checkCallback: inReader(() => this.setZoom((this.data.settings.zoom ?? 1) / 1.1)) });
    this.addCommand({ id: 'zoom-fit', name: 'Fit the book to the pane', checkCallback: inReader(() => this.setZoom(1)) });
    this.addCommand({ id: 'annotate', name: 'Annotate on or off (starts with the arrow)', checkCallback: inReader(v => v.inker.setTool(v.inker.tool ? null : 'arrow')) });
    this.addCommand({ id: 'highlighter', name: 'Highlighter on or off', checkCallback: inReader(v => v.annotator.toggleMode()) });
    this.addCommand({ id: 'full-screen', name: 'Read full screen', checkCallback: inReader(v => v.toggleFullscreen()) });
    this.addCommand({ id: 'revise-mode', name: 'Revise mode: hide the answers', checkCallback: inReader(v => v.toggleRevise()) });
    this.addCommand({ id: 'job-market', name: 'Show what the job market wants', callback: () => void this.showJob() });
    this.addCommand({ id: 'job-market-refresh', name: 'Read the job market again now', callback: () => void this.market.refresh(true) });
    this.addCommand({ id: 'ask-book', name: 'Ask about this book', checkCallback: inReader(v => v.askbar.askBook('book', v.root, null)) });
    this.addCommand({ id: 'ask-all-books', name: 'Ask across all books', checkCallback: inReader(v => v.askbar.askBook('all', '', null)) });
    this.addCommand({ id: 'mark-spread-done', name: 'Mark the topics on these pages done', checkCallback: inReader(v => v.markSpread(true)) });

    this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
      if (file instanceof TFolder) {
        const root = file.isRoot() ? '' : file.path;
        menu.addItem(i => i.setTitle('Open as StudyBook').setIcon('book-open').onClick(() => this.openBook(root)));
        menu.addItem(i => i.setTitle('Open as StudyBook in a new tab').setIcon('book-open').onClick(() => this.openBook(root, undefined, true)));
        menu.addItem(i => i.setTitle('Open as StudyBook in a floating window').setIcon('picture-in-picture-2').onClick(() => void this.floatBook(root)));
      } else if (file instanceof TFile && file.extension === 'md') {
        menu.addItem(i => i.setTitle('Open in StudyBook').setIcon('book-open').onClick(() => this.openBook(this.bookFor(file.path), file.path)));
      }
    }));

    this.registerEvent(this.app.workspace.on('active-leaf-change', leaf => {
      if (leaf?.view instanceof ReaderView) this.lastReader = leaf;
    }));

    // Vault events only after the vault has loaded: before that, every file in it arrives
    // as a "create", which is not news.
    this.app.workspace.onLayoutReady(() => {
      // The library is a tab of the sidebar from the moment the plugin is on, and goes back
      // if something takes it away.
      void this.ensureLibrary();
      this.registerEvent(this.app.workspace.on('layout-change', () => void this.ensureLibrary()));
      this.rehomeMoved();
      void this.writeStatus();
      // The job market, once a day while StudyBook is open: a little after it starts, so
      // the book comes up first, and checked again every hour for a vault left open for days.
      void this.market.jobChanged();
      window.setTimeout(() => void this.market.maybeRefresh(), 20_000);
      this.registerInterval(window.setInterval(() => void this.market.maybeRefresh(), 3_600_000));
      // The history of the vault, set up the first time and then kept up quietly. It
      // waits for the book to be up: `git init` on a large vault takes a moment, and
      // nothing about it is worth a slower start.
      window.setTimeout(() => void this.vcs.setup(), 4_000);
      this.registerEvent(this.app.vault.on('create', f => { this.market.notesChanged(); this.statusSoon(); this.vcs.noteChanged(f.path); if (this.recordChanged(f.path)) return; this.vaultChanged(f); }));
      this.registerEvent(this.app.vault.on('delete', f => {
        this.index.forget(f.path);
        this.statusSoon();
        this.market.notesChanged();
        // A note deleted is a version too: it is the one change somebody most wants back.
        this.vcs.noteChanged(f.path);
        if (this.recordChanged(f.path)) return;
        this.vaultChanged(f);
        this.views().forEach(v => v.deleted(f.path));
      }));
      this.registerEvent(this.app.vault.on('rename', (f, old) => { this.market.notesChanged(); this.statusSoon(); this.vcs.noteRenamed(old, f.path); this.recordChanged(old); this.renamed(f, old); }));
      this.registerEvent(this.app.vault.on('modify', f => {
        if (!(f instanceof TFile)) return;
        if (this.recordChanged(f.path)) return;
        if (f.extension === 'md') { this.market.notesChanged(); this.vcs.noteChanged(f.path); this.views().forEach(v => v.fileModified(f)); this.statusSoon(); }
        else if (f.extension === 'canvas') this.views().forEach(v => v.structureChanged());
      }));
    });
  }

  onunload() {
    this.unloading = true;
    this.revise.close();
    // Every open book keeps the page it is on, even one turned a moment ago.
    for (const v of this.views()) v.savePosition();
    void this.vcs?.flush();
    if (this.statusTimer !== null) window.clearTimeout(this.statusTimer);
    if (this.saveTimer !== null) { window.clearTimeout(this.saveTimer); void this.saveData(this.data); void this.writeBackup(); }
  }

  // Notes moved while Obsidian was closed, by a script or in Finder, arrive as a deletion
  // and a creation rather than as a rename, so everything kept for them is stranded on a
  // path that is no longer there. Each one whose file name points at exactly one note in
  // the vault is brought home; anything doubtful is left exactly as it is, so nobody has to
  // wonder whether their highlights were quietly moved somewhere wrong.
  private rehomeMoved() {
    const stores: Array<[string, Record<string, unknown>]> = [
      ['progress', this.data.progress],
      ['annotations', this.data.annotations],
      ['ink', this.data.ink],
      ['tasks', this.data.tasks],
    ];
    const saved = new Set<string>();
    for (const [, store] of stores) for (const k of Object.keys(store || {})) if (k.endsWith('.md')) saved.add(k);
    if (!saved.size) return;

    const vault = this.app.vault.getMarkdownFiles().map(f => f.path);
    const moves = remapMoved([...saved], vault);
    if (!moves.length) return;

    // One store at a time: a note already ticked at its new path can still take back the
    // highlights stranded at its old one. Where both ends hold the same kind of mark, the
    // one already at the new path stays and the stranded one is left where it is, because
    // merging two sets of highlights is not something to guess at.
    let brought = 0, left = 0, merged = 0;
    const touched = new Set<string>();
    for (const m of moves) {
      for (const [, store] of stores) {
        if (!store || store[m.from] === undefined) continue;
        const stranded = store[m.from];
        const already = store[m.to];
        if (already === undefined) store[m.to] = stranded;
        else if (Array.isArray(already) && Array.isArray(stranded)) {
          const before = already.length;
          store[m.to] = mergeLists(already as Array<{ id: string }>, stranded as Array<{ id: string }>);
          merged += (store[m.to] as unknown[]).length - before;
        } else if (already && stranded && typeof already === 'object' && typeof stranded === 'object') {
          const before = Object.keys(already).length;
          store[m.to] = mergeMaps(already as Record<string, unknown>, stranded as Record<string, unknown>);
          merged += Object.keys(store[m.to] as object).length - before;
        } else { left++; continue; }
        delete store[m.from];
        brought++;
        touched.add(m.to);
      }
    }
    if (!brought && !left) return;
    this.history.clear();
    this.save();
    this.views().forEach(v => v.structureChanged());
    this.libraries().forEach(l => l.refreshSoon());
    const note = touched.size === 1 ? '1 note' : `${touched.size} notes`;
    new Notice(brought
      ? `StudyBook: ${note} had moved; what was marked on ${touched.size === 1 ? 'it' : 'them'} came back${merged ? `, ${merged} joined with marks already there` : ''}`
      : 'StudyBook: some marks belong to notes that moved, and were left alone');
  }


  // A small, readable summary of the same facts the api answers with, kept in the vault so
  // anything that can only read files, including while Obsidian is shut, can see where the
  // reading has got to. It is a report, never a source of truth: deleting it loses nothing.
  /** The last thing that would not work, kept for the status report and said out loud
   *  once: a reader who presses something and gets nothing should be told why. */
  trouble: Trouble | null = null;
  noteTrouble(what: string, why: string, say = true) {
    this.trouble = { what, why, when: new Date().toISOString() };
    console.warn(`StudyBook: ${what}: ${why}`);
    if (say) new Notice(`StudyBook: ${why}`);
    void this.writeStatus();
  }

  async writeStatus() {
    try {
      const a = this.app.vault.adapter;
      if (!(await a.exists(BACKUP_DIR))) await a.mkdir(BACKUP_DIR);
      await a.write(STATUS_FILE, JSON.stringify(this.api.status(), null, 2));
    } catch (e) {
      console.warn('StudyBook: could not write .studybook/status.json', e);
    }
    await this.writeContents();
  }

  // The contents file changes only when a book, a note, a heading or a tick does, so it is
  // written only then: an app watching it (Life) reads a change as news.
  private lastContents = '';
  async writeContents() {
    try {
      const c = await this.api.contents();
      const body = JSON.stringify({ ...c, written: '' });
      if (body === this.lastContents) return;
      this.lastContents = body;
      await this.app.vault.adapter.write(CONTENTS_FILE, JSON.stringify(c));
    } catch (e) {
      console.warn('StudyBook: could not write .studybook/contents.json', e);
    }
  }

  statusSoon() {
    if (this.statusTimer !== null) window.clearTimeout(this.statusTimer);
    this.statusTimer = window.setTimeout(() => { this.statusTimer = null; void this.writeStatus(); }, 2000);
  }

  // ── data ────────────────────────────────────────────────────────────────

  // Everything StudyBook keeps (ticks, highlights, notes, ink, colours, order, positions)
  // is in the plugin's data.json, and a copy of it in the vault itself, in .studybook/.
  // Uninstalling the plugin deletes its folder, data.json with it; the copy stays with the
  // notes (and syncs with them), and a fresh install picks it up from there.
  private async readBackup(): Promise<Partial<Data> | null> {
    try {
      const a = this.app.vault.adapter;
      if (!(await a.exists(BACKUP))) return null;
      const raw = JSON.parse(await a.read(BACKUP)) as Partial<Data>;
      return raw && typeof raw === 'object' ? raw : null;
    } catch { return null; }
  }

  // Besides the live copy, one snapshot a day in .studybook/backups/, the last 60 kept: a
  // live copy faithfully copies a mistake too, a snapshot from before it does not.
  private async writeBackup() {
    try {
      const a = this.app.vault.adapter;
      if (!(await a.exists(BACKUP_DIR))) await a.mkdir(BACKUP_DIR);
      const json = JSON.stringify(this.data);
      await a.write(BACKUP, json);
      if (!(await a.exists(SNAPSHOTS))) await a.mkdir(SNAPSHOTS);
      const d = new Date();
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      // Today's snapshot is the first state of the day, so a bad change today can still be
      // undone from it; an almost empty book never replaces a fuller one.
      const today = `${SNAPSHOTS}/${day}.json`;
      if (!(await a.exists(today)) && hasWork(this.data)) await a.write(today, json);
      const old = (await this.snapshots()).slice(60);
      for (const f of old) await a.remove(f);
    } catch (e) { console.warn('StudyBook: could not write the backup in .studybook/', e); }
  }

  /** Snapshot files, newest first. */
  async snapshots(): Promise<string[]> {
    const a = this.app.vault.adapter;
    if (!(await a.exists(SNAPSHOTS))) return [];
    return (await a.list(SNAPSHOTS)).files.filter(f => f.endsWith('.json')).sort().reverse();
  }

  async restoreSnapshot(file: string) {
    const raw = JSON.parse(await this.app.vault.adapter.read(file)) as Partial<Data>;
    // What is there now goes into the snapshots first, so a restore can itself be undone.
    await this.app.vault.adapter.write(`${SNAPSHOTS}/before-restore-${Date.now()}.json`, JSON.stringify(this.data));
    this.data = this.normalize(raw);
    await this.saveData(this.data);
    await this.writeBackup();
    this.views().forEach(v => v.reload());
    this.libraries().forEach(l => l.refreshSoon());
    new Notice(`StudyBook: restored from ${file.split('/').pop()}`);
  }

  private async load_() {
    let raw = (await this.loadData()) as Partial<Data> | null;
    let restored = false;
    if (!raw) {
      raw = await this.readBackup();
      restored = !!raw;
    }
    this.data = this.normalize(raw);
    if (restored) {
      await this.saveData(this.data);
      new Notice('StudyBook: your progress, highlights and notes were restored from .studybook/');
    }
  }

  private normalize(raw: Partial<Data> | null): Data {
    const data: Data = {
      ...structuredClone(DEFAULTS),
      ...(raw || {}),
      settings: { ...DEFAULTS.settings, ...(raw?.settings || {}) },
      books: raw?.books || {},
      progress: raw?.progress || {},
      annotations: raw?.annotations || {},
      ink: raw?.ink || {},
      colors: raw?.colors || {},
      shelf: raw?.shelf || [],
      archived: raw?.archived || [],
      tasks: raw?.tasks || {},
      asks: raw?.asks || {},
      bookmarks: Array.isArray(raw?.bookmarks) ? raw.bookmarks : [],
    };
    // A book opened before there was anything to ask has no settings for it.
    data.settings.ask = { ...ASK_DEFAULTS, ...(raw?.settings?.ask || {}) };
    // Opus is the default, every time: whatever a session was switched to, StudyBook comes
    // back on the best model rather than on whatever the last question happened to use.
    // Haiku was the default until now, so a data file kept from then says haiku and would
    // otherwise go on saying it for ever.
    data.settings.ask.model = ASK_DEFAULTS.model;
    data.settings.market = marketSettings(raw?.settings?.market);
    data.settings.history = { enabled: raw?.settings?.history?.enabled !== false };
    // What an earlier version kept here for reading the job market.
    const old = data as unknown as Record<string, unknown>;
    delete old.market; delete old.keys; delete old.libraryName;
    // Earlier names for the typeface.
    const f = data.settings.font as string;
    if (f !== 'serif' && f !== 'hand') data.settings.font = 'default';
    return data;
  }

  // Another device (iCloud, Sync) wrote the data file: take its version. Not our own
  // write coming back: on a phone iCloud reports those as changes too, and loading the
  // book again for each one, while something on the page saves after each load, kept the
  // phone reloading the whole book every two seconds until the app stopped answering.
  async onExternalSettingsChange() {
    const raw = (await this.loadData()) as { stamp?: string } | null;
    if (raw?.stamp && this.ownStamps.has(raw.stamp)) return;
    this.history.clear();
    await this.load_();
    this.views().forEach(v => v.reload());
  }

  save() {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      // Every write carries a stamp: who wrote it and which write it was. When the file
      // comes back as "changed elsewhere", which iCloud does to a phone's own writes, the
      // stamp says it was ours and it is not loaded again.
      const stamp = `${SESSION}:${++this.writes}`;
      (this.data as unknown as { stamp?: string }).stamp = stamp;
      this.ownStamps.add(stamp);
      void this.saveData(this.data).then(() => this.writeBackup());
    }, 400);
  }
  private writes = 0;
  private ownStamps = new Set<string>();

  book(root: string): BookState {
    return (this.data.books[root] ||= { exclude: [], order: [] });
  }

  views(): ReaderView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE).map(l => l.view).filter((v): v is ReaderView => v instanceof ReaderView);
  }

  /** One step bigger (+1) or smaller (-1) in the reading text size. */
  stepText(dir: number) {
    const now = this.data.settings.textSize ?? 18;
    const i = TEXT_SIZES.findIndex(s => s >= now);
    const at = i < 0 ? TEXT_SIZES.length - 1 : i;
    const next = TEXT_SIZES[Math.max(0, Math.min(TEXT_SIZES.length - 1, at + dir))];
    if (next !== now) this.setLook({ textSize: next });
  }

  setFontSize(size: number) {
    this.setZoom(size / 18);
  }

  /** The paper a book is read on: its own, where it has one, and the app's where it has not. */
  lookOf(root: string): { font: Settings['font']; binding: NonNullable<Settings['binding']> } {
    const s = this.data.settings;
    const own = root ? this.data.books[root]?.look : undefined;
    return { font: own?.font ?? s.font, binding: own?.binding ?? s.binding ?? 'spiral' };
  }

  /** The same change, made to this book alone. */
  setBookLook(root: string, patch: { font?: Settings['font']; binding?: Settings['binding'] }) {
    if (!root) { this.setLook(patch); return; }
    const b = this.book(root);
    b.look = { ...b.look, ...patch };
    this.save();
    this.views().forEach(v => v.relayout());
  }

  // A different typeface sets the text again, so the book is counted again for it; the
  // binding only changes the look.
  setLook(patch: Partial<Pick<Settings, 'font' | 'binding' | 'layout' | 'textSize'>>) {
    if (patch.layout) this.twoBesideAsk = patch.layout !== 'single';
    Object.assign(this.data.settings, patch);
    this.save();
    this.views().forEach(v => v.relayout());
  }

  // Bigger or smaller: the pages are shown larger or smaller, their text never moves.
  setZoom(zoom: number) {
    const z = Math.max(0.6, Math.min(2.5, Math.round(zoom * 100) / 100));
    this.data.settings.zoom = Math.abs(z - 1) < 0.04 ? 1 : z;
    this.save();
    this.views().forEach(v => v.relayout());
  }

  // ── progress ────────────────────────────────────────────────────────────

  setHeading(path: string, headings: KeyedHeading[], index: number, done: boolean) {
    this.track('progress', [path], 'Tick', () => setHeading(this.data.progress, path, headings, index, done));
    this.progressChanged();
  }

  setFiles(items: Array<{ path: string; headings: KeyedHeading[] }>, done: boolean) {
    this.track('progress', items.map(it => it.path), items.length > 1 ? 'Ticks' : 'Tick', () => {
      for (const it of items) setFile(this.data.progress, it.path, it.headings, done);
    });
    this.progressChanged();
  }

  progressChanged() {
    void this.revise.refresh();
    this.statusSoon();
    this.save();
    this.market.ticksChanged();
    this.views().forEach(v => v.progressChanged());
    this.libraries().forEach(l => l.refreshSoon());
  }

  libraries(): LibraryView[] {
    return this.app.workspace.getLeavesOfType(LIBRARY_TYPE).map(l => l.view).filter((v): v is LibraryView => v instanceof LibraryView);
  }

  /**
   * The first note of a book that has none. Made in the book's own folder and opened for
   * writing, which is the one thing somebody looking at an empty book wants to do next.
   */
  async addNote(root: string): Promise<void> {
    const folder = root.replace(/\/+$/, '');
    const here = this.app.vault.getAbstractFileByPath(folder || '/');
    const names = here instanceof TFolder ? here.children.map(c => c.name) : [];
    // Numbered on from whatever is already there, so a note added by hand sits after the
    // ones before it rather than among them. The first one in a book is named after the
    // book; the ones after that are a new note until they are called something.
    const book = safeName(folder ? folder.slice(folder.lastIndexOf('/') + 1).replace(/^\d+[-_. ]+/, '') : this.app.vault.getName()) || 'Note';
    const title = names.some(n => n.endsWith('.md')) ? 'New note' : book;
    const at = (name: string) => `${folder ? `${folder}/` : ''}${nextNumber(names)}-${name}.md`;
    let path = at(title);
    for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) {
      path = at(`${title} ${n}`);
    }
    try {
      const file = await this.app.vault.create(path, `# ${title}\n\n## \n\n`);
      await this.app.workspace.getLeaf(true).openFile(file);
    } catch (e) {
      new Notice(`StudyBook: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** A new book: a folder of notes, planned first and written only when it is agreed. */
  newBook(parent = '', seed?: BookSeed) {
    new NewBookModal(this.app, this, parent, seed).open();
  }

  /** Whether asking is possible at all here: the CLI's own check, and the setting. */
  canAsk(): boolean {
    return AskBar.possible() && this.data.settings.ask.enabled;
  }

  /** The same, and the separate yes given to writing a whole book with it. */
  canWriteBooks(): boolean {
    return this.canAsk() && this.data.settings.ask.writeBooks === true;
  }

  // The library is one of the sidebar's tabs, beside the files, the search and the
  // bookmarks, and it stays there: a reading tool that has to be summoned from a palette
  // is a tool nobody remembers they have.
  private ensuring = false;
  private unloading = false;

  async ensureLibrary() {
    if (this.ensuring || this.unloading) return;
    // One library, never two: a reload of the plugin can land while the sidebar's own
    // library tab is still being brought back, and a second one gets made beside it. Any
    // extra is closed, the first kept.
    const have = this.app.workspace.getLeavesOfType(LIBRARY_TYPE);
    for (const extra of have.slice(1)) extra.detach();
    if (have.length) return;
    this.ensuring = true;
    try {
      const leaf = this.app.workspace.getLeftLeaf(false);
      if (leaf) await leaf.setViewState({ type: LIBRARY_TYPE, active: false });
    } finally {
      this.ensuring = false;
    }
  }

  // The library lives in the left sidebar, beside the file explorer.
  async openLibrary() {
    let leaf: WorkspaceLeaf | null = this.app.workspace.getLeavesOfType(LIBRARY_TYPE)[0] ?? null;
    if (!leaf) {
      leaf = this.app.workspace.getLeftLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: LIBRARY_TYPE, active: true });
    }
    await this.app.workspace.revealLeaf(leaf);
  }

  /** The conversation in the Ask panel, which goes on whether or not the panel is open. */
  chat = new Chat(this);
  private foldAfterChat = false;
  /** Two pages asked for while the panel is open: kept until it is closed. */
  twoBesideAsk = false;

  /** Whether the panel, or the revise list, is in sight, so a book beside it shows one page. The reader's own
   *  setting is left as it is, and is what the book goes back to. */
  besideAsk(): boolean {
    const ws = this.app.workspace;
    if (this.twoBesideAsk) return false;
    return this.revise.beside || (!ws.rightSplit?.collapsed
      && ws.getLeavesOfType(CHAT_TYPE).some(l => l.view.containerEl.isShown()));
  }

  /** What was ticked lately, to go over again. */
  revise = new Revise(this);

  async closeChat() {
    if (!this.app.workspace.rightSplit.collapsed && this.app.workspace.getLeavesOfType(CHAT_TYPE).length) await this.toggleChat();
  }

  /** A book at a heading. One already open turns to it, rather than being opened again. */
  async openAt(root: string, path: string, heading?: number) {
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE).find(l => l.view instanceof ReaderView && l.view.root === root);
    if (!leaf || heading === undefined) { await this.api.open(root, path, heading); return; }
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
    await (leaf.view as ReaderView).goToHeading(path, heading);
  }

  /** The Ask panel down the right side: opened, or put away with the sidebar it opened. */
  async toggleChat() {
    const ws = this.app.workspace;
    const have = ws.getLeavesOfType(CHAT_TYPE)[0];
    if (have && !ws.rightSplit.collapsed) {
      have.detach();
      if (this.foldAfterChat) ws.rightSplit.collapse();
      this.twoBesideAsk = false;
      this.views().forEach(v => v.relayout());
      return;
    }
    this.revise.close();
    this.foldAfterChat = ws.rightSplit.collapsed;
    const leaf = have ?? ws.getRightLeaf(false);
    if (!leaf) return;
    if (!have) await leaf.setViewState({ type: CHAT_TYPE, active: false });
    await ws.revealLeaf(leaf);
    this.views().forEach(v => v.relayout());
    if (leaf.view instanceof ChatView) leaf.view.focus();
  }

  // ── highlights and sticky notes ─────────────────────────────────────────

  // ── undo and redo ───────────────────────────────────────────────────────

  history = new History();

  /** A change to the book, made so it can be undone. */
  private track<T>(store: Store, paths: string[], label: string, fn: () => T, key?: string): T {
    const data = this.data as unknown as HistoryData;
    const changes = this.history.snapshot(data, store, paths);
    const out = fn();
    this.history.record(data, label, changes, key, Date.now(), this.activeReader()?.whereNow());
    return out;
  }

  /** For changes made elsewhere (several ticks on a spread at once). */
  trackProgress(paths: string[], fn: () => void) {
    this.track('progress', paths, 'Ticks', fn);
    this.progressChanged();
  }

  // Undo and redo happen where the change was made: if that is another page, the pages
  // turn to it first, and then it is undone in front of the reader.
  private historyBusy = false;

  async undo() { await this.stepHistory(true); }
  async redo() { await this.stepHistory(false); }

  private async stepHistory(back: boolean) {
    if (this.historyBusy) return;
    this.historyBusy = true;
    try {
      const next = back ? this.history.nextUndo() : this.history.nextRedo();
      const reader = this.activeReader();
      // Somewhere else: turn there, show what is about to change, then change it, and show
      // what has come back.
      const turned = !!(next?.where && reader && await reader.bringIntoView(next.where));
      if (turned && next && reader) {
        const there = reader.elementsOf(next);
        if (there.length) { reader.pointAt(there); await new Promise(r => window.setTimeout(r, 950)); }
      }
      const data = this.data as unknown as HistoryData;
      const step = back ? this.history.undo(data) : this.history.redo(data);
      this.travelHistory(step, back ? 'Undo' : 'Redo');
      if (turned && step && reader) window.setTimeout(() => reader.pointAt(reader.elementsOf(step)), 120);
    } finally {
      this.historyBusy = false;
    }
  }

  /** The book being read: the one in front, else the last one read. */
  activeReader(): ReaderView | null {
    return this.app.workspace.getActiveViewOfType(ReaderView) ?? (this.lastReader?.view instanceof ReaderView ? this.lastReader.view : null) ?? this.views()[0] ?? null;
  }

  private travelHistory(step: Step | null, what: string) {
    if (!step) { new Notice(what === 'Undo' ? 'Nothing to undo' : 'Nothing to redo', 1200); return; }
    const paths = (store: Store) => [...new Set(step.changes.filter(c => c.store === store).map(c => c.path))];
    paths('annotations').forEach(p => this.annotationsChanged(p));
    paths('ink').forEach(p => this.inkChanged(p));
    if (paths('tasks').length) this.views().forEach(v => paths('tasks').forEach(p => v.tasksChanged(p)));
    if (paths('progress').length) this.progressChanged();
    this.save();
    new Notice(`${what}: ${step.label.toLowerCase()}`, 1200);
  }

  addAnnotation(path: string, a: Annotation) {
    this.track('annotations', [path], 'Highlight', () => { (this.data.annotations[path] ||= []).push(a); });
    this.annotationsChanged(path);
  }

  /** Several highlights become one: the merged one in, the ones it swallowed out. */
  replaceAnnotations(path: string, remove: string[], add: Annotation) {
    const gone = new Set(remove);
    this.track('annotations', [path], 'Highlight', () => {
      this.data.annotations[path] = [...(this.data.annotations[path] || []).filter(x => !gone.has(x.id)), add];
    });
    this.annotationsChanged(path);
  }

  /**
   * A recording, kept beside the plugin's own data rather than in the vault's notes: it
   * belongs to the highlight, not to the note's text, and the note's file is never touched.
   *
   * `.studybook` starts with a dot, and Obsidian keeps no record of a folder like that: the
   * vault never lists what is in it. So these files are written, found and thrown away
   * through the adapter, on the disk itself. Asking the vault for one found nothing, and a
   * recording that had been saved perfectly well was reported as gone.
   */
  async saveSpoken(id: string, data: ArrayBuffer, ext: string): Promise<string> {
    const disk = this.app.vault.adapter;
    const dir = `${BACKUP_DIR}/audio`;
    if (!(await disk.exists(dir))) {
      try {
        await disk.mkdir(dir);
      } catch { /* another view made it first */ }
    }
    const path = spokenPath(id, ext, dir);
    await disk.writeBinary(path, data);
    return path;
  }

  /** A recording's own bytes, to draw its shape from; null when it is not there. */
  async spokenData(file: string): Promise<ArrayBuffer | null> {
    try {
      return await this.app.vault.adapter.readBinary(file);
    } catch {
      return null;
    }
  }

  /** Where a recording can be played from. Whether it is still there shows when it plays. */
  spokenSrc(file: string): string {
    return file ? this.app.vault.adapter.getResourcePath(file) : '';
  }

  /** Thrown away with the highlight it was pinned to, or on its own: into the vault's own
   *  trash, so a recording deleted by mistake can still be got back. */
  async dropSpoken(file: string): Promise<void> {
    const disk = this.app.vault.adapter;
    try {
      if (await disk.exists(file)) await disk.trashLocal(file);
    } catch { /* already gone */ }
  }

  updateAnnotation(path: string, id: string, patch: Partial<Pick<Annotation, 'note' | 'color' | 'quote' | 'prefix' | 'suffix' | 'audio' | 'voices'>>) {
    const a = this.data.annotations[path]?.find(x => x.id === id);
    if (!a) return;
    const recolour = (patch.color !== undefined && patch.color !== a.color) || (patch.quote !== undefined && patch.quote !== a.quote);
    const renote = patch.note !== undefined && !!patch.note.trim() !== !!a.note.trim();
    // Typing saves as it goes: those saves are one step of the history.
    const typing = patch.note !== undefined && patch.color === undefined && patch.quote === undefined;
    this.track('annotations', [path], typing ? 'Note' : 'Highlight', () => { Object.assign(a, patch, { updated: Date.now() }); }, typing ? `note:${id}` : undefined);
    this.save();
    // Typing into a note only needs saving; a new colour or a note appearing or going
    // away changes what the page shows.
    if (recolour || renote) this.views().forEach(v => v.annotationsChanged(path));
    else this.views().forEach(v => v.contents.refreshSoon());
  }

  deleteAnnotation(path: string, id: string) {
    const list = this.data.annotations[path];
    if (!list) return;
    // The recordings go with it: a file nothing points at is a file nobody can find.
    const a = list.find(x => x.id === id);
    if (a) for (const v of voicesOf(a)) void this.dropSpoken(v.file);
    this.track('annotations', [path], 'Highlight', () => {
      this.data.annotations[path] = list.filter(x => x.id !== id);
      if (this.data.annotations[path].length === 0) delete this.data.annotations[path];
    });
    this.annotationsChanged(path);
  }

  // On a phone there is no console to read. Whatever goes wrong in this plugin there is
  // written into its own data, which syncs to the desktop, so it can be read there: the
  // last eight, with the time, the message and where in the code it came from.
  private recordPhoneErrors() {
    if (!activeDocument.body.hasClass('is-mobile')) return;
    const data = this.data as unknown as { errors?: Array<{ at: string; msg: string }> };
    const keep = (msg: string) => {
      data.errors = [...(data.errors || []), { at: new Date().toISOString(), msg: msg.slice(0, 1200) }].slice(-8);
      this.save();
    };
    const ours = (stack: string) => /studybook/i.test(stack);
    this.registerDomEvent(window, 'error', (e: ErrorEvent) => {
      const err: unknown = e.error;
      const trace = err instanceof Error ? err.stack : undefined;
      const stack = String(trace || e.filename || '');
      if (ours(stack)) keep(`${e.message}\n${stack}`);
    });
    this.registerDomEvent(window, 'unhandledrejection', (e: PromiseRejectionEvent) => {
      const r = e.reason as { message?: string; stack?: string } | undefined;
      const stack = String(r?.stack || '');
      if (ours(stack)) keep(`${r?.message || String(e.reason)}\n${stack}`);
    });
    keep(`loaded ${this.manifest.version} · ${new Date().toISOString()}`);
  }

  // ── bookmarks ───────────────────────────────────────────────────────────

  /** A line, a picture or a page kept, or let go if it already was. True when kept. */
  toggleBookmark(b: Omit<Bookmark, 'id' | 'created'>): boolean {
    const on = toggleBookmark(this.data.bookmarks, b);
    this.save();
    this.views().forEach(v => v.bookmarksChanged(b.path));
    return on;
  }

  /** The words a bookmark is listed under, as the reader would say them. */
  renameBookmark(id: string, label: string) {
    const b = this.data.bookmarks.find(x => x.id === id);
    if (!b || !label.trim()) return;
    b.label = label.trim().slice(0, 120);
    this.save();
    this.views().forEach(v => v.bookmarksChanged(b.path));
  }

  dropBookmark(id: string) {
    const b = this.data.bookmarks.find(x => x.id === id);
    dropBookmark(this.data.bookmarks, id);
    this.save();
    if (b) this.views().forEach(v => v.bookmarksChanged(b.path));
  }

  // ── asking Claude ───────────────────────────────────────────────────────
  /** Where the vault is on disk, or nothing when it is not on a disk we can see. */
  vaultPath(): string {
    const adapter = this.app.vault.adapter;
    return adapter instanceof FileSystemAdapter ? adapter.getBasePath() : '';
  }


  saveAsk(path: string, ask: Ask) {
    ask.updated = Date.now();
    putAsk(this.data.asks, path, ask);
    this.save();
  }

  deleteAsk(path: string, id: string) {
    const list = this.data.asks[path];
    if (!list) return;
    this.data.asks[path] = list.filter(a => a.id !== id);
    if (this.data.asks[path].length === 0) delete this.data.asks[path];
    this.save();
    this.views().forEach(v => v.refreshAsks(path));
  }

  /** A turn is about to be sent. A thread keeps its session while its turns stay of one
   *  kind, the way a Claude Code conversation does. A turn of a new kind — Edit turned on,
   *  or turned off again — begins a session of its own: the CLI keeps the instructions a
   *  session was started with, so the old ones would answer this turn (see `carryOn`).
   *  Returns whether this turn carries the session on. */
  private beginTurn(ask: Ask, kind: AskKind): boolean {
    const carry = carryOn(ask, kind);
    // A turn that does not carry the session on is given one of its own in `turnIn`,
    // which is the one place that knows an id has been spent.
    ask.under = kind;
    return carry;
  }

  /** Runs a turn in the thread's session, carried on when it has one. The CLI clears old
   *  sessions out: a thread whose session is gone starts a new one, sent everything again
   *  and what was said before, rather than refusing to answer. */
  private async turnIn(ask: Ask, carry: boolean, send: (fresh: boolean) => { prompt: string; withImage: boolean; system: string }, stop?: AbortSignal, how?: { cwd: string; args: (t: { prompt: string; system: string }, fresh: boolean) => string[]; timeout?: number; live?: (l: Live) => void }): Promise<string> {
    const s = this.data.settings.ask;
    const cwd = how?.cwd || this.vaultPath() || '.';
    const run = async (fresh: boolean) => {
      const t = send(fresh);
      // A session begun before figures were taught keeps its old instructions: a follow-up
      // asking to be shown carries the rules with it.
      if (!fresh && wantsPicture(t.prompt)) t.prompt += `\n\n${FIGURE_RULES}`;
      const out = await runClaude(cliPath(s.cli), how ? how.args(t, fresh) : cliArgs({
        prompt: t.prompt, model: s.model, session: ask.session, resume: !fresh, withImage: t.withImage, system: t.system,
      }), cwd, stop, how?.timeout, how?.live && follow(how.live));
      return how?.live ? resultLine(out) : out;
    };
    // An id is a session's for ever once the CLI has been given it, even when that turn
    // failed or was stopped: the CLI answers "Session ID … is already in use" and the
    // thread can never be asked at again. A session that is begun here is therefore begun
    // with an id of its own, and the one the CLI answers with is what the next turn
    // resumes.
    // A session begun under other instructions would answer by those: it is begun again,
    // and a fresh turn is told what the thread already holds.
    const rules = fingerprint(send(!carry).system);
    if (carry && ask.rules !== rules) carry = false;
    if (!carry) {
      ask.session = uuid();
      ask.seen = undefined;
    }
    ask.rules = rules;
    let out: string;
    try {
      out = await run(!carry);
    } catch (e) {
      // Stopped is stopped. Anything else and the session is no use to this turn — gone,
      // because the CLI clears old ones out, or refused — so the turn is asked again in
      // one of its own.
      if (wasStopped(e)) throw e;
      ask.session = uuid();
      ask.seen = undefined;
      out = await run(true);
    }
    const res = readResult(out);
    if (res.session) ask.session = res.session;
    return res.text;
  }

  /** One question, answered by the CLI this machine is signed in to. */
  async runAsk(p: { path: string; quote: string; heading: string; around: string; diagram?: boolean; selection?: boolean }, ask: Ask, question: string, image: string | null, files: string[] = [], stop?: AbortSignal): Promise<string> {
    // Everything the reader can see, so they never have to say it: which book, where in
    // the note they are, and the part of the note the words sit in. Sent once: a follow-up
    // in the same session sends the question and what is new with it.
    const file = this.app.vault.getAbstractFileByPath(p.path);
    const text = file instanceof TFile ? await this.knowledge.text(file) : '';
    const bits = p.path.split('/');
    const note = bits[bits.length - 1].replace(/\.md$/, '');
    // A question that names a chapter with # is sent that chapter with it.
    const named = [...question.matchAll(/#([^\n#]{2,60})/g)].map(m => m[1].trim()).filter(Boolean);
    const parts = named.map(h => chapterOf(text, h)).filter(Boolean).slice(0, 3);
    const fence = '"""';
    const chapters = parts.length ? `\n\nThe chapter${parts.length > 1 ? 's' : ''} they named:\n${fence}\n${parts.join('\n\n')}\n${fence}` : '';
    const carry = this.beginTurn(ask, 'ask');
    return this.turnIn(ask, carry, fresh => {
      // A follow-up to a question: the session has the passage, the page around it and the
      // picture already. Only a turn of the same kind carries a session on, so a session
      // resumed here is always one that was asking questions.
      if (!fresh) {
        return { prompt: followUp(question, files) + chapters, withImage: files.length > 0, system: SYSTEM };
      }
      let prompt = buildPrompt({
        note, book: bits.length > 1 ? bits[bits.length - 2] : undefined,
        trail: text ? trailOf(outline(text), p.heading || '') : (p.heading ? [p.heading] : []),
        heading: p.heading || undefined, quote: p.quote,
        context: text ? contextFor(text, p.quote, chapterOf(text, p.heading || '')) : '',
        around: p.around, image: image || undefined, files, diagram: p.diagram, selection: p.selection,
      }, question) + chapters;
      // A session that begins in the middle of a thread — a question after a change, or one
      // the CLI has cleared out — is told what the thread already holds.
      const before = earlierTurns(ask.turns);
      if (before) prompt += `\n\nEarlier in this thread, which they may be referring back to:\n${fence}\n${before}\n${fence}`;
      return { prompt, withImage: !!image || files.length > 0, system: SYSTEM };
    }, stop);
  }

  /** A question about the whole chapter, which may come back as changes to make. */
  async runChapter(path: string, heading: string, ask: Ask, request: string, files: string[] = [], edit = false, selected = '', stop?: AbortSignal): Promise<{ text: string; plan: EditPlan | null }> {
    const file = this.app.vault.getAbstractFileByPath(path);
    // The note's own text, not the expanded one: a change is written into this file, so the
    // words it is asked to find have to be the words that are in it. What the `![[…]]` lines
    // hold goes separately, as the records', to be read and not rewritten.
    const text = file instanceof TFile ? await this.app.vault.cachedRead(file) : '';
    // A long note goes a part at a time: the sections the request names, else the one in
    // front. The list of every heading always goes, so a section that was not sent can
    // still be named back instead of being declared missing.
    // "Rename it in every chapter" cannot be answered out of the one chapter in front of
    // them: a long note is gone through from end to end instead, a piece at a time.
    const wide = edit && wholeNote(request) && text.length > WHOLE_AT_ONCE;
    if (wide) return this.runWholeNote(path, text, ask, request, outline(text).map(h => `${'#'.repeat(h.level)} ${h.text}`), stop);
    const sent = noteForPrompt(text, heading, wholeNote(request) ? WHOLE_AT_ONCE : 40_000, request);
    const shared = await this.knowledge.shared(path, sent.text);
    const shown = sent.whole ? heading : `${sent.named.join(', ') || heading} (only ${sent.named.length > 1 ? 'these sections are' : 'this section is'} shown below)`;
    const headings = outline(text).map(h => `${'#'.repeat(h.level)} ${h.text}`);
    // The records count too: a record written this morning is a different chapter, even
    // when the note itself has not been touched.
    const print = fingerprint(sent.text + shared);
    const rules = edit ? EDIT_SYSTEM : CHAPTER_SYSTEM;
    const carry = this.beginTurn(ask, edit ? 'edit' : 'chapter');
    const answer = await this.turnIn(ask, carry, fresh => {
      // The note goes when this session has not seen it as it is now: the first turn, a
      // section not sent before, or a change just written into it. Otherwise only the
      // request goes, over the history the session already has.
      const unchanged = !fresh && ask.seen === print;
      // The words they selected, and on a fresh session what was said before: "now do"
      // then means the change just offered.
      let prompt = buildEditPrompt(path, shown, sent.text, request, headings, {
        selected: fresh ? selected : '',
        earlier: fresh ? earlierTurns(ask.turns) : '',
        unchanged,
        shared: unchanged ? '' : shared,
        // Where a chapter of its own could go: only when changing, and only with the note.
        chapters: edit && !unchanged ? this.chaptersBeside(path).map(p => p.slice(p.lastIndexOf('/') + 1)) : [],
      });
      if (files.length) prompt += `\n\nThey attached ${files.length === 1 ? 'this file' : 'these files'}, read ${files.length === 1 ? 'it' : 'them'}:\n${files.join('\n')}`;
      return { prompt, withImage: files.length > 0, system: rules };
    }, stop);
    ask.seen = print;
    return { text: answer, plan: parseEdits(answer) };
  }

  /**
   * Asking about a whole book, or every book. The agent is sent a map (where the book is,
   * its chapters by name, where the records are, what is open) and reads what it needs
   * with file tools, so the prompt stays small however big the book is. Editing, it works
   * on a copy of the notes outside the vault, kept per thread so the session can be
   * resumed there; what it changed comes back as changes for the reader to land.
   */
  async runBook(scope: 'book' | 'all', root: string, ask: Ask, request: string, files: string[], edit: boolean, open: { path: string; heading: string } | undefined, stop?: AbortSignal, panel?: { study: Study; live: (l: Live) => void }): Promise<{ text: string; changes: Change[] }> {
    const vault = this.vaultPath();
    const tmp = tempDir();
    if (!vault || !tmp) throw new Error('asking about a whole book needs the desktop app and a vault on disk');
    const s = this.data.settings.ask;
    const kb = this.knowledge.where();
    const inBook = (p: string) => scope === 'all' || !root || p.startsWith(`${root}/`);
    const inKb = (p: string) => !!kb && p.startsWith(`${kb}/`);
    const take = this.app.vault.getMarkdownFiles()
      .filter(f => !f.path.split('/').some(x => x.startsWith('.')) && (inBook(f.path) || inKb(f.path)));
    const before: Record<string, string> = {};
    for (const f of take) before[f.path] = await this.app.vault.cachedRead(f);
    const stage = joinPath(tmp, 'studybook-ask', ask.id);
    if (!stageNotes(stage, panel ? { ...before, ...studyFiles(panel.study) } : before)) throw new Error('could not copy the notes to work on');
    const cwd = scope === 'book' && root ? joinPath(stage, root) : stage;
    ensureDir(cwd);
    // The records, when they are outside the book, as a second folder it may use.
    const kbOutside = scope === 'book' && !!root && !!kb && !kb.startsWith(`${root}/`) && take.some(f => inKb(f.path));
    const dirs = kbOutside ? [joinPath(stage, kb)] : [];
    // Attached files go into the copy, in a dot folder nothing is ever written back from.
    const attached = copyInto(joinPath(cwd, '.attached'), files);

    const conf = this.book(root);
    const chapters = scope === 'book'
      ? buildBook(take.map(f => f.path).filter(p => !inKb(p)), { root, exclude: conf.exclude, alwaysSkip: this.data.settings.alwaysSkip, knowledge: kb, order: conf.order }, '').files.map(n => n.path)
      : [];
    const counts = new Map<string, number>();
    if (scope === 'all') {
      for (const f of take) {
        if (!f.path.includes('/') || inKb(f.path)) continue;
        const top = f.path.slice(0, f.path.indexOf('/'));
        counts.set(top, (counts.get(top) || 0) + 1);
      }
    }
    const map = agentMap({
      scope, root, chapters, knowledge: kb, edit,
      books: [...counts].map(([path, notes]) => ({ path, notes })),
      open,
    });
    const system = panel ? chatSystem(edit) : agentSystem(edit);
    const carry = this.beginTurn(ask, edit ? 'edit' : 'chapter');
    const text = await this.turnIn(ask, carry, fresh => {
      const out: string[] = [];
      if (fresh) {
        out.push(map);
        if (panel) out.push(studyBrief(panel.study));
        const earlier = earlierTurns(ask.turns);
        if (earlier) out.push(`What was said before:\n${earlier}`);
      } else {
        // The copy is made again from the vault every turn: a change left unwritten is gone.
        out.push(`The notes were copied again from the vault just now: read a file again before changing it. ${edit ? 'Editing: ON.' : 'Editing: OFF (read only).'}`);
        if (open?.path) out.push(`Open in front of them: \`${open.path}\`${open.heading ? ` › ${open.heading}` : ''}.`);
      }
      if (panel && !open) out.push(whereLine(undefined));
      if (attached.length) out.push(`They attached ${attached.length === 1 ? 'this file' : 'these files'}, read ${attached.length === 1 ? 'it' : 'them'}:\n${attached.join('\n')}`);
      out.push(`Request: ${request}`);
      return { prompt: out.join('\n\n'), withImage: false, system };
    }, stop, {
      cwd,
      timeout: 600_000,
      live: panel?.live,
      args: (t, fresh) => agentArgs({ prompt: t.prompt, model: s.model, session: ask.session, resume: !fresh, system: t.system, edit, dirs, web: !!panel, stream: !!panel }),
    });
    if (!edit) return { text, changes: [] };
    const changes = changesBetween(before, readNotes(stage))
      .filter(c => safeToWrite(c.path) && (inBook(c.path) || inKb(c.path)));
    return { text, changes };
  }

  /** What the reader has done and is studying for, for the Ask panel to know. */
  async study(): Promise<Study> {
    const m = this.api.market();
    const at = this.activeReader()?.currentChapter() ?? undefined;
    return {
      today: new Date().toDateString(),
      books: (await this.api.contents()).books.filter(b => !b.archived).map(b => ({
        root: b.root, title: b.title,
        notes: b.notes.map(n => ({ path: n.path, done: n.topics.filter(t => t.done).length, topics: n.topics })),
      })),
      job: this.market.on ? {
        title: this.market.profile.title,
        skills: m?.skills ?? [], plan: m?.plan ?? [],
        recommended: recommendations(this).shown.map(r => ({ title: r.title, into: r.to?.book.title })),
      } : null,
      recall: toRevise(this.data.progress, Object.keys(this.data.progress).map(path => ({ path, headings: this.index.peek(path) ?? [] })), 'all')
        .flatMap(g => g.topics.map(t => ({ path: g.path, heading: t.text, known: t.known }))),
      marks: Object.entries(this.data.annotations).flatMap(([path, list]) => list.map(a => ({ path, quote: a.quote, note: a.note }))),
      asked: this.data.asks,
      open: at && { ...at, book: this.activeReader()?.root ?? '' },
    };
  }

  /**
   * Changes from asking, written into the vault. A note that is no longer what the agent
   * was given (edited meanwhile) is left alone, and so is a new note whose name is taken.
   */
  async applyChanges(changes: Change[]): Promise<{ done: Change[]; missed: Change[] }> {
    const done: Change[] = [], missed: Change[] = [];
    let made = false;
    for (const c of changes) {
      try {
        const file = this.app.vault.getAbstractFileByPath(c.path);
        if (c.before === null) {
          if (file) { missed.push(c); continue; }
          const folder = c.path.includes('/') ? c.path.slice(0, c.path.lastIndexOf('/')) : '';
          if (folder && !this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
          await this.app.vault.create(c.path, c.after);
          made = true;
          done.push(c);
          continue;
        }
        if (!(file instanceof TFile)) { missed.push(c); continue; }
        let ok = false;
        await this.app.vault.process(file, text => {
          ok = text === c.before;
          return ok ? c.after : text;
        });
        (ok ? done : missed).push(c);
      } catch {
        missed.push(c);
      }
    }
    if (made) this.views().forEach(v => v.structureChanged());
    return { done, missed };
  }

  /** Changes made by asking, taken back: each note put back as it was, while it is still
   *  as the change left it. A note it made goes to the trash, not away. */
  async undoChanges(changes: Change[]): Promise<{ done: number; missed: number }> {
    let done = 0, missed = 0;
    for (const c of changes) {
      try {
        const file = this.app.vault.getAbstractFileByPath(c.path);
        if (!(file instanceof TFile)) { missed++; continue; }
        if (c.before === null) {
          if ((await this.app.vault.read(file)) !== c.after) { missed++; continue; }
          await this.app.fileManager.trashFile(file);
          done++;
          continue;
        }
        let ok = false;
        const was = c.before;
        await this.app.vault.process(file, text => {
          ok = text === c.after;
          return ok ? was : text;
        });
        if (ok) done++; else missed++;
      } catch {
        missed++;
      }
    }
    if (changes.some(c => c.before === null)) this.views().forEach(v => v.structureChanged());
    return { done, missed };
  }

  /** The edits of a plan, made to the note, given back as one change that can be undone. */
  async applyTracked(path: string, edits: Edit[]): Promise<{ change: Change | null; done: Edit[]; missed: Edit[] }> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return { change: null, done: [], missed: edits };
    let change: Change | null = null;
    let result: { done: Edit[]; missed: Edit[] } = { done: [], missed: edits };
    await this.app.vault.process(file, text => {
      const r = applyEdits(text, edits);
      result = { done: r.done, missed: r.missed };
      if (r.done.length) change = { path, before: text, after: r.text };
      return r.done.length ? r.text : text;
    });
    return { change, ...result };
  }

  /**
   * A change asked for across the whole of a long note. The note is cut into pieces at its
   * headings and each piece is gone through on its own, in a session of its own, and the
   * edits are put together into one plan the reader sees and approves as usual. Nothing is
   * written here: this is still only the plan.
   *
   * It costs one run a piece, so it happens only when the request says the whole note and
   * the note is too long to send in one.
   */
  private async runWholeNote(path: string, text: string, ask: Ask, request: string, headings: string[], stop?: AbortSignal): Promise<{ text: string; plan: EditPlan | null }> {
    const s = this.data.settings.ask;
    const cwd = this.vaultPath() || '.';
    const all = slicesOfNote(text, WHOLE_SLICE);
    const parts = all.slice(0, WHOLE_PASSES);
    const edits: Edit[] = [];
    const seen = new Set<string>();
    for (const [i, part] of parts.entries()) {
      const prompt = [
        buildEditPrompt(path, `part ${i + 1} of ${parts.length} of the note`, part, request, i === 0 ? headings : []),
        `This is part ${i + 1} of ${parts.length}. They asked for this change across the WHOLE note, so make it`,
        'everywhere it applies in THIS part, and nowhere else. If it applies nowhere here, return no edits',
        'and say so in one line. Never say the words are missing from the note: the rest of it is being',
        'gone through separately.',
      ].join('\n\n');
      const out = await runClaude(cliPath(s.cli), cliArgs({
        prompt, model: s.model, session: uuid(), resume: false, withImage: false, system: EDIT_SYSTEM,
      }), cwd, stop);
      const got = parseEdits(readResult(out).text, 12);
      for (const e of got?.edits || []) {
        // The same line offered twice by two passes is one change, and an edit whose words
        // are not in the note exactly once would be refused when it is applied.
        if (seen.has(e.find) || !onlyOnce(text, e.find)) continue;
        seen.add(e.find);
        edits.push(e);
      }
    }
    // The thread was not used for these runs, so what it was last sent is no longer true.
    ask.seen = undefined;
    const left = all.length - parts.length;
    const why = edits.length
      ? `${edits.length} change${edits.length === 1 ? '' : 's'} across the whole note, in ${parts.length} pass${parts.length === 1 ? '' : 'es'}.${left > 0 ? ` The last ${left} part${left === 1 ? '' : 's'} of it ${left === 1 ? 'was' : 'were'} not reached: ask again when these are done.` : ''}`
      : 'Nothing in the note needed that change.';
    return { text: why, plan: edits.length ? { why, edits } : null };
  }

  // ── a new book ──────────────────────────────────────────────────────────
  //
  // Making a book takes long enough to watch, so each step says what it is, and the ones
  // that can be counted say how far along they are.
  //
  // The only place in StudyBook that creates files. Every path here is new: a folder that
  // exists is never written into, and a note that exists is never overwritten.

  /** The plan for a book, asked of the CLI. */
  async runOutline(wish: BookWish, stop?: AbortSignal, into?: Into): Promise<BookPlan | null> {
    const s = this.data.settings.ask;
    const out = await runClaude(cliPath(s.cli), cliArgs({
      prompt: into ? buildChapterPrompt(wish, into) : buildOutlinePrompt(wish), model: s.model, session: uuid(), resume: false,
      withImage: false, system: OUTLINE_SYSTEM, web: wish.web,
    }), this.vaultPath() || '.', stop);
    return parseOutline(readResult(out).text);
  }

  /** One note of a planned book, written out. */
  async runNoteBody(plan: BookPlan, chapter: number, note: number, wish: BookWish, stop?: AbortSignal): Promise<string> {
    const s = this.data.settings.ask;
    const ch = plan.chapters[chapter];
    const n = ch?.notes[note];
    if (!ch || !n) return '';
    const out = await runClaude(cliPath(s.cli), cliArgs({
      prompt: buildNotePrompt(plan, ch, n, wish), model: s.model, session: uuid(), resume: false,
      withImage: false, system: NOTE_SYSTEM, web: wish.web,
    }), this.vaultPath() || '.', stop);
    return readResult(out).text.trim();
  }

  /** A folder and one note in it, for somebody who would rather write it themselves. */
  async createEmptyBook(title: string, parent = '', kind: BookKind = 'notes'): Promise<string> {
    const name = safeName(title);
    const root = [parent, name].filter(Boolean).join('/');
    if (this.app.vault.getAbstractFileByPath(root)) throw new Error(`${root} already exists`);
    await this.app.vault.createFolder(root);
    await this.app.vault.create(`${root}/01-${name}.md`, `# ${name}\n\n## \n\n`);
    this.book(root).look = { ...KIND_LOOK[kind] };
    this.save();
    this.libraries().forEach(l => l.refreshSoon());
    return root;
  }

  /**
   * A book made out of notes that already exist somewhere on this machine. The text is
   * copied in exactly as it was written: nothing here asks the model for anything, and
   * nothing is ever written back to where it came from.
   */
  async importBook(from: string, scan: Scan, name: string, parent: string, kind: BookKind, step: Telling, stop?: AbortSignal): Promise<string> {
    const folder = from.replace(/\/+$/, '');
    const plan: ImportPlan = arrange(scan.files, name.trim() || folder.slice(folder.lastIndexOf('/') + 1));
    const root = [parent, safeName(name) || safeName(plan.title)].filter(Boolean).join('/');
    if (this.app.vault.getAbstractFileByPath(root)) throw new Error(`${root} already exists`);
    const files = importFiles(plan, root);
    if (!files.length) throw new Error('no notes in that folder');

    await this.app.vault.createFolder(root);
    for (const dir of new Set(files.map(f => f.to.slice(0, f.to.lastIndexOf('/'))))) {
      if (!this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
    }
    const state = this.book(root);
    state.look = { ...KIND_LOOK[kind] };
    this.save();
    step(`${root} made.`);

    let brought = 0;
    let missed = 0;
    for (const f of files) {
      if (stop?.aborted) break;
      const text = readText(`${folder}/${f.from}`);
      if (text === null) { missed++; continue; }
      if (this.app.vault.getAbstractFileByPath(f.to)) continue;
      // A note with no heading of its own is given one, because the book is read by its
      // headings and a note without one has nothing to tick.
      const named = /^\s*#\s/.test(text) ? text : `# ${titleFor(f.to)}\n\n${text.replace(/^\s+/, '')}`;
      await this.app.vault.create(f.to, named.endsWith('\n') ? named : `${named}\n`);
      brought++;
      if (brought % 10 === 0) step('Copying notes in', brought, files.length);
    }
    if (stop?.aborted) step(`Stopped. ${brought} of ${files.length} brought in.`);
    else step(`${brought} ${brought === 1 ? 'note' : 'notes'} brought in${missed ? `, ${missed} could not be read` : ''}.`);
    if (scan.capped) step(`That folder holds more than ${files.length} notes; the rest were left behind.`);
    this.libraries().forEach(l => l.refreshSoon());
    return root;
  }

  /**
   * The plan, made real: the folders, then the notes, each written as it arrives so the
   * book can be opened while the rest is still coming.
   */
  async createBook(plan: BookPlan, parent: string, wish: BookWish, step: Telling, stop?: AbortSignal): Promise<string> {
    const root = bookFolder(plan, parent, wish.name);
    if (this.app.vault.getAbstractFileByPath(root)) throw new Error(`${root} already exists`);
    const files = planFiles(plan, parent, wish.name);
    await this.app.vault.createFolder(root);
    for (const dir of new Set(files.map(f => f.path.slice(0, f.path.lastIndexOf('/'))))) {
      if (!this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
    }
    // How it was asked for is kept with the book: the paper it reads on, and the wish
    // itself, so the same book can be asked for again or read differently later.
    const state = this.book(root);
    state.look = { ...KIND_LOOK[wish.kind] };
    state.wish = { ...wish };
    this.save();
    step(`${root} made.`);
    for (const f of files) {
      if (this.app.vault.getAbstractFileByPath(f.path)) continue;
      await this.app.vault.create(f.path, f.markdown);
    }
    step(`${files.length} ${files.length === 1 ? 'note' : 'notes'} laid out.`);
    this.libraries().forEach(l => l.refreshSoon());

    await this.writePlanned(plan, files, wish, step, stop);
    return root;
  }

  /** A topic added to a book that is there, as new notes after its last. Nothing in it is changed. */
  async addTopic(plan: BookPlan, root: string, wish: BookWish, step: Telling, stop?: AbortSignal): Promise<string> {
    const here = this.app.vault.getFolderByPath(root);
    if (!here) throw new Error(`${root} is not there any more`);
    const notes = here.children.filter(c => c instanceof TFile && c.extension === 'md').map(c => c.name);
    const folders = here.children.filter(c => c instanceof TFolder).map(c => c.name);
    const files = chapterFiles(plan, root, wish.name, notes, folders);
    const dir = files[0].path.slice(0, files[0].path.lastIndexOf('/'));
    if (!this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
    for (const f of files) await this.app.vault.create(f.path, f.markdown);
    step(`${files.length} ${files.length === 1 ? 'note' : 'notes'} added.`);
    this.libraries().forEach(l => l.refreshSoon());
    await this.writePlanned(plan, files, wish, step, stop);
    return files[0].path;
  }

  /** The planned notes written out, when that was asked for and agreed to. */
  private async writePlanned(plan: BookPlan, files: PlannedFile[], wish: BookWish, step: Telling, stop?: AbortSignal) {
    // The notes, one run of the CLI each. Stopping gives up between notes as well as
    // during one: what is already written stays, and the rest keep their headings.
    if (wish.write && this.canWriteBooks()) {
      let written = 0;
      for (let i = 0; i < files.length; i++) {
        if (stop?.aborted) break;
        const f = files[i];
        if (!f.at) continue;
        const title = plan.chapters[f.at.chapter]?.notes[f.at.note]?.title || f.path;
        step(`Writing ${title}`, i + 1, files.length);
        let body = '';
        try {
          body = await this.runNoteBody(plan, f.at.chapter, f.at.note, wish, stop);
        } catch (e) {
          if (wasStopped(e)) break;
          step(`${title} could not be written: ${e instanceof Error ? e.message : String(e)}`);
          continue;
        }
        const file = this.app.vault.getAbstractFileByPath(f.path);
        if (body && file instanceof TFile) {
          await this.app.vault.modify(file, body.endsWith('\n') ? body : `${body}\n`);
          written++;
        }
      }
      if (stop?.aborted) step(`Stopped. ${written} of ${files.length} written; the rest keep their headings.`);
      else step('Written.');
    }
    this.libraries().forEach(l => l.refreshSoon());
  }

  /** The notes in the same folder as this one, in the order its book reads them. */
  chaptersBeside(path: string): string[] {
    const root = this.bookFor(path);
    const conf = this.book(root);
    const s = this.data.settings;
    const book = buildBook(this.app.vault.getMarkdownFiles().map(f => f.path), { root, exclude: conf.exclude, alwaysSkip: s.alwaysSkip, knowledge: this.knowledge.where(), order: conf.order }, '');
    const find = (nodes: BookNode[]): BookNode[] | null => {
      if (nodes.some(n => n.path === path)) return nodes;
      for (const n of nodes) {
        const got = n.children.length ? find(n.children) : null;
        if (got) return got;
      }
      return null;
    };
    return (find(book.nodes) || []).map(n => n.path);
  }

  /**
   * A chapter of its own, asked for from the book: a new note beside `near`, numbered on
   * from the folder and read right after the chapter it names. The order is the book's, as
   * a note moved by hand is; no file is renamed. A note that is there is never written over.
   */
  async addChapter(near: string, ch: NewChapter): Promise<TFile> {
    const folder = near.includes('/') ? near.slice(0, near.lastIndexOf('/')) : '';
    const here = this.app.vault.getAbstractFileByPath(folder || '/');
    const names = here instanceof TFolder ? here.children.map(c => c.name) : [];
    const title = safeName(ch.title.replace(/^\d{1,3}[-_. ]+/, '')) || 'New chapter';
    const at = (name: string) => `${folder ? `${folder}/` : ''}${numberAfter(names)}-${name}.md`;
    let path = at(title);
    for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = at(`${title} ${n}`);
    const file = await this.app.vault.create(path, ch.text);
    const siblings = this.chaptersBeside(path);
    const after = ch.after ? findAfter(siblings.filter(p => p !== path), ch.after) : null;
    if (after) {
      const conf = this.book(this.bookFor(near));
      conf.order = placeAfter(conf.order, siblings, path, after);
      this.save();
    }
    this.views().forEach(v => v.structureChanged());
    return file;
  }

  /** The changes, made to the note itself. Gives back the new text of what changed. */
  async applyToNote(path: string, edits: Edit[]): Promise<{ done: Edit[]; missed: Edit[] }> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return { done: [], missed: edits };
    let result: { done: Edit[]; missed: Edit[] } = { done: [], missed: edits };
    await this.app.vault.process(file, text => {
      const r = applyEdits(text, edits);
      result = { done: r.done, missed: r.missed };
      return r.done.length ? r.text : text;
    });
    return result;
  }

  /**
   * The steps for one snippet, asked of Claude and written into the note above its fence.
   *
   * The code is never touched: the only change is a callout put in front of the fence, so
   * what the reader is about to type out is still exactly what the note says it is. It is
   * asked for once, because after this the note has them.
   *
   * The fence is found again by its own code rather than by any offset, and the search is
   * made twice: once to be sure it is in the note before spending a run on it, and again
   * inside the write, because the note may have been edited while Claude was answering.
   * Where it cannot be found, nothing is written and the reason is given back to the page.
   */
  async writeSteps(path: string, req: GenerateRequest): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error('that note is not in the vault any more');
    const s = this.data.settings.ask;
    if (!s.enabled) throw new Error('Ask is off, so nothing was sent');

    const first = await this.app.vault.read(file);
    const found = findFence(first, req.code);
    if (!found) {
      const here = snippetsOf(first).some(f => f.body.trim() === req.code.trim());
      throw new Error(here
        ? 'this snippet has its steps already'
        : 'this snippet is not in the note itself, so there is nowhere to write the steps (a record embedded from the knowledge base is edited where it lives)');
    }

    // Opus writes these: the plan is read many times and asked for once, and a plan that
    // gives the code away is worse than none.
    const prompt = stepsPrompt({ lang: req.lang, code: req.code, note: parseName(file.name).title, ...aboutFence(first, found.from) });
    const once = async (p: string) => readSteps(readResult(await runClaude(cliPath(s.cli), cliArgs({
      prompt: p, model: 'opus', session: uuid(), resume: false, withImage: false, system: STEPS_SYSTEM,
    }), this.vaultPath() || '.')).text);
    let sections = await once(prompt);
    // A line of the code no step points at is a line nobody was told to write: asked once
    // more, with those lines named, and the fuller plan kept.
    const missing = uncovered(req.code, sections);
    if (missing.length) {
      const again = await once(prompt + coverAsk(req.code, missing)).catch(() => sections);
      if (again.length && uncovered(req.code, again).length < missing.length) sections = again;
    }
    if (!sections.length) throw new Error('the answer had no steps in it, so nothing was written');

    let written = false;
    await this.app.vault.process(file, text => {
      const at = findFence(text, req.code);
      if (!at) return text;
      written = true;
      return insertSteps(text, at.from, sections, at.indent);
    });
    if (!written) throw new Error('the note changed while that was being written, so nothing was put in');
  }

  /**
   * A question about one snippet, from its full-screen view. Coding only, and carried on
   * in the same session, so a follow-up knows what was asked before.
   */
  async askCode(q: CodeQuestion, session: string, resume: boolean): Promise<string> {
    const s = this.data.settings.ask;
    if (!s.enabled) throw new Error('Ask is off in StudyBook\u2019s settings, so nothing was sent');
    const out = await runClaude(cliPath(s.cli), cliArgs({
      prompt: resume ? `${q.practising ? '(Still practising: hint, do not show the code.)\n\n' : ''}${askLine(q)}${wantsPicture(q.question) ? `\n\n${FIGURE_RULES}` : ''}` : codeAskPrompt(q),
      model: s.model, session, resume, withImage: false, system: CODE_ASK_SYSTEM,
    }), this.vaultPath() || '.');
    return readResult(out).text;
  }

  /** The dozen words that would go into the note, asked of the thread that answered. */
  async glossFor(ask: Ask): Promise<string> {
    const s = this.data.settings.ask;
    const out = await runClaude(cliPath(s.cli), cliArgs({
      prompt: GLOSS, model: s.model, session: ask.session, resume: true, withImage: false,
      system: GLOSS_SYSTEM,
    }), this.vaultPath() || '.');
    return cleanGloss(readResult(out).text);
  }

  /** The answer, kept as a sticky note on the words it is about. */
  keepAsNote(path: string, at: Pick<Annotation, 'quote' | 'prefix' | 'suffix'>, note: string) {
    const now = Date.now();
    this.addAnnotation(path, { id: newId(now), ...at, color: 'yellow', note, created: now, updated: now });
  }

  /** The one place StudyBook writes to a note: a gloss in brackets, asked for by name. */
  async writeGloss(path: string, ask: Ask, gloss: string): Promise<boolean> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || !gloss) return false;
    let done = false;
    await this.app.vault.process(file, text => {
      const at = locate(text, ask);
      if (!at) return text;
      done = true;
      return `${text.slice(0, at.end)} (${gloss})${text.slice(at.end)}`;
    });
    return done;
  }

  // ── ink ─────────────────────────────────────────────────────────────────

  // Where something is, ready to paste into a chat with Claude: the full path on disk, and
  // for a topic the headings down to it, Obsidian's way ("note.md#Parent#Topic").
  copyLocation(path: string, heading?: number) {
    const adapter = this.app.vault.adapter;
    const base = adapter instanceof FileSystemAdapter ? adapter.getBasePath() : '';
    let text = base ? `${base}/${path}` : path;
    const hs = this.index.peek(path) || [];
    if (heading !== undefined && hs[heading]) {
      const chain: string[] = [];
      let level = Infinity;
      for (let k = heading; k >= 0; k--) {
        if (hs[k].level < level) { chain.unshift(hs[k].text); level = hs[k].level; }
      }
      text += '#' + chain.join('#');
    }
    void navigator.clipboard.writeText(text).then(
      () => new Notice(`Copied location\n${text.split('/').slice(-2).join('/')}`, 2500),
      () => new Notice('Could not copy the location'));
  }

  renameBook(path: string) {
    const folder = this.app.vault.getFolderByPath(path);
    if (folder && !folder.isRoot()) new RenameModal(this.app, folder).open();
    else new Notice('The vault itself is renamed from Obsidian\'s vault switcher.');
  }

  setTask(path: string, key: string, done: boolean, inNote: boolean) {
    this.track('tasks', [path], 'Tick', () => {
      const made = { ...(this.data.tasks[path] || {}) };
      if (done === inNote) delete made[key];
      else made[key] = done;
      if (Object.keys(made).length) this.data.tasks[path] = made;
      else delete this.data.tasks[path];
    });
    this.save();
  }

  addInk(path: string, ink: Ink) {
    this.track('ink', [path], 'Drawing', () => { (this.data.ink[path] ||= []).push(ink); });
    this.inkChanged(path);
  }

  updateInk(path: string, id: string, patch: Partial<Pick<Ink, 'text' | 'color' | 'pts'>>) {
    const ink = this.data.ink[path]?.find(x => x.id === id);
    if (!ink) return;
    // Words written on the page save as they are typed: one step, like a note.
    const typing = patch.text !== undefined && patch.pts === undefined;
    this.track('ink', [path], 'Drawing', () => { Object.assign(ink, patch); }, typing ? `ink:${id}` : undefined);
    this.inkChanged(path);
  }

  deleteInk(path: string, id: string) {
    const list = this.data.ink[path];
    if (!list) return;
    this.track('ink', [path], 'Drawing', () => {
      this.data.ink[path] = list.filter(x => x.id !== id);
      if (this.data.ink[path].length === 0) delete this.data.ink[path];
    });
    this.inkChanged(path);
  }

  private inkChanged(path: string) {
    this.save();
    this.views().forEach(v => v.inkChanged(path));
  }

  // ── book colours ────────────────────────────────────────────────────────

  private topFolders: string[] | null = null;

  /** The vault's folders that hold notes, in name order: what default colours count by. */
  folders(): string[] {
    if (!this.topFolders) {
      const shelf = buildBook(this.app.vault.getMarkdownFiles().map(f => f.path), { root: '', exclude: [], alwaysSkip: this.data.settings.alwaysSkip, knowledge: this.knowledge.where(), order: [] }, '');
      this.topFolders = shelf.nodes.filter(n => n.kind === 'folder').map(n => n.path);
    }
    return this.topFolders;
  }

  /** A folder's colour: its own if chosen, else its top folder's, else the palette's. */
  colorOf(folder: string): string {
    if (this.data.colors[folder]) return this.data.colors[folder];
    const top = folder.split('/')[0];
    if (this.data.colors[top]) return this.data.colors[top];
    const i = this.folders().indexOf(top);
    return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
  }

  setColor(folder: string, hex: string | null) {
    if (hex) this.data.colors[folder] = hex;
    else delete this.data.colors[folder];
    this.save();
    this.views().forEach(v => v.colorsChanged());
    this.libraries().forEach(l => l.refreshSoon());
  }

  private annotationsChanged(path: string) {
    this.save();
    this.views().forEach(v => v.annotationsChanged(path));
  }

  // ── opening ─────────────────────────────────────────────────────────────

  /** The Job tab of the contents, in the reader open now or else the last book. */
  async showJob() {
    (await this.someReader())?.contents.showJob();
  }

  private async someReader() {
    let v = this.activeReader() ?? this.views()[0] ?? null;
    if (!v) {
      const last = this.data.lastBook;
      await this.openBook(last !== undefined && (last === '' || this.app.vault.getFolderByPath(last)) ? last : '');
      v = this.activeReader() ?? this.views()[0] ?? null;
    }
    return v;
  }

  continueReading() {
    const last = this.data.lastBook;
    if (last !== undefined && (last === '' || this.app.vault.getFolderByPath(last))) void this.openBook(last);
    else new BookPicker(this.app, this).open();
  }

  // The book a note is read in: the one last read if the note is in it, else the whole vault.
  bookFor(path: string): string {
    const last = this.data.lastBook;
    if (last !== undefined && (last === '' || path.startsWith(last + '/'))) return last;
    return '';
  }

  /** The reader tab last looked at: where another book opens unless a new tab is asked for. */
  private lastReader: WorkspaceLeaf | null = null;

  // A book opens where it already is; otherwise in the reader tab last used, which turns
  // to the new book; a tab of its own only when asked for, or when no reader is open.
  // A double-click on the shelf: the book, full screen, on two facing pages. The reader asks
  // for the full-screen window itself, a moment later, once the sidebars have folded; the
  // click still counts as the reader's own doing by then.
  async presentBook(root: string) {
    await this.openBook(root);
    const view = this.views().find(v => v.root === root);
    view?.present();
  }

  async openBook(root: string, target?: string, newTab = false) {
    const readers = this.app.workspace.getLeavesOfType(VIEW_TYPE);
    let leaf: WorkspaceLeaf | null = readers.find(l => l.view instanceof ReaderView && l.view.root === root) || null;
    if (!leaf && !newTab) {
      const last = this.lastReader && readers.includes(this.lastReader) ? this.lastReader : readers[0];
      leaf = last ?? null;
    }
    if (!leaf) leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { root, target } });
    void this.app.workspace.revealLeaf(leaf);
    this.data.lastBook = root;
    this.save();
    this.libraries().forEach(l => l.refreshSoon());
  }

  /**
   * The book in a window of its own: small, over everything else, to be read beside the
   * work it is about. The window is Obsidian's; what makes it float is `pin` in
   * `ui/float.ts`, which the reader does for itself once it is in there.
   *
   * A floating reader already open is brought forward and pointed at the new book rather
   * than a second one being made: one book beside the work, not a pile of windows.
   */
  async floatBook(root?: string, at?: Anchor | null) {
    const book = root ?? this.data.lastBook ?? '';
    const readers = () => this.app.workspace.getLeavesOfType(VIEW_TYPE)
      .filter(l => l.view instanceof ReaderView) as Array<WorkspaceLeaf & { view: ReaderView }>;
    // The tabs this book is open in inside Obsidian: it moves out of them, not copied.
    const inside = readers().filter(l => !l.view.ownWindow && l.view.root === book);
    // Floated from the library, the place is wherever that book is open now, if it is.
    if (!at) at = inside[0]?.view.here();
    try {
      const open = readers().find(l => l.view.ownWindow);
      // Always the same small book in the bottom right corner of the screen being worked
      // on: it is put away and brought back often, and is looked for in one place.
      const at0 = corner(window);
      const leaf = open ?? this.app.workspace.openPopoutLeaf({
        size: { width: FLOAT_SIZE.width, height: FLOAT_SIZE.height },
        ...(at0 ? { x: at0.x, y: at0.y } : {}),
      });
      // The book leaves its tab in Obsidian before the floating one is even drawn, so it is
      // never in two places. The tab itself stays, saying where the book has gone, with
      // the way to bring it back; any second tab of the same book simply closes.
      inside.forEach((l, i) => { if (l === leaf) return; if (i === 0) l.view.setAway(true); else l.detach(); });
      // The page that was being read, carried over as the paragraph at its top: the floating
      // window's pages are a different size, so a page number would land somewhere else.
      await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { root: book, ...(at ? { at } : {}) } });
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
      if (leaf.view instanceof ReaderView) leaf.view.win.focus();
      this.data.lastBook = book;
      this.save();
    } catch (e) {
      this.noteTrouble('float', (e as Error)?.message || String(e));
    }
  }

  /**
   * A floating book put back into Obsidian's own window, open where it was being read. A
   * tab cannot be carried back across windows, so the book is opened in the main window
   * at the same place, and the floating one closed: to the reader it is the same book
   * coming home. A reader of that book already open there is used rather than a second.
   */
  async dockBook(from: ReaderView) {
    const at = from.here();
    const root = from.root;
    const main = this.app.workspace.getLeavesOfType(VIEW_TYPE)
      .find(l => l.view instanceof ReaderView && !l.view.ownWindow && l.view.root === root);
    let leaf = main ?? null;
    if (main?.view instanceof ReaderView) main.view.setAway(false);
    if (!leaf) {
      // A new tab beside what is open in the main window, not in the floating one.
      const there = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit);
      if (there) this.app.workspace.setActiveLeaf(there, { focus: false });
      leaf = this.app.workspace.getLeaf('tab');
    }
    await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { root, ...(at ? { at } : {}) } });
    from.leaf.detach();
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
    void this.app.workspace.revealLeaf(leaf);
  }

  /** The floating book, whichever window asks: from the tab left waiting in Obsidian. */
  floatingReader(root: string): ReaderView | null {
    const l = this.app.workspace.getLeavesOfType(VIEW_TYPE)
      .find(x => x.view instanceof ReaderView && x.view.ownWindow && x.view.root === root);
    return (l?.view as ReaderView | undefined) ?? null;
  }

  /** A book has come up in a floating window — floated just now, or brought back with the
   *  rest of the workspace when Obsidian starts: its tab in the main window waits. */
  floating(root: string) {
    for (const l of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      const v = l.view;
      if (v instanceof ReaderView && !v.ownWindow && v.root === root) v.setAway(true);
    }
  }

  /** The floating window was closed some other way than by putting the book back: its
   *  close button, or Obsidian closing it. The tab left waiting takes the book up again,
   *  at the place it had got to. */
  floatClosed(root: string, at: Anchor | null) {
    for (const l of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      const v = l.view;
      if (!(v instanceof ReaderView) || v.ownWindow || v.root !== root || !v.away) continue;
      v.setAway(false);
      void v.leaf.setViewState({ type: VIEW_TYPE, state: { root, ...(at ? { at } : {}) } });
    }
  }

  // ── vault changes ───────────────────────────────────────────────────────

  /**
   * A knowledge record was written, made or removed. Every note that lays it into a page is
   * read again: its headings, its ticks and its page count all count the record's words, so
   * none of them can be left as they were. Returns whether this was a record at all.
   */
  private recordChanged(path: string): boolean {
    if (!this.knowledge.holds(path)) return false;
    // The base keeps a front page and a template beside its records. They are not records,
    // so nothing is read again for them; they are simply not part of any book either.
    if (!this.knowledge.isRecord(path)) return true;
    const using = this.knowledge.usersOf(path);
    this.knowledge.forget(path);
    for (const note of using) {
      this.index.forget(note);
      const file = this.app.vault.getAbstractFileByPath(note);
      if (file instanceof TFile) this.views().forEach(v => v.fileModified(file));
    }
    // A record nobody embeds yet still changes what the next search and the next question
    // see, so the libraries are told either way.
    this.libraries().forEach(l => l.refreshSoon());
    return true;
  }

  private vaultChanged(f: TAbstractFile) {
    if (f instanceof TFolder || (f instanceof TFile && (f.extension === 'md' || f.extension === 'canvas'))) {
      this.topFolders = null;
      this.views().forEach(v => v.structureChanged());
      this.libraries().forEach(l => l.refreshSoon());
    }
  }

  // A rename inside Obsidian is the one change that says exactly where a note went, so
  // everything that names it by path follows it here: progress, custom order, exclusions,
  // reading positions, and a book whose own folder moved.
  private renamed(f: TAbstractFile, old: string) {
    this.movePath(old, f.path);
  }

  /** Carry everything kept for one path over to another. */
  movePath(old: string, to: string) {
    this.history.clear();
    this.index.rename(old, to);
    renamePath(this.data.progress, old, to);
    renameAnnotations(this.data.annotations, old, to);
    renameBookmarks(this.data.bookmarks, old, to);
    renameAnnotations(this.data.ink, old, to);
    this.data.shelf = renameInList(this.data.shelf, old, to);
    this.data.archived = renameInList(this.data.archived, old, to);
    for (const k of Object.keys(this.data.tasks)) {
      const next = renameInList([k], old, to)[0];
      if (next !== k) { this.data.tasks[next] = this.data.tasks[k]; delete this.data.tasks[k]; }
    }
    for (const k of Object.keys(this.data.colors)) {
      const next = renameInList([k], old, to)[0];
      if (next !== k) { this.data.colors[next] = this.data.colors[k]; delete this.data.colors[k]; }
    }
    this.topFolders = null;
    const books: Record<string, BookState> = {};
    for (const [root, b] of Object.entries(this.data.books)) {
      b.order = renameInList(b.order, old, to);
      b.exclude = renameInList(b.exclude, old, to);
      if (b.position) b.position.id = renameId(b.position.id, old, to);
      books[renameInList([root], old, to)[0]] = b;
    }
    this.data.books = books;
    if (this.data.lastBook !== undefined) this.data.lastBook = renameInList([this.data.lastBook], old, to)[0];
    this.save();
    this.views().forEach(v => v.renamed(old, to));
    this.libraries().forEach(l => l.refreshSoon());
  }
}

function renameId(id: string, from: string, to: string): string {
  const folder = id.startsWith('folder:');
  const path = folder ? id.slice(7) : id;
  const moved = renameInList([path], from, to)[0];
  return folder ? 'folder:' + moved : moved;
}

class SnapshotPicker extends FuzzySuggestModal<string> {
  constructor(app: App, private plugin: StudyBookPlugin, private list: string[]) {
    super(app);
    this.setPlaceholder('Restore everything StudyBook kept as it was on…');
  }
  getItems(): string[] { return this.list; }
  getItemText(f: string): string {
    const name = f.split('/').pop()!.replace(/\.json$/, '');
    const m = /^before-restore-(\d+)$/.exec(name);
    return m ? `Just before a restore, ${new Date(Number(m[1])).toLocaleString()}` : name;
  }
  onChooseItem(f: string) { void this.plugin.restoreSnapshot(f); }
}

class BookPicker extends FuzzySuggestModal<TFolder> {
  constructor(app: App, private plugin: StudyBookPlugin) {
    super(app);
    this.setPlaceholder('Which folder is the book? (the vault itself is first)');
  }
  getItems(): TFolder[] {
    const folders = this.app.vault.getAllFolders(true).filter(f => !f.path.split('/').some(s => s.startsWith('.')));
    return folders.sort((a, b) => (a.isRoot() ? -1 : b.isRoot() ? 1 : a.path.localeCompare(b.path, undefined, { numeric: true })));
  }
  getItemText(f: TFolder): string {
    return f.isRoot() ? `${this.app.vault.getName()} (whole vault)` : f.path;
  }
  onChooseItem(f: TFolder) {
    void this.plugin.openBook(f.isRoot() ? '' : f.path);
  }
}


/**
 * The fence a snippet's code belongs to: the first one in the note whose code is exactly
 * this and which has no steps yet. Matching on the code itself means a note that has been
 * edited since the page was drawn is still written to in the right place, and a snippet
 * that appears twice in a note gets its steps one at a time rather than both at once.
 */
function findFence(text: string, code: string): Fence | null {
  const want = code.trim();
  return snippetsOf(text).find(f => f.body.trim() === want && !hasSteps(text, f.from)) ?? null;
}
