// StudyBook: a folder of notes, read as a book.
//
// This file is the wiring: what is saved, what Obsidian is told (the view, the commands,
// the menus), and what happens when the vault changes. The reading itself lives in
// ui/reader.ts, and every decision about what is in a book and what is done lives in
// core/, which knows nothing about Obsidian.

import { FileSystemAdapter, FuzzySuggestModal, Notice, Plugin, TFile, TFolder, type App, type TAbstractFile, type WorkspaceLeaf } from 'obsidian';
import { keyHeadings, parseHeadings, type KeyedHeading } from './core/headings.ts';
import { renameInList, renamePath, setFile, setHeading, type Progress } from './core/progress.ts';
import { renameAnnotations, type Annotation, type Annotations, type Color } from './core/anchors.ts';
import { ReaderView, VIEW_TYPE } from './ui/reader.ts';
import { StudyBookSettingTab } from './ui/settings.ts';
import { LIBRARY_TYPE, LibraryView } from './ui/library.ts';
import { PALETTE } from './ui/colors.ts';
import { RenameModal } from './ui/rename.ts';
import { buildBook } from './core/book.ts';
import type { Ink, InkColor, InkStore } from './core/ink.ts';

export interface Settings {
  fontSize: number;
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
  layout: 'auto' | 'single' | 'double';
  justify: boolean;
  /** File names left out of every book. */
  alwaysSkip: string[];
}

export interface BookState {
  exclude: string[];
  order: string[];
  position?: { id: string; local: number };
}

const BACKUP_DIR = '.studybook';
const BACKUP = `${BACKUP_DIR}/data.json`;
const SNAPSHOTS = `${BACKUP_DIR}/backups`;

// Something worth keeping: any tick, highlight, drawing or colour at all.
function hasWork(d: Data): boolean {
  return [d.progress, d.annotations, d.ink, d.colors, d.tasks].some(o => Object.keys(o || {}).length > 0);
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
  lastBook?: string;
}

const DEFAULTS: Data = {
  version: 1,
  settings: { fontSize: 18, font: 'default', binding: 'spiral', layout: 'auto', justify: false, alwaysSkip: ['CLAUDE.md', 'AGENTS.md'] },
  books: {},
  progress: {},
  annotations: {},
  ink: {},
  colors: {},
  shelf: [],
  archived: [],
  tasks: {},
};

// What every note's headings are, read once per change. The reader, the contents and the
// progress counts all ask here, so a note is never parsed twice for the same edit.
export class HeadingIndex {
  private items = new Map<string, { mtime: number; headings: KeyedHeading[] }>();
  constructor(private app: App) {}

  peek(path: string): KeyedHeading[] | undefined {
    return this.items.get(path)?.headings;
  }

  async get(file: TFile): Promise<KeyedHeading[]> {
    const have = this.items.get(file.path);
    if (have && have.mtime === file.stat.mtime) return have.headings;
    const text = await this.app.vault.cachedRead(file);
    return this.put(file, text);
  }

  put(file: TFile, text: string): KeyedHeading[] {
    const headings = keyHeadings(parseHeadings(text));
    this.items.set(file.path, { mtime: file.stat.mtime, headings });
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
  private saveTimer: number | null = null;

  async onload() {
    this.index = new HeadingIndex(this.app);
    await this.load_();
    // The copy in the vault is made at once, not only at the next change.
    void this.writeBackup();

    this.registerView(VIEW_TYPE, leaf => new ReaderView(leaf, this));
    this.registerView(LIBRARY_TYPE, leaf => new LibraryView(leaf, this));
    this.registerHoverLinkSource(VIEW_TYPE, { display: 'StudyBook', defaultMod: false });
    this.addSettingTab(new StudyBookSettingTab(this.app, this));

    this.addRibbonIcon('book-open', 'StudyBook library', () => void this.openLibrary());

    this.addCommand({ id: 'open-library', name: 'Open the library', callback: () => void this.openLibrary() });
    this.addCommand({ id: 'continue-reading', name: 'Continue reading', callback: () => this.continueReading() });
    this.addCommand({ id: 'open-book', name: 'Open a folder as a book…', callback: () => new BookPicker(this.app, this).open() });
    this.addCommand({ id: 'restore-backup', name: 'Restore from a backup…', callback: () => void this.snapshots().then(list => list.length ? new SnapshotPicker(this.app, this, list).open() : new Notice('StudyBook: no backups yet')) });
    this.addCommand({
      id: 'open-note-in-book',
      name: 'Open this note in StudyBook',
      checkCallback: checking => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== 'md') return false;
        if (!checking) this.openBook(this.bookFor(file.path), file.path);
        return true;
      },
    });
    const inReader = (fn: (v: ReaderView) => void) => (checking: boolean) => {
      const view = this.app.workspace.getActiveViewOfType(ReaderView);
      if (!view) return false;
      if (!checking) fn(view);
      return true;
    };
    this.addCommand({ id: 'next-page', name: 'Next page', checkCallback: inReader(v => v.turn(1)) });
    this.addCommand({ id: 'previous-page', name: 'Previous page', checkCallback: inReader(v => v.turn(-1)) });
    this.addCommand({ id: 'toggle-contents', name: 'Show or hide contents', checkCallback: inReader(v => v.toggleContents()) });
    this.addCommand({ id: 'toggle-layout', name: 'Switch between one and two pages', checkCallback: inReader(v => v.toggleLayout()) });
    this.addCommand({ id: 'text-bigger', name: 'Bigger (zoom in)', checkCallback: inReader(() => this.setZoom((this.data.settings.zoom ?? 1) * 1.1)) });
    this.addCommand({ id: 'text-smaller', name: 'Smaller (zoom out)', checkCallback: inReader(() => this.setZoom((this.data.settings.zoom ?? 1) / 1.1)) });
    this.addCommand({ id: 'zoom-fit', name: 'Fit the book to the pane', checkCallback: inReader(() => this.setZoom(1)) });
    this.addCommand({ id: 'annotate', name: 'Annotate on or off (starts with the arrow)', checkCallback: inReader(v => v.inker.setTool(v.inker.tool ? null : 'arrow')) });
    this.addCommand({ id: 'highlighter', name: 'Highlighter on or off', checkCallback: inReader(v => v.annotator.toggleMode()) });
    this.addCommand({ id: 'full-screen', name: 'Read full screen', checkCallback: inReader(v => v.toggleFullscreen()) });
    this.addCommand({ id: 'mark-spread-done', name: 'Mark the topics on these pages done', checkCallback: inReader(v => v.markSpread(true)) });

    this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
      if (file instanceof TFolder) {
        const root = file.isRoot() ? '' : file.path;
        menu.addItem(i => i.setTitle('Open as StudyBook').setIcon('book-open').onClick(() => this.openBook(root)));
        menu.addItem(i => i.setTitle('Open as StudyBook in a new tab').setIcon('book-open').onClick(() => this.openBook(root, undefined, true)));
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
      this.registerEvent(this.app.vault.on('create', f => this.vaultChanged(f)));
      this.registerEvent(this.app.vault.on('delete', f => { this.index.forget(f.path); this.vaultChanged(f); this.views().forEach(v => v.deleted(f.path)); }));
      this.registerEvent(this.app.vault.on('rename', (f, old) => this.renamed(f, old)));
      this.registerEvent(this.app.vault.on('modify', f => {
        if (!(f instanceof TFile)) return;
        if (f.extension === 'md') this.views().forEach(v => v.fileModified(f));
        else if (f.extension === 'canvas') this.views().forEach(v => v.structureChanged());
      }));
    });
  }

  onunload() {
    if (this.saveTimer !== null) { window.clearTimeout(this.saveTimer); void this.saveData(this.data); void this.writeBackup(); }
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
    };
    // Earlier names for the typeface.
    const f = data.settings.font as string;
    if (f !== 'serif' && f !== 'hand') data.settings.font = 'default';
    return data;
  }

  // Another device (iCloud, Sync) wrote the data file: take its version.
  async onExternalSettingsChange() {
    await this.load_();
    this.views().forEach(v => v.reload());
  }

  save() {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.saveData(this.data).then(() => this.writeBackup());
    }, 400);
  }

  book(root: string): BookState {
    return (this.data.books[root] ||= { exclude: [], order: [] });
  }

  views(): ReaderView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE).map(l => l.view).filter((v): v is ReaderView => v instanceof ReaderView);
  }

  setFontSize(size: number) {
    this.setZoom(size / 18);
  }

  // A different typeface sets the text again, so the book is counted again for it; the
  // binding only changes the look.
  setLook(patch: Partial<Pick<Settings, 'font' | 'binding' | 'layout'>>) {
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
    setHeading(this.data.progress, path, headings, index, done);
    this.progressChanged();
  }

  setFiles(items: Array<{ path: string; headings: KeyedHeading[] }>, done: boolean) {
    for (const it of items) setFile(this.data.progress, it.path, it.headings, done);
    this.progressChanged();
  }

  progressChanged() {
    this.save();
    this.views().forEach(v => v.progressChanged());
    this.libraries().forEach(l => l.refreshSoon());
  }

  libraries(): LibraryView[] {
    return this.app.workspace.getLeavesOfType(LIBRARY_TYPE).map(l => l.view).filter((v): v is LibraryView => v instanceof LibraryView);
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

  // ── highlights and sticky notes ─────────────────────────────────────────

  addAnnotation(path: string, a: Annotation) {
    (this.data.annotations[path] ||= []).push(a);
    this.annotationsChanged(path);
  }

  /** Several highlights become one: the merged one in, the ones it swallowed out. */
  replaceAnnotations(path: string, remove: string[], add: Annotation) {
    const gone = new Set(remove);
    this.data.annotations[path] = [...(this.data.annotations[path] || []).filter(x => !gone.has(x.id)), add];
    this.annotationsChanged(path);
  }

  updateAnnotation(path: string, id: string, patch: Partial<Pick<Annotation, 'note' | 'color' | 'quote' | 'prefix' | 'suffix'>>) {
    const a = this.data.annotations[path]?.find(x => x.id === id);
    if (!a) return;
    const recolour = (patch.color !== undefined && patch.color !== a.color) || (patch.quote !== undefined && patch.quote !== a.quote);
    const renote = patch.note !== undefined && !!patch.note.trim() !== !!a.note.trim();
    Object.assign(a, patch, { updated: Date.now() });
    this.save();
    // Typing into a note only needs saving; a new colour or a note appearing or going
    // away changes what the page shows.
    if (recolour || renote) this.views().forEach(v => v.annotationsChanged(path));
    else this.views().forEach(v => v.contents.refreshSoon());
  }

  deleteAnnotation(path: string, id: string) {
    const list = this.data.annotations[path];
    if (!list) return;
    this.data.annotations[path] = list.filter(x => x.id !== id);
    if (this.data.annotations[path].length === 0) delete this.data.annotations[path];
    this.annotationsChanged(path);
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
    const made = { ...(this.data.tasks[path] || {}) };
    if (done === inNote) delete made[key];
    else made[key] = done;
    if (Object.keys(made).length) this.data.tasks[path] = made;
    else delete this.data.tasks[path];
    this.save();
  }

  addInk(path: string, ink: Ink) {
    (this.data.ink[path] ||= []).push(ink);
    this.inkChanged(path);
  }

  updateInk(path: string, id: string, patch: Partial<Pick<Ink, 'text' | 'color' | 'pts'>>) {
    const ink = this.data.ink[path]?.find(x => x.id === id);
    if (!ink) return;
    Object.assign(ink, patch);
    this.inkChanged(path);
  }

  deleteInk(path: string, id: string) {
    const list = this.data.ink[path];
    if (!list) return;
    this.data.ink[path] = list.filter(x => x.id !== id);
    if (this.data.ink[path].length === 0) delete this.data.ink[path];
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
      const shelf = buildBook(this.app.vault.getMarkdownFiles().map(f => f.path), { root: '', exclude: [], alwaysSkip: this.data.settings.alwaysSkip, order: [] }, '');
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

  continueReading() {
    const last = this.data.lastBook;
    if (last !== undefined && (last === '' || this.app.vault.getFolderByPath(last))) this.openBook(last);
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
  async openBook(root: string, target?: string, newTab = false) {
    const readers = this.app.workspace.getLeavesOfType(VIEW_TYPE);
    let leaf: WorkspaceLeaf | null = readers.find(l => l.view instanceof ReaderView && l.view.root === root) || null;
    if (!leaf && !newTab) {
      const last = this.lastReader && readers.includes(this.lastReader) ? this.lastReader : readers[0];
      leaf = last ?? null;
    }
    if (!leaf) leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { root, target } });
    this.app.workspace.revealLeaf(leaf);
    this.data.lastBook = root;
    this.save();
    this.libraries().forEach(l => l.refreshSoon());
  }

  // ── vault changes ───────────────────────────────────────────────────────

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
    const to = f.path;
    this.index.rename(old, to);
    renamePath(this.data.progress, old, to);
    renameAnnotations(this.data.annotations, old, to);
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

