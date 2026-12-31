// The reader: a book open on the desk, one spread at a time.
//
// What is in the page at any moment is the spread being read and a handful of entries
// either side of it, already laid out so turning is instant. Everything else is nothing
// at all. The rest of the book is only ever counted: a quiet pass, one note per idle
// moment, lays each note out off screen, writes down how many pages it took and where
// each heading fell, and throws the layout away. That is what lets the corner say
// "343 of 842" without the whole book having been drawn.

import { outline, sketch } from '../core/sketch.ts';
import { Platform, ItemView, Keymap, MarkdownRenderer, Menu, Notice, Scope, TFile, setIcon, type MenuItem, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { toMarkdown, type Color } from '../core/anchors.ts';
import { buildBook, filesUnder, isExcluded, readingOrder, withParts, type Book, type BookNode, type Entry } from '../core/book.ts';
import { PART_LIMITS, inheritedFold, parsePartId, partId, partOfHeading, splitNote, type NotePart } from '../core/parts.ts';
import { baseKey, keyOf, type KeyedHeading } from '../core/headings.ts';
import { assignMaps, parseCanvas, type Canvas } from '../core/maps.ts';
import { basename, parseName } from '../core/names.ts';
import { PageMap, type Pos } from '../core/pages.ts';
import { addStats, fileStats, isDone, reconcileHeadings, reconcileOrphans, setHeadings, type Progress, type Stats } from '../core/progress.ts';
import { Annotator, bodyText, wrap } from './annotate.ts';
import { FeedbackModal } from './feedback.ts';
import { AskBar, applyAskMarks, sparkIcon } from './ask.ts';
import { labelOf as skillLabel } from '../core/market/skills.ts';
import { bookmarkId, inPart, keyPart, labelOf, pageKey, type Bookmark } from '../core/bookmarks.ts';
import { Marks } from './marks.ts';
import { askForName } from './name.ts';
import { buildMapFlow, drawMap, type MapInfo } from './canvasmap.ts';
import { Contents } from './contents.ts';
import { Find } from './find.ts';
import { onDesktop } from '../core/claude.ts';
import type { GenerateRequest, SnippetHost } from './snippets.ts';
import { anchorOf, applyFolds, destroyFlow, filledPages, measureFlow, newFlow, pageOf, pageOfBlock, renderNote, type Flow, taskState, markState, drawingsOf, labelOfDrawing } from './flow.ts';
import { mermaidSources, turnFlowchart } from '../core/diagrams.ts';
import { TEXT_SIZES, computeGeometry, sameGeometry, type Geometry } from './geometry.ts';
import { docOf, stillness, winOf } from './win.ts';
import { canFloat, cursorInside, fitTo, pin, pinState, resizable, systemButtons, toCorner, unfit } from './float.ts';
import { coverInk } from '../core/contrast.ts';
import type { Step } from '../core/history.ts';
import { buildContents, buildCover, buildOpener, type ContentsRow, type Row, coverArt, buildBackCover } from './openers.ts';
import { svgSize, Viewer } from './viewer.ts';
import { HistoryPanel } from './history.ts';
import { voicesOf } from '../core/audio.ts';
import { Inker, inkIcon } from './ink.ts';
import { ColorModal } from './colors.ts';
import { INK_COLORS } from '../core/ink.ts';
import { isTwice } from '../core/revise.ts';
import { foldTag, isFolded, newFolds, reachOf, setRevise, toggleFold, type Folds, type ReviseScope } from '../core/folds.ts';
import type { Hit } from '../core/find.ts';

export const VIEW_TYPE = 'studybook-reader';

/** Laid-out entries kept around the one being read. */
const KEEP_FLOWS = 8;

interface Cached { v: string; pages: number; headPages: number[]; real: boolean }
export interface Anchor { id: string; local: number; block: number }

/** The rings at the spine stand out past the page by half their width: a floating window
 *  shows them whole, so it is this much wider than the page it holds (in page pixels). */
const FLOAT_RINGS = 20;
/** Narrower than this, the bar keeps only Ask, the page and ⋯ (matches styles.css). */
const NARROW_BAR = 300;

const idle = () => new Promise<void>(resolve => {
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(() => resolve(), { timeout: 400 }); else window.setTimeout(resolve, 24);
});

export class ReaderView extends ItemView {
  root = '';
  book: Book | null = null;
  entries: Entry[] = [];
  map = new PageMap([1]);
  pos: Pos = { entry: 0, local: 0 };
  geo: Geometry | null = null;
  counted = false;

  private target: string | undefined;
  private entryIndex = new Map<string, number>();
  private flows = new Map<string, Flow>();
  /** The notes of this book read in parts (core/parts.ts), by path. */
  private parts = new Map<string, NotePart[]>();
  private measures = new Map<string, Cached>();
  /** Which headings are folded away, and whether the whole book is in revise mode. */
  folds: Folds = newFolds();
  private canvases = new Map<string, Canvas & { mtime: number }>();
  private measureSig = '';
  private generation = 0;
  private measureGen = 0;

  private deskEl!: HTMLElement;
  private spreadEl!: HTMLElement;
  private sizerEl!: HTMLElement;
  private stashEl!: HTMLElement;
  private pageText!: HTMLElement;
  private pageFill!: HTMLElement;
  private fullBtn!: HTMLElement;
  /** Set while this book is being read in a floating window: this tab waits, saying so. */
  away = false;
  private awayEl: HTMLElement | null = null;
  /** The shape the floating window was last held to, so it is only told again on a change. */
  private fitted = 0;
  /** A place to open on, handed over by the reader the book was floated from. */
  private openAt: Anchor | undefined;
  /** Whether a window of its own is being kept over other applications. */
  private pinned = false;
  /** Set while the reader is in a window of its own: undoes everything that was done to
   *  make it one, for when it is moved back into the main window. */
  private undoFloat: (() => void) | null = null;
  /** The hairline at the top of a floating window: its own, since Obsidian's is hidden. */
  private gripName: HTMLElement | null = null;
  private gripPin: HTMLElement | null = null;
  private reviseBtn!: HTMLElement;
  private markerBtn!: HTMLElement;
  private fsPath: HTMLElement[] = [];
  private nativeFs = false;
  private scrubThumb!: HTMLElement;
  private scrubTip!: HTMLElement;
  private prevBtn!: HTMLElement;
  private nextBtn!: HTMLElement;
  contents!: Contents;
  find!: Find;
  marks!: Marks;
  annotator!: Annotator;
  askbar!: AskBar;
  /** Every version of the note in front, and the way back to one. */
  historyPanel!: HistoryPanel;
  private lensEl!: HTMLElement;
  private lens = { s: 1, x: 0, y: 0 };
  /** On a phone held upright: which page of the spread is in view, 0 left, 1 right. */
  private side: 0 | 1 = 0;
  private placeFrame = 0;
  private followTimer = 0;
  askBtn!: HTMLElement;
  inker!: Inker;
  private toolMenu!: HTMLElement;
  private accentIndex = new Map<string, string>();
  /** The other way round: which folder a colour class stands for. */
  private accentFolders = new Map<string, string>();

  private timers: Record<string, [Window, number]> = {};
  /** How far the book was moved to sit centred while closed, to slide from on opening. */
  private lastShift: number | null = null;
  private wheelAcc = 0;
  private lastWheel = 0;
  private wheelLocked = false;
  private wheelLast = 0;
  private wheelPeak = 0;
  private wheelFaded = false;

  constructor(leaf: WorkspaceLeaf, readonly plugin: StudyBookPlugin) {
    super(leaf);
    this.navigation = true;
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return this.book?.title || 'StudyBook'; }
  getIcon() { return 'book-open'; }

  getState() {
    return { root: this.root };
  }

  async setState(state: unknown, result: ViewStateResult) {
    const s = (state || {}) as { root?: string; target?: string; at?: Anchor };
    const root = typeof s.root === 'string' ? s.root : '';
    this.target = s.target;
    // The place another reader was at, to open on: the paragraph, not the page number,
    // because this reader's pages are another size and every page number differs.
    this.openAt = s.at && typeof s.at.id === 'string' ? s.at : undefined;
    if (root !== this.root || !this.book) {
      // Another book in this same tab: the one being left remembers its place, and
      // nothing laid out for it (whose ids, like the cover's, the new book shares) stays.
      if (this.book) {
        this.savePosition();
        this.finishTurn();
        this.annotator.closeCard();
        this.annotator.setMode(null);
        this.inker.setTool(null);
        this.measureGen++;
        for (const f of this.flows.values()) destroyFlow(f);
        this.flows.clear();
        this.measureSig = '';
        this.pos = { entry: 0, local: 0 };
      }
      this.root = root;
      if (this.undoFloat) this.plugin.floating(root);
      await this.loadBook();
    } else if (this.openAt) {
      await this.openOn(this.openAt);
    } else if (this.target) {
      await this.goToPath(this.target);
      this.target = undefined;
    }
    await super.setState(state, result);
  }

  // ── building the view ───────────────────────────────────────────────────

  async onOpen() {
    const c = this.contentEl;
    c.empty();
    c.addClass('sb-root');
    this.deskEl = c.createDiv({ cls: 'sb-desk' });
    // The lens: a magnifying glass over the laid-out book. Pinching or double-tapping on a
    // phone moves it, and nothing under it is laid out again, so every line stays exactly
    // where it was; only how large it is shown changes.
    this.lensEl = this.deskEl.createDiv({ cls: 'sb-lens' });
    this.spreadEl = this.lensEl.createDiv({ cls: 'sb-spread' });
    this.sizerEl = this.deskEl.createDiv({ cls: 'sb-desk-sizer' });
    this.stashEl = c.createDiv({ cls: 'sb-stash', attr: { 'aria-hidden': 'true' } });

    this.buildToolbar();

    this.buildScrubber();
    this.contents = new Contents(this, c);
    this.find = new Find(this, c);
    this.marks = new Marks(this, c);
    this.annotator = new Annotator(this, c, this.spreadEl);
    this.askbar = new AskBar(this, c);
    this.historyPanel = new HistoryPanel(this, c);
    this.inker = new Inker(this, this.deskEl, this.spreadEl);

    this.addAction('pencil', 'Edit this note beside the book', () => this.openNote(true));
    this.addAction('file-text', 'Open this note', () => this.openNote(false));

    // Where the reader is read decides what it looks like: asked now, and again whenever
    // Obsidian moves it to another window (which it does to every new floating window).
    this.checkWindow();
    this.register(this.contentEl.onWindowMigrated(() => { this.watchSize(); this.checkWindow(); }));

    this.spreadEl.addEventListener('click', e => this.onClick(e));
    this.spreadEl.addEventListener('contextmenu', e => this.pageMenu(e));
    this.spreadEl.addEventListener('mouseover', e => this.onHover(e));
    this.spreadEl.addEventListener('mouseleave', () => this.point(null));
    // Captured, so a diagram's own wheel-zoom does not swallow the page turn.
    this.deskEl.addEventListener('wheel', e => this.onWheel(e), { passive: false, capture: true });
    this.listenForSwipes();

    this.scope = new Scope(this.app.scope);
    const key = (mods: Array<'Shift'>, k: string, fn: () => void) =>
      this.scope!.register(mods, k, evt => {
        if ((evt.target as HTMLElement)?.closest?.('input, textarea, [contenteditable]')) return true;
        fn();
        return false;
      });
    for (const k of ['ArrowRight', 'ArrowDown', 'PageDown', ' ']) key([], k, () => this.turn(1));
    for (const k of ['ArrowLeft', 'ArrowUp', 'PageUp']) key([], k, () => this.turn(-1));
    key(['Shift'], ' ', () => this.turn(-1));
    key([], 'Home', () => this.show({ entry: 0, local: 0 }));
    key([], 'End', () => this.show(this.map.fromGlobal(this.map.total - 1)));
    key([], 'Escape', () => {
      // A diagram open over the book takes the key first, and takes it alone: one press
      // closes the drawing, the next one leaves full screen.
      if (this.doc.querySelector('.modal-container')) return;
      if (this.marks.escape()) return;
      if (this.askbar.open) { this.askbar.close(); return; }
      if (this.find.close() || this.closeToolMenu() || this.annotator.closeCard() || this.contents.dismiss() || this.annotator.setMode(null)) return;
      if (this.inker.tool) { this.inker.setTool(null); return; }
      if (this.isFullscreen()) this.setFullscreen(false);
    });
    // Esc puts any tool down, wherever focus happens to be, unless it is in a text box: a
    // highlighter or a pen left on by accident is the thing Esc must always undo.
    this.registerDomEvent(this.doc, 'keydown', (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, [contenteditable="true"]')) return;
      if (!this.annotator?.mode && !this.inker?.tool) return;
      // Only the book being looked at: another reader in another tab keeps its tool.
      const active = this.app.workspace.getActiveViewOfType(ReaderView);
      if (active && active !== this) return;
      this.closeToolMenu();
      this.annotator.setMode(null);
      this.inker.setTool(null);
      e.preventDefault();
      e.stopPropagation();
    }, { capture: true });
    key([], 'h', () => this.annotator.toggleMode());
    key([], 'a', () => this.inker.setTool(this.inker.tool ? null : 'arrow'));
    key([], 'e', () => this.inker.setTool(this.inker.tool === 'eraser' ? null : 'eraser'));
    // Undo and redo for everything done to the book, whatever tool is in hand; in a box
    // being typed into they are that box's own.
    const typing = (evt: KeyboardEvent) => !!(evt.target as HTMLElement)?.closest?.('input, textarea, [contenteditable]');
    this.scope.register(['Mod'], 'z', evt => { if (typing(evt)) return true; void this.plugin.undo(); return false; });
    this.scope.register(['Mod', 'Shift'], 'z', evt => { if (typing(evt)) return true; void this.plugin.redo(); return false; });
    this.scope.register(['Mod'], 'y', evt => { if (typing(evt)) return true; void this.plugin.redo(); return false; });
    key([], 'f', () => this.toggleFullscreen());
    key([], 'r', () => this.toggleRevise());
    key([], '/', () => this.find.open());
    // Cmd+F is the key the hand already knows, so it is taken from Obsidian's own find
    // while a book is the thing being read. It goes through the view's own scope, not a
    // listener of ours: Obsidian's keymap takes the key off the window before any listener
    // on the document would see it, and the scope is what it asks.
    this.scope.register(['Mod'], 'f', evt => {
      const t = evt.target as HTMLElement | null;
      // Pressed again while searching, it selects what was typed, the way a browser does.
      if (t?.closest?.('.sb-find')) { this.find.open(); return false; }
      if (typing(evt)) return true;
      this.find.open();
      return false;
    });
    this.registerDomEvent(this.doc, 'fullscreenchange', () => {
      // Esc in a full-screen window ends full screen before StudyBook hears it.
      if (!this.doc.fullscreenElement && this.nativeFs) { this.nativeFs = false; this.setFullscreen(false); }
    });

    this.watchSize();
    this.register(() => this.sizeWatch?.disconnect());
  }

  async onClose() {
    // The page this book was left on, saved now rather than in a moment that never comes.
    this.savePosition();
    if (this.undoFloat) {
      const at = this.here();
      this.undoFloat();
      this.undoFloat = null;
      this.plugin.floatClosed(this.root, at);
    }
    if (this.isFullscreen() || this.doc.body.hasClass('sb-fs-fade')) this.leaveNow();
    this.generation++;
    this.measureGen++;
    for (const f of this.flows.values()) destroyFlow(f);
    this.flows.clear();
    for (const [w, t] of Object.values(this.timers)) w.clearTimeout(t);
  }

  /**
   * The desk watched for changes of size, by an observer of the window the book is in now.
   * One made by the main window says nothing about an element that has moved into a
   * floating window, so it is made again whenever the book changes window.
   */
  private sizeWatch: ResizeObserver | null = null;
  private watchSize() {
    this.sizeWatch?.disconnect();
    const RO = (this.win as Window & typeof globalThis).ResizeObserver ?? ResizeObserver;
    this.sizeWatch = new RO(() => {
      // The floating book follows its window as it is dragged, frame by frame; the full
      // laying out waits until the dragging stops.
      if (this.undoFloat && this.followWindow()) { this.later('resize', 180, () => this.relayout()); return; }
      this.later('resize', 120, () => { if (!this.fsMoving) this.relayout(); });
    });
    this.sizeWatch.observe(this.deskEl);
  }

  private later(name: string, ms: number, fn: () => void) {
    // On the window the book is in: a floating book's own timers keep time while the main
    // window, hidden behind a full-screen editor, has its timers slowed to once a second.
    const was = this.timers[name];
    if (was) was[0].clearTimeout(was[1]);
    const win = this.win;
    this.timers[name] = [win, win.setTimeout(() => { delete this.timers[name]; fn(); }, ms)];
  }

  // ── the book ────────────────────────────────────────────────────────────

  /** Shown in place of the pages when the book has none: what it is, and the way out. */
  private showNothing() {
    this.spreadEl.empty();
    this.nothingEl?.remove();
    const whole = !this.root;
    const any = this.app.vault.getMarkdownFiles().length > 0;
    const box = this.deskEl.createDiv({ cls: 'sb-nothing' });
    this.nothingEl = box;
    const mark = box.createDiv({ cls: 'sb-nothing-i' });
    setIcon(mark, any ? 'book-open' : 'book-plus');
    box.createDiv({
      cls: 'sb-nothing-t',
      text: !any ? 'Nothing to read yet' : whole ? 'No notes in this vault' : 'This book has no notes yet',
    });
    box.createDiv({
      cls: 'sb-nothing-h',
      text: !any
        ? 'A book is a folder of notes. Make one and StudyBook can write the chapters for you, or start it empty and write it yourself.'
        : whole
          ? 'Every folder of notes shows up here as a book. Make one to start.'
          : 'Put a note in this folder, or make a new book and let StudyBook lay the chapters out.',
    });
    const acts = box.createDiv({ cls: 'sb-nothing-acts' });
    const make = acts.createEl('button', { cls: 'sb-nothing-btn is-primary', text: 'Make a book', attr: { type: 'button' } });
    make.onclick = () => this.plugin.newBook(this.root);
    if (!whole) {
      const add = acts.createEl('button', { cls: 'sb-nothing-btn', text: 'Add the first note', attr: { type: 'button' } });
      add.onclick = () => void this.plugin.addNote(this.root);
    }
    const open = acts.createEl('button', { cls: 'sb-nothing-btn', text: 'Open the library', attr: { type: 'button' } });
    open.onclick = () => void this.plugin.openLibrary();
  }

  private nothingEl: HTMLElement | null = null;

  private async loadBook(keep?: { id: string; local: number; block?: number }) {
    const gen = ++this.generation;
    // A count of the old book's pages is no use for the new one.
    this.measureGen++;
    const conf = this.plugin.book(this.root);
    const s = this.plugin.data.settings;
    const title = this.root ? parseName(basename(this.root)).title : this.app.vault.getName();
    const config = { root: this.root, exclude: conf.exclude, alwaysSkip: s.alwaysSkip, knowledge: this.plugin.knowledge.where(), order: conf.order };
    const paths = this.app.vault.getMarkdownFiles().map(f => f.path);
    const book = buildBook(paths, config, title);
    const maps = assignMaps(await this.readCanvases(config), book);
    if (gen !== this.generation) return;
    const parts = await this.partsOf(book);
    if (gen !== this.generation) return;
    this.book = book;
    this.parts = parts;
    this.entries = withParts(readingOrder(book, maps), p => parts.get(p));
    this.entryIndex = new Map(this.entries.map((e, i) => [e.id, i]));
    // The page map has to describe these entries before anything can draw again.
    this.rebuildMap();
    this.pos = this.map.clamp(this.pos);
    for (const [id, f] of [...this.flows]) {
      if (!this.entryIndex.has(id)) { destroyFlow(f); this.flows.delete(id); }
    }
    (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();

    this.contents.updateDock();
    const geo = this.computeGeo();
    if (geo) this.applyGeo(geo);

    const want = keep || conf.position;
    let pos: Pos = { entry: 0, local: 0 };
    if (want) {
      const i = this.nearestEntry(want.id);
      const same = i === this.entryIndex.get(want.id);
      pos = { entry: i, local: same ? want.local : 0 };
      const block = same && 'block' in want ? want.block : undefined;
      // The page inside a note only means something once the note is laid out. The block
      // that was at the top of the page is what is looked for, because the page it is on
      // moves when the window, the font or the note itself has changed since.
      if ((pos.local > 0 || (block ?? 0) > 0) && this.geo) {
        await this.ensureFlow(pos.entry);
        const f = this.flows.get(want.id);
        if (block !== undefined && block >= 0 && f?.rendered) pos.local = pageOfBlock(f, block, this.geo.pageW);
      }
    }
    if (gen !== this.generation) return;
    this.rebuildMap();
    this.pos = this.map.clamp(pos);
    this.renderSpread();

    if (this.openAt) {
      await this.openOn(this.openAt);
    } else if (this.target) {
      await this.goToPath(this.target, undefined, false);
      this.target = undefined;
    }
    this.contents.rebuild();
    void this.indexAll(gen);
  }

  /** The notes long enough to be read in parts, and their parts. A note's size on disk is
   *  never less than its length in characters, so a smaller note is not even read. */
  private async partsOf(book: Book): Promise<Map<string, NotePart[]>> {
    const out = new Map<string, NotePart[]>();
    for (const node of book.files) {
      const file = this.app.vault.getFileByPath(node.path);
      if (!file || file.stat.size <= PART_LIMITS.above) continue;
      const text = await this.plugin.knowledge.text(file);
      const parts = splitNote(text, this.plugin.index.put(file, text));
      if (parts.length > 1) out.set(node.path, parts);
    }
    return out;
  }

  /** How long an entry's text is, in bytes on disk: what page counts are estimated from. */
  private sizeOf(e: Entry): number {
    if (e.kind !== 'file') return 0;
    const size = this.app.vault.getFileByPath(e.node.path)?.stat.size || 0;
    if (!e.part) return size;
    const length = e.part.count > 1 ? this.parts.get(e.node.path)?.at(-1)?.to || 1 : 1;
    return Math.round((e.part.to - e.part.from) * size / length);
  }

  /** Every entry a note is read as: one, or one per part. */
  private entriesOf(path: string): number[] {
    const first = this.entryIndex.get(path);
    if (first === undefined) return [];
    const out = [first];
    for (let i = first + 1; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (e.kind !== 'file' || e.node.path !== path || !e.part) break;
      out.push(i);
    }
    return out;
  }

  /** The entry a note's heading is read in: the note itself, or the part holding it. */
  private entryOfHeading(path: string, index: number): number | undefined {
    const parts = this.parts.get(path);
    return this.entryIndex.get(parts ? partId(path, partOfHeading(parts, index)) : path);
  }

  /** The page a heading is on within its entry, once that entry has been measured. */
  private headPage(path: string, index: number): number | undefined {
    const i = this.entryOfHeading(path, index);
    const p = i === undefined ? undefined : this.measures.get(this.entries[i].id)?.headPages[index];
    return p === undefined || p < 0 ? undefined : p;
  }

  /** The flows drawn from a note, every part of it. */
  private flowsOf(path: string): Flow[] {
    return [...this.flows.values()].filter(f => parsePartId(f.id).path === path);
  }

  private async readCanvases(config: { exclude: string[]; alwaysSkip: string[] }): Promise<Canvas[]> {
    const files = this.app.vault.getFiles().filter(f => f.extension === 'canvas' && !isExcluded(f.path, config));
    const out: Canvas[] = [];
    for (const f of files) {
      const have = this.canvases.get(f.path);
      if (have && have.mtime === f.stat.mtime) { out.push(have); continue; }
      const c = parseCanvas(f.path, await this.app.vault.cachedRead(f));
      if (!c) continue;
      const withTime = { ...c, mtime: f.stat.mtime };
      this.canvases.set(f.path, withTime);
      out.push(withTime);
    }
    return out;
  }

  // An entry that has gone (deleted, left out) is replaced by the one before it.
  private nearestEntry(id: string): number {
    const exact = this.entryIndex.get(id);
    if (exact !== undefined) return exact;
    // A part that is not there any more, the note having been cut differently or not at
    // all: the nearest part before it, which is at least the note itself.
    const asPart = parsePartId(id);
    for (let k = asPart.index - 1; k >= 0; k--) {
      const at = this.entryIndex.get(partId(asPart.path, k));
      if (at !== undefined) return at;
    }
    const path = asPart.path.replace(/^(folder|map):/, '');
    let best = 0;
    this.entries.forEach((e, i) => {
      const p = e.kind === 'file' || e.kind === 'opener' ? e.node.path : '';
      if (p && p.localeCompare(path, undefined, { numeric: true }) <= 0) best = i;
    });
    return best;
  }

  // Every note's headings, then progress made to agree with the vault as it is now:
  // headings reworded and notes renamed while Obsidian was closed. Then the page count.
  private async indexAll(gen: number) {
    if (!this.book) return;
    let n = 0;
    for (const node of this.book.files) {
      if (gen !== this.generation) return;
      const file = this.app.vault.getFileByPath(node.path);
      if (file) await this.plugin.index.get(file);
      if (++n % 50 === 0) { this.contents.refreshSoon(); await idle(); }
    }
    if (gen !== this.generation) return;

    const progress = this.plugin.data.progress;
    const existing = new Map(this.book.files.map(f => [f.path, this.plugin.index.peek(f.path) || []]));
    let changed = false;
    for (const [path, hs] of existing) if (progress[path] && reconcileHeadings(progress, path, hs)) changed = true;
    // Only progress whose note is in this book, or in no folder at all any more, takes part:
    // a note that lives outside this book is not an orphan.
    const scope: Progress = {};
    for (const p of Object.keys(progress)) {
      if (existing.has(p) || !this.app.vault.getFileByPath(p)) scope[p] = progress[p];
    }
    const { moved } = reconcileOrphans(scope, existing);
    const notes = this.plugin.data.annotations;
    for (const [from, to] of moved) {
      progress[to] = scope[to];
      delete progress[from];
      // Highlights belong to the same note, so they go where its progress went.
      if (notes[from] && !notes[to]) { notes[to] = notes[from]; delete notes[from]; }
      changed = true;
    }
    if (changed) this.plugin.save();

    this.progressChanged();
    void this.countPages();
  }

  // ── what an entry is called, and its colour ─────────────────────────────

  titleOf(e: Entry): string {
    if (e.kind === 'cover' || e.kind === 'back') return this.book?.title || '';
    if (e.kind === 'map') return `${e.node ? e.node.title : this.book?.title || ''} map`;
    if (e.kind === 'contents') return 'Contents';
    return e.node.title;
  }

  // The band names the notebook, never the topic: the book itself when a folder is read
  // as a book, and the chapter's folder when the whole vault is.
  private bandOf(e: Entry): string {
    if (e.kind === 'cover' || e.kind === 'back') return '';
    const title = this.book?.title || '';
    if (this.root || e.kind === 'contents' || !e.node) return title;
    const chapter = e.node.chapter >= 0 ? this.book!.chapters[e.node.chapter] : null;
    return chapter ? chapter.title : title;
  }

  // Everything in a book takes the book's colour. A folder opened as a book is one book;
  // the whole vault is a shelf of them, so each chapter there takes its own folder's.
  private folderOf(n: BookNode | null): string | null {
    if (this.root) return this.root;
    if (!n) return null;
    const chapter = n.chapter >= 0 ? this.book?.chapters[n.chapter] : null;
    return chapter ? chapter.path : null;
  }

  accentOf(e: Entry | BookNode): string {
    // The cover and the contents are the book's own: its colour, or none for the vault.
    const folder = 'id' in e
      ? (e.kind === 'cover' || e.kind === 'contents' || e.kind === 'back' ? (this.root || null) : this.folderOf(e.node))
      : this.folderOf(e);
    if (folder === null) return 'sb-a-none';
    // Named after the folder itself, so two books open in two tabs never share a class
    // (and so never take each other's colour).
    let cls = this.accentIndex.get(folder);
    if (cls === undefined) {
      cls = `sb-ak-${folderKey(folder)}`;
      this.accentIndex.set(folder, cls);
      this.accentFolders.set(cls, folder);
    }
    return cls;
  }

  /**
   * A folder's colour as the three properties everything downstream reads. A plugin has no
   * business adding a stylesheet, so each element that wears the class carries the colour
   * itself and the cascade does the rest.
   */
  accentVars(cls: string): Record<string, string> | null {
    const folder = this.accentFolders.get(cls);
    if (folder === undefined) return null;
    const hex = this.plugin.colorOf(folder);
    return {
      '--sb-a-light': hex,
      // The book's name on its cover, in a tint or a shade of its own colour, whichever
      // reads best on it.
      '--sb-a-dark': `color-mix(in srgb, ${hex} 60%, white)`,
      '--sb-cover-ink': coverInk(hex).css,
    };
  }

  /** The class that names a folder's colour, and the colour, both put on an element. */
  paintAccent(el: HTMLElement, e: Entry | BookNode | null): string {
    const cls = e ? this.accentOf(e) : 'sb-a-none';
    el.addClass(cls);
    const vars = this.accentVars(cls);
    if (vars) el.setCssProps(vars);
    return cls;
  }

  /** A book's colour was chosen: every page, band and heading takes it at once. */
  colorsChanged() {
    for (const el of Array.from(this.contentEl.querySelectorAll<HTMLElement>('[class*="sb-ak-"]'))) {
      const cls = Array.from(el.classList).find(c => c.startsWith('sb-ak-'));
      const vars = cls ? this.accentVars(cls) : null;
      if (vars) el.setCssProps(vars);
    }
  }

  pickColor() {
    const folder = this.root || this.folderOf(this.entries[this.pos.entry] && 'node' in this.entries[this.pos.entry] ? (this.entries[this.pos.entry] as { node: BookNode | null }).node : null);
    if (!folder) { new Notice('Open a chapter to choose its colour.'); return; }
    const name = parseName(basename(folder)).title;
    new ColorModal(this.app, name, this.plugin.colorOf(folder), !!this.plugin.data.colors[folder], hex => this.plugin.setColor(folder, hex)).open();
  }

  // ── geometry ────────────────────────────────────────────────────────────

  /** The window this reader is in: its own when the book is read in a floating window.
   *  Movement, the size of the screen and a pointer being dragged all belong to it. */
  get win(): Window {
    return this.contentEl.win;
  }

  /** The page this reader's own elements are in, which is not the main one when the book
   *  is read in a floating window of its own. */
  get doc(): Document {
    return this.contentEl.doc;
  }

  /** Whether this reader is the one in a window of its own. */
  get ownWindow(): boolean {
    return this.win !== window;
  }

  private computeGeo(): Geometry | null {
    const r = this.deskEl?.getBoundingClientRect();
    if (!r || r.width < 80 || r.height < 80) return null;
    const st = this.plugin.data.settings;
    // A window of its own beside the work is read the way a phone reads the book: the open
    // spread laid out whole, looked at a page at a time (see `upright`), so the notebook
    // moves across to its other page and the spiral goes with it, rather than a single
    // page pretending to be a book.
    // Beside the Ask panel a book is one page, read large, and two again when it is closed.
    const layout = this.presenting || this.undoFloat ? 'double' : this.plugin.besideAsk() ? 'single' : st.layout;
    return computeGeometry(r.width, r.height, { layout, justify: st.justify, zoom: st.zoom ?? 1, text: st.textSize ?? 18, phone: st.phone ?? 'book', onPhone: onPhone(), reserve: this.navBarCover() });
  }

  private applyGeo(g: Geometry) {
    const moved = !sameGeometry(this.geo, g);
    this.geo = g;
    // A window small enough to stand beside the work has room for the book and little
    // else: the bar loses what is not needed to read, and the page keeps the rest.
    this.contentEl.toggleClass('sb-mini', !!this.undoFloat || this.contentEl.clientWidth < 560);
    if (this.undoFloat && g.double) {
      // One page and the rings at its spine: the shape the floating window is held to.
      const ratio = (g.pageW + FLOAT_RINGS) / g.pageH;
      if (Math.abs(ratio - this.fitted) > 0.001) { this.fitted = ratio; fitTo(this.win, ratio); }
    }
    // A kept piece was cut to the sizes the book had, so a real change of shape lets it go.
    // Laying a part of a note out comes through here too, with the same shape, and that
    // must not shut a bookmark that is in the middle of being opened.
    if (moved) this.marks?.geoChanged();
    const st = this.contentEl.style;
    st.setProperty('--sb-font', `${g.font}px`);
    st.setProperty('--sb-col-w', `${g.colW}px`);
    st.setProperty('--sb-col-h', `${g.colH}px`);
    st.setProperty('--sb-margin', `${g.margin}px`);
    st.setProperty('--sb-page-w', `${g.pageW}px`);
    st.setProperty('--sb-page-h', `${g.pageH}px`);
    st.setProperty('--sb-band', `${g.band}px`);
    st.setProperty('--sb-foot', `${g.foot}px`);
    const s = this.plugin.data.settings;
    const look = this.plugin.lookOf(this.root);
    this.contentEl.toggleClass('sb-hang', g.hang);
    this.contentEl.toggleClass('sb-justify', s.justify);
    this.contentEl.toggleClass('sb-font-serif', look.font === 'serif');
    this.contentEl.toggleClass('sb-font-hand', look.font === 'hand');
    this.contentEl.toggleClass('sb-spiral-bound', look.binding !== 'normal');
    this.contentEl.toggleClass('sb-double', g.double);
    const sig = `${g.sig}-${look.font}`;
    if (sig !== this.measureSig) {
      this.measureSig = sig;
      this.loadCache();
    }
  }

  // The pane changed size, or the text did. Come back to the same paragraph, not the same
  // page number, because every page number just moved.
  relayout() {
    this.checkWindow();
    // A floating book is laid out several times as it arrives (in the main window, then
    // in its own, then again once the window takes the page's shape), and the glass has to
    // be put on the page for the last of them, not for whichever it was placed for first.
    if (this.undoFloat) this.later('floatsettle', 260, () => this.settleFloat());
    this.win.requestAnimationFrame(() => this.lensForLayout());
    // The button that asks about the chapter is there only when there is a CLI to ask.
    this.contentEl.toggleClass('sb-can-ask', AskBar.possible() && this.plugin.data.settings.ask.enabled);
    // The sidebar first: whether it sits beside the book decides how wide the desk is.
    this.contents.updateDock();
    const g = this.computeGeo();
    if (!g || !this.book) return;
    const before = this.geo;
    const s = this.plugin.data.settings;
    // Size, zoom and one page or two only change how large the pages are shown; the pages
    // themselves stay exactly as they were.
    const sameText = before && before.sig === g.sig && this.measureSig === `${g.sig}-${this.plugin.lookOf(this.root).font}` &&
      this.contentEl.hasClass('sb-justify') === s.justify;
    if (sameText) {
      this.applyGeo(g);
      this.renderSpread();
      return;
    }
    const anchor = this.captureAnchor();
    this.applyGeo(g);
    for (const [id, f] of [...this.flows]) {
      const e = this.entries[this.entryIndex.get(id) ?? -1];
      // A map is drawn for its page size, so it is drawn again rather than reflowed.
      if (e?.kind === 'map') { destroyFlow(f); this.flows.delete(id); }
      else if (f.rendered) this.remeasure(f, false);
    }
    this.rebuildMap();
    if (anchor) this.restoreAnchor(anchor);
    this.renderSpread();
    void this.countPages();
  }

  // True only when every page of this spread is a note page that is known to be empty.
  // A cover, an opener or a note that is not laid out yet is never skipped: a page is
  // passed over only when the reader can see for itself that there is nothing on it.
  private blankSpread(pos: Pos): boolean {
    const g = this.geo;
    if (!g) return false;
    const slots = this.map.spread(pos, g.double);
    if (!slots.length) return false;
    for (const sl of slots) {
      const e = this.entries[sl.entry];
      if (!e || e.kind !== 'file') return false;
      const f = this.flows.get(e.id);
      if (!f?.rendered || f.version !== this.versionOf(e)) return false;
      const filled = filledPages(f, g.pageW);
      for (let p = sl.local; p < sl.local + sl.pages; p++) if (filled.has(p)) return false;
    }
    return true;
  }

  private captureAnchor(): Anchor | null {
    const e = this.entries[this.pos.entry];
    if (!e || !this.geo) return null;
    const f = this.flows.get(e.id);
    if (!f?.rendered) return { id: e.id, local: this.pos.local, block: -1 };
    return { id: e.id, local: this.pos.local, block: anchorOf(f, this.pos.local, this.geo.pageW) };
  }

  /** Where this reader is, as another reader can find it again: the note, and the block
   *  of it at the top of the page. */
  here(): Anchor | null {
    return this.captureAnchor();
  }

  /** Open on a place another reader was at. Its note is laid out first, because which of
   *  this reader's pages a block falls on is only known once it has been. */
  private async openOn(at: Anchor) {
    this.openAt = undefined;
    const entry = this.entryIndex.get(at.id);
    if (entry === undefined || !this.geo) return;
    const gen = this.generation;
    await this.ensureFlow(entry);
    if (gen !== this.generation) return;
    this.rebuildMap();
    this.restoreAnchor(at);
    this.renderSpread();
    this.settleFloat();
  }

  private restoreAnchor(a: Anchor) {
    const entry = this.entryIndex.get(a.id);
    if (entry === undefined || !this.geo) return;
    const f = this.flows.get(a.id);
    const local = a.block >= 0 && f?.rendered ? pageOfBlock(f, a.block, this.geo.pageW) : a.local;
    this.pos = this.map.clamp({ entry, local });
  }

  // ── page counts ─────────────────────────────────────────────────────────

  private versionOf(e: Entry): string {
    if (e.kind === 'cover') return `c${this.book?.chapters.length}:${this.book?.nodes.length}`;
    if (e.kind === 'opener') return `o${e.node.children.length}:${e.node.children.map(c => c.title).join('|').length}`;
    if (e.kind === 'map') return `m${this.app.vault.getFileByPath(e.canvas)?.stat.mtime}@${this.geo?.sig}`;
    if (e.kind === 'contents') return `t${this.book?.nodes.length}:${this.book?.files.length}`;
    if (e.kind === 'back') return 'b1';
    const f = this.app.vault.getFileByPath(e.node.path);
    // Folded pages are not the same pages, so how this note is folded is part of its
    // version: an unfolded note tags as "" and keeps the count it already had.
    // The records a note lays in are part of what is on its pages, so a record written
    // this morning makes the pages it is on new pages, counted again.
    return f ? `f${f.stat.mtime}${this.plugin.knowledge.stamp(e.node.path)}${foldTag(this.folds, e.node.path, this.headingsOf(e.node.path).map(h => h.key), k => isDone(this.plugin.data.progress, e.node.path, k))}` : 'gone';
  }

  private rebuildMap() {
    // A note's pages grow with its length, plus a fixed part for starting on a fresh page
    // and ending part way down one. Fitted to the notes measured so far (a straight line,
    // least squares), that predicts the rest far better than one characters-per-page ratio.
    const xs: number[] = [], ys: number[] = [];
    for (const e of this.entries) {
      if (e.kind !== 'file') continue;
      const c = this.measures.get(e.id);
      const f = this.app.vault.getFileByPath(e.node.path);
      if (c && f && c.v === this.versionOf(e)) { xs.push(this.sizeOf(e)); ys.push(c.pages); }
    }
    const g = this.geo;
    const guessCpp = g ? 1450 * (g.colW * g.colH) / (560 * 760) * Math.pow(18 / g.font, 2) : 1450;
    let a = 0.6, b = 1 / guessCpp;
    if (xs.length >= 15) {
      const n = xs.length;
      const mx = xs.reduce((s, x) => s + x, 0) / n, my = ys.reduce((s, y) => s + y, 0) / n;
      let sxy = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
      if (sxx > 0 && sxy > 0) { b = sxy / sxx; a = my - b * mx; }
    }
    const rowsPerPage = g ? Math.max(6, Math.floor(g.colH / (g.font * 2)) - 9) : 12;

    const counts = this.entries.map(e => {
      const c = this.measures.get(e.id);
      if (c && c.v === this.versionOf(e)) return c.pages;
      if (e.kind === 'file') {
        // In revise mode a note is little more than its headings, so its size on disk says
        // nothing about its length. Guessing from the headings keeps the page count close
        // while the quiet count works its way through the book.
        const heads = e.part ? e.part.headTo - e.part.headFrom : this.headingsOf(e.node.path).length;
        if (this.folds.revise) return Math.max(1, Math.ceil(heads / Math.max(4, rowsPerPage)));
        return Math.max(1, Math.round(a + b * this.sizeOf(e)));
      }
      if (e.kind === 'map') return 3;
      const rows = e.kind === 'cover' || e.kind === 'back' ? 0 : e.kind === 'contents' ? this.contentsRows().length : e.node.children.length;
      return 1 + Math.floor(rows / rowsPerPage);
    });
    // Every chapter opens a fresh spread: in a folder read as a book, each of its own notes
    // and parts; in the whole vault, each folder.
    const notesToo = this.plugin.data.settings.freshNotes !== false;
    // The back cover too: on a left page with nothing after it, a book closed from behind.
    // A later part of a long note carries straight on: a new page, never a fresh spread.
    const fresh = this.entries.map(e => e.kind === 'back' || ((e.kind === 'opener' || (e.kind === 'file' && notesToo && !e.part?.index)) && e.node.depth === 1));
    this.map = new PageMap(counts, fresh);
    this.counted = this.entries.every(e => this.measures.get(e.id)?.v === this.versionOf(e));
  }

  private remeasure(f: Flow, announce = true) {
    if (!this.geo || !f.el.isConnected || !f.rendered) return;
    const m = measureFlow(f, this.geo.pageW);
    const prev = this.measures.get(f.id);
    this.measures.set(f.id, { v: f.version, pages: m.pages, headPages: m.headPages, real: true });
    this.saveCacheSoon();
    if (announce && (!prev || prev.pages !== m.pages || prev.v !== f.version)) this.later('map', 80, () => this.mapChanged());
  }

  private mapChanged() {
    this.rebuildMap();
    this.pos = this.map.clamp(this.pos);
    const toc = this.flows.get('contents');
    if (toc?.rendered) this.buildPage(this.entries[this.entryIndex.get('contents') ?? 0], toc);
    this.renderSpread();
    this.contents.refreshSoon();
  }

  // The quiet pass. One entry per idle moment; it gives way to anything else and stops
  // the moment the book or the page size changes.
  private async countPages() {
    const gen = ++this.measureGen;
    let done = 0;
    // Every tenth entry first, so the estimate for the rest is fitted to the whole book
    // rather than to its first chapter.
    const order = this.entries.map((_, i) => i).sort((x, y) => (x % 10) - (y % 10) || x - y);
    for (const i of order) {
      const g = this.geo;
      if (gen !== this.measureGen || !g) return;
      const e = this.entries[i];
      if (!e) return;
      const v = this.versionOf(e);
      if (this.measures.get(e.id)?.v === v) continue;
      const live = this.flows.get(e.id);
      if (live?.rendered && live.version === v) { this.remeasure(live, false); continue; }

      await idle();
      if (gen !== this.measureGen || this.geo?.sig !== g.sig) return;
      const f = newFlow(this.stashEl, 'measure:' + e.id, v, this.flowClass(e));
      this.paintAccent(f.el, e);
      try {
        if (e.kind === 'file') {
          const file = this.app.vault.getFileByPath(e.node.path);
          if (!file) continue;
          const text = await this.plugin.knowledge.text(file);
          await renderNote(this.app, f, file, text, this.plugin.index.put(file, text), true, e.part, this.snippetHost(file.path));
          this.applyFoldsTo(f);
        } else {
          this.buildPage(e, f);
        }
        if (gen === this.measureGen && this.geo?.sig === g.sig && !this.measures.get(e.id)?.real) {
          const m = measureFlow(f, g.pageW);
          this.measures.set(e.id, { v, pages: m.pages, headPages: m.headPages, real: false });
        }
      } finally {
        destroyFlow(f);
      }
      if (++done % 12 === 0) this.later('map', 60, () => this.mapChanged());
    }
    if (gen !== this.measureGen) return;
    this.saveCacheSoon();
    this.mapChanged();
  }

  // The number goes up whenever the page styles change what fits on a page.
  private cacheKey() { return `studybook-pages-20:${this.root}`; }

  private loadCache() {
    this.measures = new Map();
    try {
      const raw = this.app.loadLocalStorage(this.cacheKey()) as { sig: string; items: Record<string, [string, number, number[]]> } | null;
      if (raw && raw.sig === this.measureSig) {
        for (const [id, [v, pages, headPages]] of Object.entries(raw.items)) this.measures.set(id, { v, pages, headPages, real: false });
      }
    } catch { /* a cache that cannot be read is a cache that is empty */ }
  }

  private saveCacheSoon() {
    this.later('cache', 1500, () => {
      const items: Record<string, [string, number, number[]]> = {};
      for (const [id, c] of this.measures) items[id] = [c.v, c.pages, c.headPages];
      try { this.app.saveLocalStorage(this.cacheKey(), { sig: this.measureSig, items }); } catch { /* full or blocked: it is only a cache */ }
    });
  }

  // ── flows ───────────────────────────────────────────────────────────────

  private flowClass(e: Entry): string {
    const accent = this.accentOf(e);
    if (e.kind === 'file') return `markdown-rendered sb-note ${accent}`;
    if (e.kind === 'map') return `sb-opener sb-mapflow ${accent}`;
    return `${e.kind === 'cover' ? 'sb-cover' : e.kind === 'back' ? 'sb-cover sb-back' : 'sb-opener'} ${accent}`;
  }

  private async ensureFlow(i: number): Promise<Flow | null> {
    const e = this.entries[i];
    if (!e) return null;
    const began = performance.now();
    const had = this.flows.get(e.id)?.rendered;
    try {
      return await this.ensureFlowInner(i);
    } finally {
      if (!had) this.trace('laid out', { id: e.id.split('/').pop(), ms: Math.round(performance.now() - began) });
    }
  }

  private async ensureFlowInner(i: number): Promise<Flow | null> {
    const e = this.entries[i];
    if (!e) return null;
    const v = this.versionOf(e);
    const f = this.flows.get(e.id);
    if (f && f.version === v) {
      this.flows.delete(e.id);
      this.flows.set(e.id, f);
      await f.ready;
      return f;
    }
    if (f) { destroyFlow(f); this.flows.delete(e.id); }
    const flow = newFlow(this.stashEl, e.id, v, this.flowClass(e));
    this.paintAccent(flow.el, e);
    this.flows.set(e.id, flow);
    flow.ready = (async () => {
      if (e.kind === 'file') {
        const file = this.app.vault.getFileByPath(e.node.path);
        if (!file) return;
        const text = await this.plugin.knowledge.text(file);
        const headings = this.plugin.index.put(file, text);
        if (reconcileHeadings(this.plugin.data.progress, file.path, headings)) this.plugin.save();
        await renderNote(this.app, flow, file, text, headings, false, e.part, this.snippetHost(file.path));
        this.markShared(flow, file.path, headings);
        this.markStars(flow, file.path);
        taskState(flow.el, this.plugin.data.tasks[file.path]);
        this.annotator.apply(flow.el, file.path);
        applyAskMarks(flow.el, file.path, this.plugin.data.asks[file.path] || []);
        markState(flow.el, this.markedIn(file.path));
        this.inker.apply(flow.el, file.path);
        this.watch(flow);
        flow.fitted = this.fitDiagrams(flow, text);
      } else {
        this.buildPage(e, flow);
        flow.rendered = true;
      }
      this.syncChecks(flow);
      this.applyFoldsTo(flow);
      this.remeasure(flow);
    })();
    await flow.ready;
    this.evict();
    return flow;
  }

  // Every diagram at the size it reads best: its natural size, shrunk only to fit the
  // column and the page. One that would still come out small is also drawn turned the
  // other way (top-down or left-to-right), and whichever is larger is kept: a wide,
  // shallow chart usually reads better tall, using the room below it.
  private async fitDiagrams(f: Flow, text: string) {
    const g = this.geo;
    if (!g) return;
    // A folded block is hidden, and a diagram inside one may never be drawn at all. So the
    // note is unfolded while its diagrams are sized, then folded again at the end; this
    // happens before the flow is put on the desk, so nothing of it is seen.
    applyFolds(f, () => false, 'own');
    const sources = mermaidSources(text);
    const els = Array.from(f.el.querySelectorAll<HTMLElement>('.sb-body .mermaid'))
      .filter(el => !el.closest('.internal-embed, blockquote, .callout'));
    // A diagram may stand nearly as tall as a page, but leaves room for its frame (about
    // three and a half lines) and for the heading over it (about as much again): any
    // taller and it fits on no page, or strands its heading alone on the page before.
    const maxW = g.colW, maxH = Math.max(200, Math.round(g.colH - 7 * g.font));
    // A diagram may grow past its own size until its words are nearly the size of the
    // page's (nine tenths), so it reads with the text around it; the page still bounds it.
    // Growing is a rescue for a crowded diagram whose labels came out tiny, not something
    // every diagram wants: a two-box flowchart is already legible at its own size, and
    // enlarging it only makes it shout beside the text it belongs to. So how far one may
    // grow follows how much is actually drawn in it.
    const fit = (grow: number, w: number, h: number) => Math.min(grow, maxW / w, maxH / h);

    // All the drawings are waited for together, then all measured, then all placed, then
    // all cut into strips. Measuring anything after a change makes the browser lay the
    // whole note out again first, and done one diagram at a time that happened once per
    // diagram: in a note of twenty diagrams, most of the cost of opening it.
    const svgs = await Promise.all(els.map(el => waitForSvg(el)));
    const plans: Array<{ i: number; el: HTMLElement; svg: SVGSVGElement; grow: number; size: { w: number; h: number }; scale: number }> = [];
    els.forEach((el, i) => {
      const svg = svgs[i];
      if (!svg || !el.isConnected) return;
      const grow = Math.max(1, Math.min(growLimit(svg), (g.font * 0.9) / diagramFontSize(svg)));
      const size = svgSize(svg);
      plans.push({ i, el, svg, grow, size, scale: fit(grow, size.w, size.h) });
    });

    for (const p of plans) {
      // The source and the drawing are paired by their order, so a diagram is only turned
      // when every block in the note was drawn: otherwise the wrong one could be redrawn.
      // Turning a diagram upright is off until it is known how Obsidian's own renderer
      // draws one off the page: drawn hidden, it came out wrong and replaced a good one.
      const turned = TURN_DIAGRAMS && p.scale < 0.9 && sources.length === els.length && sources[p.i] ? turnFlowchart(sources[p.i]) : null;
      if (!turned) continue;
      const tmp = this.stashEl.createDiv({ cls: 'sb-flow sb-note markdown-rendered' });
      // Laid out in the column it will live in, or it is drawn to a width it will never
      // have and comes out the wrong size.
      tmp.style.width = `${g.colW}px`;
      await MarkdownRenderer.render(this.app, '```mermaid\n' + turned + '\n```', tmp, f.path || '', f.component);
      const alt = tmp.querySelector<HTMLElement>('.mermaid');
      const altSvg = alt ? await waitForSvg(alt) : null;
      if (alt && altSvg && p.el.isConnected) {
        const altSize = svgSize(altSvg);
        const altScale = fit(p.grow, altSize.w, altSize.h);
        // Any real gain is taken: a diagram turned the other way is still the same
        // diagram, and larger type is what makes it readable. But a drawing that came
        // out far smaller than the one it would replace was not drawn properly, whatever
        // its scale says, and the one already on the page is kept.
        const area = (w: number, h: number, k: number) => w * h * k * k;
        const sound = altSize.w > 60 && altSize.h > 60
          && area(altSize.w, altSize.h, altScale) > area(p.size.w, p.size.h, p.scale) * 0.6;
        if (sound && altScale > p.scale * 1.1) {
          p.el.replaceWith(alt);
          Object.assign(p, { el: alt, svg: altSvg, size: altSize, scale: altScale });
        }
      }
      tmp.remove();
    }

    // Obsidian keeps its drawing live: a pan-and-zoom of its own rewrites the drawing's
    // view whenever its box changes size, and it is redrawn when the box's width
    // changes. Sized here, it would be resized there, and come out tiny. So the page
    // shows a copy of the finished drawing, sized for the page and left alone; the live
    // one is kept, hidden, for Obsidian.
    const hand = this.contentEl.hasClass('sb-font-hand'), drawn: SVGSVGElement[] = [];
    const place = (p: (typeof plans)[number], k: number) => {
      const { el, svg, size } = p;
      const copy = detachedCopy(svg, `sb${p.i}`);
      const w = Math.round(size.w * k), h = Math.round(size.h * k);
      copy.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`);
      copy.setAttribute('width', String(w));
      copy.setAttribute('height', String(h));
      for (const [prop, v] of [['width', `${w}px`], ['height', `${h}px`], ['max-width', 'none'], ['max-height', 'none']]) {
        copy.style.setProperty(prop, v, 'important');
      }
      el.querySelector(':scope > .sb-diagram')?.remove();
      el.removeClass('is-sliced');
      el.removeClass('sb-may-break');
      const holder = el.createDiv({ cls: 'sb-diagram' });
      holder.appendChild(copy);
      if (hand) drawn.push(copy);
      return { holder, copy, w, h };
    };
    // A diagram with clean places to cut (between its rows) may run on from one page to
    // the next like text, so it starts where the text above it ends and need not shrink
    // to fit one page: it is drawn as large as the width allows, then cut into strips.
    const room = Math.max(160, Math.round(g.colH - 3.5 * g.font));
    const laid = plans.map(p => {
      p.el.addClass('sb-fitted', 'sb-own');
      const full = Math.min(p.grow, maxW / p.size.w);
      const tall = p.size.h * full > g.colH * 0.3;
      return { p, full, tall, placed: place(p, tall ? full : p.scale) };
    });
    pencil(drawn.splice(0));
    const strips = laid.map(x => (x.tall ? stripsOf(x.placed.copy, x.placed.h, Math.round(g.colH * 0.12)) : null));
    laid.forEach((x, n) => {
      const cuts = strips[n];
      if (cuts && cuts.length > 1 && cuts.every(([a, b]) => b - a <= room)) {
        sliceInto(x.p.el, x.placed.holder, x.placed.copy, x.placed.w, cuts);
      } else if (x.tall && x.full !== x.p.scale) {
        place(x.p, x.p.scale);
      }
    });
    pencil(drawn);
    hideZoomControls(f.el);
    this.applyFoldsTo(f);
    this.remeasure(f);
  }

  // Diagrams and images arrive after the text. When they do the note is measured again.
  private watch(f: Flow) {
    const again = () => this.later('re:' + f.id, 150, () => this.remeasure(f));
    const ours = (n: Node) => n.instanceOf(HTMLElement) && n.matches('mark.sb-hl, .sb-note-dot, .sb-ink') || n.nodeType === Node.TEXT_NODE;
    const mo = new MutationObserver(records => {
      // StudyBook's own highlights do not change the layout.
      if (records.every(r => [...Array.from(r.addedNodes), ...Array.from(r.removedNodes)].every(ours))) return;
      hideZoomControls(f.el);
      again();
    });
    mo.observe(f.el, { childList: true, subtree: true });
    f.el.addEventListener('load', again, true);
    f.component.register(() => mo.disconnect());
  }

  private evict() {
    if (this.flows.size <= KEEP_FLOWS) return;
    const visible = new Set(this.map.spread(this.pos, !!this.geo?.double).map(s => this.entries[s.entry]?.id));
    for (const [id, f] of this.flows) {
      if (this.flows.size <= KEEP_FLOWS) break;
      if (visible.has(id)) continue;
      destroyFlow(f);
      this.flows.delete(id);
    }
  }

  private buildPage(e: Entry, f: Flow) {
    if (!this.book) return;
    if (e.kind === 'cover') {
      const total = this.statsOfNodes(this.book.nodes);
      const rootNode = this.root ? parseName(basename(this.root)) : null;
      buildCover(f.el, {
        kicker: this.root ? this.app.vault.getName() : 'StudyBook',
        num: rootNode?.num || '',
        title: this.book.title,
        meta: this.countWords(this.book.nodes),
        done: total.done,
        total: total.total,
      });
    } else if (e.kind === 'back') {
      const total = this.statsOfNodes(this.book.nodes);
      buildBackCover(f.el, {
        kicker: this.root ? this.app.vault.getName() : 'StudyBook',
        num: '', title: this.book.title, meta: '', done: total.done, total: total.total,
      });
    } else if (e.kind === 'contents') {
      buildContents(f.el, {
        title: 'Contents',
        rows: this.contentsRows().map(r => ({ ...r, page: this.pageNumberOf(r.go) })),
      });
    } else if (e.kind === 'opener') {
      const n = e.node;
      const st = this.statsOf(n);
      const isChapter = n.depth === 1;
      buildOpener(f.el, {
        eyebrow: isChapter ? `Chapter ${n.num || n.chapter + 1}` : 'Section',
        num: isChapter ? (n.num || String(n.chapter + 1)) : n.num,
        title: n.title,
        meta: this.countWords(n.children),
        done: st.done,
        total: st.total,
        rows: this.rowsOf(n.children),
      });
    } else if (e.kind === 'map') {
      const canvas = this.canvases.get(e.canvas);
      const g = this.geo;
      if (!canvas || !g) return;
      const notes = canvas.nodes.filter(n => n.type === 'file').length;
      buildMapFlow(f.el, canvas, {
        eyebrow: e.node ? `Chapter ${e.node.num || e.node.chapter + 1} · Map` : 'The whole map',
        title: e.node ? e.node.title : this.book.title,
        meta: `${notes} notes on the map · choose a card to read it, or anywhere else to explore the map`,
        colW: g.colW,
        colH: g.colH,
      }, this.mapInfo(false));
    }
  }

  private mapInfo(full: boolean): MapInfo {
    const files = new Map((this.book?.files || []).map(f => [f.path, f]));
    return {
      noteOf: path => {
        const n = files.get(path);
        if (!n) return null;
        const st = this.statsOf(n);
        const p = this.plugin.data.progress;
        const topics = full ? this.headingsOf(path).map(h => ({ text: h.text, level: h.level, done: isDone(p, path, h.key) })) : undefined;
        return { num: n.num, title: n.title, done: st.done, total: st.total, topics };
      },
      renderMarkdown: full ? (el, md) => { void MarkdownRenderer.render(this.app, md, el, '', this); } : undefined,
    };
  }

  private openMap(path: string) {
    const canvas = this.canvases.get(path);
    if (!canvas) return;
    const entry = this.entries[this.entryIndex.get('map:' + path) ?? -1];
    const host = createDiv({ cls: 'sb-viewer-map' });
    this.paintAccent(host, entry ?? null);
    const size = drawMap(host, canvas, 1, this.mapInfo(true), true);
    const viewer = new Viewer(this.app, host, size, basename(path).replace(/\.canvas$/i, ''));
    host.addEventListener('click', e => {
      const go = (e.target as HTMLElement).closest<HTMLElement>('[data-sb-go]');
      if (!go?.dataset.sbGo) return;
      viewer.close();
      void this.goToId(go.dataset.sbGo);
    });
    viewer.open();
  }

  // The contents page: every chapter and its notes when the vault is the book, every
  // section and note when a folder is.
  private contentsRows(): ContentsRow[] {
    if (!this.book) return [];
    const out: ContentsRow[] = [];
    const walk = (nodes: BookNode[], level: number) => {
      for (const n of nodes) {
        const st = this.statsOf(n);
        const done = st.total > 0 && st.done >= st.total;
        if (n.kind === 'folder') {
          out.push({ num: n.num, title: n.title, go: 'folder:' + n.path, level, folder: true, done, accent: this.accentOf(n), tint: this.accentVars(this.accentOf(n)) });
          // In the whole vault, chapters are listed with their notes underneath only one deep.
          if (this.root || level === 0) walk(n.children, level + 1);
        } else {
          out.push({ num: n.num, title: n.title, go: n.path, level, folder: false, done, accent: this.accentOf(n), tint: this.accentVars(this.accentOf(n)) });
        }
      }
    };
    walk(this.book.nodes, 0);
    // A vault of hundreds of notes keeps its contents to its chapters.
    if (!this.root && out.length > 160) return out.filter(r => r.level === 0);
    return out;
  }

  private countWords(nodes: BookNode[]): string {
    const files = nodes.flatMap(filesUnder);
    const folders = nodes.filter(n => n.kind === 'folder').length;
    const topics = files.reduce((a, f) => a + Math.max(1, this.plugin.index.peek(f.path)?.length || 0), 0);
    const parts = [];
    if (folders) parts.push(`${folders} ${folders === 1 ? 'part' : 'parts'}`);
    parts.push(`${files.length} ${files.length === 1 ? 'note' : 'notes'}`);
    parts.push(`${topics} topics`);
    return parts.join(' · ');
  }

  private rowsOf(nodes: BookNode[]): Row[] {
    return nodes.map(n => {
      const st = this.statsOf(n);
      return { num: n.num, title: n.title, done: st.done, total: st.total, go: n.kind === 'file' ? n.path : 'folder:' + n.path, folder: n.kind === 'folder' };
    });
  }

  // ── progress ────────────────────────────────────────────────────────────

  headingsOf(path: string): KeyedHeading[] {
    return this.plugin.index.peek(path) || [];
  }

  /**
   * A section whose words the knowledge base holds says so on the page, quietly: the reader
   * should know, before changing anything, that these words are read by other books too.
   */
  private markShared(flow: Flow, path: string, headings: KeyedHeading[]) {
    if (!this.plugin.knowledge.on || !this.plugin.knowledge.peek(path)?.spans.length) return;
    headings.forEach((_, i) => {
      const el = flow.headingEls[i];
      if (!el) return;
      const owner = this.plugin.knowledge.owner(path, headings, i);
      if (!owner) return;
      el.addClass('sb-shared');
      const used = this.plugin.knowledge.usedBy(owner.id).length;
      const others = used - 1;
      el.setAttr('data-sb-shared', owner.id);
      el.setAttr('title', others > 0
        ? `${owner.whole ? 'These words are' : 'Part of this is'} kept once, as ${owner.id}, and read by ${others} other note${others === 1 ? '' : 's'}.`
        : `${owner.whole ? 'These words are' : 'Part of this is'} kept once, as ${owner.id}.`);
    });
  }

  /**
   * Which knowledge record a section of a note comes from, when it comes from one whole.
   *
   * It is what the reader is told before a change is made ("this is shared"), and where
   * that change is then written: the record's own file, not the book that reads it.
   */
  sharedAt(path: string, heading: string): { path: string; id: string; field: string; used: number } | null {
    const headings = this.headingsOf(path);
    const want = baseKey(heading || '');
    const index = want ? headings.findIndex(h => baseKey(h.text) === want) : -1;
    if (index < 0) return null;
    const owner = this.plugin.knowledge.owner(path, headings, index);
    if (!owner || !owner.whole) return null;
    const file = this.plugin.knowledge.fileOf(owner.id);
    if (!file) return null;
    return { path: file.path, id: owner.id, field: owner.field, used: this.plugin.knowledge.usedBy(owner.id).length };
  }

  statsOf(node: BookNode): Stats {
    const p = this.plugin.data.progress;
    if (node.kind === 'file') return fileStats(p, node.path, this.headingsOf(node.path));
    return this.statsOfNodes(node.children);
  }

  statsOfNodes(nodes: BookNode[]): Stats {
    return nodes.reduce((a, n) => addStats(a, this.statsOf(n)), { done: 0, total: 0 });
  }

  // Every note under a node, ticked or unticked together.
  async toggleNode(node: BookNode) {
    const items = [];
    for (const n of filesUnder(node)) {
      const file = this.app.vault.getFileByPath(n.path);
      if (file) items.push({ path: n.path, headings: await this.plugin.index.get(file) });
    }
    const st = this.statsOf(node);
    this.plugin.setFiles(items, st.done < st.total);
  }

  toggleFile(path: string) {
    const node = this.book?.files.find(f => f.path === path);
    if (node) void this.toggleNode(node);
  }

  toggleHeading(path: string, index: number) {
    const headings = this.headingsOf(path);
    const h = headings[index];
    if (!h) return;
    this.plugin.setHeading(path, headings, index, !isDone(this.plugin.data.progress, path, h.key));
  }

  markSpread(done: boolean) {
    for (const slot of this.map.spread(this.pos, !!this.geo?.double)) {
      const e = this.entries[slot.entry];
      if (e.kind !== 'file') continue;
      const c = this.measures.get(e.id);
      const headings = this.headingsOf(e.node.path);
      if (!c && e.part && headings.length) {
        const own = Array.from({ length: e.part.headTo - e.part.headFrom }, (_, k) => e.part!.headFrom + k);
        this.plugin.trackProgress([e.node.path], () => setHeadings(this.plugin.data.progress, e.node.path, headings, own, done));
        continue;
      }
      if (!c || headings.length === 0) {
        this.plugin.setFiles([{ path: e.node.path, headings }], done);
        continue;
      }
      const shown = c.headPages.map((p, i) => [p, i]).filter(([p]) => p >= slot.local && p < slot.local + slot.pages).map(([, i]) => i);
      this.plugin.trackProgress([e.node.path], () => setHeadings(this.plugin.data.progress, e.node.path, headings, shown, done));
    }
    this.plugin.progressChanged();
  }

  /** Where the reader is: the book, the entry, the page in it. */
  whereNow(): { root: string; id: string; local: number } | undefined {
    const e = this.entries[this.pos.entry];
    return e ? { root: this.root, id: e.id, local: this.pos.local } : undefined;
  }

  /** The note in front and the page of it, counted through the whole note even when it is
   *  read in parts: what the API reports. */
  whereInNote(): { path: string; local: number } | undefined {
    const e = this.entries[this.pos.entry];
    if (e?.kind !== 'file') return undefined;
    const first = this.entryIndex.get(e.node.path) ?? this.pos.entry;
    return { path: e.node.path, local: this.map.offsets[this.pos.entry] - this.map.offsets[first] + this.pos.local };
  }

  /** Turns the pages to a place, unless it is already on the spread in front; whether it
   *  had to. */
  async bringIntoView(where: unknown): Promise<boolean> {
    const w = where as { root?: string; id?: string; local?: number } | undefined;
    if (!w || w.root !== this.root || !w.id || !this.geo) return false;
    const entry = this.entryIndex.get(w.id);
    if (entry === undefined) return false;
    const target = this.map.clamp({ entry, local: w.local ?? 0 });
    const here = this.map.spreadStart(this.pos, this.geo.double);
    if (this.map.spreadStart(target, this.geo.double) === here) return false;
    await this.travel(target);
    return true;
  }

  // What an undo or a redo is about to change, on the pages in front: the highlights, the
  // drawings, the ticks whose state differs between before and after.
  elementsOf(step: Step): HTMLElement[] {
    const out: HTMLElement[] = [];
    const byId = (list: unknown) => new Map(((list as Array<{ id: string }>) || []).map(x => [x.id, JSON.stringify(x)] as const));
    for (const c of step.changes) {
      const flows = [...this.flows.values()].filter(f => f.el.dataset.path === c.path && f.el.closest('.sb-viewport'));
      if (!flows.length) continue;
      const differ = (a: Map<string, string>, b: Map<string, string>) => [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k));
      if (c.store === 'annotations' || c.store === 'ink') {
        for (const id of differ(byId(c.before), byId(c.after))) {
          const sel = c.store === 'annotations'
            ? `mark.sb-hl[data-ann="${CSS.escape(id)}"], .sb-note-dot[data-ann="${CSS.escape(id)}"]`
            : `.sb-ink[data-ink="${CSS.escape(id)}"]`;
          flows.forEach(f => out.push(...Array.from(f.el.querySelectorAll<HTMLElement>(sel))));
        }
      } else if (c.store === 'tasks') {
        const a = (c.before || {}) as Record<string, boolean>, b = (c.after || {}) as Record<string, boolean>;
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
          if (a[key] === b[key]) continue;
          flows.forEach(f => f.el.querySelectorAll<HTMLElement>(`[data-sb-task="${CSS.escape(key)}"]`).forEach(el => out.push(el.closest('li') || el)));
        }
      } else if (c.store === 'progress') {
        const was = { [c.path]: c.before } as Progress, now = { [c.path]: c.after } as Progress;
        flows.forEach(f => f.headings.forEach((h, i) => {
          if (isDone(was, c.path, h.key) !== isDone(now, c.path, h.key) && f.headingEls[i]) out.push(f.headingEls[i]);
        }));
      }
    }
    return out;
  }

  /** Points at what is about to change, or has just changed, for a moment. */
  pointAt(els: HTMLElement[]) {
    if (els.length) this.blink(els);
  }

  /** A note's checklist ticks changed under it (undo, redo): shown again. */
  tasksChanged(path: string) {
    for (const f of this.flows.values()) if (f.el.dataset.path === path) taskState(f.el, this.plugin.data.tasks[path]);
  }

  progressChanged() {
    for (const f of this.flows.values()) {
      if (!f.rendered) continue;
      const e = this.entries[this.entryIndex.get(f.id) ?? -1];
      if (e && e.kind !== 'file') this.buildPage(e, f);
      else this.syncChecks(f);
    }
    this.contents.refreshSoon();
  }

  /** The job market read again, or the target changed: the stars on the pages and in the
   *  contents are drawn again. */
  marketChanged() {
    for (const f of this.flows.values()) {
      if (!f.rendered) continue;
      if (this.entries[this.entryIndex.get(f.id) ?? -1]?.kind === 'file') this.markStars(f, parsePartId(f.id).path);
    }
    this.contents.marketChanged();
  }

  /**
   * A heading the job market wants carries a star in the margin, one to three by how much
   * it is wanted. The star is drawn by CSS on an empty element out of the flow of the text,
   * so the heading's words, the page count and every highlight's place are as they were.
   */
  private markStars(flow: Flow, path: string) {
    for (const old of Array.from(flow.el.querySelectorAll('.sb-star'))) old.remove();
    for (const h of Array.from(flow.el.querySelectorAll('.sb-starred'))) h.removeClass('sb-starred');
    const market = this.plugin.market;
    if (!market.on) return;
    flow.headingEls.forEach((el, i) => {
      if (!el) return;
      const st = market.starOf(`${path}#${i}`);
      if (!st) return;
      el.addClass('sb-starred');
      const star = el.createSpan({ cls: `sb-star is-t${st.tier}`, attr: { role: 'button', tabindex: '-1' } });
      star.setAttr('aria-label', `Wanted by the job market: ${st.skills.map(skillLabel).join(', ')}`);
      star.onclick = e => { e.stopPropagation(); e.preventDefault(); this.contents.showTopic(`${path}#${i}`); };
    });
  }

  inkChanged(path: string) {
    for (const f of this.flowsOf(path)) if (f.rendered) this.inker.apply(f.el, path);
  }

  annotationsChanged(path: string) {
    for (const f of this.flowsOf(path)) {
      if (!f.rendered) continue;
      this.annotator.apply(f.el, path);
      applyAskMarks(f.el, path, this.plugin.data.asks[path] || []);
    }
    this.contents.refreshSoon();
  }

  /** The same thing by the name the ask bar knows it by. */
  refreshAnnotations(path: string) {
    this.annotationsChanged(path);
  }

  /** The words a change put there, lit for a moment once the page has drawn them again. */
  flashEdits(path: string, texts: string[]) {
    const plain = (s: string) => s.replace(/[*_`~>#|[\]]/g, '').replace(/\s+/g, ' ').trim();
    const wanted = texts.map(t => plain(t).slice(0, 140)).filter(t => t.length >= 4);
    // In a note read in parts the words can be in any part that is drawn.
    const show = () => {
      let lit = 0;
      for (const f of this.flowsOf(path)) {
        const body = f.rendered ? f.el.querySelector<HTMLElement>('.sb-body') : null;
        if (!body) continue;
        const text = bodyText(body);
        for (const want of wanted) {
          const at = text.indexOf(want);
          if (at < 0) continue;
          lit++;
          const marks = wrap(body, at, at + want.length, () => createSpan({ cls: 'sb-edit-in' }));
          this.win.setTimeout(() => {
            marks.forEach(m => m.replaceWith(...Array.from(m.childNodes)));
            body.normalize();
          }, 2400);
        }
      }
      return lit > 0;
    };
    // The file has only just been written: the page redraws on its own, so this waits for
    // it, and gives up quietly rather than lighting the old words.
    let tries = 0;
    const tick = () => {
      if (show() || ++tries > 12) return;
      this.win.setTimeout(tick, 140);
    };
    this.win.setTimeout(tick, 220);
  }

  /** The note and chapter in front of the reader right now. */
  currentChapter(): { path: string; heading: string } | null {
    // A note is one long strip of pages laid side by side, and only the slice under the
    // viewports is on show. So a heading counts only if it is inside that slice: judged
    // by height alone, every heading on every page of the note looked "near the top",
    // and the last of them won. That is how asking about Plan got the Interview question.
    const vps = Array.from(this.contentEl.querySelectorAll<HTMLElement>('.sb-viewport'))
      .filter(vp => vp.querySelector('.sb-flow[data-path]'));
    const first = vps[0]?.querySelector<HTMLElement>('.sb-flow[data-path]');
    const path = first?.dataset.path;
    if (!first || !path) return null;
    const shown = vps.filter(vp => vp.querySelector('.sb-flow')?.getAttribute('data-path') === path).map(vp => vp.getBoundingClientRect());
    const left = Math.min(...shown.map(r => r.left)), right = Math.max(...shown.map(r => r.right));
    const top = Math.min(...shown.map(r => r.top)), bottom = Math.max(...shown.map(r => r.bottom));
    let before = '', onPage = '', onPageTop = Infinity;
    for (const h of Array.from(first.querySelectorAll<HTMLElement>('.sb-heading'))) {
      const r = h.getBoundingClientRect();
      // The heading's own words: the tick, the fold chevron and the thread dot are all
      // inside it, and the dot carries a number, which is how a chapter came to be asked
      // about as "1One-line explanations".
      const text = Array.from(h.childNodes)
        .filter(n => !(n.instanceOf(HTMLElement) && n.matches('button, .sb-ask-dot, .sb-mark')))
        .map(n => n.textContent || '').join(' ').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      if (r.right <= left + 2 || (r.left < right && r.bottom <= top + 2)) { before = text; continue; }
      const visible = r.left >= left - 2 && r.right <= right + 2 && r.top >= top - 2 && r.bottom <= bottom + 2;
      if (!visible) continue;
      // The first heading on show; but if the page opens part way through a chapter, the
      // chapter it continues is the one being read until a heading near the top says so.
      const score = (r.left - left) * 10 + (r.top - top);
      if (score < onPageTop) { onPageTop = score; onPage = text; }
    }
    const nearTop = onPage && onPageTop < (bottom - top) * 0.35;
    return { path, heading: (nearTop ? onPage : before) || onPage || before };
  }

  // ── bookmarks ───────────────────────────────────────────────────────────

  /** The keys bookmarked in one note. */
  markedIn(path: string): Set<string> {
    return new Set(this.plugin.data.bookmarks.filter(b => b.path === path).map(b => b.key));
  }

  private bookmarkHost(path: string, host: HTMLElement) {
    const kind = host.dataset.sbMarkKind === 'image' ? 'image' : 'line';
    const key = host.dataset.sbMark!;
    const part = Number(host.closest<HTMLElement>('.sb-flow')?.dataset.part) || 0;
    const on = this.plugin.toggleBookmark({
      kind, path, key, label: labelOf(host.dataset.sbMarkLabel || host.textContent || ''), ...(part ? { part } : {}),
    });
    if (on) {
      host.addClass('sb-mark-new');
      this.win.setTimeout(() => host.removeClass('sb-mark-new'), 500);
      this.nameBookmark(path, key, host.getBoundingClientRect());
    }
  }

  private bookmarkPage(path: string, local: number, part = 0) {
    const number = this.pageNumberOf(partId(path, part)) ?? 0;
    const title = this.book?.files.find(f => f.path === path)?.title || path.split('/').pop()?.replace(/\.md$/, '') || path;
    const key = pageKey(local, part);
    const on = this.plugin.toggleBookmark({ kind: 'page', path, key, label: `Page ${number + local} · ${title}`, local, ...(part ? { part } : {}) });
    if (on) this.nameBookmark(path, key, this.pageRect(local, part));
  }

  /** The page's own box on the desk, to put the naming field over. */
  private pageRect(local: number, part = 0): DOMRect | null {
    const vp = Array.from(this.spreadEl.querySelectorAll<HTMLElement>('.sb-viewport'))
      .find(v => (Number(v.dataset.part) || 0) === part && Number(v.dataset.local) <= local && local < Number(v.dataset.local) + Number(v.dataset.pages || 1));
    return vp ? vp.getBoundingClientRect() : null;
  }

  /** Just kept: what should it be called? The words it was given are already in the
   *  field, so Enter or Escape both leave a bookmark that reads sensibly. */
  nameBookmark(path: string, key: string, at: DOMRect | null) {
    const b = this.plugin.data.bookmarks.find(x => x.path === path && x.key === key);
    if (!b) return;
    askForName(this.contentEl, {
      title: 'Call this bookmark',
      value: b.label,
      at,
      onName: name => this.plugin.renameBookmark(b.id, name),
    });
  }

  /** A bookmark was made or let go somewhere: the page and the list say so. */
  bookmarksChanged(path: string) {
    for (const f of this.flowsOf(path)) if (f.rendered) markState(f.el, this.markedIn(path));
    this.drawRibbons();
    this.marks.refresh();
    this.contents.refreshSoon();
  }

  // A page that is kept wears a ribbon at its top edge, like a real one.
  private drawRibbons() {
    for (const r of Array.from(this.spreadEl.querySelectorAll('.sb-ribbon'))) r.remove();
    const g = this.geo;
    if (!g) return;
    for (const vp of Array.from(this.spreadEl.querySelectorAll<HTMLElement>('.sb-viewport'))) {
      const path = vp.dataset.path;
      if (!path) continue;
      const local = Number(vp.dataset.local) || 0;
      const pages = Number(vp.dataset.pages) || 1;
      const part = Number(vp.dataset.part) || 0;
      for (let k = 0; k < pages; k++) {
        if (!this.plugin.data.bookmarks.some(b => b.path === path && b.key === pageKey(local + k, part))) continue;
        const ribbon = this.spreadEl.createDiv({ cls: 'sb-ribbon' });
        ribbon.style.left = `${(parseFloat(vp.style.left) || 0) + (k + 1) * g.pageW - 46}px`;
      }
    }
  }

  /** One note of the book, laid out, without turning to it: what the bookmark list shows
   *  a kept piece from. In a note read in parts, the part the bookmark is in. */
  async flowFor(path: string, part = 0): Promise<Flow | null> {
    const i = this.entryIndex.get(partId(path, part)) ?? this.entryIndex.get(path);
    if (i === undefined) return null;
    return await this.ensureFlow(i);
  }

  /** The flow a bookmark is in, and the element it keeps, if it can be found. A bookmark
   *  kept before its note was cut into parts knows no part: each is looked in, in turn. */
  async findBookmark(b: Bookmark): Promise<{ entry: number; flow: Flow | null; host: HTMLElement | null } | null> {
    const { key, part: keyed } = keyPart(b.key);
    const part = b.part ?? keyed;
    const own = this.entryIndex.get(partId(b.path, part)) ?? this.entryIndex.get(b.path);
    if (own === undefined) return null;
    if (b.kind === 'page') return { entry: own, flow: await this.ensureFlow(own), host: null };
    const look = (f: Flow | null) => {
      const body = f?.el.querySelector<HTMLElement>('.sb-body');
      if (!f || !body) return null;
      return key.startsWith('dia:')
        ? drawingsOf(body)[Number(key.slice(4))] ?? null
        : f.el.querySelector<HTMLElement>(`[data-sb-mark="${CSS.escape(key)}"]`);
    };
    const first = await this.ensureFlow(own);
    const host = look(first);
    if (host || b.part !== undefined || keyed) return { entry: own, flow: first, host };
    // A drawing is numbered among the drawings of what it is drawn in. Kept before the
    // note was read in parts, that number counts the whole note, and the parts each count
    // their own: so the parts are walked in order, counting as they go, until the count
    // passes it. What is found is written back into the bookmark, which is then a
    // bookmark on that part like any other.
    if (key.startsWith('dia:')) {
      const want = Number(key.slice(4));
      if (!Number.isInteger(want) || want < 0) return { entry: own, flow: first, host: null };
      // Every other drawing of this note bookmarked before the split is counted on the
      // same walk and kept too, so a list of them costs one walk rather than one each.
      const stragglers = this.plugin.data.bookmarks.filter(o =>
        o.path === b.path && o.part === undefined && keyPart(o.key).part === 0 && o.key.startsWith('dia:'));
      let out: { entry: number; flow: Flow | null; host: HTMLElement | null } | null = null;
      let seen = 0;
      for (const i of this.entriesOf(b.path)) {
        const f = await this.ensureFlow(i);
        const body = f?.el.querySelector<HTMLElement>('.sb-body');
        const drawings = f && body ? drawingsOf(body) : [];
        for (const o of stragglers) {
          const n = Number(o.key.slice(4));
          if (!Number.isInteger(n) || n < seen || n >= seen + drawings.length) continue;
          if (drawings[n - seen]) this.movedBookmark(o, this.entries[i], n - seen);
        }
        if (!out && want < seen + drawings.length) out = { entry: i, flow: f, host: drawings[want - seen] ?? null };
        seen += drawings.length;
        if (out && seen > want) break;
      }
      if (!out) this.plugin.noteTrouble('bookmark', `that note has ${seen} drawings, and this bookmark is on number ${want + 1}`, false);
      return out ?? { entry: own, flow: first, host: null };
    }
    for (const i of this.entriesOf(b.path)) {
      if (i === own) continue;
      const f = await this.ensureFlow(i);
      const found = look(f);
      if (found) return { entry: i, flow: f, host: found };
    }
    return { entry: own, flow: first, host: null };
  }

  /** The drawing under this element, named the way a bookmark or a note on it is named:
   *  by its place among the drawings of the part it is in. */
  drawingAt(t: HTMLElement): { path: string; key: string; label: string; el: HTMLElement } | null {
    const flowEl = t.closest<HTMLElement>('.sb-flow');
    const path = flowEl?.dataset.path;
    if (!flowEl || !path) return null;
    const body = flowEl.querySelector<HTMLElement>('.sb-body');
    if (!body) return null;
    const all = drawingsOf(body);
    const el = all.find(d => d.contains(t));
    if (!el) return null;
    return {
      path, el,
      key: inPart(`dia:${all.indexOf(el)}`, Number(flowEl.dataset.part) || 0),
      label: `Diagram: ${labelOfDrawing(el) || 'drawing'}`,
    };
  }

  /** What a note can be pinned to under this element: a diagram, or a picture. Both are
   *  blocks with no words in them to highlight, so the note hangs on the block itself. */
  noteAnchorAt(t: HTMLElement): { path: string; key: string; label: string; el: HTMLElement } | null {
    const dia = this.drawingAt(t);
    if (dia) return dia;
    const flowEl = t.closest<HTMLElement>('.sb-flow');
    const path = flowEl?.dataset.path;
    const el = t.closest<HTMLElement>('.sb-flow .sb-body > *');
    if (!flowEl || !path || !el?.dataset.sbBlk) return null;
    // Only where there is nothing to highlight: a paragraph takes an ordinary note.
    if ((el.textContent || '').trim()) return null;
    const img = el.querySelector('img');
    if (!img && !el.querySelector('svg, video')) return null;
    const named = img?.getAttribute('alt')
      || decodeURIComponent((img?.getAttribute('src') || '').split('/').pop() || '').split('?')[0];
    return {
      path, el,
      key: inPart(el.dataset.sbBlk, Number(flowEl.dataset.part) || 0),
      label: `Picture: ${named || 'picture'}`,
    };
  }

  /** A bookmark found in a part it did not know about is kept there: its number among that
   *  part's own drawings, and the part itself. Nothing of the note is touched. */
  private movedBookmark(b: Bookmark, e: Entry | undefined, index: number) {
    const part = e?.kind === 'file' ? e.part?.index ?? 0 : 0;
    const key = inPart(`dia:${index}`, part);
    if (b.key === key && b.part === part) return;
    const list = this.plugin.data.bookmarks;
    const id = bookmarkId(b.path, key);
    // Another bookmark may already stand there: then this one was a duplicate of it.
    if (list.some(o => o !== b && o.id === id)) return;
    b.key = key;
    b.part = part;
    b.id = id;
    this.plugin.save();
  }

  /** The book page a bookmark's note (or part) starts on: what its own page is counted from. */
  bookmarkStart(b: Bookmark): number | null {
    const part = b.part ?? keyPart(b.key).part;
    return this.pageNumberOf(partId(b.path, part)) ?? this.pageNumberOf(b.path);
  }

  async goToBookmark(id: string) {
    const b = this.plugin.data.bookmarks.find(x => x.id === id);
    if (!b || !this.geo) return;
    const at = await this.findBookmark(b);
    if (!at || !this.geo) return;
    if (b.kind === 'page') { await this.travel({ entry: at.entry, local: b.local ?? 0 }); return; }
    const { flow, host } = at;
    await this.travel({ entry: at.entry, local: host && flow ? pageOf(host, flow.el, this.geo.pageW) : 0 });
    if (host) this.blink([host]);
  }

  refreshAsks(path: string) {
    for (const f of this.flowsOf(path)) if (f.rendered) applyAskMarks(f.el, path, this.plugin.data.asks[path] || []);
  }

  // ── folding ─────────────────────────────────────────────────────────────

  private applyFoldsTo(f: Flow) {
    const path = f.path;
    if (!path) return;
    const ticked = (key: string) => isDone(this.plugin.data.progress, path, key);
    const folded = (key: string) => isFolded(this.folds, path, key, ticked(key));
    // A later part of a note may begin inside a section folded in an earlier one.
    const inherited = f.part && f.part.index > 0
      ? inheritedFold(f.headings, f.part.headFrom, i => folded(f.headings[i]?.key ?? ''))
      : null;
    applyFolds(f, folded, reachOf(this.folds), inherited);
  }

  /** The chevron on a heading: fold that section away, or bring it back. */
  foldHeading(path: string, index: number) {
    const h = this.headingsOf(path)[index];
    if (!h) return;
    toggleFold(this.folds, path, h.key);
    this.refold(f => f.path === path);
  }

  /** Revise mode, in two strengths. Pressed, it goes through them: what you have
   *  already ticked off closes first, because that is revising — what is left to learn
   *  stays in front of you — and pressed again every answer goes. */
  toggleRevise(want?: ReviseScope | 'off') {
    const now: ReviseScope | 'off' = this.folds.revise ? this.folds.scope : 'off';
    const next = want ?? (now === 'off' ? 'done' : now === 'done' ? 'all' : 'off');
    if (next === now) return;
    setRevise(this.folds, next !== 'off', next === 'off' ? 'done' : next);
    this.refold(() => true);
    new Notice(next === 'done' ? 'Revise mode: ticked sections closed'
      : next === 'all' ? 'Revise mode: every answer hidden'
      : 'Revise mode off');
  }

  // Fold the flows that changed, then let the browser recount their pages. Where the
  // reader is standing is kept by its block, not its page number, because the page a
  // block sits on is exactly what folding changes.
  private refold(which: (f: Flow) => boolean, keep?: HTMLElement) {
    const anchor = this.captureAnchor();
    // Something opened under the reader's hand: the page they are on is the page that thing
    // is on, and it stays that page. The anchor would go back to where its block starts,
    // which for a block begun on the page before is the page before.
    const keepFlow = keep ? [...this.flows.values()].find(f => f.el.contains(keep)) : undefined;
    const before = keep && keepFlow && this.geo ? pageOf(keep, keepFlow.el, this.geo.pageW) : -1;
    const here = { ...this.pos };
    for (const f of this.flows.values()) {
      if (!f.rendered || !which(f)) continue;
      const e = this.entries[this.entryIndex.get(f.id) ?? -1];
      // Keep the flow's version in step, or the next look at it throws the layout away.
      if (e) f.version = this.versionOf(e);
      this.applyFoldsTo(f);
      this.remeasure(f, false);
    }
    this.rebuildMap();
    if (keep && keepFlow && this.geo && before >= 0 && keep.isConnected) {
      const after = pageOf(keep, keepFlow.el, this.geo.pageW);
      this.pos = this.map.clamp({ entry: here.entry, local: here.local + (after - before) });
    } else if (anchor) this.restoreAnchor(anchor);
    this.renderSpread();
    this.contents.refreshSoon();
    void this.countPages();
  }

  /**
   * What a snippet block on the page can do: ask for its steps, open full screen, and be
   * asked about there.
   */
  private snippetHost(path: string): SnippetHost {
    const s = this.plugin.data.settings.ask;
    const desktop = onDesktop();
    return {
      canGenerate: desktop && s.enabled,
      cannotWhy: !desktop
        ? 'The steps are written by the Claude CLI, which only runs in the desktop app.'
        : 'Turn Ask on in StudyBook\u2019s settings and the steps can be written for you.',
      generate: (req: GenerateRequest) => this.plugin.writeSteps(path, req),
      app: this.app,
      ask: desktop && s.enabled ? (q, session, resume) => this.plugin.askCode(q, session, resume) : undefined,
      mark: (w, how) => {
        const at = { path, ...w };
        if (how === 'note') this.annotator.noteOnWords(at);
        else this.annotator.highlightAt(at, how);
      },
      changed: el => {
        const flowEl = el.closest('.sb-flow');
        if (flowEl) this.refold(f => f.el === flowEl, el);
      },
    };
  }

  private syncChecks(f: Flow) {
    if (!f.path) return;
    const p = this.plugin.data.progress;
    const st = fileStats(p, f.path, f.headings);
    f.headingEls.forEach((h, i) => {
      if (!h) return;
      const done = h.hasClass('sb-lead') ? st.total > 0 && st.done >= st.total : isDone(p, f.path!, f.headings[i]?.key ?? '');
      h.toggleClass('is-done', done);
      h.toggleClass('is-twice', done && isTwice(p[f.path!]?.[f.headings[i]?.key ?? '']));
      h.querySelector('.sb-check')?.setAttr('aria-pressed', String(done));
    });
  }

  // ── showing a spread ────────────────────────────────────────────────────

  show(pos: Pos) {
    // Going somewhere while a page is in the air lands it first — unless it is the turn
    // itself asking for the pages it is turning to, a frame after it started. That draw is
    // the turn's own work: renderSpread lifts the turning page off, redraws the spread
    // underneath and puts it back, and the paper carries on over the new pages.
    if (!this.laying && this.turnLayer && this.turnLayer.isConnected) this.finishTurn();
    this.pos = this.map.clamp(pos);
    this.annotator.closeCard();
    this.renderSpread();
    // Upright, the page that was asked for is the one brought into view: a heading on the
    // right-hand page of its spread shows the right-hand page.
    if (this.upright()) {
      this.side = this.map.toGlobal(this.pos) === this.map.spreadStart(this.pos, true) ? 0 : 1;
      this.win.cancelAnimationFrame(this.placeFrame);
      this.placeFrame = this.win.requestAnimationFrame(() => this.placeSide(false));
    }
  }

  turn(dir: number) {
    if (this.away) return;
    this.trace('turn', { dir, upright: this.upright() });
    if (this.upright()) {
      // Within the spread: the notebook moves, the page does not turn.
      if (dir > 0 && this.side === 0) { this.side = 1; this.placeSide(440); return; }
      if (dir < 0 && this.side === 1) { this.side = 0; this.placeSide(440); return; }
    }
    this.travelToken++;
    // A turn still owing its new pages settles them first: where this one goes is read
    // from where the book is, and the one before it may not have got there yet.
    this.layNow();
    const g = this.geo;
    let next = this.map.step(this.pos, dir, !!g?.double);
    // Folding a note leaves the pages at its end with nothing on them, until the quiet
    // count catches up with how short it has become. Turning carries straight on over
    // those, in the same direction, to the next page that still has something to read.
    for (let i = 0; i < 80 && this.blankSpread(next); i++) {
      const after = this.map.step(next, dir, !!g?.double);
      if (after.entry === next.entry && after.local === next.local) break;
      next = after;
    }
    if (next.entry === this.pos.entry && next.local === this.pos.local) {
      // A closed book turns over: onwards on the back cover to its front, back on the front
      // cover to its back.
      const here = this.entries[this.pos.entry]?.kind;
      if (dir > 0 && here === 'back') void this.flipOver(true);
      else if (dir < 0 && here === 'cover') void this.flipOver(false);
      return;
    }
    // A page only turns when what is under it is already laid out, which prefetching
    // makes the usual case. Otherwise the book simply opens at the next pages.
    const ready = !!g && this.map.spread(next, g.double).every(sl => {
      const e = this.entries[sl.entry];
      const f = e && this.flows.get(e.id);
      return !!f && f.rendered && f.version === this.versionOf(e);
    });
    const motion = this.plugin.data.settings.pageTurn !== false && !stillness(this.contentEl);
    this.trace('turning', { ready, motion, to: this.map.toGlobal(next) });
    if (!g || !ready || !motion) { this.finishTurn(); this.show(next); this.followTurn(dir); return; }
    this.finishTurn();
    const before = this.snapSpread();
    const oldStart = this.map.spreadStart(this.pos, g.double);
    void this.playTurn(dir, before, () => { this.show(next); return this.snapSpread(); }, g, oldStart);
    this.followTurn(dir);
  }

  // ── turning the closed book over ────────────────────────────────────────
  //
  // From the back cover to the front, or the front to the back: the whole book turns about
  // its own middle, lifting a little as it goes. Halfway, edge on, one cover becomes the
  // other, and both halves turn about the same point on the screen, so nothing jumps.

  private flipping = false;

  private async flipOver(toFront: boolean) {
    const g = this.geo;
    if (!g || this.flipping || !this.map.total) return;
    const to: Pos = toFront ? { entry: 0, local: 0 } : this.map.fromGlobal(this.map.total - 1);
    const motion = this.plugin.data.settings.pageTurn !== false && !stillness(this.contentEl);
    if (!motion) { this.show(to); return; }
    this.flipping = true;
    const spread = this.spreadEl;
    // The line a cover turns about is the middle of its own page: on a spread the front
    // cover is the right page, the back cover the left one.
    const centreOf = (front: boolean) => (g.double && front ? g.pageW * 1.5 : g.pageW / 2);
    const turnAbout = (pageCentre: number) => {
      const m = /translateX\(([-\d.]+)px\)/.exec(spread.style.transform || '');
      const shift = m ? parseFloat(m[1]) : 0;
      const cx = pageCentre * g.scale;
      return (deg: number, lift: number) =>
        `translateX(${shift}px) translateX(${cx}px) perspective(${Math.round(2600 * g.scale)}px) rotateY(${deg}deg) translateX(${-cx}px) scale(${g.scale * lift})`;
    };
    // Back to front turns right over left; front to back the other way.
    const way = toFront ? 1 : -1;
    try {
      spread.removeClass('is-sliding');
      const from = turnAbout(centreOf(!toFront));
      await spread.animate([{ transform: from(0, 1) }, { transform: from(90 * way, 1.04) }], { duration: 330, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' }).finished;
      // Edge on: the other cover goes where this one was, without sliding there.
      this.lastShift = null;
      this.show(to);
      const into = turnAbout(centreOf(toFront));
      await spread.animate([{ transform: into(-90 * way, 1.04) }, { transform: into(0, 1) }], { duration: 380, easing: 'cubic-bezier(0.1, 0.4, 0.2, 1)' }).finished;
    } catch { this.show(to); }
    finally { this.flipping = false; }
  }

  // ── turning a page ──────────────────────────────────────────────────────
  //
  // The new spread is already in place underneath. Over it, for a moment, lie pictures of
  // the old one: with two pages, the page being turned is a leaf hinged at the spine, the
  // old page on its front and the new facing page on its back, and it swings over while
  // the page it uncovers comes out of its shadow. With one page, the page lifts away
  // from its left edge, or comes back down onto it.

  private turnLayer: HTMLElement | null = null;
  private turnFrame = 0;
  private turnDone: (() => void) | null = null;

  /**
   * A turn that has not yet drawn the pages it is turning to, because it draws them a
   * frame after it starts. Whoever ends the turn runs this first, so the book is on the
   * page it was turning to even if nobody ever saw the paper land. Without it a second
   * turn pressed straight after the first would read the old position and go nowhere.
   */
  private layPending: (() => void) | null = null;
  /** True only while a turn is drawing the pages it is turning to. */
  private laying = false;

  /** Draws them, with the book told that this redraw belongs to the turn in the air. */
  private layWith<T>(lay: () => T): T {
    this.laying = true;
    try { return lay(); } finally { this.laying = false; }
  }

  private layNow() {
    const lay = this.layPending;
    this.layPending = null;
    lay?.();
  }

  private finishTurn() {
    this.win.cancelAnimationFrame(this.turnFrame);
    this.layNow();
    this.turnLayer?.remove();
    this.turnLayer = null;
    const done = this.turnDone;
    this.turnDone = null;
    done?.();
  }

  // ── travelling through the book ─────────────────────────────────────────
  //
  // Going somewhere (from the contents, the sidebar, a note, a link) turns the pages to it
  // rather than jumping: the next spread is one turn; a few spreads, a few quicker turns;
  // further, a riffle through the pages between, never more than seven flips, so any
  // distance takes about a second.

  private travelToken = 0;
  private riffling = false;

  async travel(target: Pos) {
    const g = this.geo;
    target = this.map.clamp(target);
    const motion = this.plugin.data.settings.pageTurn !== false && !stillness(this.contentEl);
    const fromStart = g ? this.map.spreadStart(this.pos, g.double) : 0;
    const toStart = g ? this.map.spreadStart(target, g.double) : 0;
    const token = ++this.travelToken;
    if (!g || !motion || fromStart === toStart) { this.show(target); return; }
    // What is waiting at the end is laid out before the first page moves.
    await Promise.all(this.map.spread(target, g.double).map(sl => this.ensureFlow(sl.entry)));
    if (token !== this.travelToken) return;
    const dir = toStart > fromStart ? 1 : -1;
    const spreads = Math.max(1, Math.round(Math.abs(toStart - fromStart) / (g.double ? 2 : 1)));
    const flips = spreads <= 3 ? spreads : Math.min(7, 3 + Math.round(Math.log2(spreads / 3) * 1.5));
    const ms = flips === 1 ? undefined : Math.max(140, Math.min(340, 1000 / flips));
    try {
      for (let k = 1; k <= flips; k++) {
        if (token !== this.travelToken) return;
        const last = k === flips;
        this.riffling = !last;
        const pos = last ? target
          : this.map.fromGlobal(Math.max(0, Math.min(this.map.total - 1, fromStart + Math.round(((toStart - fromStart) * k) / flips))));
        await this.turnTo(pos, dir, ms);
      }
    } finally {
      this.riffling = false;
    }
  }

  // What a turning page shows: the open spread, and only what can be seen of it. A long note
  // lies in one flow, every page of it, and a turn makes a dozen copies (a face per strip),
  // so a copy of the whole note is laid out a dozen times over and costs more than the turn
  // lasts. A copy holds the blocks on the open pages and nothing else: what comes after them
  // is left out, and what comes before is one empty box exactly as tall, so the columns
  // still break where they did.
  private snapSpread(): HTMLElement {
    const live = this.spreadEl;
    const snap = live.cloneNode(false) as HTMLElement;
    for (const child of Array.from(live.children) as HTMLElement[]) {
      const flow = child.hasClass('sb-viewport') ? child.querySelector<HTMLElement>(':scope > .sb-flow') : null;
      const body = flow?.querySelector<HTMLElement>(':scope > .sb-body');
      if (!flow || !body) { snap.appendChild(child.cloneNode(true)); continue; }
      const vp = child.cloneNode(false) as HTMLElement;
      const flowCopy = vp.appendChild(flow.cloneNode(false)) as HTMLElement;
      for (const part of Array.from(flow.children)) {
        flowCopy.appendChild(part === body ? this.snapBody(child, flow, body) : part.cloneNode(true));
      }
      snap.appendChild(vp);
    }
    return snap;
  }

  /** The blocks of a note that are on the open pages, with an empty box for what is before. */
  private snapBody(vp: HTMLElement, flow: HTMLElement, body: HTMLElement): HTMLElement {
    const box = vp.getBoundingClientRect();
    const away = (r: DOMRect) => (r.width === 0 && r.height === 0)
      || r.right <= box.left + 1 || r.left >= box.right - 1 || r.bottom <= box.top || r.top >= box.bottom;
    const kids = Array.from(body.children) as HTMLElement[];
    const at = kids.map(el => el.getBoundingClientRect());
    const seen = at.map(b => !away(b));
    const copy = body.cloneNode(false) as HTMLElement;
    const from = seen.indexOf(true);
    // A few blocks past the last one: one that will not be parted from what is before it
    // takes a line or two of that over the page with it, and has to be there to do so.
    const to = Math.min(kids.length - 1, seen.lastIndexOf(true) + 3);
    if (from < 0) return copy;
    const before = from > 0 ? this.heightBefore(flow, body, kids[from]) : 0;
    const svgs = kids.slice(from, to + 1).map(k => Array.from(k.querySelectorAll('svg')).map(el => away(el.getBoundingClientRect())));
    if (from > 0) copy.createDiv({ cls: 'sb-snap-before' }).style.height = `${before}px`;
    for (let i = from; i <= to; i++) {
      const c = kids[i].cloneNode(true) as HTMLElement;
      const gone = svgs[i - from];
      // A drawing off the open pages is emptied, its box kept so nothing moves.
      if (gone.includes(true)) Array.from(c.querySelectorAll('svg')).forEach((el, n) => { if (gone[n]) el.replaceChildren(); });
      copy.appendChild(c);
    }
    // Open on both pages: where each page's own blocks begin and end, for `oneSide`.
    if (Number(vp.dataset.pages) === 2) {
      const middle = (box.left + box.right) / 2;
      let left = from, right = -1;
      for (let i = from; i <= to; i++) {
        if (!seen[i]) continue;
        if (at[i].left < middle - 1) left = i;
        if (right < 0 && at[i].right > middle + 1) right = i;
      }
      if (right < 0) right = to;
      const tall = right > 0 ? this.heightBefore(flow, body, kids[right]) : 0;
      copy.dataset.sbSides = [Math.min(to, left + 3) - from, right - from, tall].join(' ');
    }
    return copy;
  }

  /** Leaves a copy of the open pages with the blocks of one of them, each where it was. */
  private oneSide(copy: HTMLElement, side: number) {
    for (const body of Array.from(copy.querySelectorAll<HTMLElement>('.sb-body[data-sb-sides]'))) {
      const [left, right, tall] = (body.dataset.sbSides || '').split(' ').map(Number);
      let before = body.querySelector<HTMLElement>(':scope > .sb-snap-before');
      const kids = Array.from(body.children).filter(k => k !== before);
      if (side === 0) kids.slice(left + 1).forEach(k => k.remove());
      else if (right > 0) {
        kids.slice(0, right).forEach(k => k.remove());
        if (!before) { before = createDiv({ cls: 'sb-snap-before' }); body.prepend(before); }
        before.style.height = `${tall}px`;
      }
    }
  }

  /** How much column there is between the start of a note's body and one of its blocks. */
  private heightBefore(flow: HTMLElement, body: HTMLElement, block: HTMLElement): number {
    const at = flow.getBoundingClientRect();
    const k = flow.offsetWidth ? at.width / flow.offsetWidth : 1;
    const stride = this.geo!.pageW * k, colH = flow.clientHeight;
    const down = (r: DOMRect) => Math.round((r.left - at.left) / stride) * colH + (r.top - at.top) / k;
    const top = block.getClientRects()[0], start = body.getClientRects()[0];
    if (!top || !start) return 0;
    const all = down(top) - down(start);
    // At the head of a page the space above a block is dropped. A block told to start a
    // page needs the one before it left just short of full, or it starts one page late.
    if ((top.top - at.top) / k < 0.5) return /column|page/.test(getComputedStyle(block).breakBefore) ? all - 2 : all;
    // Elsewhere the copy draws that space again: its own, or its first child's through it.
    let space = 0;
    for (let el: Element | null = block; el; el = el.firstElementChild) {
      const cs = getComputedStyle(el);
      space = Math.max(space, parseFloat(cs.marginTop) || 0);
      if (cs.display !== 'block' || parseFloat(cs.paddingTop) || parseFloat(cs.borderTopWidth)) break;
    }
    return Math.max(0, all - space);
  }

  private turnTo(next: Pos, dir: number, ms?: number): Promise<void> {
    const g = this.geo!;
    this.finishTurn();
    const before = this.snapSpread();
    const oldStart = this.map.spreadStart(this.pos, g.double);
    return this.playTurn(dir, before, () => { this.show(next); return this.snapSpread(); }, g, oldStart, ms);
  }

  private half(snap: HTMLElement, side: number, g: Geometry, cls = ''): HTMLElement {
    const h = createDiv({ cls: `sb-half ${cls}` });
    h.style.width = `${g.pageW}px`;
    h.style.height = `${g.pageH}px`;
    const inner = snap.cloneNode(true) as HTMLElement;
    if (g.double) this.oneSide(inner, side);
    inner.className = 'sb-snap';
    inner.removeAttribute('style');
    inner.style.left = `${-side * g.pageW}px`;
    inner.style.width = `${g.pageW * (g.double ? 2 : 1)}px`;
    inner.style.height = `${g.pageH}px`;
    h.appendChild(inner);
    h.createDiv({ cls: 'sb-shade' });
    return h;
  }

  // The page is a row of narrow strips, each hinged to the one before it, so it can bend.
  // As it turns, its free edge leads and the paper curls over the spine; each strip is lit
  // by its own angle, so the curve shows in light and shade, the way real paper does.
  /**
   * `lay` draws the pages being turned to and gives back a picture of them. It is work of
   * the same order as a whole spread, so it is not done before the turn starts: the front
   * of a turning page is the page that was already there, and what is on its back cannot
   * be seen until it has passed upright, a tenth of a second in. Doing it first was most
   * of the wait between pressing a key and the paper moving.
   */
  private playTurn(dir: number, before: HTMLElement, lay: () => HTMLElement, g: Geometry, oldStart: number, duration?: number): Promise<void> {
    const layer = this.turnLayer = this.spreadEl.createDiv({ cls: 'sb-turn-layer' });
    const done = new Promise<void>(resolve => { this.turnDone = resolve; });
    const fwd = dir > 0;
    const double = g.double;
    // Each strip carries a whole page drawn again; a phone turns with four, which still
    // bends, and does not stall the first frame the way six did.
    const N = activeDocument.body.hasClass('is-phone') ? 4 : 6;
    const sw = g.pageW / N;
    // Which page turns, and what is on its back.
    const frontSide = double ? (fwd ? 1 : 0) : 0;
    const backSide = double ? (fwd ? 0 : 1) : 0;
    // Hinged at the spine: the left edge of a right-hand page, the right edge of a left one.
    // A single page turning forward lifts from its left edge; turning back, it comes down.
    const hingeLeft = double ? fwd : true;
    const leafLeft = double ? (fwd ? g.pageW : 0) : 0;
    // Turning back on a single page brings the new page down over the old one, so that
    // one page has to exist before the first frame. Every other turn shows the page that
    // was already there first, and can draw the new one while it moves.
    let after: HTMLElement | null = !double && !fwd ? this.layWith(lay) : null;
    if (!after) {
      this.layPending = () => {
        this.layPending = null;
        after = this.layWith(lay);
      };
    }

    if (double) {
      const side = fwd ? 0 : 1;
      const g0 = oldStart + side;
      if (g0 < 0 || g0 >= this.map.total) {
        // The old spread had no page on this side (the cover stands alone): the desk stays
        // bare there, shadow and all, until the turning page lands on it.
        const bare = layer.createDiv({ cls: 'sb-turn-bare' });
        bare.style.left = `${side ? g.pageW : -80}px`;
        bare.style.width = `${g.pageW + 80}px`;
        bare.addClass('sb-off-top');
        bare.style.height = `${g.pageH + 160}px`;
      } else {
        const stay = this.half(before, side, g);
        stay.style.left = `${side ? g.pageW : 0}px`;
        layer.appendChild(stay);
      }
    } else if (!fwd) {
      layer.appendChild(this.half(before, 0, g));
    }
    const cast = layer.createDiv({ cls: `sb-cast ${hingeLeft ? 'is-right' : 'is-left'}` });
    cast.style.left = `${leafLeft}px`;
    cast.style.width = `${g.pageW}px`;

    // One strip: a slice of the front page and the matching slice of the back.
    //
    // Every strip needs its own copy of the page it shows, and those copies are the whole
    // cost of starting a turn: made of the full spread, both pages and the forty rings of
    // the spiral each time, they kept the page still for most of a tenth of a second after
    // the key. Each face only ever shows one page, so each copy is made of that page alone:
    // the paper and that side's text, nothing else.
    const onlySide = new Map<string, HTMLElement>();
    const pageOf = (snap: HTMLElement, side: number): HTMLElement => {
      const key = `${snap === before ? 'b' : 'a'}${side}`;
      const have = onlySide.get(key);
      if (have) return have;
      const out = createDiv();
      for (const child of Array.from(snap.children) as HTMLElement[]) {
        if (child.matches('.sb-spiral, .sb-edge, .sb-turn-layer, .sb-tear-layer')) continue;
        if (child.matches('.sb-viewport')) {
          // A note open on both pages is one box as wide as the two: it is on either side.
          const first = Math.round((parseFloat(child.style.left) || 0) / g.pageW);
          if (side < first || side >= first + (Number(child.dataset.pages) || 1)) continue;
        }
        out.appendChild(child.cloneNode(true));
      }
      if (double) this.oneSide(out, side);
      onlySide.set(key, out);
      return out;
    };
    const strips: Array<{ el: HTMLElement; front: HTMLElement; back: HTMLElement | null; frontShade: HTMLElement; backShade: HTMLElement }> = [];
    const face = (snap: HTMLElement, side: number, sliceX: number, cls: string) => {
      const f = createDiv({ cls: `sb-strip-face ${cls}` });
      f.style.width = `${Math.ceil(sw) + 1}px`;
      f.style.height = `${g.pageH}px`;
      const inner = pageOf(snap, side).cloneNode(true) as HTMLElement;
      inner.className = 'sb-snap';
      inner.removeAttribute('style');
      inner.style.left = `${-(side * g.pageW + sliceX)}px`;
      inner.style.width = `${g.pageW * (double ? 2 : 1)}px`;
      inner.style.height = `${g.pageH}px`;
      f.appendChild(inner);
      return f;
    };
    let parent: HTMLElement = layer;
    for (let i = 0; i < N; i++) {
      const el = parent.createDiv({ cls: 'sb-strip' });
      el.style.width = `${sw}px`;
      el.style.height = `${g.pageH}px`;
      el.style.transformOrigin = hingeLeft ? 'left center' : 'right center';
      if (i === 0) el.style.left = `${hingeLeft ? leafLeft : leafLeft + g.pageW - sw}px`;
      else el.style.left = `${hingeLeft ? sw : -sw}px`;
      // Strip i lies i strips out from the hinge, on the front page.
      const frontX = hingeLeft ? i * sw : g.pageW - (i + 1) * sw;
      // On one page, turning back brings the new page down over the old one.
      const front = face(double || fwd ? before : (after as HTMLElement), frontSide, frontX, 'is-front');
      el.appendChild(front);
      const frontShade = front.createDiv({ cls: 'sb-strip-shade' });
      strips.push({ el, front, back: null, frontShade, backShade: frontShade });
      parent = el;
    }

    /**
     * The other side of the turning page, a strip at a time once the pages it shows have
     * been drawn: all of them in one frame is a dropped frame just as the paper sets off,
     * and none can be seen until its strip has passed upright. The free edge gets there
     * first, so it goes first. Which side shows is the back face turning away, which the
     * compositor does on its own: setting visibility per frame only made every frame
     * recalculate styles.
     */
    const addBack = (i: number) => {
      const s = strips[i];
      if (!double || !after || s.back) return;
      // On the back page a strip lands the same distance from the spine, other side.
      const backX = hingeLeft ? g.pageW - (i + 1) * sw : i * sw;
      const back = face(after, backSide, backX, 'is-back');
      s.el.appendChild(back);
      s.back = back;
      s.backShade = back.createDiv({ cls: 'sb-strip-shade' });
      was[i * 3 + 2] = NaN;
    };
    let due = N - 1;

    // A page flicks over: it leaves quickly and settles, rather than easing out of rest.
    // Three quarters of a second is how long a page takes to turn in a film; in the hand
    // it is nearer four hundred milliseconds, and that is what a reader expects.
    // A page turn starts the moment the key goes down, so it does not have to be quick to
    // feel quick. Three quarters of this is the paper swinging and the last quarter is it
    // settling, which is how long a hand takes; faster than this and the page is simply
    // somewhere else, with nothing in between to watch.
    const ms = duration ?? (double ? 620 : 520);
    const ease = (t: number) => 1 - Math.pow(1 - t, 3);
    const sign = hingeLeft ? -1 : 1;
    // Laying out and rasterising eight copies of a page costs more than a frame. The
    // clock cannot start before that: it would already read a tenth of a second by the
    // time anything was on screen, and the page would appear a quarter turned. So the
    // first frame only puts the flat page up, and the turn is timed from the one after,
    // by which time there is nothing left to rasterise.
    let start = 0;
    // Turning back on one page is the same motion played in reverse.
    const reverse = !double && !fwd;
    const endAngle = double ? 180 : 165;
    // Writing a style that is already set still costs a style resolve, and at eight
    // strips a frame that is most of the work. Each one is kept and written on change.
    // NaN until written, so the first frame always writes whatever it reads.
    const was = new Float32Array(N * 3 + 2).fill(NaN);
    const put = (i: number, v: number, set: (s: string) => void) => {
      if (Math.abs(was[i] - v) < 0.002) return;
      was[i] = v;
      set(v.toFixed(3));
    };
    const frame = (now: number) => {
      if (this.turnLayer !== layer) return;
      if (!start) {
        start = now;
        this.turnFrame = this.win.requestAnimationFrame(frame);
        return;
      }
      // The paper is moving: now draw what is under it, and put it on the back of the
      // page before any strip has turned far enough to show it.
      if (this.layPending) this.layNow();
      else for (let n = 0; n < 2 && due >= 0; n++) addBack(due--);
      // A frame's clock can read a hair before the turn began; it starts at zero.
      const raw = Math.max(0, Math.min(1, (now - start) / ms));
      const t = ease(reverse ? 1 - raw : raw);
      const theta = endAngle * t;
      // How far the free edge runs ahead of the hinge: most in the middle of the turn.
      const lead = Math.sin(Math.PI * t) * 48;
      let prev = 0;
      strips.forEach((s, i) => {
        const along = i / (N - 1);
        const a = Math.max(0, Math.min(endAngle, theta + lead * (along - 0.35)));
        const turned = sign * (a - prev);
        prev = a;
        // Nearly upright and still bare: a slow machine, and it cannot wait its turn.
        if (a > 70) addBack(i);
        put(i * 3, turned, v => { s.el.style.transform = `rotateY(${v}deg)`; });
        // Paper turning away from the light darkens gently, most as it stands on edge.
        const tilt = Math.sin((a * Math.PI) / 180);
        const shade = tilt * tilt * 0.2;
        put(i * 3 + 1, a < 90 ? shade : 0, v => { s.frontShade.style.opacity = v; });
        put(i * 3 + 2, a > 90 ? shade : 0, v => { s.backShade.style.opacity = v; });
      });
      put(N * 3, (double ? 0.55 : 0.4) * (1 - t), v => { cast.style.opacity = v; });
      if (!double) {
        put(N * 3 + 1, raw > 0.75 && !reverse ? 1 - (raw - 0.75) * 4 : reverse && raw < 0.2 ? raw * 5 : 1,
          v => { layer.style.opacity = v; });
      }
      if (raw < 1) this.turnFrame = this.win.requestAnimationFrame(frame);
      else this.finishTurn();
    };
    this.turnFrame = this.win.requestAnimationFrame(frame);
    return done;
  }

  private renderSpread() {
    this.trace('render');
    const g = this.geo;
    if (!g || !this.book) return;
    // A book with no pages: say so on the desk, rather than leaving somebody looking at an
    // empty pane wondering whether it is still loading.
    if (!this.map.total) { this.showNothing(); return; }
    this.nothingEl?.remove();
    this.nothingEl = null;
    const spread = this.spreadEl;
    // A note already open stays exactly where it is, and only slides to its next page.
    // Lifting it out and putting it back made the browser lay the whole note out again on
    // every turn, which for a long one was most of the wait.
    const kept = new Map<string, HTMLElement>();
    for (const slot of this.map.spread(this.pos, g.double)) {
      const e = this.entries[slot.entry];
      const f = e && this.flows.get(e.id);
      const vp = f?.el.parentElement;
      if (f && f.rendered && f.version === this.versionOf(e) && vp?.hasClass('sb-viewport') && vp.parentElement === spread) kept.set(e.id, vp);
    }
    for (const [id, f] of this.flows) if (!kept.has(id) && f.el.parentElement !== this.stashEl) this.stashEl.appendChild(f.el);
    // A page part way through turning stays where it is, on top, until it lands: a redraw
    // underneath (a diagram arriving, a page count settling) must not cut it short.
    const turning = this.turnLayer?.isConnected ? this.turnLayer : null;
    turning?.remove();
    const tearing = this.tearLayer?.isConnected ? this.tearLayer : null;
    tearing?.remove();
    const staying = new Set<Element>(kept.values());
    for (const c of Array.from(spread.childNodes)) if (!staying.has(c as Element)) c.remove();
    const pages = g.double ? 2 : 1;
    spread.style.left = `${g.left}px`;
    spread.style.top = `${g.top}px`;
    spread.style.width = `${g.pageW * pages}px`;
    spread.style.height = `${g.pageH}px`;
    // A closed book lies in the middle of the desk: the cover alone, on the right of a
    // spread, is moved half a page left. Opened, the book slides over to show both pages,
    // in step with the cover turning.
    // The same at the other end: the back cover alone, on the left, moves half a page right.
    const first = this.map.spreadStart(this.pos, g.double);
    const frontAlone = g.double && !g.overflow && first < 0;
    const backAlone = g.double && !g.overflow && first >= 0 && first + 1 >= this.map.total;
    const shift = frontAlone ? -(g.pageW * g.scale) / 2 : backAlone ? (g.pageW * g.scale) / 2 : 0;
    if (this.lastShift !== null && this.lastShift !== shift) {
      spread.addClass('is-sliding');
      this.later('slide', 800, () => spread.removeClass('is-sliding'));
    }
    this.lastShift = shift;
    spread.style.transform = `translateX(${shift}px) scale(${g.scale})`;
    this.deskEl.toggleClass('is-zoomed', g.overflow);
    this.sizerEl.style.width = `${g.overflow ? g.scrollW : 0}px`;
    this.sizerEl.style.height = `${g.overflow ? g.scrollH : 0}px`;

    const start = this.map.spreadStart(this.pos, g.double);
    // One sheet under the pages that exist: the cover alone has its shadow on its own.
    const have = [0, 1].slice(0, pages).filter(side => start + side >= 0 && start + side < this.map.total);
    // (a blank page is still paper, so it stays under the sheet)
    // The paper goes under the text, which may be there already.
    const under = createDiv();
    if (have.length) {
      const sheet = under.createDiv({ cls: 'sb-sheet' });
      sheet.style.left = `${have[0] * g.pageW}px`;
      sheet.style.width = `${have.length * g.pageW}px`;
      this.drawEdges(under, g, start, have);
    }
    for (let side = 0; side < pages; side++) this.drawPage(under, side, start + side, pages);
    // Spiral-bound: rings down the spine, through both pages of a spread, or down the
    // left edge of a single page.
    if (this.plugin.lookOf(this.root).binding !== 'normal' && have.length) {
      const spiral = under.createDiv({ cls: 'sb-spiral' + (g.double ? ' is-spine' : '') });
      if (g.double) spiral.style.left = `${g.pageW - 20}px`;
      const rings = Math.max(6, Math.floor((g.pageH - 40) / 21));
      for (let i = 0; i < rings; i++) spiral.createDiv({ cls: 'sb-ring' });
    }
    spread.prepend(...Array.from(under.children));

    const want: string[] = [];
    // The book's colour is put on the whole view as well as on its pages, so the chrome
    // around the book (the toolbar, the ask bar) belongs to the book it is open at.
    const lead = this.map.spread(this.pos, g.double)[0];
    const leadEntry = lead ? this.entries[lead.entry] : undefined;
    if (leadEntry) {
      const accent = this.accentOf(leadEntry);
      for (const c of Array.from(this.contentEl.classList)) {
        if (/^sb-a(\d|-none|-)/.test(c) && c !== accent) this.contentEl.removeClass(c);
      }
      this.paintAccent(this.contentEl, leadEntry);
    }
    for (const slot of this.map.spread(this.pos, g.double)) {
      const e = this.entries[slot.entry];
      if (!e) continue;
      const stays = kept.get(e.id);
      const vp = stays ?? spread.createDiv({ cls: 'sb-viewport' });
      this.paintAccent(vp, e);
      vp.dataset.path = e.kind === 'file' ? e.node.path : '';
      vp.dataset.part = String(e.kind === 'file' ? e.part?.index ?? 0 : 0);
      vp.dataset.local = String(slot.local);
      vp.dataset.pages = String(slot.pages);
      vp.style.left = `${slot.side * g.pageW}px`;
      vp.style.top = `${g.bodyTop}px`;
      vp.style.width = `${slot.pages * g.pageW}px`;
      vp.style.height = `${g.colH}px`;
      const f = this.flows.get(e.id);
      if (f && f.rendered && f.version === this.versionOf(e)) {
        if (!stays) vp.appendChild(f.el);
        f.el.style.transform = `translateX(${-slot.local * g.pageW}px)`;
      } else {
        vp.createDiv({ cls: 'sb-loading' });
        // A page only glimpsed while riffling past is not laid out: it is gone in a moment.
        if (this.riffling) continue;
        want.push(e.id);
        void this.ensureFlow(slot.entry).then(fl => {
          if (fl?.rendered && want.includes(fl.id) && this.map.spread(this.pos, g.double).some(s => this.entries[s.entry]?.id === fl.id)) this.renderSpread();
        });
      }
    }

    this.drawRibbons();
    if (turning) spread.appendChild(turning);
    if (tearing) spread.appendChild(tearing);
    this.updateChrome(start, pages);
    this.contents.markCurrent();
    this.later('prefetch', 250, () => this.prefetch());
    this.later('save-pos', 1200, () => this.savePosition());
  }

  // The rest of the book, seen edge on: the pages already turned stacked at one outer edge,
  // the ones still to come at the other, each line the edge of one page. The stack is
  // thicker where more of the book is, so a glance says how far in you are.
  private drawEdges(spread: HTMLElement, g: Geometry, start: number, have: number[]) {
    const firstSide = have[0], lastSide = have[have.length - 1];
    const before = start + firstSide;
    const after = this.map.total - 1 - (start + lastSide);
    // Paper piles up quickly at first and then hardly at all, as a real stack does.
    const depth = (n: number) => (n <= 0 ? 0 : Math.max(2.5, Math.min(g.pageW * 0.034, Math.sqrt(n) * 1.5)));
    const edge = (side: 'left' | 'right', n: number) => {
      const d = depth(n);
      if (d < 2.5) return;
      const el = spread.createDiv({ cls: `sb-edge is-${side}` });
      // It runs a little way under the page, so page and paper are one piece of a book
      // rather than two shapes side by side.
      const under = 3;
      el.style.width = `${(d + under).toFixed(1)}px`;
      el.style.height = `${g.pageH}px`;
      el.style.left = side === 'left'
        ? `${firstSide * g.pageW - d}px`
        : `${(lastSide + 1) * g.pageW - under}px`;
      // Full height against the page and shorter at its outer edge: a stack seen from a
      // little above, each page below the one before it.
      const taper = Math.min(20, 4 + d * 0.8).toFixed(1);
      const [outer, inner] = side === 'left' ? ['0%', '100%'] : ['100%', '0%'];
      el.style.clipPath = `polygon(${inner} 0, ${outer} ${taper}px, ${outer} calc(100% - ${taper}px), ${inner} 100%)`;
    };
    // On one page the rings run down the left edge; the paper there would sit under them.
    const rings = this.plugin.lookOf(this.root).binding !== 'normal' && !g.double;
    if (!rings) edge('left', before);
    edge('right', after);
  }

  private drawPage(on: HTMLElement, side: number, at: number, pages: number) {
    const g = this.geo!;
    const page = on.createDiv({ cls: 'sb-page' });
    const alone = pages === 2 && (at + (side === 0 ? 1 : -1) < 0 || at + (side === 0 ? 1 : -1) >= this.map.total);
    page.addClass(pages === 1 || alone ? 'is-single' : side === 0 ? 'is-left' : 'is-right');
    page.style.left = `${side * g.pageW}px`;
    // Before the first page and after the last there is no paper, only the desk. A blank
    // page left so a chapter opens a fresh spread is paper with nothing on it.
    if (at < 0 || at >= this.map.total) { page.remove(); return; }
    if (this.map.isPad(at)) {
      // A blank page still carries the book's band, like any page of it; nothing else.
      page.addClass('is-blank');
      const next = this.entries[this.map.fromGlobal(at).entry];
      if (next && next.kind !== 'cover' && next.kind !== 'back') {
        this.paintAccent(page, next);
        page.createDiv({ cls: 'sb-band', text: this.bandOf(next) });
      }
      return;
    }
    const p = this.map.fromGlobal(at);
    const e = this.entries[p.entry];
    if (!e) return;
    this.paintAccent(page, e);
    if (e.kind === 'cover') { page.addClass('is-cover'); page.appendChild(coverArt()); return; }
    if (e.kind === 'back') { page.addClass('is-cover', 'is-back'); return; }
    page.createDiv({ cls: 'sb-band', text: this.bandOf(e) });
    const foot = page.createDiv({ cls: 'sb-foot' });
    foot.createSpan({ cls: 'sb-foot-title', text: this.titleOf(e) });
    foot.createSpan({ cls: 'sb-foot-sep', text: '|' });
    foot.createSpan({ cls: 'sb-foot-num', text: String(at + 1) });
  }

  // ── the toolbar ─────────────────────────────────────────────────────────
  //
  // One floating bar under the book, frosted glass over the desk: contents and the
  // highlighter on the left, where you are in the middle, how the book is shown on the
  // right. Everything else is in its last button's menu.

  private buildToolbar() {
    const bar = this.contentEl.createDiv({ cls: 'sb-bar', attr: { role: 'toolbar', 'aria-label': 'Book' } });
    const button = (parent: HTMLElement, icon: string, label: string, fn: (e: MouseEvent) => void, cls = '') => {
      const b = parent.createEl('button', { cls: `sb-bar-btn ${cls}`, attr: { type: 'button', 'aria-label': label } });
      setIcon(b, icon);
      b.onclick = fn;
      return b;
    };
    const lead = bar.createDiv({ cls: 'sb-bar-group' });
    // One way in to "where is that": the contents, the notes, the bookmarks and the
    // book's own words are all one panel, and this opens it with the cursor in its
    // field. Two buttons that both answered the same question were one too many.
    button(lead, 'search', 'Find in this book (⌘F)', () => this.contents.openSearch(), 'sb-find-btn');
    // The bookmarks: the list of what is kept, and any of it shown large where you are.
    const marksBtn = button(lead, 'bookmark', 'Bookmarks', () => this.marks.toggle(marksBtn), 'sb-marks-btn');
    // Ask stands with contents and search, because all three answer a question about the
    // book; this one asks it of Claude, about the whole book. With nothing selected the
    // question is about the book, not the one chapter that happens to be open: the panel's
    // own switch narrows it to the chapter, or widens it to every book.
    this.askBtn = button(lead, '', 'Ask about this book', () => {
      // Pressing it while it is open folds it back into the bar; pressing it on a folded
      // thread opens that thread again, rather than starting a new one.
      if (this.askbar.open) { this.askbar.collapse(); return; }
      if (this.askbar.resume()) return;
      this.askbar.askBook('book', this.root, this.askBtn);
    }, 'sb-ask-btn');
    sparkIcon(this.askBtn);
    // The only button on the bar that says its name: asking is the one thing here a
    // reader has to be told is on offer, and a sparkle on its own does not say it.
    this.askBtn.createSpan({ cls: 'sb-ask-btn-t', text: 'Ask' });
    bar.createDiv({ cls: 'sb-bar-sep sb-bar-wide' });
    const left = bar.createDiv({ cls: 'sb-bar-group sb-bar-wide' });
    // One button for marking the book up. The highlighter is what it does — press it and
    // you are highlighting — and everything else about marking a page up (its colours,
    // the pen, the eraser) is one press further in, under the chevron. Three buttons for
    // three tools made the bar a tool chest; this is a pencil case.
    this.markerBtn = button(left, 'highlighter', 'Mark up the page (H)', () => {
      // Words already chosen: the press marks them, rather than arming the pen for words
      // to be chosen next. Reaching for a highlighter over a selected line means that line.
      if (this.annotator.highlightNow(this.annotator.mode ?? this.lastHl)) return;
      if (this.annotator.mode || this.inker.tool) this.openToolMenu('marks', this.markerBtn);
      else this.annotator.setMode('yellow');
    }, 'sb-bar-tool-btn');
    // The selection has to survive the press: a button taking focus would let it go first.
    this.markerBtn.onmousedown = e => e.preventDefault();
    this.markerBtn.createSpan({ cls: 'sb-bar-chev' });
    this.toolMenu = this.contentEl.createDiv({ cls: 'sb-toolmenu' });
    this.registerDomEvent(this.doc, 'pointerdown', e => {
      const t = e.target as HTMLElement;
      if (this.toolMenu.hasClass('is-shown') && !this.toolMenu.contains(t) && !t.closest('.sb-bar-tool-btn')) this.closeToolMenu();
    });

    bar.createDiv({ cls: 'sb-bar-sep' });
    const mid = bar.createDiv({ cls: 'sb-bar-group sb-bar-mid' });
    this.prevBtn = button(mid, 'chevron-left', 'Previous page', () => this.turn(-1), 'sb-turn-btn');
    const where = mid.createDiv({ cls: 'sb-bar-where' });
    this.pageText = where.createDiv({ cls: 'sb-bar-page' });
    // Double-click the page number and it becomes a box to type the page into.
    where.setAttr('title', 'Double-click to go to a page');
    where.addEventListener('dblclick', e => { e.preventDefault(); this.askForPage(where); });
    this.pageFill = where.createDiv({ cls: 'sb-bar-track' }).createDiv({ cls: 'sb-bar-fill' });
    this.nextBtn = button(mid, 'chevron-right', 'Next page', () => this.turn(1), 'sb-turn-btn');
    bar.createDiv({ cls: 'sb-bar-sep' });

    const right = bar.createDiv({ cls: 'sb-bar-group' });
    this.fullBtn = button(right, 'maximize-2', 'Full screen (F)', () => this.toggleFullscreen(), 'sb-bar-wide');
    // Revise mode: every answer folded away, so the book reads as the list of what it asks.
    this.reviseBtn = button(right, 'graduation-cap', 'Revise mode (R)', () => this.toggleRevise(), 'sb-bar-wide');
    button(right, 'more-horizontal', 'More', e => this.showMenu(e));

    // Feedback, in the bottom right corner, the bar's own height: there whenever the book
    // is, written and sent from where the reader is. Too narrow for it beside the bar, it
    // is in the ⋯ menu instead (styles.css).
    // An icon alone, and one that says it: a speech bubble with a heart in it.
    const fb = this.contentEl.createEl('button', { cls: 'sb-feedback', attr: { type: 'button', 'aria-label': 'Send feedback', title: 'Send feedback' } });
    setIcon(fb, 'message-square-heart');
    if (!fb.querySelector('svg')) setIcon(fb, 'message-square');
    fb.onclick = () => this.giveFeedback();
  }

  giveFeedback() {
    new FeedbackModal(this.app, this.plugin.manifest.version).open();
  }

  // ── the book in a window of its own ─────────────────────────────────────
  //
  // Read beside the work it is about: a small window over the editor, which stays there
  // when the editor is full screen. Obsidian makes the window; the only thing asked of the
  // system is that it be kept on top (see `ui/float.ts`), and the page inside it is laid
  // out small — one page, a thin bar, no sidebar — because that is all there is room for.

  /**
   * Whether the reader is in a window of its own, and everything set up to match.
   *
   * Asked when the reader opens, when Obsidian moves it to another window, and on every
   * layout. Obsidian builds a tab's view in the main window and then moves it into the
   * new one, so at the moment the reader opens it is very often not yet where it will
   * be read; asking only then set nothing up, and the floating window came up with all of
   * Obsidian in it and two pages squeezed into the middle.
   */
  private checkWindow() {
    const own = this.ownWindow;
    if (own === !!this.undoFloat) return;
    if (own) this.undoFloat = this.beFloating();
    else { this.undoFloat?.(); this.undoFloat = null; }
    this.trace('window', { own, desk: [this.deskEl.clientWidth, this.deskEl.clientHeight] });
    // One page or two, and the bar, depend on it: the book is laid out again for it.
    this.later('resize', 0, () => this.relayout());
  }

  /** Makes this a book-only window, and returns what undoes it. */
  private beFloating(): () => void {
    const win = this.win, doc = this.doc;
    this.contentEl.addClass('sb-float');
    if (this.root || this.book) this.plugin.floating(this.root);
    // Nothing of Obsidian in here: no tab strip, no view header, no status bar. What is
    // wanted over the work is the book, and only the book.
    doc.body.addClass('sb-float-window');
    const grip = this.buildGrip();
    const f = this.plugin.data.settings.float || {};
    this.pinned = f.pinned !== false && pin(win, true, f.keepDock !== false);
    this.gripPin?.toggleClass('is-active', this.pinned);
    // What the system made of it, once it has had time to: the trace says whether the window
    // is on every desktop and whether Obsidian is in the Dock.
    win.setTimeout(() => this.trace('pinned', pinState(win)), 2500);
    // Any size at all: a strip down the side of the editor, or half the screen.
    resizable(win);
    // Opened, or brought back with the workspace: the same size in the same corner.
    toCorner(win);
    // At rest the window is the page: no buttons, no strip, no bar. The pointer anywhere in
    // the window brings all of them, the system's three included, and they stay until it
    // has really gone. The page is told the pointer left when it only went over the strip
    // the window is dragged by, or onto the system's buttons, so before anything is put
    // away the system is asked where the pointer is; still over the window, it asks again
    // a moment later.
    const root = doc.documentElement;
    let shown = false, hideTimer = 0;
    const show = () => {
      this.win.clearTimeout(hideTimer);
      if (shown) return;
      shown = true;
      this.contentEl.addClass('sb-hovering');
      systemButtons(win, true);
    };
    const hide = () => {
      this.win.clearTimeout(hideTimer);
      hideTimer = this.win.setTimeout(() => {
        if (cursorInside(win)) { hide(); return; }
        shown = false;
        this.contentEl.removeClass('sb-hovering');
        systemButtons(win, false);
      }, 300);
    };
    root.addEventListener('mouseenter', show);
    root.addEventListener('mousemove', show);
    root.addEventListener('mouseleave', hide);
    // The window's own resize, heard in the frame it happens, as well as the desk's: the
    // page keeps up with the edge being dragged rather than catching up after.
    let sizeFrame = 0;
    const resized = () => {
      win.cancelAnimationFrame(sizeFrame);
      sizeFrame = win.requestAnimationFrame(() => {
        if (this.followWindow()) this.later('resize', 180, () => this.relayout());
      });
    };
    win.addEventListener('resize', resized);
    // Coming back to the window: the glass put back on the page for the size it is now,
    // never for a size it had before.
    const focused = () => this.settleFloat();
    win.addEventListener('focus', focused);
    if (cursorInside(win)) show(); else systemButtons(win, false);
    return () => {
      win.removeEventListener('resize', resized);
      win.removeEventListener('focus', focused);
      win.cancelAnimationFrame(sizeFrame);
      this.win.clearTimeout(hideTimer);
      root.removeEventListener('mouseenter', show);
      root.removeEventListener('mousemove', show);
      root.removeEventListener('mouseleave', hide);
      this.contentEl.removeClass('sb-hovering');
      systemButtons(win, true);
      unfit(win);
      this.fitted = 0;
      if (this.pinned) pin(win, false);
      this.pinned = false;
      grip.remove();
      this.gripName = this.gripPin = null;
      doc.body.removeClass('sb-float-window');
      this.contentEl.removeClass('sb-float');
    };
  }

  /** The only chrome a floating book has: a hairline to drag it by, its name, the pin and
   *  the way out. Everything in it is this plugin's own, because the window's own has been
   *  taken away. The strip itself is the window's drag handle; the buttons on it are not,
   *  or they would move the window instead of being pressed. */
  private buildGrip(): HTMLElement {
    const grip = this.contentEl.createDiv({ cls: 'sb-grip' });
    this.gripName = grip.createDiv({ cls: 'sb-grip-name' });
    const acts = grip.createDiv({ cls: 'sb-grip-acts' });
    const btn = (icon: string, label: string, fn: () => void) => {
      const b = acts.createEl('button', { cls: 'sb-grip-btn', attr: { type: 'button', 'aria-label': label } });
      setIcon(b, icon);
      b.onclick = fn;
      return b;
    };
    // Back into Obsidian, beside the pin; the pin keeps the corner.
    btn('square-arrow-down-left', 'Put the book back in Obsidian', () => void this.plugin.dockBook(this));
    if (canFloat(this.win)) this.gripPin = btn('pin', 'Keep this window over other apps', () => this.togglePin());
    this.nameGrip();
    return grip;
  }

  /** What the floating window says it is showing: the book, and the note being read. */
  private nameGrip() {
    if (!this.gripName) return;
    const note = this.whereInNote()?.path;
    const title = note ? (this.book?.files.find(f => f.path === note)?.title || note.split('/').pop()?.replace(/\.md$/, '')) : '';
    this.gripName.setText([this.getDisplayText(), title].filter(Boolean).join('  ·  '));
  }

  /**
   * This tab, while its book is read in a floating window: the pages are covered by a card
   * that says where the book has gone, and the way to bring it back. Nothing under it is
   * thrown away, so the book is
   * back at once, at wherever the floating window had got to.
   */
  setAway(on: boolean) {
    if (on === this.away) return;
    this.away = on;
    this.contentEl.toggleClass('sb-is-away', on);
    this.awayEl?.remove();
    this.awayEl = null;
    if (!on) return;
    this.annotator?.closeCard();
    this.askbar?.close();
    const el = this.awayEl = this.contentEl.createDiv({ cls: 'sb-away' });
    const card = el.createDiv({ cls: 'sb-away-card' });
    setIcon(card.createDiv({ cls: 'sb-away-icon' }), 'picture-in-picture-2');
    card.createDiv({ cls: 'sb-away-title', text: 'Reading in a floating window' });
    card.createDiv({ cls: 'sb-away-sub', text: this.getDisplayText() });
    const acts = card.createDiv({ cls: 'sb-away-acts' });
    const back = acts.createEl('button', { cls: 'sb-away-btn mod-cta', attr: { type: 'button' } });
    setIcon(back.createSpan({ cls: 'sb-away-btn-i' }), 'square-arrow-down-left');
    back.createSpan({ text: 'Bring it back here' });
    back.onclick = () => {
      const f = this.plugin.floatingReader(this.root);
      if (f) void this.plugin.dockBook(f);
      else this.setAway(false);
    };
  }

  /** Over other applications, or an ordinary window again. */
  /** Obsidian in the Dock while the book floats, or out of it; the pin made again to match. */
  private setKeepDock(keep: boolean) {
    const s = this.plugin.data.settings;
    s.float = { ...(s.float || {}), keepDock: keep };
    this.plugin.save();
    if (!this.pinned) return;
    pin(this.win, false);
    this.pinned = pin(this.win, true, keep);
    this.win.setTimeout(() => this.trace('pinned', pinState(this.win)), 2500);
    new Notice(keep ? 'Obsidian stays in the Dock while the book floats.' : 'Obsidian leaves the Dock and the menu bar while the book floats, and comes back with the book.');
  }

  togglePin() {
    if (!this.ownWindow) return;
    this.pinned = pin(this.win, !this.pinned, this.plugin.data.settings.float?.keepDock !== false);
    this.win.setTimeout(() => this.trace('pinned', pinState(this.win)), 2500);
    this.gripPin?.toggleClass('is-active', this.pinned);
    const s = this.plugin.data.settings;
    s.float = { ...(s.float || {}), pinned: this.pinned };
    this.plugin.save();
    if (!this.pinned) new Notice('The book is an ordinary window now.');
  }

  /** The page counter as a box: a number typed and Enter goes there, Esc or a click away
   *  puts the counter back as it was. Pages are counted the way the counter counts them,
   *  from 1, over the whole book. */
  private askForPage(where: HTMLElement) {
    if (where.querySelector('.sb-bar-goto') || !this.map?.total) return;
    const total = this.map.total;
    const now = this.map.toGlobal(this.pos) + 1;
    const box = where.createEl('input', {
      cls: 'sb-bar-goto',
      attr: { type: 'text', inputmode: 'numeric', 'aria-label': `Go to page, 1 to ${total}`, placeholder: `1–${total}` },
    });
    box.value = String(now);
    where.addClass('is-going');
    let gone = false;
    const end = () => {
      if (gone) return;
      gone = true;
      box.remove();
      where.removeClass('is-going');
    };
    box.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); end(); return; }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const n = parseInt(box.value.replace(/[^0-9]/g, ''), 10);
      end();
      if (!Number.isFinite(n)) return;
      const page = Math.max(1, Math.min(total, n));
      if (page !== now) this.show(this.map.fromGlobal(page - 1));
    });
    box.addEventListener('blur', end);
    box.focus();
    box.select();
  }

  /** The ask panel folded away: the button keeps a dot while its thread is still there. */
  askRested(kept: boolean) {
    this.askBtn?.toggleClass('is-kept', kept);
  }

  /** A request running, with the panel open or folded away: the star on the button breathes. */
  askWorking(on: boolean) {
    this.askBtn?.toggleClass('is-working', on);
  }

  /** An answer waiting in a folded panel. */
  askDone(on: boolean) {
    this.askBtn?.toggleClass('is-done', on);
  }

  modeChanged() {
    const mode = this.annotator?.mode ?? null;
    const tool = this.inker?.tool ?? null;
    this.markerBtn.toggleClass('is-active', !!mode || !!tool);
    // The one button wears the colour of whatever is in hand, so the bar still says what
    // a press on the page will do.
    this.markerBtn.style.setProperty('--tool-dot',
      mode ? `var(--hl-${mode})` : tool && tool !== 'eraser' ? `var(--ink-${this.inker.color})` : 'transparent');
    if (!mode && !tool) this.closeToolMenu();
    else if (this.toolMenu?.hasClass('is-shown')) this.fillToolMenu();
  }

  // ── the tool menu: colours, and for annotate its tools ──────────────────

  private menuKind: 'marks' | null = null;
  private lastHl: Color = 'yellow';

  private openToolMenu(kind: 'marks', anchor: HTMLElement) {
    if (this.menuKind === kind && this.toolMenu.hasClass('is-shown')) { this.closeToolMenu(); return; }
    this.menuKind = kind;
    this.fillToolMenu();
    this.toolMenu.addClass('is-shown');
    const host = this.contentEl.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    const w = this.toolMenu.offsetWidth;
    this.toolMenu.style.left = `${Math.max(8, Math.min(host.width - w - 8, a.left - host.left + a.width / 2 - w / 2))}px`;
    this.toolMenu.style.bottom = `${host.bottom - a.top + 12}px`;
  }

  private closeToolMenu(): boolean {
    const was = !!this.toolMenu?.hasClass('is-shown');
    this.toolMenu?.removeClass('is-shown');
    this.menuKind = null;
    return was;
  }

  private fillToolMenu() {
    const m = this.toolMenu;
    m.empty();
    if (this.menuKind !== 'marks') return;
    const iconBtn = (parent: HTMLElement, icon: string, label: string, active: boolean, fn: () => void) => {
      const b = parent.createEl('button', { cls: 'sb-tm-btn' + (active ? ' is-active' : ''), attr: { type: 'button', 'aria-label': label, title: label } });
      setIcon(b, icon);
      b.onmousedown = e => e.preventDefault();
      b.onclick = () => { fn(); this.fillToolMenu(); };
      return b;
    };

    // One row of tools, in the order a hand reaches for them, then one row of colours
    // that belongs to whatever is in hand. Two palettes side by side only ever asked
    // "which of these ten?", which is not a question the page can answer.
    const tools = m.createDiv({ cls: 'sb-tm-row sb-tm-tools' });
    const mode = this.annotator.mode;
    const tool = this.inker.tool;
    const marker = tools.createEl('button', {
      cls: 'sb-tm-btn sb-tm-hl' + (mode ? ' is-active' : ''),
      attr: { type: 'button', 'aria-label': 'Highlighter (H)', title: 'Highlighter (H)' },
    });
    setIcon(marker, 'highlighter');
    marker.onmousedown = e => e.preventDefault();
    marker.onclick = () => { this.annotator.setMode(mode ? null : this.lastHl); this.fillToolMenu(); };
    for (const [t, label] of [['pen', 'Pen (P)'], ['arrow', 'Arrow'], ['text', 'Text']] as const) {
      const b = tools.createEl('button', { cls: 'sb-tm-btn' + (tool === t ? ' is-active' : ''), attr: { type: 'button', 'aria-label': label, title: label } });
      inkIcon(b, t);
      b.onmousedown = e => e.preventDefault();
      b.onclick = () => { this.inker.setTool(tool === t ? null : t); this.fillToolMenu(); };
    }
    tools.createDiv({ cls: 'sb-tm-sep' });
    // One eraser for both: it takes away highlights and drawings alike.
    iconBtn(tools, 'eraser', 'Eraser (E)', tool === 'eraser', () => this.inker.setTool(tool === 'eraser' ? null : 'eraser'));
    iconBtn(tools, 'undo-2', 'Undo (⌘Z)', false, () => this.inker.undo());
    tools.createDiv({ cls: 'sb-tm-sep' });
    iconBtn(tools, 'x', 'Put everything down', false, () => {
      this.annotator.setMode(null);
      this.inker.setTool(null);
      this.closeToolMenu();
    });

    const inking = tool === 'pen' || tool === 'arrow' || tool === 'text';
    const swatches = m.createDiv({ cls: 'sb-tm-row sb-tm-swatches' });
    if (inking) {
      for (const c of INK_COLORS) {
        const dot = swatches.createEl('button', { cls: `sb-tm-dot sb-ink-${c}` + (this.inker.color === c ? ' is-current' : ''), attr: { type: 'button', 'aria-label': c, title: c } });
        dot.onmousedown = e => e.preventDefault();
        dot.onclick = () => { this.inker.setColor(c); this.fillToolMenu(); };
      }
    } else {
      for (const c of ['yellow', 'green', 'blue', 'pink', 'purple'] as const) {
        const dot = swatches.createEl('button', { cls: `sb-tm-dot sb-c-${c}` + (mode === c ? ' is-current' : ''), attr: { type: 'button', 'aria-label': c, title: c } });
        dot.onmousedown = e => e.preventDefault();
        dot.onclick = () => { this.lastHl = c; this.annotator.setMode(c); this.fillToolMenu(); };
      }
    }
    swatches.createDiv({ cls: 'sb-tm-what', text: inking ? (tool === 'text' ? 'Text' : tool === 'arrow' ? 'Arrow' : 'Pen') : 'Highlighter' });
  }

  private updateChrome(start: number, pages: number) {
    const total = this.map.total;
    const first = Math.max(0, start);
    let last = Math.min(total, start + pages);
    // Read one page at a time (a phone held upright, the floating book), the counter names
    // the page in view, not the pair it belongs to.
    if (last - first > 1 && this.upright()) last = Math.min(total, first + this.side + 1);
    const shown = last - first > 1 ? `${first + 1}–${last}` : `${last}`;
    this.pageText.setText(`${this.counted ? '' : '≈ '}${shown} of ${total}`);
    this.pageText.setAttr('aria-label', this.counted ? 'Pages' : 'Still counting pages');
    if (this.gripName) this.nameGrip();
    this.pageFill.style.width = `${total ? (last / total) * 100 : 0}%`;
    this.fullBtn.empty();
    setIcon(this.fullBtn, this.isFullscreen() ? 'minimize-2' : 'maximize-2');
    this.fullBtn.setAttr('aria-label', this.isFullscreen() ? 'Leave full screen (F)' : 'Full screen (F)');
    this.fullBtn.toggleClass('is-active', this.isFullscreen());
    this.reviseBtn.toggleClass('is-active', this.folds.revise);
    this.reviseBtn.setAttr('aria-pressed', String(this.folds.revise));
    this.reviseBtn.setAttr('aria-label', this.folds.revise
      ? (this.folds.scope === 'done' ? 'Revise: ticked sections closed (R)' : 'Revise: every answer hidden (R)')
      : 'Revise mode (R)');
    this.prevBtn.toggleClass('is-disabled', start <= 0);
    this.nextBtn.toggleClass('is-disabled', last >= total);
    const frac = total > 1 ? start / (total - 1) : 0;
    this.scrubThumb.style.top = `${frac * 100}%`;
  }

  private prefetch() {
    if (!this.geo) return;
    const double = this.geo.double;
    const ahead = [this.map.step(this.pos, 1, double), this.map.step(this.map.step(this.pos, 1, double), 1, double), this.map.step(this.pos, -1, double)];
    for (const p of ahead) for (const s of this.map.spread(p, double)) void this.ensureFlow(s.entry);
  }

  savePosition() {
    const e = this.entries[this.pos.entry];
    if (!e || !this.book) return;
    const b = this.plugin.book(this.root);
    const at = this.captureAnchor();
    const block = at && at.block >= 0 ? at.block : undefined;
    if (b.position?.id === e.id && b.position.local === this.pos.local && b.position.block === block) return;
    b.position = { id: e.id, local: this.pos.local, ...(block === undefined ? {} : { block }) };
    this.plugin.data.lastBook = this.root;
    this.plugin.save();
  }

  // ── going places ────────────────────────────────────────────────────────

  async goToId(id: string) {
    if (/^(folder|map):/.test(id) || id === 'cover') {
      const i = this.entryIndex.get(id);
      if (i !== undefined) await this.travel({ entry: i, local: 0 });
    } else {
      await this.goToPath(id);
    }
  }

  async goToPath(path: string, subpath?: string, animate = true): Promise<boolean> {
    const i = this.entryIndex.get(path);
    if (i === undefined) return false;
    const go = (pos: Pos) => (animate ? this.travel(pos) : (this.show(pos), Promise.resolve()));
    let local = 0;
    if (subpath) {
      const file = this.app.vault.getFileByPath(path);
      const hi = file ? findHeading(await this.plugin.index.get(file), subpath) : -1;
      const entry = hi >= 0 ? this.entryOfHeading(path, hi) ?? i : i;
      const f = await this.ensureFlow(entry);
      if (hi >= 0) { await this.roomFor(f); local = this.headPage(path, hi) ?? 0; }
      const h = hi >= 0 ? f?.headingEls[hi] : null;
      await go({ entry, local });
      if (hi >= 0) this.stayOn(path, hi, f);
      if (h) this.blink([h]);
      return true;
    }
    await go({ entry: i, local });
    return true;
  }

  async goToHeading(path: string, index: number) {
    const i = this.entryOfHeading(path, index);
    if (i === undefined) return;
    const f = await this.ensureFlow(i);
    await this.roomFor(f);
    await this.travel({ entry: i, local: this.headPage(path, index) ?? 0 });
    this.stayOn(path, index, f);
    const h = f?.headingEls[index];
    if (h) this.blink([h]);
  }

  /** A diagram takes its room a moment after the words, and moves every heading under it to
   *  another page. That moment is waited for before a page is turned to, but not for long. */
  private async roomFor(f: Flow | null) {
    if (f) await Promise.race([f.fitted, new Promise<void>(r => this.win.setTimeout(r, 1200))]);
  }

  /** Where a slower diagram moved the heading after the book was turned to it, the book
   *  follows, unless the reader has gone somewhere since. */
  private stayOn(path: string, index: number, f: Flow | null) {
    const token = this.travelToken, { entry, local } = this.pos;
    void f?.fitted.then(() => {
      const now = this.headPage(path, index);
      if (now === undefined || now === local || token !== this.travelToken || this.pos.entry !== entry || this.pos.local !== local) return;
      this.show({ entry, local: now });
    });
  }

  // A search result: the page the words are on, and then the words themselves pulsing.
  // The heading is where to turn to; the line found is where exactly, when it can still be
  // seen (a line inside a folded answer cannot, so the heading has to do).
  async goToHit(hit: Hit) {
    const i = hit.headIndex >= 0 ? this.entryOfHeading(hit.path, hit.headIndex) : this.entryIndex.get(hit.path);
    if (i === undefined || !this.geo) return;
    const f = await this.ensureFlow(i);
    let local = hit.headIndex >= 0 ? this.headPage(hit.path, hit.headIndex) ?? 0 : 0;
    const head = hit.headIndex >= 0 ? f?.headingEls[hit.headIndex] ?? null : null;
    let found: HTMLElement | null = null;
    if (f && hit.quote.trim()) {
      found = findText(f.el, hit.quote);
      if (found) local = pageOf(found, f.el, this.geo.pageW);
    }
    await this.travel({ entry: i, local });
    const blink = found ? [found] : head ? [head] : [];
    if (blink.length) this.blink(blink);
  }

  async goToAnnotation(path: string, id: string) {
    const all = this.entriesOf(path);
    if (!all.length || !this.geo) return;
    const a = this.plugin.data.annotations[path]?.find(x => x.id === id);
    // A note on a drawing is on the drawing's own dot, not on any words.
    const sel = a?.on ? `.sb-note-dot[data-ann="${CSS.escape(id)}"]` : `mark[data-ann="${CSS.escape(id)}"]`;
    // In a note read in parts, the part whose text has the words is looked in first, and
    // the rest only if the words were written differently there (formatting, a link); a
    // note on a drawing says which part it is in.
    const order = a?.on ? [this.entryIndex.get(partId(path, keyPart(a.on).part)) ?? all[0]]
      : a && all.length > 1 ? await this.partsLikelyHolding(path, a.quote, all) : all;
    let i = all[0], f: Flow | null = null, mark: HTMLElement | null = null;
    for (const at of order) {
      const flow = await this.ensureFlow(at);
      const m = flow?.el.querySelector<HTMLElement>(sel) ?? null;
      if (!f) { i = at; f = flow; }
      if (m) { i = at; f = flow; mark = m; break; }
    }
    if (!this.geo) return;
    await this.travel({ entry: i, local: mark && f ? pageOf(mark, f.el, this.geo.pageW) : 0 });
    if (mark && f) this.blink([...Array.from(f.el.querySelectorAll<HTMLElement>(sel)), ...Array.from(f.el.querySelectorAll<HTMLElement>(`.sb-note-dot[data-ann="${CSS.escape(id)}"]`))]);
    // The drawing it is about, pointed out with it.
    if (a?.on && f) { const host = f.el.querySelector<HTMLElement>(`.sb-has-note .sb-note-dot[data-ann="${CSS.escape(id)}"]`)?.parentElement; if (host) this.blink([host]); }
  }

  // Where you were taken, pointed out: it pulses a few times over two seconds, then rests.
  private blink(els: HTMLElement[]) {
    for (const el of els) {
      el.removeClass('sb-flash');
      void el.offsetWidth;
      el.addClass('sb-flash');
    }
    this.win.setTimeout(() => els.forEach(el => el.removeClass('sb-flash')), 2100);
  }

  /** The entries of a note read in parts, those whose text holds the words first. */
  private async partsLikelyHolding(path: string, quote: string, entries: number[]): Promise<number[]> {
    const file = this.app.vault.getFileByPath(path);
    if (!file) return entries;
    const text = await this.plugin.knowledge.text(file);
    const loose = (s: string) => s.replace(/[*_`~>#|[\]()!]/g, '').replace(/\s+/g, ' ').toLowerCase();
    const want = loose(quote).trim().slice(0, 40);
    const has = (i: number) => {
      const e = this.entries[i];
      return e.kind === 'file' && !!e.part && loose(text.slice(e.part.from, e.part.to)).includes(want);
    };
    return [...entries.filter(has), ...entries.filter(i => !has(i))];
  }

  /** Whether an annotation's words were found the last time its note was drawn. In a note
   *  read in parts, only the parts drawn can say; null when none of them has it. */
  annotationFound(path: string, id: string): boolean | null {
    let seen = false;
    for (const f of this.flowsOf(path)) {
      if (!f.rendered) continue;
      const found = this.annotator.found(f.el, id);
      if (found) return true;
      if (found === false) seen = true;
    }
    return seen && !this.parts.has(path) ? false : null;
  }

  copyAnnotations() {
    if (!this.book) return;
    const all = this.plugin.data.annotations;
    const md = toMarkdown(this.book.files.map(f => ({ title: f.title, annotations: all[f.path] || [] })));
    void navigator.clipboard.writeText(md).then(() => new Notice('Highlights and notes copied as Markdown.'));
  }

  pageNumberOf(id: string, heading?: number): number | null {
    if (heading === undefined) {
      const i = this.entryIndex.get(id);
      return i === undefined ? null : this.map.offsets[i] + 1;
    }
    // A heading is counted in the entry that holds it: in a note read in parts, its part.
    const i = this.entryOfHeading(id, heading);
    const extra = this.headPage(id, heading);
    if (i === undefined || extra === undefined) return null;
    return this.map.offsets[i] + extra + 1;
  }

  /** What the contents list marks as where the reader is: a note, never one of its parts. */
  currentId(): string | undefined {
    const e = this.entries[this.pos.entry];
    return e?.kind === 'file' ? e.node.path : e?.id;
  }

  /** The heading the page in front sits under: the last one in the note that starts on
   *  this page or before it. Only headings whose pages have been measured count. */
  currentHeading(): { path: string; index: number } | null {
    const e = this.entries[this.pos.entry];
    if (!e || e.kind !== 'file') return null;
    const path = e.node.path;
    let best = -1;
    this.headingsOf(path).forEach((_, i) => {
      const at = this.entryOfHeading(path, i);
      const page = this.headPage(path, i);
      if (at === undefined || page === undefined) return;
      if (at < this.pos.entry || (at === this.pos.entry && page <= this.pos.local)) best = i;
    });
    return best >= 0 ? { path, index: best } : null;
  }

  private currentFile(): TFile | null {
    const e = this.entries[this.pos.entry];
    if (!e || e.kind !== 'file') return null;
    return this.app.vault.getFileByPath(e.node.path);
  }

  async openNote(beside: boolean, path?: string) {
    const file = path ? this.app.vault.getFileByPath(path) : this.currentFile();
    if (!file) { new Notice('This page is not a note.'); return; }
    const leaf = beside ? this.app.workspace.getLeaf('split', 'vertical') : this.app.workspace.getLeaf('tab');
    await leaf.openFile(file, beside ? { state: { mode: 'source' } } : undefined);
    // In full screen everything but the book is hidden, a new pane with it: there the note
    // opens as a window floating over the book instead.
    if (beside && this.isFullscreen()) this.floatLeaf(leaf);
  }

  // ── a note floating over the book in full screen ────────────────────────
  //
  // Obsidian's own editor, in its own pane, lifted out of the hidden layout: the pane is fixed
  // over the book, and everything between it and the book's pane is let through without
  // taking any room. Dragged by its title; closed with its button, or turned back into an
  // ordinary pane beside the book when full screen ends.

  private floating: { el: HTMLElement; leaf: WorkspaceLeaf; carriers: HTMLElement[]; close: HTMLElement; off: () => void } | null = null;

  private floatLeaf(leaf: WorkspaceLeaf) {
    this.unfloat();
    // The pane itself: the view's container sits directly inside it.
    const el = leaf.view.containerEl.closest<HTMLElement>('.workspace-leaf');
    if (!el) return;
    const carriers: HTMLElement[] = [];
    for (let p = el.parentElement; p && p !== activeDocument.body && !p.hasClass('sb-fs-path'); p = p.parentElement) {
      p.addClass('sb-fs-carrier');
      carriers.push(p);
    }
    el.addClass('sb-fs-float');
    const close = el.createDiv({ cls: 'sb-float-close clickable-icon', attr: { 'aria-label': 'Close' } });
    setIcon(close, 'x');
    close.onclick = () => { leaf.detach(); this.unfloat(); };
    // Dragging by the title bar, kept on the screen.
    const header = el.querySelector<HTMLElement>('.view-header');
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button, .clickable-icon, input, [contenteditable]')) return;
      e.preventDefault();
      const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = (m: PointerEvent) => {
        el.style.left = `${Math.max(0, Math.min(this.win.innerWidth - r.width, m.clientX - dx))}px`;
        el.style.top = `${Math.max(0, Math.min(this.win.innerHeight - 60, m.clientY - dy))}px`;
        el.addClass('sb-right-auto');
      };
      const up = () => { this.win.removeEventListener('pointermove', move); this.win.removeEventListener('pointerup', up); };
      this.win.addEventListener('pointermove', move);
      this.win.addEventListener('pointerup', up);
    };
    header?.addEventListener('pointerdown', down);
    // Closed some other way (a command, a hotkey): nothing is left floating.
    const ref = this.app.workspace.on('layout-change', () => { if (!el.isConnected) this.unfloat(); });
    this.floating = { el, leaf, carriers, close, off: () => { header?.removeEventListener('pointerdown', down); this.app.workspace.offref(ref); } };
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
  }

  private unfloat() {
    const f = this.floating;
    if (!f) return;
    this.floating = null;
    f.off();
    f.close.remove();
    f.carriers.forEach(c => c.removeClass('sb-fs-carrier'));
    const el = f.el;
    el.removeClass('sb-fs-float');
    for (const k of ['left', 'top', 'right']) el.style.removeProperty(k);
  }

  toggleContents() { this.contents.toggle(); }

  // ── full screen ─────────────────────────────────────────────────────────
  //
  // Obsidian contains every pane (contain: strict), so a pane cannot float over the app.
  // Instead the whole window goes full screen and everything but this book is hidden:
  // sidebars, tabs, ribbon, status bar, other panes. Obsidian's own menus, previews and
  // notices keep working, because nothing has been moved.

  isFullscreen(): boolean {
    return this.containerEl.hasClass('sb-fs-leaf');
  }

  toggleFullscreen() {
    this.setFullscreen(!this.isFullscreen());
  }

  /** Opened by a double-click on the shelf: full screen, two facing pages, until full
   *  screen is left; the reader's own layout setting is not changed by it. */
  private presenting = false;

  present() {
    this.presenting = true;
    this.setFullscreen(true);
  }

  // Going full screen is two movements, and the book moves in one of them:
  //
  //   1. both sidebars go, and nothing else moves;
  //   2. the chrome goes, the window takes the screen, and the book grows once, from
  //      where it was straight to the whole of it.
  //
  // Leaving is the same two backwards. It used to be three, with the book growing at the
  // end of each, and three growths of the same object in a row read as a scramble rather
  // than as one thing getting bigger. While the room is changing size the book holds still
  // and is laid out once, at the end of a movement, from the place it was last seen, so it
  // never reflows mid-flight.
  private fsToken = 0;
  private fsMoving = false;
  private folded: Array<{ collapse(): void; expand(): void }> = [];

  /** What the last request asked for, so the same request twice does not start a second
   *  movement. Leaving full screen is one press heard two or three ways: the key handler,
   *  the window telling us it has left, the menu. The second of them used to abandon the
   *  first movement half way through, and the book was left laid out for a room it no
   *  longer had, with nothing that would lay it out again. */
  private fsWant: boolean | null = null;

  setFullscreen(on: boolean) {
    if (this.fsWant === on) return;
    this.fsWant = on;
    if (!on) { this.presenting = false; this.unfloat(); }
    const token = ++this.fsToken;
    const motion = !stillness(this.contentEl);
    if (!motion) { this.fsSwitch(on); void this.fsWindow(on); this.later('resize', 80, () => this.relayout()); return; }
    const body = activeDocument.body;
    body.addClass('sb-fs-anim');
    void (on ? this.fsEnter(token) : this.fsLeave(token)).finally(() => {
      if (token !== this.fsToken) return;
      // Whatever happened on the way, the book ends the movement dressed for the state it
      // was asked for, and free to lay itself out again.
      body.removeClass('sb-fs-fade', 'sb-fs-fold');
      this.fsMoving = false;
      if (this.isFullscreen() !== on) this.fsSwitch(on);
      this.win.setTimeout(() => {
        if (token !== this.fsToken) return;
        body.removeClass('sb-fs-anim');
        // The window finishes moving in its own time, and whatever the movement thought the
        // room was, this is the last word on it: wait for the desk to hold still, drop
        // anything left over from the growth, and lay the book out for what is really there.
        void this.settle().then(() => {
          if (token !== this.fsToken) return;
          this.deskEl.removeClass('is-growing');
          this.deskEl.style.removeProperty('transform');
          this.deskEl.style.removeProperty('transform-origin');
          this.relayout();
        });
      }, 700);
    });
  }

  /** One movement: the room changes, the book holds still, then it is laid out and grows
   *  into the room from where it was. */
  private async move(token: number, change: () => void | Promise<void>): Promise<boolean> {
    this.fsMoving = true;
    await change();
    await this.settle();
    if (token !== this.fsToken) return false;
    this.grow();
    return true;
  }

  private async fsEnter(token: number) {
    const body = activeDocument.body;
    this.markFsPath(true);
    // The book holds still from here until the end of a movement, so the pane changing
    // width under it does not set off a relayout of its own.
    this.fsMoving = true;
    // 1. Both sidebars go, the way Obsidian folds them, and nothing else happens while
    //    they do. Faded out first, then folded for real behind the fade, where the one
    //    frame Obsidian takes over it cannot be seen.
    const ws = this.app.workspace as unknown as Record<string, { collapsed?: boolean; collapse?(): void; expand?(): void } | undefined>;
    this.folded = [];
    for (const k of ['leftSplit', 'rightSplit']) {
      const side = ws[k];
      if (side && side.collapsed === false && side.collapse && side.expand) {
        this.folded.push(side as { collapse(): void; expand(): void });
      }
    }
    if (this.folded.length) {
      body.addClass('sb-fs-fold');
      await wait(220);
      if (token !== this.fsToken) return;
      for (const side of this.folded) side.collapse();
      body.removeClass('sb-fs-fold');
      await wait(260);
      if (token !== this.fsToken) return;
    }

    // 2. Full screen: the app around the book fades out, the window takes the screen, and
    //    the book grows once into the whole of it.
    body.addClass('sb-fs-fade');
    await wait(240);
    if (token !== this.fsToken) return;
    await this.move(token, async () => {
      this.fsSwitch(true);
      await this.fsWindowSoon(true);
    });
    body.removeClass('sb-fs-fade');
  }

  private async fsLeave(token: number) {
    const body = activeDocument.body;
    // 1. The screen goes back to the rest of the machine, the app comes back around the
    //    book, and the book shrinks once into the pane it started in.
    body.addClass('sb-fs-fade');
    const ok = await this.move(token, async () => {
      // The book takes off its full-screen dress first and the window gives the screen
      // back after. The other way round, the book was left in full screen on a window
      // that had already left it whenever Electron failed to settle the promise.
      this.fsSwitch(false);
      await this.fsWindowSoon(false);
    });
    body.removeClass('sb-fs-fade');
    if (!ok) return;

    // 2. And last the sidebars, which is how they went: the book gives that room back the
    //    same way it took it.
    if (!this.folded.length) return;
    await wait(220);
    if (token !== this.fsToken) return;
    body.addClass('sb-fs-fold');
    for (const side of this.folded) side.expand();
    this.folded = [];
    await new Promise(r => this.win.requestAnimationFrame(() => this.win.requestAnimationFrame(r)));
    if (token !== this.fsToken) return;
    body.removeClass('sb-fs-fold');
    await this.move(token, () => undefined);
  }

  /** Out of full screen at once, with nothing to animate: the book is closing. */
  private leaveNow() {
    this.fsToken++;
    this.fsWant = false;
    this.fsMoving = false;
    this.presenting = false;
    this.unfloat();
    this.fsSwitch(false);
    void this.fsWindow(false);
    for (const side of this.folded) side.expand();
    this.folded = [];
    this.doc.body.removeClass('sb-fs-fade', 'sb-fs-fold', 'sb-fs-anim');
  }

  private markFsPath(on: boolean) {
    for (const el of this.fsPath) el.removeClass('sb-fs-path');
    this.fsPath = [];
    if (!on) return;
    for (let el: HTMLElement | null = this.containerEl; el && el !== activeDocument.body; el = el.parentElement) {
      el.addClass('sb-fs-path');
      this.fsPath.push(el);
    }
  }

  /** The book's own state: Obsidian around it hidden, or shown. */
  private fsSwitch(on: boolean) {
    this.markFsPath(on);
    this.doc.body.toggleClass('sb-fs', on);
    this.containerEl.toggleClass('sb-fs-leaf', on);
    if (this.geo) this.updateChrome(this.map.spreadStart(this.pos, this.geo.double), this.geo.double ? 2 : 1);
  }

  /** The window's full screen, waited for, but never for longer than a movement: Electron
   *  does not always settle the promise it hands back, and a step that waits on it for
   *  ever leaves the book in a state nothing will take it out of. */
  private async fsWindowSoon(on: boolean) {
    await Promise.race([this.fsWindow(on), wait(900)]);
  }

  /** The window: the whole screen, or back. */
  private fsWindow(on: boolean): Promise<void> {
    const root = this.doc.documentElement;
    if (on && !this.doc.fullscreenElement && root.requestFullscreen) {
      // Awaited, so the book is laid out once for the screen it ends up with rather than
      // once for the pane and again when the window arrives.
      return root.requestFullscreen().then(() => { this.nativeFs = true; this.holdEsc(true); }, () => { /* no full-screen window here: the book still fills Obsidian */ });
    } else if (on && this.doc.fullscreenElement) {
      this.nativeFs = true;
      this.holdEsc(true);
    } else if (!on && this.nativeFs && this.doc.fullscreenElement) {
      this.nativeFs = false;
      this.holdEsc(false);
      return this.doc.exitFullscreen().catch(() => undefined);
    }
    return Promise.resolve();
  }

  // Escape belongs to the book, not to the window.
  //
  // A window in its own full screen leaves it the moment Escape is pressed, before any
  // script sees the key, so one press would close a diagram and drop out of full screen
  // together. Keyboard lock hands Escape back to the page while it lasts (holding it still
  // leaves, which is the browser's own way out). Where it is not allowed, nothing is lost:
  // the key still closes the diagram, the window just leaves its full screen as well.
  private holdEsc(on: boolean) {
    const kb = (navigator as Navigator & { keyboard?: { lock(keys: string[]): Promise<void>; unlock(): void } }).keyboard;
    if (!kb?.lock) return;
    try {
      if (on) void kb.lock(['Escape']).catch(() => undefined);
      else kb.unlock();
    } catch {
      /* not allowed here */
    }
  }

  // Until the desk has kept one size for a few frames: the window's own full-screen
  // animation and the sidebars folding both take a moment.
  private async settle() {
    let last = '';
    let still = 0;
    const until = performance.now() + 1600;
    while (performance.now() < until && still < 8) {
      await new Promise(r => this.win.requestAnimationFrame(r));
      const r = this.deskEl.getBoundingClientRect();
      const now = `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)}`;
      still = now === last ? still + 1 : 0;
      last = now;
    }
  }

  // Lays the book out for the room it now has and lets it grow (or shrink) there from where
  // it was on the screen a moment ago.
  private grow() {
    const from = this.spreadEl.getBoundingClientRect();
    this.fsMoving = false;
    this.relayout();
    const to = this.spreadEl.getBoundingClientRect();
    const desk = this.deskEl.getBoundingClientRect();
    if (!from.width || !to.width) return;
    const k = from.width / to.width;
    const tx = from.left - desk.left - k * (to.left - desk.left);
    const ty = from.top - desk.top - k * (to.top - desk.top);
    const d = this.deskEl;
    d.removeClass('is-growing');
    d.style.transform = `translate(${tx}px, ${ty}px) scale(${k})`;
    void d.offsetWidth;
    // Laying the book out again is a real reflow, and starting the movement in the same
    // frame spends its first frames on that work, which is the stutter at the top of the
    // growth. Two frames of waiting and it starts on a quiet thread.
    this.win.requestAnimationFrame(() => this.win.requestAnimationFrame(() => {
      d.addClass('is-growing');
      d.style.removeProperty('transform');
      this.win.setTimeout(() => { d.removeClass('is-growing'); d.style.removeProperty('transform-origin'); }, 620);
    }));
  }

  toggleLayout() {
    const s = this.plugin.data.settings;
    s.layout = this.geo?.double ? 'single' : 'double';
    this.plugin.twoBesideAsk = s.layout === 'double';
    this.plugin.save();
    this.relayout();
    if (s.layout === 'double' && !this.geo?.double) new Notice('This pane is too narrow for two pages.');
  }

  // Right-click on a page: where this is (the note, and the topic the pointer is in), the
  // selected words, and the note itself.
  private pageMenu(evt: MouseEvent) {
    const t = evt.target as HTMLElement;
    const flowEl = t.closest<HTMLElement>('.sb-flow');
    const id = flowEl?.dataset.id || '';
    const path = flowEl?.dataset.path || id.replace(/^(folder|map):/, '');
    if (!path || id === 'cover' || id === 'contents' || id === 'back') return;
    evt.preventDefault();
    let heading: number | undefined;
    const f = this.flows.get(id);
    if (flowEl?.dataset.path && f) {
      f.headingEls.forEach((h, i) => {
        if (h && (h === t || h.contains(t) || h.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING)) heading = i;
      });
    }
    const menu = new Menu();
    // Right-click inside a block and the whole of it can be asked about, or written on:
    // the callout, the table, the listing, the diagram. The block is named so it is clear
    // what will go, or what the note will be about.
    const block = flowEl?.dataset.path ? t.closest<HTMLElement>('.sb-body > *') : null;
    const dia = flowEl?.dataset.path ? this.drawingAt(t) : null;
    if (block) {
      const heads = /^H[1-6]$/.test(block.tagName);
      const kind = block.matches('.callout') ? 'callout'
        : block.tagName === 'TABLE' ? 'table'
        : block.tagName === 'PRE' ? 'code'
        : block.matches('.mermaid, .sb-diagram, .sb-ph') ? 'diagram'
        : block.matches('ul, ol') ? 'list'
        : heads ? 'heading'
        : 'passage';
      if (AskBar.possible() && !heads) {
        menu.addItem(i => i.setTitle(`Ask about this ${kind}`).setIcon('sparkles').onClick(() => this.askbar.askBlock(block, path)));
      }
      // A starred heading says what the market wants it for.
      const starAt = heads && block.dataset.sbIndex !== undefined ? this.plugin.market.starOf(`${path}#${block.dataset.sbIndex}`) : undefined;
      if (starAt) {
        menu.addItem(i => i.setTitle(`Why the job market wants this: ${skillLabel(starAt.skills[0])}`).setIcon('briefcase')
          .onClick(() => this.contents.showTopic(`${path}#${block.dataset.sbIndex}`)));
      }
      // Selected words are what the note is about when there are any; otherwise the whole
      // block, highlighted under the note the way the selection bar would highlight it.
      const words = this.annotator.selected();
      const anchor = flowEl?.dataset.path ? this.noteAnchorAt(t) : null;
      if (anchor) {
        const what = anchor.label.startsWith('Picture') ? 'picture' : 'diagram';
        const noted = (this.plugin.data.annotations[path] || []).some(a => a.on === anchor.key);
        menu.addItem(i => i.setTitle(noted ? `Open the ${what}'s note` : `Note on this ${what}`).setIcon('sticky-note')
          .onClick(() => this.annotator.noteOnDrawing(anchor.path, anchor.key, anchor.label, anchor.el)));
      } else if (words && words.path === path) {
        menu.addItem(i => i.setTitle('Note on these words').setIcon('sticky-note')
          .onClick(() => this.annotator.noteOnWords(words)));
      } else {
        menu.addItem(i => i.setTitle(`Note on this ${kind}`).setIcon('sticky-note')
          .onClick(() => this.annotator.noteOnBlock(path, block)));
      }
      menu.addSeparator();
    }
    // Bookmarks: the picture or line under the pointer, and always the page itself.
    if (flowEl?.dataset.path) {
      // A drawing has no button of its own, so it is kept by its place among the note's
      // drawings: the third diagram in the note, and so on. Its words are its boxes, and
      // run together they read as one long word, so the label names them one by one.
      if (dia) {
        const part = keyPart(dia.key).part;
        const on = this.plugin.data.bookmarks.some(b => b.path === path && b.key === dia.key);
        menu.addItem(i => i.setTitle(on ? 'Unmark diagram' : 'Bookmark diagram').setIcon('bookmark')
          .onClick(() => {
            const kept = this.plugin.toggleBookmark({ kind: 'image', path, key: dia.key, label: dia.label, ...(part ? { part } : {}) });
            if (kept) this.nameBookmark(path, dia.key, dia.el.getBoundingClientRect());
          }));
      }
      const host = dia ? null : t.closest<HTMLElement>('[data-sb-mark]');
      if (host) {
        const kind = host.dataset.sbMarkKind === 'image' ? (host.matches('.mermaid, .sb-anim, .sb-diagram, .sb-ph') ? 'diagram' : 'picture') : 'line';
        const on = host.hasClass('is-marked');
        menu.addItem(i => i.setTitle(on ? `Unmark ${kind}` : `Bookmark ${kind}`)
          .setIcon('bookmark').onClick(() => this.bookmarkHost(flowEl.dataset.path!, host)));
      }
      const local = this.geo ? pageOf(t, flowEl, this.geo.pageW) : 0;
      const pagePart = Number(flowEl.dataset.part) || 0;
      const pageOn = this.plugin.data.bookmarks.some(b => b.path === path && b.key === pageKey(local, pagePart));
      menu.addItem(i => i.setTitle(pageOn ? 'Unmark page' : 'Bookmark page')
        .setIcon('bookmark-plus').onClick(() => this.bookmarkPage(path, local, pagePart)));
      menu.addSeparator();
    }
    const topic = heading !== undefined ? this.headingsOf(path)[heading]?.text : undefined;
    menu.addItem(i => i.setTitle('Copy location').setIcon('copy').onClick(() => this.plugin.copyLocation(path, heading)));
    if (topic) menu.addItem(i => i.setTitle('Copy note location').setIcon('file').onClick(() => this.plugin.copyLocation(path)));
    const sel = this.doc.getSelection();
    const words = sel && !sel.isCollapsed ? sel.toString() : '';
    if (words.trim()) menu.addItem(i => i.setTitle('Copy').setIcon('clipboard-copy').onClick(() => void navigator.clipboard.writeText(words)));
    if (flowEl?.dataset.path) {
      menu.addSeparator();
      menu.addItem(i => i.setTitle('Open note').setIcon('file-text').onClick(() => void this.openNote(false, path)));
      menu.addItem(i => i.setTitle('Edit beside').setIcon('pencil').onClick(() => void this.openNote(true, path)));
    }
    menu.showAtMouseEvent(evt);
  }

  // The rest of the book's controls. What is used while reading stands at the top; the
  // three sets that are set once and left alone — how the page is laid out, what it is
  // set in, what the book itself is called — each fold into one line, so the menu is
  // read at a glance instead of scanned.
  private showMenu(evt: MouseEvent) {
    const menu = new Menu();
    const st = this.plugin.data.settings;

    // A book read very narrow keeps only Ask and the page on its bar (see `.sb-bar` under
    // 300px in styles.css); what the bar let go of is here instead.
    if (this.contentEl.clientWidth <= NARROW_BAR) {
      menu.addItem(i => i.setTitle('Next page').setIcon('chevron-right').onClick(() => this.turn(1)));
      menu.addItem(i => i.setTitle('Previous page').setIcon('chevron-left').onClick(() => this.turn(-1)));
      const from = (evt.target as HTMLElement | null)?.closest<HTMLElement>('button') ?? this.askBtn;
      menu.addItem(i => i.setTitle('Bookmarks').setIcon('bookmark').onClick(() => this.marks.toggle(from)));
      menu.addSeparator();
    }
    // Every version of the note in front of you, and the way back to one.
    menu.addItem(i => i.setTitle('History of this note').setIcon('history').onClick(() => {
      const here = this.currentChapter();
      const path = here?.path
        || this.contentEl.querySelector<HTMLElement>('.sb-flow[data-path]')?.dataset.path
        || '';
      this.historyPanel.toggle(path);
    }));
    menu.addItem(i => i.setTitle('Mark done').setIcon('check-check').onClick(() => this.markSpread(true)));
    menu.addItem(i => i.setTitle('Send feedback').setIcon('message-square-heart').onClick(() => this.giveFeedback()));
    menu.addItem(i => i.setTitle('Find').setIcon('search').onClick(() => this.contents.openSearch()));
    menu.addItem(i => i.setTitle(this.isFullscreen() ? 'Leave full screen' : 'Full screen')
      .setIcon(this.isFullscreen() ? 'minimize-2' : 'maximize-2').onClick(() => this.toggleFullscreen()));
    // The other way round from full screen: the book beside the work rather than over it.
    if (this.ownWindow) {
      if (canFloat(this.win)) {
        menu.addItem(i => i.setTitle(this.pinned ? 'Stop keeping it on top' : 'Keep it over other apps')
          .setIcon('pin').onClick(() => this.togglePin()));
        // A Mac that will not keep the book over a full-screen app while Obsidian is in the
        // Dock keeps it there with Obsidian out of it.
        if (Platform.isMacOS) {
          const keep = this.plugin.data.settings.float?.keepDock !== false;
          menu.addItem(i => i.setTitle('Keep Obsidian in the Dock').setIcon('dock').setChecked(keep)
            .onClick(() => this.setKeepDock(!keep)));
        }
      }
      menu.addItem(i => i.setTitle('Put the book back in Obsidian').setIcon('square-arrow-down-left')
        .onClick(() => void this.plugin.dockBook(this)));
    } else if (!Platform.isMobile) {
      menu.addItem(i => i.setTitle('Read in a floating window').setIcon('picture-in-picture-2')
        .onClick(() => void this.plugin.floatBook(this.root, this.here())));
    }

    const here: ReviseScope | 'off' = this.folds.revise ? this.folds.scope : 'off';
    menu.addItem(i => {
      i.setTitle('Revise').setIcon('graduation-cap');
      const sub = (i as MenuItem & { setSubmenu(): Menu }).setSubmenu();
      const way = (title: string, what: ReviseScope | 'off') =>
        sub.addItem((x: MenuItem) => x.setTitle(title).setChecked(here === what).onClick(() => this.toggleRevise(what)));
      way('What I have ticked', 'done');
      way('Every answer', 'all');
      way('Off', 'off');
    });
    menu.addSeparator();

    menu.addItem(i => {
      i.setTitle('Layout').setIcon('book-open');
      const sub = (i as MenuItem & { setSubmenu(): Menu }).setSubmenu();
      const lay = (title: string, icon: string, value: 'double' | 'single' | 'auto') =>
        sub.addItem((x: MenuItem) => x.setTitle(title).setIcon(icon).setChecked((this.plugin.besideAsk() ? 'single' : st.layout) === value).onClick(() => this.plugin.setLook({ layout: value })));
      lay('Two pages', 'book-open', 'double');
      lay('One page', 'file', 'single');
      lay('Fit the pane', 'maximize', 'auto');
      sub.addSeparator();
      // Text size sets the words again, larger or smaller on the same page; zoom only
      // shows the whole book larger or smaller.
      const text = st.textSize ?? 18;
      sub.addItem((x: MenuItem) => x.setTitle(`Bigger (${text} px)`).setIcon('a-large-small')
        .setDisabled(text >= TEXT_SIZES[TEXT_SIZES.length - 1]).onClick(() => this.plugin.stepText(1)));
      sub.addItem((x: MenuItem) => x.setTitle('Smaller').setIcon('a-large-small')
        .setDisabled(text <= TEXT_SIZES[0]).onClick(() => this.plugin.stepText(-1)));
      if (text !== 18) sub.addItem((x: MenuItem) => x.setTitle('As the book (18 px)').setIcon('rotate-ccw').onClick(() => this.plugin.setLook({ textSize: 18 })));
      sub.addSeparator();
      const zoom = Math.round((st.zoom ?? 1) * 100);
      sub.addItem((x: MenuItem) => x.setTitle(`Zoom in (${zoom}%)`).setIcon('zoom-in').onClick(() => this.plugin.setZoom((st.zoom ?? 1) * 1.1)));
      sub.addItem((x: MenuItem) => x.setTitle('Zoom out').setIcon('zoom-out').onClick(() => this.plugin.setZoom((st.zoom ?? 1) / 1.1)));
      if (zoom !== 100) sub.addItem((x: MenuItem) => x.setTitle('Fit (100%)').setIcon('scan').onClick(() => this.plugin.setZoom(1)));
    });

    menu.addItem(i => {
      i.setTitle('Look').setIcon('type');
      const sub = (i as MenuItem & { setSubmenu(): Menu }).setSubmenu();
      const look = this.plugin.lookOf(this.root);
      const set = (patch: { font?: 'default' | 'serif' | 'hand'; binding?: 'spiral' | 'normal' }) =>
        this.plugin.setBookLook(this.root, patch);
      const face = (title: string, icon: string, value: 'default' | 'serif' | 'hand') =>
        sub.addItem((x: MenuItem) => x.setTitle(title).setIcon(icon).setChecked(look.font === value).onClick(() => set({ font: value })));
      face('Default', 'type', 'default');
      face('Serif', 'type', 'serif');
      face('Handwriting', 'pen-line', 'hand');
      sub.addSeparator();
      const bind = (title: string, icon: string, value: 'spiral' | 'normal') =>
        sub.addItem((x: MenuItem) => x.setTitle(title).setIcon(icon).setChecked(look.binding === value).onClick(() => set({ binding: value })));
      bind('Spiral binding', 'notebook', 'spiral');
      bind('Normal binding', 'book', 'normal');
      sub.addSeparator();
      sub.addItem((x: MenuItem) => x.setTitle('Book colour…').setIcon('palette').onClick(() => this.pickColor()));
      if (this.root) sub.addItem((x: MenuItem) => x.setTitle('Rename book…').setIcon('pencil-line').onClick(() => this.plugin.renameBook(this.root)));
    });
    menu.addSeparator();

    menu.addItem(i => i.setTitle('Undo').setIcon('undo-2').setDisabled(!this.plugin.history.canUndo()).onClick(() => void this.plugin.undo()));
    menu.addItem(i => i.setTitle('Redo').setIcon('redo-2').setDisabled(!this.plugin.history.canRedo()).onClick(() => void this.plugin.redo()));
    menu.addSeparator();
    menu.addItem(i => i.setTitle('Open note').setIcon('file-text').onClick(() => this.openNote(false)));
    menu.addItem(i => i.setTitle('Edit beside').setIcon('pencil').onClick(() => this.openNote(true)));
    menu.showAtMouseEvent(evt);
  }

  // ── input ───────────────────────────────────────────────────────────────

  private onClick(e: MouseEvent) {
    const t = e.target as HTMLElement;
    const check = t.closest<HTMLElement>('[data-sb-check]');
    const flowEl = t.closest<HTMLElement>('.sb-flow');
    const fold = t.closest<HTMLElement>('[data-sb-fold]');
    if (fold && flowEl?.dataset.path) {
      e.preventDefault();
      this.foldHeading(flowEl.dataset.path, Number(fold.dataset.sbFold));
      return;
    }
    const task = t.closest<HTMLElement>('[data-sb-task]');
    if (task && flowEl?.dataset.path) {
      e.preventDefault();
      const path = flowEl.dataset.path;
      const owner = task.closest<HTMLElement>('li') || task.closest<HTMLElement>('[data-sb-blk]');
      const done = !owner?.hasClass('is-done');
      if (done) { task.addClass('sb-tick-new'); this.win.setTimeout(() => task.removeClass('sb-tick-new'), 700); }
      this.plugin.setTask(path, task.dataset.sbTask!, done, task.dataset.sbOrig === '1');
      for (const f of this.flows.values()) if (f.el.dataset.path === path) taskState(f.el, this.plugin.data.tasks[path]);
      return;
    }
    if (check && flowEl?.dataset.path) {
      e.preventDefault();
      // The tick is drawn, once, when it is made; never again as the page is turned to.
      if (!check.parentElement?.hasClass('is-done')) {
        check.addClass('sb-tick-new');
        this.win.setTimeout(() => check.removeClass('sb-tick-new'), 700);
      }
      // The note's own title stands for the whole note.
      if (check.parentElement?.hasClass('sb-lead')) this.toggleFile(flowEl.dataset.path);
      else this.toggleHeading(flowEl.dataset.path, Number(check.dataset.sbCheck));
      return;
    }
    const markBtn = t.closest<HTMLElement>('.sb-mark');
    if (markBtn && flowEl?.dataset.path) {
      e.preventDefault();
      const host = markBtn.closest<HTMLElement>('[data-sb-mark]');
      if (host) this.bookmarkHost(flowEl.dataset.path, host);
      return;
    }
    const askDot = t.closest<HTMLElement>('.sb-ask-dot');
    if (askDot && flowEl?.dataset.path && askDot.dataset.ask) {
      e.preventDefault();
      this.askbar.openThread(flowEl.dataset.path, askDot.dataset.ask);
      return;
    }
    if (this.annotator.click(t)) return;

    const go = t.closest<HTMLElement>('[data-sb-go]');
    if (go?.dataset.sbGo) { void this.goToId(go.dataset.sbGo); return; }

    const a = t.closest<HTMLAnchorElement>('a');
    if (a) {
      const source = flowEl?.dataset.path || '';
      if (a.hasClass('internal-link')) {
        e.preventDefault();
        void this.followLink(a.getAttr('data-href') || a.getAttr('href') || '', source, Keymap.isModEvent(e));
      } else if (a.hasClass('tag')) {
        e.preventDefault();
      } else {
        const href = a.getAttr('href') || '';
        if (/^[a-z][a-z0-9+.-]*:/i.test(href)) { e.preventDefault(); this.win.open(href); }
      }
      return;
    }

    // A picture opens full size: a chapter map, a diagram, an image.
    if (!(this.doc.getSelection()?.isCollapsed ?? true)) return;
    const slice = t.closest<HTMLElement>('[data-sb-map]');
    if (slice?.dataset.sbMap) { this.openMap(slice.dataset.sbMap); return; }
    const box = t.closest<HTMLElement>('.mermaid');
    const svg = box?.querySelector<SVGSVGElement>(':scope > .sb-diagram svg') ?? box?.querySelector('svg');
    if (box && svg) {
      const size = svgSize(svg);
      // The part that was clicked (a diagram split over pages has one per page) is where it
      // grows from; every part is the whole drawing, shifted, so its box is the drawing's.
      const hit = t.closest<SVGSVGElement>('.sb-diagram svg') ?? svg;
      const natural = (el: SVGSVGElement) => {
        el.setAttribute('width', String(size.w));
        el.setAttribute('height', String(size.h));
        for (const [k, v] of [['width', `${size.w}px`], ['height', `${size.h}px`], ['max-width', 'none'],
          ['max-height', 'none'], ['margin', '0'], ['display', 'block']]) el.style.setProperty(k, v, 'important');
        return el;
      };
      // Inside Obsidian's own diagram container, so a copy keeps the styles it was drawn with.
      const holder = (el: SVGSVGElement, cls: string) => {
        const host = createDiv({ cls: `sb-viewer-diagram markdown-rendered ${cls}` });
        host.createDiv({ cls: 'mermaid' }).appendChild(el);
        return host;
      };
      // As the book draws it: every colour, line and letter it has on the page, written onto
      // the copy, because the book's styles only reach inside the book.
      const book = holder(natural(bakedCopy(svg, 'view')), 'is-book');
      const paper = paperOf(box);
      book.style.background = paper.bg;
      book.style.color = paper.ink;
      const plain = holder(natural(detachedCopy(svg, 'plain')), 'is-plain');
      const path = flowEl?.dataset.path || '';
      const whole = (box.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
      // A drawing too tall for one page is cut into strips, and each strip is a window on
      // to the same picture: the strip is what the reader sees, so that is what the
      // picture comes out of and goes back into, not the whole drawing behind it.
      const source = (hit.closest<HTMLElement>('.sb-dstrip')) || (box);
      const rectNow = (): DOMRect | null => {
        if (!source.isConnected) return null;
        const r = source.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) return null;
        if (r.bottom < 8 || r.top > this.win.innerHeight - 8) return null;
        if (r.right < 8 || r.left > this.win.innerWidth - 8) return null;
        return r;
      };
      // What is written about this drawing goes with it: a note read beside the picture it
      // is about, rather than left behind on the page under it.
      const dia = this.drawingAt(box);
      const notes = dia
        ? (this.plugin.data.annotations[dia.path] || [])
          .filter(a => a.on === dia.key && (a.note.trim() || voicesOf(a).length))
          .sort((a, b) => a.created - b.created)
          .map(a => ({ color: a.color, text: a.note.trim(), voices: voicesOf(a).length, when: a.updated }))
        : [];
      new Viewer(this.app, book, size, 'Diagram', {
        from: rectNow() || hit.getBoundingClientRect(),
        back: rectNow,
        plain,
        notes,
        onAsk: path && AskBar.possible()
          ? text => this.askbar.askNode(path, text, whole, box)
          : undefined,
      }).open();
      return;
    }
    const img = t.closest<HTMLImageElement>('.sb-flow img');
    if (img && img.naturalWidth) {
      const copy = img.cloneNode() as HTMLImageElement;
      copy.addClass('sb-viewer-img');
      const cs = getComputedStyle(img);
      copy.style.filter = cs.filter;
      copy.style.borderRadius = cs.borderRadius;
      copy.style.width = `${img.naturalWidth}px`;
      copy.style.height = `${img.naturalHeight}px`;
      new Viewer(this.app, copy, { w: img.naturalWidth, h: img.naturalHeight }, img.alt || 'Image',
        { from: img.getBoundingClientRect(), maxFit: 1.5 }).open();
    }
  }

  // A link to a note in this book turns to it. Anything else opens the way Obsidian always
  // opens it, in a tab of its own so the book stays open.
  private async followLink(href: string, source: string, newTab: boolean | string) {
    const [rawPath, ...rest] = href.split('#');
    const linkpath = safeDecode(rawPath);
    const subpath = rest.length ? safeDecode(rest.join('#')) : undefined;
    const dest = linkpath ? this.app.metadataCache.getFirstLinkpathDest(linkpath, source) : this.app.vault.getFileByPath(source);
    if (dest && !newTab && this.entryIndex.has(dest.path)) {
      await this.goToPath(dest.path, subpath);
      return;
    }
    await this.app.workspace.openLinkText(safeDecode(href), source, 'tab');
  }

  /** The innermost list line and markable block under the pointer: only theirs show a ring. */
  private pointed: HTMLElement[] = [];
  private point(t: HTMLElement | null) {
    const li = t?.closest<HTMLElement>('li');
    const now = [li?.hasClass('sb-item') ? li : null, t?.closest<HTMLElement>('.sb-markable') ?? null]
      .filter((x): x is HTMLElement => !!x);
    for (const el of this.pointed) if (!now.includes(el)) el.removeClass('is-pointed');
    for (const el of now) el.addClass('is-pointed');
    this.pointed = now;
  }

  private onHover(e: MouseEvent) {
    this.point(e.target as HTMLElement);
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a.internal-link');
    if (!a) return;
    const source = a.closest<HTMLElement>('.sb-flow')?.dataset.path || '';
    this.app.workspace.trigger('hover-link', {
      event: e, source: VIEW_TYPE, hoverParent: this, targetEl: a,
      linktext: safeDecode(a.getAttr('data-href') || a.getAttr('href') || ''), sourcePath: source,
    });
  }

  // A wheel or a trackpad turns a page per gesture. Two fingers swiped left turn onwards,
  // swiped right turn back (with macOS's natural scrolling a leftward swipe reads as a
  // positive deltaX), and up and down do the same as a mouse wheel. The momentum after a
  // swipe belongs to it, so nothing more turns until it dies away, but a fresh swipe made
  // while it is still dying turns again: momentum only ever slows, a new swipe speeds up.
  private onWheel(e: WheelEvent) {
    if (this.contents.isOverlay) return;
    // A pinch arrives as a wheel with ctrl held; that is zoom, not a turn.
    if (e.ctrlKey) return;
    // Zoomed in past the desk: the wheel moves around the page; arrows and the toolbar turn.
    if (this.geo?.overflow) return;
    const t = e.target as HTMLElement;
    const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const delta = sideways ? e.deltaX : e.deltaY;
    // A wide table or code block scrolls first, and turns the page once it is at its end.
    const scroller = t.closest<HTMLElement>('table, pre, .sb-scroll-x');
    // Only a box that really scrolls: a wide block set to `overflow: visible` (a listing,
    // anything in a callout) still reports a scrollWidth past its edge, and would eat the
    // swipe without ever moving.
    const scrolls = !!scroller && /auto|scroll/.test(getComputedStyle(scroller).overflowX);
    if (scroller && scrolls && sideways && scroller.scrollWidth > scroller.clientWidth + 1) {
      const atStart = scroller.scrollLeft <= 0;
      const atEnd = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 1;
      if ((delta > 0 && !atEnd) || (delta < 0 && !atStart)) return;
    }
    e.preventDefault();
    e.stopPropagation();
    const now = performance.now();
    const gap = now - this.lastWheel;
    this.lastWheel = now;
    const size = Math.abs(delta);
    if (this.wheelLocked) {
      const quiet = gap > 160;
      if (size < this.wheelPeak * 0.4) this.wheelFaded = true;
      const fresh = this.wheelFaded && size > 6 && size > this.wheelLast * 2.2;
      this.wheelLast = size;
      this.wheelPeak = Math.max(this.wheelPeak, size);
      if (!quiet && !fresh) return;
      this.wheelLocked = false;
      this.wheelAcc = 0;
    }
    if (gap > 300) this.wheelAcc = 0;
    this.wheelAcc += delta;
    this.wheelLast = size;
    if (Math.abs(this.wheelAcc) > 30) {
      this.turn(this.wheelAcc > 0 ? 1 : -1);
      this.wheelLocked = true;
      this.wheelFaded = false;
      this.wheelPeak = size;
      this.wheelAcc = 0;
    }
  }

  private listenForSwipes() {
    let x = 0, y = 0, id = -1;
    this.deskEl.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' || this.inker?.tool) return;
      x = e.clientX; y = e.clientY; id = e.pointerId;
    });
    this.deskEl.addEventListener('pointerup', e => {
      if (e.pointerId !== id) return;
      id = -1;
      if (!(this.doc.getSelection()?.isCollapsed ?? true)) return;
      const dx = e.clientX - x, dy = e.clientY - y;
      if (!(Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5)) return;
      // Magnified, a sideways drag moves the glass across the page, and turns the page only
      // once the glass is already against the edge it is being pushed past: the way a
      // phone's own reader goes on to the next page when there is no more of this one.
      const pinchedIn = this.upright() ? this.lens.s > this.pageViewScale() * 1.05 : this.lens.s > 1.01;
      if (pinchedIn && !this.lensAtEdge(dx < 0 ? 1 : -1)) return;
      this.turn(dx < 0 ? 1 : -1);
    });
    this.listenForLens();
  }

  // ── the lens (phones and tablets) ───────────────────────────────────────
  //
  // Two fingers pinch it, one finger moves it while it is magnified, and a double tap
  // fills the screen with the page that was tapped (its width, read top to bottom), or
  // goes back to the whole spread. The book underneath is never laid out again.

  private setLens(s: number, x: number, y: number, ease: boolean | number = false, free = false) {
    const desk = this.deskEl.getBoundingClientRect();
    s = Math.max(1, Math.min(6, s));
    // The glass never shows desk beyond the book's edge: it stops where the page stops.
    if (!free) {
      const minX = desk.width - desk.width * s, minY = desk.height - desk.height * s;
      x = s <= 1 ? 0 : Math.max(minX, Math.min(0, x));
      y = s <= 1 ? 0 : Math.max(minY, Math.min(0, y));
    }
    this.lens = { s, x, y };
    this.lensEl.style.transitionDuration = typeof ease === 'number' ? `${ease}ms` : '';
    this.lensEl.toggleClass('is-easing', !!ease);
    this.lensEl.style.transform = s <= 1 ? '' : `translate(${x}px, ${y}px) scale(${s})`;
    this.deskEl.toggleClass('is-lensed', s > 1.01);
    if (ease) this.win.setTimeout(() => this.lensEl.removeClass('is-easing'), (typeof ease === 'number' ? ease : 300) + 20);
  }

  /** How much of the bottom of the view Obsidian's own phone bar covers. */
  navBarCover(): number {
    if (!activeDocument.body.hasClass('is-mobile')) return 0;
    const nav = this.doc.querySelector<HTMLElement>('.mobile-navbar');
    const view = this.contentEl.getBoundingClientRect();
    if (!nav || !nav.offsetParent) { this.contentEl.style.removeProperty('--sb-nav-h'); return 0; }
    const r = nav.getBoundingClientRect();
    const cover = Math.max(0, Math.round(view.bottom - r.top));
    // The toolbar is lifted clear of it too: it was sitting behind it, out of reach.
    this.contentEl.style.setProperty('--sb-nav-h', `${cover}px`);
    return cover;
  }

  // What the phone reported the last time the book was laid out on it, kept in the
  // plugin's data, which syncs: the one way to see from the desk what a phone is doing.
  private noteDevice() {
    // Once per opening, never on every layout: a save that follows every layout is the
    // loop that froze the phone.
    if (!activeDocument.body.hasClass('is-mobile') || this.deviceNoted) return;
    this.deviceNoted = true;
    this.win.clearTimeout(this.deviceTimer);
    this.deviceTimer = this.win.setTimeout(() => {
      const r = this.deskEl.getBoundingClientRect();
      const g = this.geo;
      (this.plugin.data as unknown as Record<string, unknown>).device = {
        at: new Date().toISOString(),
        phone: { bodyClass: activeDocument.body.hasClass('is-phone'), platform: Platform.isPhone, tablet: Platform.isTablet, screen: [this.win.screen.width, this.win.screen.height], onPhone: onPhone() },
        desk: [Math.round(r.width), Math.round(r.height)],
        nav: this.navBarCover(),
        geo: g ? { sig: g.sig, double: g.double, scale: +g.scale.toFixed(3), left: g.left, top: g.top } : null,
        upright: this.upright(),
        lens: { ...this.lens, s: +this.lens.s.toFixed(2) },
        side: this.side,
      };
      this.plugin.save();
    }, 1500);
  }
  private deviceTimer = 0;
  private deviceNoted = false;

  // A phone's last thirty steps, kept in the plugin's data (which syncs) so what the book
  // did on the phone can be read on the desk: what was turned, what was waiting to load,
  // where the glass was. Only on a phone, and saved at most every two seconds.
  private traceStart = performance.now();
  private traceRing: Array<Record<string, unknown>> = [];
  private traceTimer = 0;
  trace(e: string, extra: Record<string, unknown> = {}) {
    // A floating window keeps one as well: it is read the phone's way, and goes wrong in the
    // phone's ways, on a desk where nobody can watch it happen.
    const floating = !!this.undoFloat;
    if (!floating && !activeDocument.body.hasClass('is-mobile')) return;
    this.traceRing.push({
      t: Math.round(performance.now() - this.traceStart), e, side: this.side,
      s: +this.lens.s.toFixed(2), page: this.map?.total ? this.map.toGlobal(this.pos) : null,
      loading: this.spreadEl?.querySelectorAll('.sb-loading').length ?? 0, ...extra,
    });
    if (this.traceRing.length > 30) this.traceRing.shift();
    if (this.traceTimer) return;
    this.traceTimer = this.win.setTimeout(() => {
      this.traceTimer = 0;
      (this.plugin.data as unknown as Record<string, unknown>)[floating ? 'floatTrace' : 'trace'] = this.traceRing;
      this.plugin.save();
    }, 2000);
  }

  // ── a phone held upright, and a book floating beside the work ──────────
  //
  // The book is still the open spread, laid out exactly as on the desktop. The phone
  // looks at one page of it at a time, the binding at that page's inner edge: the left
  // page with the rings on its right, the right page with them on its left. Next first
  // moves the notebook across to the right-hand page; next again turns the page, and the
  // notebook comes back to the left-hand page of the new spread. The picture of the open
  // book stays the same in the reader's head, which is what makes it easy to read.

  /** Whether this is a phone held upright, showing the spread a page at a time. A book in
   *  a floating window taller than it is wide is read the same way. */
  private upright(): boolean {
    const g = this.geo;
    if (!g?.double || !(onPhone() || this.undoFloat)) return false;
    const r = this.deskEl.getBoundingClientRect();
    return r.height > r.width;
  }

  /** How far the glass has to grow for one page to fill the width. */
  private pageViewScale(): number {
    const g = this.geo;
    if (!g) return 1;
    const r = this.deskEl.getBoundingClientRect();
    // A floating window is the page and nothing else: the page and the rings at its spine
    // fill it edge to edge, with no desk showing round them.
    if (this.undoFloat) return Math.max(1, r.width / ((g.pageW + FLOAT_RINGS) * g.scale));
    return Math.max(1, (r.width - 12) / (g.pageW * g.scale));
  }

  /** The glass put on the page for the book as it is laid out now, in a floating window.
   *  Measured after the layout has settled: placed for a layout that was then replaced, it
   *  showed half a page beside a band of desk. */
  private settleFloat() {
    this.trace('settle', { turning: !!this.turnLayer?.isConnected, up: this.upright() });
    if (!this.undoFloat || this.turnLayer?.isConnected) return;
    this.win.cancelAnimationFrame(this.placeFrame);
    this.placeFrame = this.win.requestAnimationFrame(() => {
      this.lensEl.removeClass('is-easing');
      if (this.upright()) this.placeSide(false);
      else this.resetLens();
      this.wasUpright = this.upright();
    });
  }

  /**
   * The floating window being resized: the same pages, only larger or smaller, so all that
   * changes is the scale they are shown at, and that is set now, in the frame the window
   * changed, rather than after the dragging stops. False when more than the scale changed
   * (the text, the layout), which needs the pages laid out again.
   */
  private followWindow(): boolean {
    if (!this.syncFloatGeo()) return false;
    this.lensEl.removeClass('is-easing');
    if (this.upright()) this.placeSide(false);
    else this.resetLens();
    return true;
  }

  /** The floating book's pages scaled to the window as it is now, if only the scale has
   *  changed. Cheap when nothing has: the glass is never placed for a stale size. */
  private syncFloatGeo(): boolean {
    const before = this.geo;
    if (!this.undoFloat || !before || !this.book || this.turnLayer?.isConnected) return false;
    const g = this.computeGeo();
    if (!g || g.sig !== before.sig || g.double !== before.double || g.overflow) return false;
    if (sameGeometry(before, g)) return true;
    this.applyGeo(g);
    const spread = this.spreadEl;
    spread.style.left = `${g.left}px`;
    spread.style.top = `${g.top}px`;
    const shift = Math.sign(this.lastShift ?? 0) * (g.pageW * g.scale) / 2;
    this.lastShift = shift;
    spread.style.transform = `translateX(${shift}px) scale(${g.scale})`;
    return true;
  }

  /** The glass on one page of the spread: the left one or the right one. */
  private placeSide(ease: boolean | number = false) {
    if (this.undoFloat) this.syncFloatGeo();
    const g = this.geo;
    this.trace('place', { ease: String(ease), geo: !!g });
    if (!g) return;
    this.updateChrome(this.map.spreadStart(this.pos, true), 2);
    const desk = this.deskEl.getBoundingClientRect();
    const s = this.pageViewScale();
    let left: number, top: number;
    if (this.undoFloat) {
      // Where the spread lies under the glass, from the numbers it was put there with rather
      // than measured off the screen. Measured, it was read through whatever the glass was
      // doing at that moment — still moving, or still set for the layout before — and the
      // page came out half a window to one side.
      left = g.left + (this.lastShift ?? 0) - this.deskEl.scrollLeft;
      top = g.top - this.deskEl.scrollTop;
    } else {
      // Measured with the glass at rest, so the spread's own place on the desk is known.
      const spread = this.spreadEl.getBoundingClientRect();
      const k = this.lens.s || 1;
      left = (spread.left - desk.left - this.lens.x) / k;
      top = (spread.top - desk.top - this.lens.y) / k;
    }
    const pageW = g.pageW * g.scale, pageH = g.pageH * g.scale;
    // A phone keeps a hair of desk round the page; a floating window is the page.
    const m = this.undoFloat ? 0 : 6;
    const x = this.side === 0 ? m - left * s : desk.width - m - (left + 2 * pageW) * s;
    // Centred top to bottom, and never with the top of the page above the screen.
    const y = (desk.height - g.chromeTop - pageH * s) / 2 - top * s;
    this.setLens(s, x, Math.max(y, (this.undoFloat ? 0 : 8) - top * s), ease, true);
    this.trace('placed', {
      desk: [Math.round(desk.width), Math.round(desk.height)], double: g.double, scale: +g.scale.toFixed(3),
      gl: Math.round(g.left), gt: Math.round(g.top), pw: Math.round(pageW), left: Math.round(left), top: Math.round(top),
      s: +s.toFixed(3), x: Math.round(x), y: Math.round(y),
    });
  }

  // Held upright, the glass sits on a page; turned on its side, the whole spread shows
  // again. Not while the glass is moving: that move already knows where it is going.
  private wasUpright = false;
  private lensForLayout() {
    this.noteDevice();
    this.trace('layout', { up: this.upright(), easing: this.lensEl.hasClass('is-easing'), desk: [Math.round(this.deskEl.clientWidth), Math.round(this.deskEl.clientHeight)] });
    if (this.lensEl.hasClass('is-easing')) return;
    const up = this.upright();
    if (up) this.placeSide(false);
    else if (this.wasUpright) this.resetLens();
    this.wasUpright = up;
  }

  /** Whether the glass is already as far as it goes towards the next (1) or last (-1) page. */
  private lensAtEdge(dir: number): boolean {
    const desk = this.deskEl.getBoundingClientRect();
    const minX = desk.width - desk.width * this.lens.s;
    return dir > 0 ? this.lens.x <= minX + 2 : this.lens.x >= -2;
  }

  // After a turn the glass stays as large as it was and goes to where reading carries on:
  // the top of the left page going forward, the top of the right page coming back.
  private followTurn(dir: number) {
    const g = this.geo;
    if (this.upright()) {
      // The page is seen to turn, and only then does the notebook move to where reading
      // carries on: starting both at once, the eye could follow neither.
      this.win.cancelAnimationFrame(this.placeFrame);
      this.win.clearTimeout(this.followTimer);
      this.side = dir > 0 ? 0 : 1;
      this.followTimer = this.win.setTimeout(() => this.placeSide(420), 220);
      return;
    }
    if (!g || this.lens.s <= 1.01) return;
    const desk = this.deskEl.getBoundingClientRect();
    const spread = this.spreadEl.getBoundingClientRect();
    const pageW = g.pageW * g.scale;
    const onRight = g.double && dir < 0;
    const pageLeft = spread.left - desk.left + (onRight ? pageW : 0);
    this.setLens(this.lens.s, 4 - pageLeft * this.lens.s, 0, true);
  }

  /** The glass back to the whole spread. */
  resetLens(ease = false) {
    if (this.lens.s !== 1) this.setLens(1, 0, 0, ease);
  }

  // Obsidian opens its sidebars on a sideways swipe, and listens for that on the whole
  // window with touch events. The book listens with pointer events, which are a separate
  // stream, so one swipe used to turn the page and pull a sidebar in as well. Touches on
  // the book stop here: the page is the only thing a finger on it moves.
  private keepTouches() {
    // Caught at the window, on the way in, so nothing else in the app sees them first; and
    // only a touch that begins on this book. Lifting the finger is left alone: picking
    // text listens for that, and it does not move a sidebar.
    let ours = false, sx = 0, sy = 0;
    this.registerDomEvent(window, 'touchstart', (e: TouchEvent) => {
      const on = e.target;
      ours = !!(on && 'nodeType' in on && this.deskEl.contains(on as Node))
        && !this.doc.querySelector('.modal-container');
      if (!ours) return;
      const t = e.touches[0];
      if (t) { sx = t.clientX; sy = t.clientY; }
      e.stopPropagation();
    }, { capture: true, passive: true });
    this.registerDomEvent(window, 'touchmove', (e: TouchEvent) => {
      if (!ours) return;
      e.stopPropagation();
      const t = e.touches[0];
      // Sideways, or two fingers: the page's alone, not even the window bouncing.
      if (e.touches.length > 1 || (t && Math.abs(t.clientX - sx) > Math.abs(t.clientY - sy))) e.preventDefault();
    }, { capture: true, passive: false });
  }

  private listenForLens() {
    this.keepTouches();
    const touches = new Map<number, { x: number; y: number }>();
    let start: { d: number; s: number; x: number; y: number; cx: number; cy: number } | null = null;
    let drag: { px: number; py: number; x: number; y: number } | null = null;
    let lastTap = 0, tapX = 0, tapY = 0, tapTimer = 0;
    let downAt: { x: number; y: number } | null = null;
    const desk = this.deskEl;
    const local = (cx: number, cy: number) => { const r = desk.getBoundingClientRect(); return { x: cx - r.left, y: cy - r.top }; };

    desk.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' || this.inker?.tool) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 1) downAt = { x: e.clientX, y: e.clientY };
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        const mid = local((a.x + b.x) / 2, (a.y + b.y) / 2);
        start = { d: Math.hypot(a.x - b.x, a.y - b.y), s: this.lens.s, x: this.lens.x, y: this.lens.y, cx: mid.x, cy: mid.y };
        drag = null;
      } else if (touches.size === 1 && this.lens.s > 1.01) {
        drag = { px: e.clientX, py: e.clientY, x: this.lens.x, y: this.lens.y };
      }
    });
    desk.addEventListener('pointermove', e => {
      if (!touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2 && start) {
        e.preventDefault();
        const [a, b] = [...touches.values()];
        const k = Math.hypot(a.x - b.x, a.y - b.y) / start.d;
        const s = Math.max(1, Math.min(5, start.s * k));
        // The point between the fingers stays under the fingers.
        const mid = local((a.x + b.x) / 2, (a.y + b.y) / 2);
        const bx = (start.cx - start.x) / start.s, by = (start.cy - start.y) / start.s;
        this.setLens(s, mid.x - bx * s, mid.y - by * s);
      } else if (drag && touches.size === 1) {
        e.preventDefault();
        this.setLens(this.lens.s, drag.x + e.clientX - drag.px, drag.y + e.clientY - drag.py);
      }
    }, { passive: false });
    const up = (e: PointerEvent) => {
      if (!touches.has(e.pointerId)) return;
      const p = touches.get(e.pointerId)!;
      touches.delete(e.pointerId);
      if (touches.size < 2) start = null;
      if (touches.size === 0) drag = null;
      // A double tap: the tapped page fills the screen's width, or back to the spread.
      if (e.type !== 'pointerup' || touches.size) return;
      const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10 || (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 10);
      if (moved) return;
      const now = performance.now();
      const near = Math.hypot(p.x - tapX, p.y - tapY) < 30;
      this.win.clearTimeout(tapTimer);
      if (now - lastTap < 300 && near) {
        lastTap = 0;
        this.doubleTap(p.x, p.y);
        return;
      }
      lastTap = now; tapX = p.x; tapY = p.y;
      // A single tap near either side of a phone turns, the way every reading app does:
      // it is the one control that cannot be hidden behind anything.
      const t = e.target as HTMLElement;
      if (!activeDocument.body.hasClass('is-mobile') || t.closest('a, button, input, textarea, .sb-ask, .sb-bar, mark, .sb-note-dot, .mermaid, .sb-anim')) return;
      if (!(this.doc.getSelection()?.isCollapsed ?? true)) return;
      const r = desk.getBoundingClientRect();
      const at = (p.x - r.left) / r.width;
      const dir = at < 0.25 ? -1 : at > 0.75 ? 1 : 0;
      if (!dir) return;
      tapTimer = this.win.setTimeout(() => {
        const pinchedIn = this.upright() ? this.lens.s > this.pageViewScale() * 1.05 : this.lens.s > 1.01;
        if (!pinchedIn) this.turn(dir);
      }, 300);
    };
    desk.addEventListener('pointerup', up);
    desk.addEventListener('pointercancel', up);
  }

  private doubleTap(cx: number, cy: number) {
    const g = this.geo;
    if (!g) return;
    if (this.upright()) {
      const page = this.pageViewScale();
      if (this.lens.s > page * 1.05) { this.placeSide(true); return; }
      const desk = this.deskEl.getBoundingClientRect();
      const px = cx - desk.left, py = cy - desk.top, s = page * 1.8;
      const bx = (px - this.lens.x) / this.lens.s, by = (py - this.lens.y) / this.lens.s;
      this.setLens(s, px - bx * s, py - by * s, true, true);
      return;
    }
    if (this.lens.s > 1.01) { this.setLens(1, 0, 0, true); return; }
    const desk = this.deskEl.getBoundingClientRect();
    const spread = this.spreadEl.getBoundingClientRect();
    const pageW = g.pageW * g.scale;
    // Which page was tapped, and how far it has to grow to fill the width.
    const right = g.double && cx - spread.left > pageW;
    const pageLeft = spread.left - desk.left + (right ? pageW : 0);
    const s = Math.min(5, (desk.width - 8) / pageW);
    const y = -((cy - desk.top) * s - (cy - desk.top));
    this.setLens(s, 4 - pageLeft * s, Math.min(0, y), true);
  }



  private buildScrubber() {
    const scrub = this.deskEl.createDiv({ cls: 'sb-scrub', attr: { 'aria-label': 'Go to page' } });
    const track = scrub.createDiv({ cls: 'sb-scrub-track' });
    this.scrubThumb = track.createDiv({ cls: 'sb-scrub-thumb' });
    this.scrubTip = scrub.createDiv({ cls: 'sb-scrub-tip' });
    const pageAt = (clientY: number) => {
      const r = track.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (clientY - r.top) / r.height));
      return Math.round(frac * (this.map.total - 1));
    };
    const tip = (clientY: number) => {
      const g = pageAt(clientY);
      const e = this.entries[this.map.fromGlobal(g).entry];
      this.scrubTip.setText(`${e ? (e.kind === 'cover' ? 'Cover' : e.kind === 'back' ? 'Back cover' : this.titleOf(e)) : ''} · ${g + 1}`);
      this.scrubTip.style.top = `${clientY - scrub.getBoundingClientRect().top}px`;
    };
    let dragging = false;
    scrub.addEventListener('pointermove', e => { tip(e.clientY); if (dragging) this.scrubThumb.style.top = `${(pageAt(e.clientY) / Math.max(1, this.map.total - 1)) * 100}%`; });
    scrub.addEventListener('pointerdown', e => { dragging = true; scrub.setPointerCapture(e.pointerId); scrub.addClass('is-active'); tip(e.clientY); });
    scrub.addEventListener('pointerup', e => {
      if (!dragging) return;
      dragging = false;
      scrub.removeClass('is-active');
      this.travelToken++;
      this.show(this.map.fromGlobal(pageAt(e.clientY)));
    });
  }

  // ── the vault changed ───────────────────────────────────────────────────

  // ── a note that changed under the reader ────────────────────────────────
  //
  // A copy of the spread exactly as it stands, laid over itself. The book goes on
  // working underneath: pages are thrown away, laid out again and drawn, and none of
  // that is seen. What is seen is the page being read, with a light passing over it,
  // and then the new page fading up through it.

  private holdPage(): HTMLElement | null {
    if (!this.spreadEl?.childElementCount) return null;
    if (stillness(this.contentEl)) return null;
    const ghost = this.spreadEl.cloneNode(true) as HTMLElement;
    ghost.addClass('sb-reflow');
    ghost.setAttr('aria-hidden', 'true');
    // The spread is a point with its pages hung off it, so the copy is given the size of
    // the pages: the light has to have something to pass over.
    const g = this.geo;
    if (g) {
      ghost.style.width = `${(g.double ? 2 : 1) * g.pageW}px`;
      ghost.style.height = `${g.pageH}px`;
    }
    // Anything that draws itself is already drawn in the copy; nothing in it may move.
    for (const el of Array.from(ghost.querySelectorAll('.sb-ribbon, .sb-ask-dot, .sb-mark'))) el.remove();
    this.lensEl.appendChild(ghost);
    return ghost;
  }

  private letGo(ghost: HTMLElement | null) {
    if (!ghost) return;
    ghost.addClass('is-going');
    this.win.setTimeout(() => ghost.remove(), 520);
  }

  fileModified(file: TFile) {
    this.find?.invalidate(file.path);
    if (!this.entryIndex.has(file.path)) return;
    this.later('mod:' + file.path, 300, () => void (async () => {
      const i = this.entryIndex.get(file.path);
      if (i === undefined) return;
      const headings = await this.plugin.index.get(file);
      if (reconcileHeadings(this.plugin.data.progress, file.path, headings)) this.plugin.save();
      // A note read in parts, or one that has just grown long enough to be: its parts are
      // worked out again, which changes the entries, so the book is read again around the
      // page in front. The stale flows go when their version no longer matches.
      const cut = file.stat.size > PART_LIMITS.above
        ? splitNote(await this.plugin.knowledge.text(file), headings).length > 1
        : false;
      if (cut || this.parts.has(file.path)) {
        for (const id of this.entriesOf(file.path).map(k => this.entries[k].id)) this.measures.delete(id);
        const e = this.entries[this.pos.entry];
        await this.loadBook(e ? { id: e.id, local: this.pos.local } : undefined);
        this.progressChanged();
        return;
      }
      const shown = this.map.spread(this.pos, !!this.geo?.double).some(s => s.entry === i);
      const anchor = shown ? this.captureAnchor() : null;
      // The note is about to be laid out again, which empties the page and fills it back
      // in. Held over the desk while that happens, the reader sees the page they were
      // reading, lit by a slow sweep, and then the new one under it.
      const held = shown ? this.holdPage() : null;
      const f = this.flows.get(file.path);
      if (f) { destroyFlow(f); this.flows.delete(file.path); }
      this.measures.delete(file.path);
      if (shown) {
        await this.ensureFlow(i);
        this.rebuildMap();
        if (anchor) this.restoreAnchor(anchor);
        this.renderSpread();
        this.letGo(held);
      } else {
        this.mapChanged();
      }
      this.progressChanged();
      void this.countPages();
    })());
  }

  /** A note just made, to open on once the book has been laid out again with it in. */
  showOnceIn(path: string) {
    this.target = path;
  }

  structureChanged() {
    this.find?.invalidate();
    this.later('structure', 300, () => {
      const e = this.entries[this.pos.entry];
      void this.loadBook(this.afterTear || (e ? { id: e.id, local: this.pos.local } : undefined));
    });
  }

  // ── a note deleted while it is open ─────────────────────────────────────
  //
  // Its page is torn out: it rips down the middle and the halves fall away, and under
  // them is the page that came before it.

  private tearLayer: HTMLElement | null = null;
  private afterTear: { id: string; local: number } | undefined;

  deleted(path: string) {
    const g = this.geo;
    if (!g || !this.book || !this.entries.length || this.afterTear) return;
    const under = (id: string) => { const p = parsePartId(id.replace(/^(folder|map):/, '')).path; return p === path || p.startsWith(path + '/'); };
    const gone = new Set(this.entries.flatMap((e, i) => (under(e.id) ? [i] : [])));
    if (!gone.size) return;
    const sides: number[] = [];
    for (const slot of this.map.spread(this.pos, g.double)) {
      if (gone.has(slot.entry)) for (let k = 0; k < slot.pages; k++) sides.push(slot.side + k);
    }
    if (!sides.length) return;
    // The page just before the note: the last page of whatever comes before it.
    let j = Math.min(...gone) - 1;
    while (j >= 0 && gone.has(j)) j--;
    const keep = j >= 0 ? { id: this.entries[j].id, local: 1e6 } : { id: this.entries[0].id, local: 0 };
    this.afterTear = keep;
    const motion = this.plugin.data.settings.pageTurn !== false && !stillness(this.contentEl);
    const pieces = motion ? this.buildTear(sides) : [];
    const st0 = this.timers['structure'];
    if (st0) { st0[0].clearTimeout(st0[1]); delete this.timers['structure']; }
    void this.loadBook(keep).finally(() => {
      this.afterTear = undefined;
      if (pieces.length) void this.dropTear(pieces);
    });
  }

  // A picture of the page as it is, in two halves along a ragged line, held over it.
  private buildTear(sides: number[]): { el: HTMLElement; dir: number }[] {
    const g = this.geo!;
    this.tearLayer?.remove();
    const layer = this.spreadEl.createDiv({ cls: 'sb-tear-layer' });
    this.tearLayer = layer;
    const W = g.pageW * (g.double ? 2 : 1);
    const snapshot = () => {
      const snap = createDiv({ cls: 'sb-tear-snap' });
      snap.style.width = `${W}px`;
      snap.style.height = `${g.pageH}px`;
      for (const c of Array.from(this.spreadEl.children)) {
        if (c === layer || c === this.turnLayer || c.matches('.sb-spiral, .sb-sheet')) continue;
        snap.appendChild(c.cloneNode(true));
      }
      return snap;
    };
    const out: { el: HTMLElement; dir: number }[] = [];
    for (const side of sides) {
      const x0 = side * g.pageW, x1 = x0 + g.pageW;
      // The rip: down the page, leaning a little, never straight.
      const line: [number, number][] = [];
      const lean = (Math.random() - 0.5) * g.pageW * 0.16;
      for (let y = 0; y <= g.pageH; y += 16 + Math.random() * 14) {
        const t = y / g.pageH;
        line.push([x0 + g.pageW * 0.5 + lean * (t - 0.5) * 2 + (Math.random() - 0.5) * 12, y]);
      }
      line.push([x0 + g.pageW * 0.5 + lean + (Math.random() - 0.5) * 10, g.pageH]);
      const pts = (a: [number, number][]) => a.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(', ');
      const halves: [number, string][] = [
        [-1, `polygon(${x0}px 0px, ${pts(line)}, ${x0}px ${g.pageH}px)`],
        [1, `polygon(${pts(line)}, ${x1}px ${g.pageH}px, ${x1}px 0px)`],
      ];
      for (const [dir, clip] of halves) {
        const piece = layer.createDiv({ cls: 'sb-tear-piece' });
        piece.style.transformOrigin = `${dir < 0 ? x0 : x1}px 0px`;
        const snap = snapshot();
        snap.style.clipPath = clip;
        piece.appendChild(snap);
        out.push({ el: piece, dir });
      }
    }
    return out;
  }

  private async dropTear(pieces: { el: HTMLElement; dir: number }[]) {
    const g = this.geo;
    const fall = (g?.pageH ?? 800) * 1.1;
    await Promise.all(pieces.map(({ el, dir }, i) => el.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translate(${dir * 5}px, -3px) rotate(${dir * 1.2}deg)`, opacity: 1, offset: 0.16 },
      { transform: `translate(${dir * 26}px, ${fall * 0.25}px) rotate(${dir * 7}deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${dir * 70}px, ${fall}px) rotate(${dir * 16}deg)`, opacity: 0 },
    ], { duration: 980, delay: 60 + i * 40, easing: 'cubic-bezier(.45,0,.7,.4)', fill: 'forwards' }).finished.catch(() => undefined)));
    this.tearLayer?.remove();
    this.tearLayer = null;
  }

  renamed(from: string, to: string) {
    const move = (p: string) => (p === from ? to : p.startsWith(from + '/') ? to + p.slice(from.length) : p);
    if (this.root && (this.root === from || this.root.startsWith(from + '/'))) this.root = move(this.root);
    const e = this.entries[this.pos.entry];
    for (const [id, f] of [...this.flows]) {
      const path = id.replace(/^(folder|map):/, '');
      if (move(path) === path) continue;
      this.flows.delete(id);
      destroyFlow(f);
    }
    let keep: { id: string; local: number } | undefined;
    if (e) {
      const prefix = e.id.match(/^(folder|map):/)?.[0] || '';
      keep = { id: e.kind === 'cover' ? 'cover' : prefix + move(e.id.slice(prefix.length)), local: this.pos.local };
    }
    this.later('structure', 200, () => void this.loadBook(keep));
  }

  reload() {
    this.find?.invalidate();
    const e = this.entries[this.pos.entry];
    void this.loadBook(e ? { id: e.id, local: this.pos.local } : undefined).then(() => this.progressChanged());
  }
}

// A search hit's words in the laid-out page: the element the words start in, so the page it
// fell on can be worked out and the reader's eye taken straight to it. Diagrams and the
// reader's own marks are not the note's text, exactly as for a highlight.
const FIND_SKIP = 'svg, .mermaid, button, .sb-check, .copy-code-button, .sb-note-dot, .sb-ph, .math, .sb-ink';

function findText(flowEl: HTMLElement, quote: string): HTMLElement | null {
  const want = quote.replace(/\s+/g, ' ').trim().toLowerCase();
  if (want.length < 3) return null;
  const walker = docOf(flowEl).createTreeWalker(flowEl, NodeFilter.SHOW_TEXT, {
    acceptNode: n => (n.parentElement?.closest(FIND_SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  // The line is looked for whole first, then by its opening words, because what the note
  // says in Markdown and what the page shows are never quite the same string.
  for (const needle of [want, want.slice(0, 40), want.slice(0, 18)]) {
    if (needle.length < 6) continue;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n as Text).data.replace(/\s+/g, ' ').toLowerCase();
      if (text.includes(needle.trim())) {
        const el = (n as Text).parentElement;
        const block = el?.closest<HTMLElement>('p, li, td, th, pre, blockquote, h1, h2, h3, h4, h5, h6, .callout');
        return block || el || null;
      }
    }
    (walker as unknown as { currentNode: Node }).currentNode = flowEl;
  }
  return null;
}

// Obsidian draws a diagram a moment after the text; this waits for it, a few seconds at most.
const TURN_DIAGRAMS = false;

// Where a drawing can be cut across without cutting through a box or a label: the gaps
// between its rows, in its own pixels from the top. Returned as the strips between those
// cuts, the smallest merged into their neighbours.
function stripsOf(svg: SVGSVGElement, h: number, least: number): Array<[number, number]> | null {
  const box = svg.getBoundingClientRect();
  if (!box.height || !h) return null;
  const k = box.height / h;
  // Boxes and labels of every kind of diagram: flowchart nodes and edge labels, sequence
  // actors, messages and notes, states. Not lifelines or activation bars, which run the
  // whole height and may be cut across like any line.
  const parts = svg.querySelectorAll([
    '.pele-node', '.pele-edge-labels > *', '.pele-cluster-title', '.pele-actor', '.pele-message', '.pele-note',
    '.pele-state', '.pele-entity', '.pele-class', 'g.node', 'g.edgeLabel', '.mindmap-node', 'g.cluster-label',
  ].join(', '));
  const spans = Array.from(parts)
    .map(n => n.getBoundingClientRect())
    .filter(r => r.height > 0)
    .map(r => [(r.top - box.top) / k - 5, (r.bottom - box.top) / k + 5] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  if (spans.length < 2) return null;
  // Everything that is drawn, as one run of covered rows; what is left between are gaps.
  const covered: Array<[number, number]> = [];
  for (const sp of spans) {
    const last = covered[covered.length - 1];
    if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1]);
    else covered.push([sp[0], sp[1]]);
  }
  const cuts = covered.slice(1).map((c, j) => Math.round((covered[j][1] + c[0]) / 2)).filter(y => y > 0 && y < h);
  const strips: Array<[number, number]> = [];
  let from = 0;
  for (const y of [...cuts, h]) {
    if (y - from < least && y !== h) continue;
    strips.push([from, y]);
    from = y;
  }
  // A last strip too small to stand alone joins the one before.
  if (strips.length > 1 && strips[strips.length - 1][1] - strips[strips.length - 1][0] < least) {
    const tail = strips.pop()!;
    strips[strips.length - 1][1] = tail[1];
  }
  return strips;
}

// Drawings in the handwriting face, their boxes and lines redrawn as a hand would. A box
// becomes a path, which the drawing's own styles may not reach as they reached the box, so
// what it looked like is read before and put on it where it came out otherwise; all read
// together, then all changed, so the page is laid out once and not once a box.
const LOOK = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray'];
function pencil(svgs: SVGSVGElement[]) {
  const shapes = svgs.flatMap(svg => Array.from(svg.querySelectorAll<SVGElement>('path, rect, polygon, polyline, line, circle, ellipse'))
    .filter(e => !e.closest('marker, defs, clipPath, mask, pattern, symbol, foreignObject')));
  const look = (e: Element) => { const cs = getComputedStyle(e); return LOOK.map(k => cs.getPropertyValue(k)); };
  const made: Array<{ el: SVGElement; was: string[] }> = [];
  const swaps: Array<[SVGElement, SVGElement]> = [];
  // One seed for all of a box: some are drawn twice, a fill and an edge, and both bend as one.
  const seeds = new Map<Element, number>();
  shapes.forEach(e => {
    const of = e.closest('g.node') ?? e;
    const i = seeds.get(of) ?? seeds.size;
    seeds.set(of, i);
    const d = outline(e.localName, a => e.getAttribute(a));
    const bent = d && sketch(d, i);
    if (!bent) return;
    if (e.localName === 'path') { swaps.push([e, e]); e.setAttribute('data-sb-d', bent); return; }
    const path = e.doc.createElementNS(e.namespaceURI, 'path') as SVGElement;
    for (const a of Array.from(e.attributes)) if (!/^(?:x|y|width|height|rx|ry|cx|cy|r|points|x1|y1|x2|y2)$/.test(a.name)) path.setAttribute(a.name, a.value);
    path.setAttribute('d', bent);
    made.push({ el: path, was: look(e) });
    swaps.push([e, path]);
  });
  for (const [e, to] of swaps) {
    if (e !== to) { e.replaceWith(to); continue; }
    e.setAttribute('d', e.getAttribute('data-sb-d')!);
    e.removeAttribute('data-sb-d');
  }
  const now = made.map(m => look(m.el));
  made.forEach((m, i) => LOOK.forEach((k, n) => { if (now[i][n] !== m.was[n]) m.el.style.setProperty(k, m.was[n], 'important'); }));
}

// The drawing as strips, one under the other, each a window onto its own part of it: the
// page may end between any two, and the drawing goes on at the top of the next.
function sliceInto(el: HTMLElement, holder: HTMLElement, svg: SVGSVGElement, w: number, strips: Array<[number, number]>) {
  holder.empty();
  strips.forEach(([a, b], n) => {
    const strip = holder.createDiv({ cls: 'sb-dstrip' });
    strip.style.width = `${w}px`;
    strip.style.height = `${b - a}px`;
    const part = (n === 0 ? svg : svg.cloneNode(true)) as SVGSVGElement;
    part.style.setProperty('margin-top', `${-a}px`, 'important');
    strip.appendChild(part);
  });
  el.addClass('is-sliced');
  el.addClass('sb-may-break');
}

// What a drawing looks like on the page, carried onto a copy of it: the computed colour,
// line, and letter of every part, written inline so they hold outside the book.
const BAKED = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity',
  'stroke-linecap', 'stroke-linejoin', 'opacity', 'filter', 'font-family', 'font-size', 'font-weight',
  'font-style', 'letter-spacing', 'color', 'background-color', 'line-height', 'white-space', 'text-anchor',
  'dominant-baseline', 'visibility', 'overflow', 'paint-order', 'display', 'text-align', 'max-width'];
function bakedCopy(svg: SVGSVGElement, tag: string): SVGSVGElement {
  const copy = detachedCopy(svg, tag);
  const from = [svg, ...Array.from(svg.querySelectorAll<Element>('*'))];
  const to = [copy, ...Array.from(copy.querySelectorAll<Element>('*'))];
  if (from.length !== to.length) return copy;
  from.forEach((src, i) => {
    const dst = to[i] as HTMLElement | SVGElement;
    if (src.localName === 'style' || src.localName === 'defs') return;
    const cs = getComputedStyle(src);
    for (const p of BAKED) {
      const v = cs.getPropertyValue(p);
      if (v) dst.style.setProperty(p, v, 'important');
    }
    // This copy is serialised on its own, with no stylesheet behind it. What the page was
    // not showing is taken out of it rather than hidden in it, which comes to the same
    // picture and needs no style of its own.
    if (cs.display === 'none') dst.remove();
  });
  return copy;
}

// The paper and ink a picture sits on in the book.
function paperOf(el: HTMLElement): { bg: string; ink: string } {
  const cs = getComputedStyle(el);
  const ink = cs.getPropertyValue('--sb-ink').trim() || cs.color;
  // The page's paper is a token, not a background on a box above the drawing: the paper
  // and the viewport are separate layers, so walking up the tree finds the desk, which is
  // the dark board the book lies on, and a drawing lifted onto it came out black.
  const paper = cs.getPropertyValue('--sb-paper').trim();
  if (paper) return { bg: paper, ink };
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    if (n.classList.contains('sb-desk') || n.classList.contains('sb-spread')) break;
    const bg = getComputedStyle(n).backgroundColor;
    if (bg && bg !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(bg)) return { bg, ink };
  }
  return { bg: 'var(--background-primary)', ink };
}

// A copy of a drawing that nothing else will touch: its ids renamed, and every reference to
// them with them, so its arrowheads and fills point at its own and not at the original's.
/** A phone: Obsidian marks the page with is-phone; Platform says the same, when it says. */
function onPhone(): boolean {
  return activeDocument.body.hasClass('is-phone') || Platform.isPhone
    || (activeDocument.body.hasClass('is-mobile') && Math.min(window.screen.width, window.screen.height) < 600);
}

const wait = (ms: number) => new Promise<void>(r => window.setTimeout(r, ms));

function detachedCopy(svg: SVGSVGElement, tag: string): SVGSVGElement {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const named = [copy, ...Array.from(copy.querySelectorAll<Element>('[id]'))].filter(e => e.id);
  const map = new Map(named.map(e => [e.id, `${e.id}-${tag}`] as const));
  if (!map.size) return copy;
  const ids = [...map.keys()].sort((a, b) => b.length - a.length);
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rename = (text: string) => ids.reduce((t, id) => t.replace(new RegExp(`#${esc(id)}(?![\\w-])`, 'g'), `#${map.get(id)}`), text);
  for (const e of named) e.id = map.get(e.id)!;
  for (const e of [copy, ...Array.from(copy.querySelectorAll<Element>('*'))]) {
    for (const a of Array.from(e.attributes)) {
      if (a.name === 'id' || !a.value.includes('#')) continue;
      const next = rename(a.value);
      if (next !== a.value) e.setAttribute(a.name, next);
    }
    if (e.localName === 'style' && e.textContent?.includes('#')) e.textContent = rename(e.textContent);
  }
  return copy;
}

function waitForSvg(el: HTMLElement, ms = 3000): Promise<SVGSVGElement | null> {
  const found = () => el.querySelector<SVGSVGElement>(':scope svg[viewBox], :scope svg');
  return new Promise(resolve => {
    const now = found();
    if (now && svgSize(now).w > 0) { resolve(now); return; }
    const mo = new MutationObserver(() => {
      const svg = found();
      if (svg) { mo.disconnect(); window.clearTimeout(t); winOf(el).requestAnimationFrame(() => resolve(svg)); }
    });
    mo.observe(el, { childList: true, subtree: true });
    const t = window.setTimeout(() => { mo.disconnect(); resolve(found()); }, ms);
  });
}

// A short, stable name for a folder, fit for a CSS class.
function folderKey(folder: string): string {
  let h = 2166136261;
  for (let i = 0; i < folder.length; i++) h = Math.imul(h ^ folder.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

function safeDecode(s: string): string {
  try { return decodeURIComponent(s); } catch { return s; }
}

// "#Heading" or "#Parent#Heading", as Obsidian writes a link to a heading.
function findHeading(headings: KeyedHeading[], subpath: string): number {
  const parts = subpath.split('#').filter(Boolean);
  const last = parts[parts.length - 1];
  if (!last || last.startsWith('^')) return -1;
  const key = baseKey(last);
  return headings.findIndex(h => keyOf(h.key) === key);
}

// The size of the words in a diagram as it was drawn: its labels' type, in its own units.
// How much a diagram may be grown. A sparse one is left at the size it was drawn; a
// crowded one, whose labels shrink as it fills, is allowed the full rescue.
function growLimit(svg: SVGSVGElement): number {
  const parts = svg.querySelectorAll('.node, .actor, .statediagram-state, .task, .classGroup, .entityBox').length;
  if (parts <= 4) return 1;
  if (parts <= 9) return 1.2;
  return 1.7;
}

function diagramFontSize(svg: SVGSVGElement): number {
  const label = svg.querySelector<SVGElement | HTMLElement>('text, .nodeLabel, foreignObject span, foreignObject div');
  // The computed size is the one the diagram was laid out in, before any scaling to fit.
  const px = label ? parseFloat(getComputedStyle(label).fontSize) : NaN;
  return Math.max(9, Math.min(24, Number.isFinite(px) && px > 0 ? px : 14));
}

/** Obsidian's own diagram zoom buttons, with whatever holds them: the book opens a diagram
 *  full screen instead. The stylesheet hides the buttons; this hides what they sat in. */
function hideZoomControls(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('.mermaid button[aria-label="Zoom in"], .mermaid button[aria-label="Reset zoom"]')
    .forEach(b => {
      const box = b.parentElement;
      if (box && !box.hasClass('mermaid')) box.addClass('sb-zoom-gone');
    });
}

