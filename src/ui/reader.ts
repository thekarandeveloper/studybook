// The reader: a book open on the desk, one spread at a time.
//
// What is in the page at any moment is the spread being read and a handful of entries
// either side of it, already laid out so turning is instant. Everything else is nothing
// at all. The rest of the book is only ever counted: a quiet pass, one note per idle
// moment, lays each note out off screen, writes down how many pages it took and where
// each heading fell, and throws the layout away. That is what lets the corner say
// "343 of 842" without the whole book having been drawn.

import { ItemView, Keymap, MarkdownRenderer, Menu, Notice, Scope, TFile, setIcon, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { toMarkdown } from '../core/anchors.ts';
import { buildBook, filesUnder, isExcluded, readingOrder, type Book, type BookNode, type Entry } from '../core/book.ts';
import { baseKey, keyOf, type KeyedHeading } from '../core/headings.ts';
import { assignMaps, parseCanvas, type Canvas } from '../core/maps.ts';
import { basename, parseName } from '../core/names.ts';
import { PageMap, type Pos } from '../core/pages.ts';
import { addStats, fileStats, isDone, reconcileHeadings, reconcileOrphans, setHeadings, type Progress, type Stats } from '../core/progress.ts';
import { Annotator } from './annotate.ts';
import { buildMapFlow, drawMap, type MapInfo } from './canvasmap.ts';
import { Contents } from './contents.ts';
import { anchorOf, destroyFlow, measureFlow, newFlow, pageOf, pageOfBlock, renderNote, type Flow, taskState } from './flow.ts';
import { mermaidSources, turnFlowchart } from '../core/diagrams.ts';
import { computeGeometry, type Geometry } from './geometry.ts';
import { buildContents, buildCover, buildOpener, type ContentsRow, type Row, coverArt } from './openers.ts';
import { svgSize, Viewer } from './viewer.ts';
import { Inker, inkIcon, type InkTool } from './ink.ts';
import { ColorModal } from './colors.ts';
import { INK_COLORS } from '../core/ink.ts';

export const VIEW_TYPE = 'studybook-reader';

/** Laid-out entries kept around the one being read. */
const KEEP_FLOWS = 8;

interface Cached { v: string; pages: number; headPages: number[]; real: boolean }
interface Anchor { id: string; local: number; block: number }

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
  private measures = new Map<string, Cached>();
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
  private markerBtn!: HTMLElement;
  private fsPath: HTMLElement[] = [];
  private nativeFs = false;
  private scrubThumb!: HTMLElement;
  private scrubTip!: HTMLElement;
  private prevBtn!: HTMLElement;
  private nextBtn!: HTMLElement;
  contents!: Contents;
  annotator!: Annotator;
  inker!: Inker;
  private inkBtn!: HTMLElement;
  private eraserBtn?: HTMLElement;
  private toolMenu!: HTMLElement;
  private accentIndex = new Map<string, string>();
  private accentStyle!: HTMLStyleElement;

  private timers: Record<string, number> = {};
  /** How far the book was moved to sit centred while closed, to slide from on opening. */
  private lastShift: number | null = null;
  private wheelAcc = 0;
  private lastWheel = 0;
  private wheelLocked = false;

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
    const s = (state || {}) as { root?: string; target?: string };
    const root = typeof s.root === 'string' ? s.root : '';
    this.target = s.target;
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
      await this.loadBook();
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
    // The pencil: a faint wobble laid on the lines of diagrams in the handwriting face.
    if (!document.getElementById('sb-sketch')) {
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.position = 'absolute';
      svg.innerHTML = '<filter id="sb-sketch" filterUnits="userSpaceOnUse" x="-10000" y="-10000" width="20000" height="20000">'
        + '<feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="7" result="n"/>'
        + '<feDisplacementMap in="SourceGraphic" in2="n" scale="3" xChannelSelector="R" yChannelSelector="G"/></filter>';
      document.body.appendChild(svg);
      this.register(() => svg.remove());
    }

    this.deskEl = c.createDiv({ cls: 'sb-desk' });
    this.spreadEl = this.deskEl.createDiv({ cls: 'sb-spread' });
    this.sizerEl = this.deskEl.createDiv({ cls: 'sb-desk-sizer' });
    this.stashEl = c.createDiv({ cls: 'sb-stash', attr: { 'aria-hidden': 'true' } });

    this.accentStyle = c.createEl('style');
    this.buildToolbar();

    this.buildScrubber();
    this.contents = new Contents(this, c);
    this.annotator = new Annotator(this, c, this.spreadEl);
    this.inker = new Inker(this, this.deskEl, this.spreadEl);

    this.addAction('pencil', 'Edit this note beside the book', () => this.openNote(true));
    this.addAction('file-text', 'Open this note', () => this.openNote(false));

    this.spreadEl.addEventListener('click', e => this.onClick(e));
    this.spreadEl.addEventListener('contextmenu', e => this.pageMenu(e));
    this.spreadEl.addEventListener('mouseover', e => this.onHover(e));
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
      if (this.closeToolMenu() || this.annotator.closeCard() || this.contents.dismiss() || this.annotator.setMode(null)) return;
      if (this.inker.tool) { this.inker.setTool(null); return; }
      if (this.isFullscreen()) this.setFullscreen(false);
    });
    // Esc puts any tool down, wherever focus happens to be, unless it is in a text box: a
    // highlighter or a pen left on by accident is the thing Esc must always undo.
    this.registerDomEvent(document, 'keydown', (e: KeyboardEvent) => {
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
    this.scope.register(['Mod'], 'z', evt => {
      if (!this.inker.tool || (evt.target as HTMLElement)?.closest?.('input, textarea, [contenteditable]')) return true;
      this.inker.undo();
      return false;
    });
    key([], 'f', () => this.toggleFullscreen());
    this.registerDomEvent(document, 'fullscreenchange', () => {
      // Esc in a full-screen window ends full screen before StudyBook hears it.
      if (!document.fullscreenElement && this.nativeFs) { this.nativeFs = false; this.setFullscreen(false); }
    });

    const ro = new ResizeObserver(() => this.later('resize', 120, () => this.relayout()));
    ro.observe(this.deskEl);
    this.register(() => ro.disconnect());
  }

  async onClose() {
    if (this.isFullscreen()) this.setFullscreen(false);
    this.generation++;
    this.measureGen++;
    for (const f of this.flows.values()) destroyFlow(f);
    this.flows.clear();
    for (const t of Object.values(this.timers)) window.clearTimeout(t);
  }

  private later(name: string, ms: number, fn: () => void) {
    window.clearTimeout(this.timers[name]);
    this.timers[name] = window.setTimeout(fn, ms);
  }

  // ── the book ────────────────────────────────────────────────────────────

  private async loadBook(keep?: { id: string; local: number }) {
    const gen = ++this.generation;
    // A count of the old book's pages is no use for the new one.
    this.measureGen++;
    const conf = this.plugin.book(this.root);
    const s = this.plugin.data.settings;
    const title = this.root ? parseName(basename(this.root)).title : this.app.vault.getName();
    const config = { root: this.root, exclude: conf.exclude, alwaysSkip: s.alwaysSkip, order: conf.order };
    const paths = this.app.vault.getMarkdownFiles().map(f => f.path);
    const book = buildBook(paths, config, title);
    const maps = assignMaps(await this.readCanvases(config), book);
    if (gen !== this.generation) return;
    this.book = book;
    this.entries = readingOrder(book, maps);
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
      pos = { entry: i, local: i === this.entryIndex.get(want.id) ? want.local : 0 };
      // The page inside a note only means something once the note is laid out.
      if (pos.local > 0 && this.geo) await this.ensureFlow(pos.entry);
    }
    if (gen !== this.generation) return;
    this.rebuildMap();
    this.pos = this.map.clamp(pos);
    this.renderSpread();

    if (this.target) {
      await this.goToPath(this.target, undefined, false);
      this.target = undefined;
    }
    this.contents.rebuild();
    void this.indexAll(gen);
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
    const path = id.replace(/^(folder|map):/, '');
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
    if (e.kind === 'cover') return this.book?.title || '';
    if (e.kind === 'map') return `${e.node ? e.node.title : this.book?.title || ''} map`;
    if (e.kind === 'contents') return 'Contents';
    return e.node.title;
  }

  // The band names the notebook, never the topic: the book itself when a folder is read
  // as a book, and the chapter's folder when the whole vault is.
  private bandOf(e: Entry): string {
    if (e.kind === 'cover') return '';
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
      ? (e.kind === 'cover' || e.kind === 'contents' ? (this.root || null) : this.folderOf(e.node))
      : this.folderOf(e);
    if (folder === null) return 'sb-a-none';
    // Named after the folder itself, so two books open in two tabs never share a class
    // (and so never take each other's colour).
    let cls = this.accentIndex.get(folder);
    if (cls === undefined) {
      cls = `sb-ak-${folderKey(folder)}`;
      this.accentIndex.set(folder, cls);
      this.writeAccents();
    }
    return cls;
  }

  private writeAccents() {
    const rules = [...this.accentIndex].map(([folder, cls]) => {
      const hex = this.plugin.colorOf(folder);
      return `.${cls}{--sb-a-light:${hex};--sb-a-dark:color-mix(in srgb, ${hex} 60%, white);}`;
    });
    this.accentStyle.textContent = rules.join('\n');
  }

  /** A book's colour was chosen: every page, band and heading takes it at once. */
  colorsChanged() {
    this.writeAccents();
  }

  pickColor() {
    const folder = this.root || this.folderOf(this.entries[this.pos.entry] && 'node' in this.entries[this.pos.entry] ? (this.entries[this.pos.entry] as { node: BookNode | null }).node : null);
    if (!folder) { new Notice('Open a chapter to choose its colour.'); return; }
    const name = parseName(basename(folder)).title;
    new ColorModal(this.app, name, this.plugin.colorOf(folder), !!this.plugin.data.colors[folder], hex => this.plugin.setColor(folder, hex)).open();
  }

  // ── geometry ────────────────────────────────────────────────────────────

  private computeGeo(): Geometry | null {
    const r = this.deskEl?.getBoundingClientRect();
    if (!r || r.width < 80 || r.height < 80) return null;
    const st = this.plugin.data.settings;
    return computeGeometry(r.width, r.height, { layout: st.layout, justify: st.justify, zoom: st.zoom ?? 1 });
  }

  private applyGeo(g: Geometry) {
    this.geo = g;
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
    this.contentEl.toggleClass('sb-hang', g.hang);
    this.contentEl.toggleClass('sb-justify', s.justify);
    this.contentEl.toggleClass('sb-font-serif', s.font === 'serif');
    this.contentEl.toggleClass('sb-font-hand', s.font === 'hand');
    this.contentEl.toggleClass('sb-spiral-bound', s.binding !== 'normal');
    this.contentEl.toggleClass('sb-double', g.double);
    const sig = `${g.sig}-${s.font}`;
    if (sig !== this.measureSig) {
      this.measureSig = sig;
      this.loadCache();
    }
  }

  // The pane changed size, or the text did. Come back to the same paragraph, not the same
  // page number, because every page number just moved.
  relayout() {
    // The sidebar first: whether it sits beside the book decides how wide the desk is.
    this.contents.updateDock();
    const g = this.computeGeo();
    if (!g || !this.book) return;
    const before = this.geo;
    const s = this.plugin.data.settings;
    // Size, zoom and one page or two only change how large the pages are shown; the pages
    // themselves stay exactly as they were.
    const sameText = before && before.sig === g.sig && this.measureSig === `${g.sig}-${s.font}` &&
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

  private captureAnchor(): Anchor | null {
    const e = this.entries[this.pos.entry];
    if (!e || !this.geo) return null;
    const f = this.flows.get(e.id);
    if (!f?.rendered) return { id: e.id, local: this.pos.local, block: -1 };
    return { id: e.id, local: this.pos.local, block: anchorOf(f, this.pos.local, this.geo.pageW) };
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
    const f = this.app.vault.getFileByPath(e.node.path);
    return f ? `f${f.stat.mtime}` : 'gone';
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
      if (c && f && c.v === `f${f.stat.mtime}`) { xs.push(f.stat.size); ys.push(c.pages); }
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
      if (e.kind === 'file') return Math.max(1, Math.round(a + b * (this.app.vault.getFileByPath(e.node.path)?.stat.size || 0)));
      if (e.kind === 'map') return 3;
      const rows = e.kind === 'cover' ? 0 : e.kind === 'contents' ? this.contentsRows().length : e.node.children.length;
      return 1 + Math.floor(rows / rowsPerPage);
    });
    // Every chapter opens a fresh spread: in a folder read as a book, each of its own notes
    // and parts; in the whole vault, each folder.
    const notesToo = this.plugin.data.settings.freshNotes !== false;
    const fresh = this.entries.map(e => (e.kind === 'opener' || (e.kind === 'file' && notesToo)) && e.node.depth === 1);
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
      try {
        if (e.kind === 'file') {
          const file = this.app.vault.getFileByPath(e.node.path);
          if (!file) continue;
          const text = await this.app.vault.cachedRead(file);
          await renderNote(this.app, f, file, text, this.plugin.index.put(file, text), true);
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
  private cacheKey() { return `studybook-pages-11:${this.root}`; }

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
    return `${e.kind === 'cover' ? 'sb-cover' : 'sb-opener'} ${accent}`;
  }

  private async ensureFlow(i: number): Promise<Flow | null> {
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
    this.flows.set(e.id, flow);
    flow.ready = (async () => {
      if (e.kind === 'file') {
        const file = this.app.vault.getFileByPath(e.node.path);
        if (!file) return;
        const text = await this.app.vault.cachedRead(file);
        const headings = this.plugin.index.put(file, text);
        if (reconcileHeadings(this.plugin.data.progress, file.path, headings)) this.plugin.save();
        await renderNote(this.app, flow, file, text, headings, false);
        taskState(flow.el, this.plugin.data.tasks[file.path]);
        this.annotator.apply(flow.el, file.path);
        this.inker.apply(flow.el, file.path);
        this.watch(flow);
        void this.fitDiagrams(flow, text);
      } else {
        this.buildPage(e, flow);
        flow.rendered = true;
      }
      this.syncChecks(flow);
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
    const sources = mermaidSources(text);
    const els = Array.from(f.el.querySelectorAll<HTMLElement>('.sb-body .mermaid'))
      .filter(el => !el.closest('.internal-embed, blockquote, .callout'));
    const maxW = g.colW, maxH = Math.round(g.colH * 0.86);
    const fit = (w: number, h: number) => Math.min(1, maxW / w, maxH / h);
    for (let i = 0; i < els.length; i++) {
      let el = els[i];
      let svg = await waitForSvg(el);
      if (!svg || !el.isConnected) continue;
      let size = svgSize(svg);
      let scale = fit(size.w, size.h);
      const turned = scale < 0.8 && sources[i] ? turnFlowchart(sources[i]) : null;
      if (turned) {
        const tmp = this.stashEl.createDiv({ cls: 'sb-flow sb-note markdown-rendered' });
        await MarkdownRenderer.render(this.app, '```mermaid\n' + turned + '\n```', tmp, f.path || '', f.component);
        const alt = tmp.querySelector<HTMLElement>('.mermaid');
        const altSvg = alt ? await waitForSvg(alt) : null;
        if (alt && altSvg && el.isConnected) {
          const altSize = svgSize(altSvg);
          const altScale = fit(altSize.w, altSize.h);
          if (altScale > scale * 1.2) {
            el.replaceWith(alt);
            el = alt;
            svg = altSvg;
            size = altSize;
            scale = altScale;
          }
        }
        tmp.remove();
      }
      svg.style.setProperty('width', `${Math.round(size.w * scale)}px`, 'important');
      svg.style.setProperty('height', `${Math.round(size.h * scale)}px`, 'important');
      svg.style.setProperty('max-width', 'none', 'important');
      svg.style.setProperty('max-height', 'none', 'important');
      el.addClass('sb-fitted');
    }
    this.remeasure(f);
  }

  // Diagrams and images arrive after the text. When they do the note is measured again.
  private watch(f: Flow) {
    const again = () => this.later('re:' + f.id, 150, () => this.remeasure(f));
    const ours = (n: Node) => n instanceof HTMLElement && n.matches('mark.sb-hl, .sb-note-dot, .sb-ink') || n.nodeType === Node.TEXT_NODE;
    const mo = new MutationObserver(records => {
      // StudyBook's own highlights do not change the layout.
      if (records.every(r => [...Array.from(r.addedNodes), ...Array.from(r.removedNodes)].every(ours))) return;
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
    const host = createDiv({ cls: `sb-viewer-map ${entry ? this.accentOf(entry) : 'sb-a-none'}` });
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
          out.push({ num: n.num, title: n.title, go: 'folder:' + n.path, level, folder: true, done, accent: this.accentOf(n) });
          // In the whole vault, chapters are listed with their notes underneath only one deep.
          if (this.root || level === 0) walk(n.children, level + 1);
        } else {
          out.push({ num: n.num, title: n.title, go: n.path, level, folder: false, done, accent: this.accentOf(n) });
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
      if (!c || headings.length === 0) {
        this.plugin.setFiles([{ path: e.node.path, headings }], done);
        continue;
      }
      const shown = c.headPages.map((p, i) => [p, i]).filter(([p]) => p >= slot.local && p < slot.local + slot.pages).map(([, i]) => i);
      setHeadings(this.plugin.data.progress, e.node.path, headings, shown, done);
    }
    this.plugin.progressChanged();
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

  inkChanged(path: string) {
    const f = this.flows.get(path);
    if (f?.rendered) this.inker.apply(f.el, path);
  }

  annotationsChanged(path: string) {
    const f = this.flows.get(path);
    if (f?.rendered) this.annotator.apply(f.el, path);
    this.contents.refreshSoon();
  }

  private syncChecks(f: Flow) {
    if (!f.path) return;
    const p = this.plugin.data.progress;
    const st = fileStats(p, f.path, f.headings);
    f.headingEls.forEach((h, i) => {
      if (!h) return;
      const done = h.hasClass('sb-lead') ? st.total > 0 && st.done >= st.total : isDone(p, f.path!, f.headings[i]?.key ?? '');
      h.toggleClass('is-done', done);
      h.querySelector('.sb-check')?.setAttr('aria-pressed', String(done));
    });
  }

  // ── showing a spread ────────────────────────────────────────────────────

  show(pos: Pos) {
    if (this.turnLayer && this.turnLayer.isConnected) this.finishTurn();
    this.pos = this.map.clamp(pos);
    this.annotator.closeCard();
    this.renderSpread();
  }

  turn(dir: number) {
    this.travelToken++;
    const g = this.geo;
    const next = this.map.step(this.pos, dir, !!g?.double);
    if (next.entry === this.pos.entry && next.local === this.pos.local) return;
    // A page only turns when what is under it is already laid out, which prefetching
    // makes the usual case. Otherwise the book simply opens at the next pages.
    const ready = !!g && this.map.spread(next, g.double).every(sl => {
      const e = this.entries[sl.entry];
      const f = e && this.flows.get(e.id);
      return !!f && f.rendered && f.version === this.versionOf(e);
    });
    const motion = this.plugin.data.settings.pageTurn !== false && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!g || !ready || !motion) { this.finishTurn(); this.show(next); return; }
    this.finishTurn();
    const before = this.spreadEl.cloneNode(true) as HTMLElement;
    const oldStart = this.map.spreadStart(this.pos, g.double);
    this.show(next);
    const after = this.spreadEl.cloneNode(true) as HTMLElement;
    this.playTurn(dir, before, after, g, oldStart);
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

  private finishTurn() {
    window.cancelAnimationFrame(this.turnFrame);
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
    const motion = this.plugin.data.settings.pageTurn !== false && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
    const ms = flips === 1 ? undefined : Math.max(170, Math.min(430, 1300 / flips));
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

  private turnTo(next: Pos, dir: number, ms?: number): Promise<void> {
    const g = this.geo!;
    this.finishTurn();
    const before = this.spreadEl.cloneNode(true) as HTMLElement;
    const oldStart = this.map.spreadStart(this.pos, g.double);
    this.show(next);
    const after = this.spreadEl.cloneNode(true) as HTMLElement;
    return this.playTurn(dir, before, after, g, oldStart, ms);
  }

  private half(snap: HTMLElement, side: number, g: Geometry, cls = ''): HTMLElement {
    const h = createDiv({ cls: `sb-half ${cls}` });
    h.style.width = `${g.pageW}px`;
    h.style.height = `${g.pageH}px`;
    const inner = snap.cloneNode(true) as HTMLElement;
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
  private playTurn(dir: number, before: HTMLElement, after: HTMLElement, g: Geometry, oldStart: number, duration?: number): Promise<void> {
    const layer = this.turnLayer = this.spreadEl.createDiv({ cls: 'sb-turn-layer' });
    const done = new Promise<void>(resolve => { this.turnDone = resolve; });
    const fwd = dir > 0;
    const double = g.double;
    const N = document.body.hasClass('is-mobile') ? 6 : 10;
    const sw = g.pageW / N;
    // Which page turns, and what is on its back.
    const frontSide = double ? (fwd ? 1 : 0) : 0;
    const backSide = double ? (fwd ? 0 : 1) : 0;
    // Hinged at the spine: the left edge of a right-hand page, the right edge of a left one.
    // A single page turning forward lifts from its left edge; turning back, it comes down.
    const hingeLeft = double ? fwd : true;
    const leafLeft = double ? (fwd ? g.pageW : 0) : 0;

    if (double) {
      const side = fwd ? 0 : 1;
      const g0 = oldStart + side;
      if (g0 < 0 || g0 >= this.map.total) {
        // The old spread had no page on this side (the cover stands alone): the desk stays
        // bare there, shadow and all, until the turning page lands on it.
        const bare = layer.createDiv({ cls: 'sb-turn-bare' });
        bare.style.left = `${side ? g.pageW : -80}px`;
        bare.style.width = `${g.pageW + 80}px`;
        bare.style.top = '-80px';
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
    const strips: Array<{ el: HTMLElement; front: HTMLElement; back: HTMLElement | null; frontShade: HTMLElement; backShade: HTMLElement }> = [];
    const face = (snap: HTMLElement, side: number, sliceX: number, cls: string) => {
      const f = createDiv({ cls: `sb-strip-face ${cls}` });
      f.style.width = `${Math.ceil(sw) + 1}px`;
      f.style.height = `${g.pageH}px`;
      const inner = snap.cloneNode(true) as HTMLElement;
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
      // Strip i lies i strips out from the hinge, on the front page; on the back page it
      // lands the same distance from the spine, on the other side.
      const frontX = hingeLeft ? i * sw : g.pageW - (i + 1) * sw;
      const backX = hingeLeft ? g.pageW - (i + 1) * sw : i * sw;
      // On one page, turning back brings the new page down over the old one.
      const front = face(double || fwd ? before : after, frontSide, frontX, 'is-front');
      el.appendChild(front);
      const frontShade = front.createDiv({ cls: 'sb-strip-shade' });
      let backShade = frontShade;
      let back: HTMLElement | null = null;
      if (double) {
        back = face(after, backSide, backX, 'is-back');
        back.style.visibility = 'hidden';
        el.appendChild(back);
        backShade = back.createDiv({ cls: 'sb-strip-shade' });
      }
      strips.push({ el, front, back, frontShade, backShade });
      parent = el;
    }

    const ms = duration ?? (double ? 760 : 560);
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const sign = hingeLeft ? -1 : 1;
    const start = performance.now();
    // Turning back on one page is the same motion played in reverse.
    const reverse = !double && !fwd;
    const endAngle = double ? 180 : 165;
    const frame = (now: number) => {
      if (this.turnLayer !== layer) return;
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
        s.el.style.transform = `rotateY(${sign * (a - prev)}deg)`;
        prev = a;
        // Paper turning away from the light darkens gently, most as it stands on edge.
        const tilt = Math.sin((a * Math.PI) / 180);
        const shade = tilt * tilt * 0.2;
        s.frontShade.style.opacity = String(a < 90 ? shade : 0);
        s.backShade.style.opacity = String(a > 90 ? shade : 0);
        // Each side shows only while it faces the reader: never the new page before its
        // strip has passed upright.
        s.front.style.visibility = a <= 90 ? 'visible' : 'hidden';
        if (s.back) s.back.style.visibility = a > 90 ? 'visible' : 'hidden';
      });
      cast.style.opacity = String((double ? 0.55 : 0.4) * (1 - t));
      if (!double) layer.style.opacity = String(raw > 0.75 && !reverse ? 1 - (raw - 0.75) * 4 : reverse && raw < 0.2 ? raw * 5 : 1);
      if (raw < 1) this.turnFrame = window.requestAnimationFrame(frame);
      else this.finishTurn();
    };
    this.turnFrame = window.requestAnimationFrame(frame);
    return done;
  }

  private renderSpread() {
    const g = this.geo;
    if (!g || !this.book) return;
    for (const f of this.flows.values()) if (f.el.parentElement !== this.stashEl) this.stashEl.appendChild(f.el);
    const spread = this.spreadEl;
    // A page part way through turning stays where it is, on top, until it lands: a redraw
    // underneath (a diagram arriving, a page count settling) must not cut it short.
    const turning = this.turnLayer?.isConnected ? this.turnLayer : null;
    turning?.remove();
    const tearing = this.tearLayer?.isConnected ? this.tearLayer : null;
    tearing?.remove();
    spread.empty();
    const pages = g.double ? 2 : 1;
    spread.style.left = `${g.left}px`;
    spread.style.top = `${g.top}px`;
    spread.style.width = `${g.pageW * pages}px`;
    spread.style.height = `${g.pageH}px`;
    // A closed book lies in the middle of the desk: the cover alone, on the right of a
    // spread, is moved half a page left. Opened, the book slides over to show both pages,
    // in step with the cover turning.
    const coverAlone = g.double && !g.overflow && this.map.spreadStart(this.pos, g.double) < 0;
    const shift = coverAlone ? -(g.pageW * g.scale) / 2 : 0;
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
    if (have.length) {
      const sheet = spread.createDiv({ cls: 'sb-sheet' });
      sheet.style.left = `${have[0] * g.pageW}px`;
      sheet.style.width = `${have.length * g.pageW}px`;
    }
    for (let side = 0; side < pages; side++) this.drawPage(side, start + side, pages);
    // Spiral-bound: rings down the spine, through both pages of a spread, or down the
    // left edge of a single page.
    if (this.plugin.data.settings.binding !== 'normal' && have.length) {
      const spiral = spread.createDiv({ cls: 'sb-spiral' + (g.double ? ' is-spine' : '') });
      if (g.double) spiral.style.left = `${g.pageW - 20}px`;
      const rings = Math.max(6, Math.floor((g.pageH - 40) / 21));
      for (let i = 0; i < rings; i++) spiral.createDiv({ cls: 'sb-ring' });
    }

    const want: string[] = [];
    for (const slot of this.map.spread(this.pos, g.double)) {
      const e = this.entries[slot.entry];
      if (!e) continue;
      const vp = spread.createDiv({ cls: `sb-viewport ${this.accentOf(e)}` });
      vp.style.left = `${slot.side * g.pageW}px`;
      vp.style.top = `${g.bodyTop}px`;
      vp.style.width = `${slot.pages * g.pageW}px`;
      vp.style.height = `${g.colH}px`;
      const f = this.flows.get(e.id);
      if (f && f.rendered && f.version === this.versionOf(e)) {
        vp.appendChild(f.el);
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

    if (turning) spread.appendChild(turning);
    if (tearing) spread.appendChild(tearing);
    this.updateChrome(start, pages);
    this.contents.markCurrent();
    this.later('prefetch', 250, () => this.prefetch());
    this.later('save-pos', 1200, () => this.savePosition());
  }

  private drawPage(side: number, global: number, pages: number) {
    const g = this.geo!;
    const page = this.spreadEl.createDiv({ cls: 'sb-page' });
    const alone = pages === 2 && (global + (side === 0 ? 1 : -1) < 0 || global + (side === 0 ? 1 : -1) >= this.map.total);
    page.addClass(pages === 1 || alone ? 'is-single' : side === 0 ? 'is-left' : 'is-right');
    page.style.left = `${side * g.pageW}px`;
    // Before the first page and after the last there is no paper, only the desk. A blank
    // page left so a chapter opens a fresh spread is paper with nothing on it.
    if (global < 0 || global >= this.map.total) { page.remove(); return; }
    if (this.map.isPad(global)) {
      // A blank page still carries the book's band, like any page of it; nothing else.
      page.addClass('is-blank');
      const next = this.entries[this.map.fromGlobal(global).entry];
      if (next && next.kind !== 'cover') {
        page.addClass(this.accentOf(next));
        page.createDiv({ cls: 'sb-band', text: this.bandOf(next) });
      }
      return;
    }
    const p = this.map.fromGlobal(global);
    const e = this.entries[p.entry];
    if (!e) return;
    page.addClass(this.accentOf(e));
    if (e.kind === 'cover') { page.addClass('is-cover'); page.appendChild(coverArt()); return; }
    page.createDiv({ cls: 'sb-band', text: this.bandOf(e) });
    const foot = page.createDiv({ cls: 'sb-foot' });
    foot.createSpan({ cls: 'sb-foot-title', text: this.titleOf(e) });
    foot.createSpan({ cls: 'sb-foot-sep', text: '|' });
    foot.createSpan({ cls: 'sb-foot-num', text: String(global + 1) });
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
    button(lead, 'list', 'Contents and notes', () => this.toggleContents());
    bar.createDiv({ cls: 'sb-bar-sep' });
    const left = bar.createDiv({ cls: 'sb-bar-group' });
    // A tool button turns its tool on the first time; once it is on, it opens the tool's
    // menu (the chevron says so).
    this.markerBtn = button(left, 'highlighter', 'Highlighter (H)', () => {
      if (this.annotator.mode) this.openToolMenu('marker', this.markerBtn);
      else this.annotator.setMode('yellow');
    }, 'sb-bar-tool-btn');
    this.markerBtn.createSpan({ cls: 'sb-bar-chev' });
    this.inkBtn = button(left, 'pen-tool', 'Annotate (A)', () => {
      if (this.inker.tool && this.inker.tool !== 'eraser') this.openToolMenu('ink', this.inkBtn);
      else { this.inker.color = 'blue'; this.inker.setTool('arrow'); }
    }, 'sb-bar-tool-btn');
    this.inkBtn.createSpan({ cls: 'sb-bar-chev' });
    // One eraser for both: it takes away highlights and drawings alike.
    this.eraserBtn = button(left, 'eraser', 'Eraser (E)', () => this.inker.setTool(this.inker.tool === 'eraser' ? null : 'eraser'));
    this.toolMenu = this.contentEl.createDiv({ cls: 'sb-toolmenu' });
    this.registerDomEvent(document, 'pointerdown', e => {
      const t = e.target as HTMLElement;
      if (this.toolMenu.hasClass('is-shown') && !this.toolMenu.contains(t) && !t.closest('.sb-bar-tool-btn')) this.closeToolMenu();
    });

    bar.createDiv({ cls: 'sb-bar-sep' });
    const mid = bar.createDiv({ cls: 'sb-bar-group sb-bar-mid' });
    this.prevBtn = button(mid, 'chevron-left', 'Previous page', () => this.turn(-1));
    const where = mid.createDiv({ cls: 'sb-bar-where' });
    this.pageText = where.createDiv({ cls: 'sb-bar-page' });
    this.pageFill = where.createDiv({ cls: 'sb-bar-track' }).createDiv({ cls: 'sb-bar-fill' });
    this.nextBtn = button(mid, 'chevron-right', 'Next page', () => this.turn(1));
    bar.createDiv({ cls: 'sb-bar-sep' });

    const right = bar.createDiv({ cls: 'sb-bar-group' });
    this.fullBtn = button(right, 'maximize-2', 'Full screen (F)', () => this.toggleFullscreen());
    button(right, 'more-horizontal', 'More', e => this.showMenu(e));
  }

  modeChanged() {
    const mode = this.annotator?.mode ?? null;
    const tool = this.inker?.tool ?? null;
    this.markerBtn.toggleClass('is-active', !!mode);
    this.inkBtn.toggleClass('is-active', !!tool && tool !== 'eraser');
    this.eraserBtn?.toggleClass('is-active', tool === 'eraser');
    this.markerBtn.style.setProperty('--tool-dot', mode ? `var(--hl-${mode})` : 'transparent');
    this.inkBtn.style.setProperty('--tool-dot', tool && tool !== 'eraser' ? `var(--ink-${this.inker.color})` : 'transparent');
    if (!mode && !tool) this.closeToolMenu();
    else if (this.toolMenu?.hasClass('is-shown')) this.fillToolMenu();
  }

  // ── the tool menu: colours, and for annotate its tools ──────────────────

  private menuKind: 'marker' | 'ink' | null = null;

  private openToolMenu(kind: 'marker' | 'ink', anchor: HTMLElement) {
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
    const iconBtn = (parent: HTMLElement, icon: string, label: string, active: boolean, fn: () => void) => {
      const b = parent.createEl('button', { cls: 'sb-tm-btn' + (active ? ' is-active' : ''), attr: { type: 'button', 'aria-label': label } });
      setIcon(b, icon);
      b.onclick = fn;
      return b;
    };
    if (this.menuKind === 'marker') {
      const row = m.createDiv({ cls: 'sb-tm-row' });
      for (const c of ['yellow', 'green', 'blue', 'pink', 'purple'] as const) {
        const dot = row.createEl('button', { cls: `sb-tm-dot sb-c-${c}` + (this.annotator.mode === c ? ' is-current' : ''), attr: { type: 'button', 'aria-label': c } });
        dot.onmousedown = e => e.preventDefault();
        dot.onclick = () => { this.annotator.setMode(c); this.closeToolMenu(); };
      }
      row.createDiv({ cls: 'sb-tm-sep' });
      iconBtn(row, 'x', 'Stop highlighting (H)', false, () => this.annotator.setMode(null));
    } else if (this.menuKind === 'ink') {
      const tools = m.createDiv({ cls: 'sb-tm-row' });
      // The eraser has its own button in the bar, for highlights and drawings alike.
      for (const [t, label] of [['pen', 'Pen'], ['arrow', 'Arrow'], ['text', 'Text']] as const) {
        const b = tools.createEl('button', { cls: 'sb-tm-btn' + (this.inker.tool === t ? ' is-active' : ''), attr: { type: 'button', 'aria-label': label } });
        inkIcon(b, t as InkTool);
        b.onclick = () => this.inker.setTool(t);
      }
      tools.createDiv({ cls: 'sb-tm-sep' });
      iconBtn(tools, 'undo-2', 'Undo (⌘Z)', false, () => this.inker.undo());
      iconBtn(tools, 'x', 'Stop annotating (A)', false, () => this.inker.setTool(null));
      const colors = m.createDiv({ cls: 'sb-tm-row' });
      for (const c of INK_COLORS) {
        const dot = colors.createEl('button', { cls: `sb-tm-dot sb-ink-${c}` + (this.inker.color === c ? ' is-current' : ''), attr: { type: 'button', 'aria-label': c } });
        dot.onclick = () => this.inker.setColor(c);
      }
    }
  }

  private updateChrome(start: number, pages: number) {
    const total = this.map.total;
    const first = Math.max(0, start);
    const last = Math.min(total, start + pages);
    const shown = last - first > 1 ? `${first + 1}–${last}` : `${last}`;
    this.pageText.setText(`${this.counted ? '' : '≈ '}${shown} of ${total}`);
    this.pageText.setAttr('aria-label', this.counted ? 'Pages' : 'Still counting pages');
    this.pageFill.style.width = `${total ? (last / total) * 100 : 0}%`;
    this.fullBtn.empty();
    setIcon(this.fullBtn, this.isFullscreen() ? 'minimize-2' : 'maximize-2');
    this.fullBtn.setAttr('aria-label', this.isFullscreen() ? 'Leave full screen (F)' : 'Full screen (F)');
    this.fullBtn.toggleClass('is-active', this.isFullscreen());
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
    if (!e) return;
    const b = this.plugin.book(this.root);
    if (b.position?.id === e.id && b.position.local === this.pos.local) return;
    b.position = { id: e.id, local: this.pos.local };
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
      const f = await this.ensureFlow(i);
      const hi = f ? findHeading(f.headings, subpath) : -1;
      if (hi >= 0) local = this.measures.get(path)?.headPages[hi] ?? 0;
      const h = hi >= 0 ? f?.headingEls[hi] : null;
      await go({ entry: i, local });
      if (h) this.blink([h]);
      return true;
    }
    await go({ entry: i, local });
    return true;
  }

  async goToHeading(path: string, index: number) {
    const i = this.entryIndex.get(path);
    if (i === undefined) return;
    const f = await this.ensureFlow(i);
    await this.travel({ entry: i, local: this.measures.get(path)?.headPages[index] ?? 0 });
    const h = f?.headingEls[index];
    if (h) this.blink([h]);
  }

  async goToAnnotation(path: string, id: string) {
    const i = this.entryIndex.get(path);
    if (i === undefined || !this.geo) return;
    const f = await this.ensureFlow(i);
    const sel = `mark[data-ann="${CSS.escape(id)}"]`;
    const mark = f?.el.querySelector<HTMLElement>(sel);
    await this.travel({ entry: i, local: mark && f ? pageOf(mark, f.el, this.geo.pageW) : 0 });
    if (mark && f) this.blink([...Array.from(f.el.querySelectorAll<HTMLElement>(sel)), ...Array.from(f.el.querySelectorAll<HTMLElement>(`.sb-note-dot[data-ann="${CSS.escape(id)}"]`))]);
  }

  // Where you were taken, pointed out: it pulses a few times over two seconds, then rests.
  private blink(els: HTMLElement[]) {
    for (const el of els) {
      el.removeClass('sb-flash');
      void el.offsetWidth;
      el.addClass('sb-flash');
    }
    window.setTimeout(() => els.forEach(el => el.removeClass('sb-flash')), 2100);
  }

  /** Whether an annotation's words were found the last time its note was drawn. */
  annotationFound(path: string, id: string): boolean | null {
    const f = this.flows.get(path);
    return f?.rendered ? this.annotator.found(f.el, id) : null;
  }

  copyAnnotations() {
    if (!this.book) return;
    const all = this.plugin.data.annotations;
    const md = toMarkdown(this.book.files.map(f => ({ title: f.title, annotations: all[f.path] || [] })));
    void navigator.clipboard.writeText(md).then(() => new Notice('Highlights and notes copied as Markdown.'));
  }

  pageNumberOf(id: string, heading?: number): number | null {
    const i = this.entryIndex.get(id);
    if (i === undefined) return null;
    const extra = heading === undefined ? 0 : this.measures.get(id)?.headPages[heading];
    if (extra === undefined) return null;
    return this.map.offsets[i] + extra + 1;
  }

  currentId(): string | undefined {
    return this.entries[this.pos.entry]?.id;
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

  setFullscreen(on: boolean) {
    const body = document.body;
    for (const el of this.fsPath) el.removeClass('sb-fs-path');
    this.fsPath = [];
    if (on) {
      for (let el: HTMLElement | null = this.containerEl; el && el !== body; el = el.parentElement) {
        el.addClass('sb-fs-path');
        this.fsPath.push(el);
      }
    }
    body.toggleClass('sb-fs', on);
    this.containerEl.toggleClass('sb-fs-leaf', on);
    const root = document.documentElement;
    if (on && !document.fullscreenElement && root.requestFullscreen) {
      root.requestFullscreen().then(() => { this.nativeFs = true; }, () => { /* no full-screen window here: the book still fills Obsidian */ });
    } else if (!on && this.nativeFs && document.fullscreenElement) {
      this.nativeFs = false;
      void document.exitFullscreen().catch(() => undefined);
    }
    this.later('resize', 80, () => this.relayout());
    if (this.geo) this.updateChrome(this.map.spreadStart(this.pos, this.geo.double), this.geo.double ? 2 : 1);
  }

  toggleLayout() {
    const s = this.plugin.data.settings;
    s.layout = this.geo?.double ? 'single' : 'double';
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
    if (!path || id === 'cover' || id === 'contents') return;
    evt.preventDefault();
    let heading: number | undefined;
    const f = this.flows.get(id);
    if (flowEl?.dataset.path && f) {
      f.headingEls.forEach((h, i) => {
        if (h && (h === t || h.contains(t) || h.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING)) heading = i;
      });
    }
    const menu = new Menu();
    const topic = heading !== undefined ? this.headingsOf(path)[heading]?.text : undefined;
    menu.addItem(i => i.setTitle(topic ? `Copy location of “${topic.length > 32 ? topic.slice(0, 31) + '…' : topic}”` : 'Copy location').setIcon('copy').onClick(() => this.plugin.copyLocation(path, heading)));
    if (topic) menu.addItem(i => i.setTitle('Copy location of the note').setIcon('file').onClick(() => this.plugin.copyLocation(path)));
    const sel = document.getSelection();
    const words = sel && !sel.isCollapsed ? sel.toString() : '';
    if (words.trim()) menu.addItem(i => i.setTitle('Copy').setIcon('clipboard-copy').onClick(() => void navigator.clipboard.writeText(words)));
    if (flowEl?.dataset.path) {
      menu.addSeparator();
      menu.addItem(i => i.setTitle('Open this note').setIcon('file-text').onClick(() => void this.openNote(false, path)));
      menu.addItem(i => i.setTitle('Edit beside the book').setIcon('pencil').onClick(() => void this.openNote(true, path)));
    }
    menu.showAtMouseEvent(evt);
  }

  private showMenu(evt: MouseEvent) {
    const menu = new Menu();
    menu.addItem(i => i.setTitle(this.isFullscreen() ? 'Leave full screen' : 'Read full screen').setIcon(this.isFullscreen() ? 'minimize-2' : 'maximize-2').onClick(() => this.toggleFullscreen()));
    menu.addItem(i => i.setTitle(this.annotator.mode ? 'Stop highlighting' : 'Highlighter').setIcon('highlighter').onClick(() => this.annotator.toggleMode()));
    menu.addItem(i => i.setTitle(this.inker.tool ? 'Stop annotating' : 'Annotate').setIcon('pen-tool').onClick(() => this.inker.setTool(this.inker.tool ? null : 'arrow')));
    menu.addItem(i => i.setTitle('Book colour…').setIcon('palette').onClick(() => this.pickColor()));
    if (this.root) menu.addItem(i => i.setTitle('Rename book…').setIcon('pencil-line').onClick(() => this.plugin.renameBook(this.root)));
    menu.addSeparator();
    menu.addItem(i => i.setTitle('Contents').setIcon('list').onClick(() => this.contents.open('contents')));
    menu.addItem(i => i.setTitle('Highlights and notes').setIcon('sticky-note').onClick(() => this.contents.open('notes')));
    menu.addSeparator();
    const st = this.plugin.data.settings;
    // Typeface, binding and pages: each a small set to choose one from.
    const pick = <T extends string>(title: string, icon: string, current: T, value: T, apply: () => void) =>
      menu.addItem(i => i.setTitle(title).setIcon(icon).setChecked(current === value).onClick(apply));
    pick('Default', 'type', st.font, 'default', () => this.plugin.setLook({ font: 'default' }));
    pick('Serif', 'type', st.font, 'serif', () => this.plugin.setLook({ font: 'serif' }));
    pick('Handwriting', 'pen-line', st.font, 'hand', () => this.plugin.setLook({ font: 'hand' }));
    menu.addSeparator();
    pick('Spiral binding', 'notebook', st.binding ?? 'spiral', 'spiral', () => this.plugin.setLook({ binding: 'spiral' }));
    pick('Normal binding', 'book', st.binding ?? 'spiral', 'normal', () => this.plugin.setLook({ binding: 'normal' }));
    menu.addSeparator();
    pick('Two pages', 'book-open', st.layout, 'double', () => this.plugin.setLook({ layout: 'double' }));
    pick('One page', 'file', st.layout, 'single', () => this.plugin.setLook({ layout: 'single' }));
    pick('Fit to the pane', 'maximize', st.layout, 'auto', () => this.plugin.setLook({ layout: 'auto' }));
    const zoom = Math.round((this.plugin.data.settings.zoom ?? 1) * 100);
    menu.addItem(i => i.setTitle(`Bigger (${zoom}%)`).setIcon('zoom-in').onClick(() => this.plugin.setZoom((this.plugin.data.settings.zoom ?? 1) * 1.1)));
    menu.addItem(i => i.setTitle('Smaller').setIcon('zoom-out').onClick(() => this.plugin.setZoom((this.plugin.data.settings.zoom ?? 1) / 1.1)));
    if (zoom !== 100) menu.addItem(i => i.setTitle('Fit (100%)').setIcon('scan').onClick(() => this.plugin.setZoom(1)));
    menu.addSeparator();
    menu.addItem(i => i.setTitle('Mark these pages done').setIcon('check-check').onClick(() => this.markSpread(true)));
    menu.addItem(i => i.setTitle('Open this note').setIcon('file-text').onClick(() => this.openNote(false)));
    menu.addItem(i => i.setTitle('Edit beside the book').setIcon('pencil').onClick(() => this.openNote(true)));
    menu.showAtMouseEvent(evt);
  }

  // ── input ───────────────────────────────────────────────────────────────

  private onClick(e: MouseEvent) {
    const t = e.target as HTMLElement;
    const check = t.closest<HTMLElement>('[data-sb-check]');
    const flowEl = t.closest<HTMLElement>('.sb-flow');
    const task = t.closest<HTMLElement>('[data-sb-task]');
    if (task && flowEl?.dataset.path) {
      e.preventDefault();
      const path = flowEl.dataset.path;
      const done = !task.closest('li')?.hasClass('is-done');
      if (done) { task.addClass('sb-tick-new'); window.setTimeout(() => task.removeClass('sb-tick-new'), 700); }
      this.plugin.setTask(path, task.dataset.sbTask!, done, task.dataset.sbOrig === '1');
      for (const f of this.flows.values()) if (f.el.dataset.path === path) taskState(f.el, this.plugin.data.tasks[path]);
      return;
    }
    if (check && flowEl?.dataset.path) {
      e.preventDefault();
      // The tick is drawn, once, when it is made; never again as the page is turned to.
      if (!check.parentElement?.hasClass('is-done')) {
        check.addClass('sb-tick-new');
        window.setTimeout(() => check.removeClass('sb-tick-new'), 700);
      }
      // The note's own title stands for the whole note.
      if (check.parentElement?.hasClass('sb-lead')) this.toggleFile(flowEl.dataset.path);
      else this.toggleHeading(flowEl.dataset.path, Number(check.dataset.sbCheck));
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
        if (/^[a-z][a-z0-9+.-]*:/i.test(href)) { e.preventDefault(); window.open(href); }
      }
      return;
    }

    // A picture opens full size: a chapter map, a diagram, an image.
    if (!(document.getSelection()?.isCollapsed ?? true)) return;
    const slice = t.closest<HTMLElement>('[data-sb-map]');
    if (slice?.dataset.sbMap) { this.openMap(slice.dataset.sbMap); return; }
    const svg = t.closest<HTMLElement>('.mermaid')?.querySelector('svg');
    if (svg) {
      const copy = svg.cloneNode(true) as SVGSVGElement;
      const size = svgSize(svg);
      copy.setAttribute('width', String(size.w));
      copy.setAttribute('height', String(size.h));
      copy.style.maxWidth = 'none';
      copy.style.maxHeight = 'none';
      // Inside Obsidian's own diagram container, so the copy keeps the styles it was drawn with.
      const host = createDiv({ cls: 'sb-viewer-diagram markdown-rendered' });
      host.createDiv({ cls: 'mermaid' }).appendChild(copy);
      new Viewer(this.app, host, size, 'Diagram').open();
      return;
    }
    const img = t.closest<HTMLImageElement>('.sb-flow img');
    if (img && img.naturalWidth) {
      const copy = img.cloneNode() as HTMLImageElement;
      copy.addClass('sb-viewer-img');
      new Viewer(this.app, copy, { w: img.naturalWidth, h: img.naturalHeight }, img.alt || 'Image').open();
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

  private onHover(e: MouseEvent) {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a.internal-link');
    if (!a) return;
    const source = a.closest<HTMLElement>('.sb-flow')?.dataset.path || '';
    this.app.workspace.trigger('hover-link', {
      event: e, source: VIEW_TYPE, hoverParent: this, targetEl: a,
      linktext: safeDecode(a.getAttr('data-href') || a.getAttr('href') || ''), sourcePath: source,
    });
  }

  // A wheel or a trackpad turns a page per gesture: the momentum that follows a swipe is
  // the same gesture, so nothing more turns until the wheel has been still for a moment.
  private onWheel(e: WheelEvent) {
    if (this.contents.isOverlay) return;
    // Zoomed in past the desk: the wheel moves around the page; arrows and the toolbar turn.
    if (this.geo?.overflow) return;
    const t = e.target as HTMLElement;
    const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const scroller = t.closest<HTMLElement>('table, pre, .sb-scroll-x');
    if (scroller && sideways && scroller.scrollWidth > scroller.clientWidth) return;
    e.preventDefault();
    e.stopPropagation();
    const now = performance.now();
    const gap = now - this.lastWheel;
    this.lastWheel = now;
    if (this.wheelLocked) {
      if (gap < 180) return;
      this.wheelLocked = false;
      this.wheelAcc = 0;
    }
    if (gap > 300) this.wheelAcc = 0;
    this.wheelAcc += sideways ? e.deltaX : e.deltaY;
    if (Math.abs(this.wheelAcc) > 40) {
      this.turn(this.wheelAcc > 0 ? 1 : -1);
      this.wheelLocked = true;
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
      if (!(document.getSelection()?.isCollapsed ?? true)) return;
      const dx = e.clientX - x, dy = e.clientY - y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) this.turn(dx < 0 ? 1 : -1);
    });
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
      this.scrubTip.setText(`${e ? (e.kind === 'cover' ? 'Cover' : this.titleOf(e)) : ''} · ${g + 1}`);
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

  fileModified(file: TFile) {
    if (!this.entryIndex.has(file.path)) return;
    this.later('mod:' + file.path, 300, async () => {
      const i = this.entryIndex.get(file.path);
      if (i === undefined) return;
      const headings = await this.plugin.index.get(file);
      if (reconcileHeadings(this.plugin.data.progress, file.path, headings)) this.plugin.save();
      const shown = this.map.spread(this.pos, !!this.geo?.double).some(s => s.entry === i);
      const anchor = shown ? this.captureAnchor() : null;
      const f = this.flows.get(file.path);
      if (f) { destroyFlow(f); this.flows.delete(file.path); }
      this.measures.delete(file.path);
      if (shown) {
        await this.ensureFlow(i);
        this.rebuildMap();
        if (anchor) this.restoreAnchor(anchor);
        this.renderSpread();
      } else {
        this.mapChanged();
      }
      this.progressChanged();
      void this.countPages();
    });
  }

  structureChanged() {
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
    const under = (id: string) => { const p = id.replace(/^(folder|map):/, ''); return p === path || p.startsWith(path + '/'); };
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
    const motion = this.plugin.data.settings.pageTurn !== false && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pieces = motion ? this.buildTear(sides) : [];
    window.clearTimeout(this.timers['structure']);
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
    const e = this.entries[this.pos.entry];
    void this.loadBook(e ? { id: e.id, local: this.pos.local } : undefined).then(() => this.progressChanged());
  }
}

// Obsidian draws a diagram a moment after the text; this waits for it, a few seconds at most.
function waitForSvg(el: HTMLElement, ms = 3000): Promise<SVGSVGElement | null> {
  const found = () => el.querySelector<SVGSVGElement>(':scope svg[viewBox], :scope svg');
  return new Promise(resolve => {
    const now = found();
    if (now && svgSize(now).w > 0) { resolve(now); return; }
    const mo = new MutationObserver(() => {
      const svg = found();
      if (svg) { mo.disconnect(); window.clearTimeout(t); window.requestAnimationFrame(() => resolve(svg)); }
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
