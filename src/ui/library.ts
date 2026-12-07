// The library: every folder of the vault as a book on a shelf, in Obsidian's sidebar.
//
// Each book shows its colour, how many notes and topics it holds, and how much of it has
// been studied. The one last read is at the top, to carry on with. Folders inside a folder
// are books too, under it. Choosing one opens it in the reader; a double-click opens it full
// screen, on two facing pages.
//
// The shelf can be arranged: drag a book up or down, or right-click it for Move up, Move
// down and its colour. The order is kept in the plugin's data; the folders never move.
//
// A book can be archived: it leaves the shelf and waits, folded away, under Archived at
// the bottom, until it is brought back. Nothing happens to its notes or its progress.

import { ItemView, Menu, Notice, Platform, TFolder, setIcon, type WorkspaceLeaf } from 'obsidian';
import { basename, dirname, naturalCompare, parseName, renumber } from '../core/names.ts';
import { ColorModal } from './colors.ts';
import type StudyBookPlugin from '../main.ts';
import { buildBook, filesUnder, type BookNode } from '../core/book.ts';
import { addStats, fileStats, type Stats } from '../core/progress.ts';

export const LIBRARY_TYPE = 'studybook-library';

export class LibraryView extends ItemView {
  private expanded = new Set<string>();
  private showArchived = false;
  private timer = 0;
  private indexing = false;

  constructor(leaf: WorkspaceLeaf, private plugin: StudyBookPlugin) {
    super(leaf);
  }

  getViewType() { return LIBRARY_TYPE; }
  getDisplayText() { return 'Library'; }
  getIcon() { return 'library'; }

  async onOpen() {
    this.contentEl.addClass('sb-root', 'sb-library');
    this.render();
    void this.indexAll();
  }

  refreshSoon() {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.render(), 250);
  }

  // Every note's headings, so the percentages count topics rather than notes.
  private async indexAll() {
    if (this.indexing) return;
    this.indexing = true;
    const files = this.app.vault.getMarkdownFiles();
    for (let i = 0; i < files.length; i++) {
      await this.plugin.index.get(files[i]);
      if (i % 60 === 59) { this.refreshSoon(); await new Promise(r => window.setTimeout(r, 0)); }
    }
    this.indexing = false;
    this.render();
  }

  // What the shelf is headed by: the vault's own name, or, once the reader has said what
  // all this reading is for, that goal under a target. Either one can be written over:
  // the heading is the field, so there is nothing to find before renaming it.
  private heading(head: HTMLElement, vault: string) {
    const goal = (this.plugin.data.settings.goal || '').trim();
    const kicker = head.createDiv({ cls: 'sb-lib-kicker' });
    if (goal) kicker.createSpan({ cls: 'sb-lib-aim', text: '\u{1F3AF}' });
    kicker.createSpan({ text: goal ? 'Goal' : 'Library' });

    const line = head.createDiv({ cls: 'sb-lib-vault' });
    line.createSpan({ cls: 'sb-lib-name', text: goal || vault });
    const pen = line.createEl('button', {
      cls: 'sb-lib-rename',
      attr: { type: 'button', 'aria-label': goal ? 'Rename your goal' : 'Set a goal' },
    });
    setIcon(pen, 'pencil');
    const edit = () => this.nameGoal(line, goal, vault);
    pen.onclick = e => { e.stopPropagation(); edit(); };
    line.ondblclick = e => { e.preventDefault(); edit(); };
    line.oncontextmenu = e => {
      e.preventDefault();
      const menu = new Menu();
      menu.addItem(i => i.setTitle(goal ? 'Rename goal' : 'Set a goal').setIcon('pencil').onClick(edit));
      if (goal) menu.addItem(i => i.setTitle('Clear the goal').setIcon('x').onClick(() => this.setGoal('')));
      menu.showAtMouseEvent(e);
    };
  }

  // Writing the goal happens in the heading's own place: Enter or clicking away keeps it,
  // Escape leaves it as it was, and an empty field gives the vault its name back.
  private nameGoal(line: HTMLElement, goal: string, vault: string) {
    line.empty();
    line.ondblclick = null;
    const input = line.createEl('input', {
      cls: 'sb-lib-goal-in',
      attr: { type: 'text', spellcheck: 'false', maxlength: '60', placeholder: vault },
    });
    input.value = goal;
    let done = false;
    const finish = (keep: boolean) => {
      if (done) return;
      done = true;
      if (keep) this.setGoal(input.value); else this.render();
    };
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    window.setTimeout(() => { input.focus(); input.select(); }, 0);
  }

  private setGoal(text: string) {
    const goal = text.trim().slice(0, 60);
    this.plugin.data.settings.goal = goal || undefined;
    this.plugin.save();
    this.render();
  }

  private stats(node: BookNode): Stats {
    const p = this.plugin.data.progress;
    return filesUnder(node).reduce((a, f) => addStats(a, fileStats(p, f.path, this.plugin.index.peek(f.path) || [])), { done: 0, total: 0 });
  }

  render() {
    const el = this.contentEl;
    el.empty();
    const s = this.plugin.data.settings;
    const shelf = buildBook(this.app.vault.getMarkdownFiles().map(f => f.path), { root: '', exclude: [], alwaysSkip: s.alwaysSkip, knowledge: this.plugin.knowledge.where(), order: [] }, this.app.vault.getName());
    // A folder with no notes in it yet is a book too, only an empty one: it stands on the
    // shelf in its place, so a new book shows the moment its folder is made.
    const have = new Set(shelf.nodes.map(n => n.path));
    const empty = this.app.vault.getRoot().children
      .filter((c): c is TFolder => c instanceof TFolder && !c.name.startsWith('.') && !have.has(c.path) && !s.alwaysSkip.includes(c.name) && !this.plugin.knowledge.holdsFolder(c.path))
      .map(c => { const { num, title } = parseName(c.name); return { kind: 'folder' as const, path: c.path, name: c.name, num, title, depth: 1, children: [], chapter: -1 }; });
    // Names on the saved order whose folders are gone (renamed or removed outside Obsidian)
    // are dropped, so they cannot hold places on the shelf.
    const exists = (p: string) => this.app.vault.getFolderByPath(p) !== null;
    const live = this.plugin.data.shelf.filter(exists);
    if (live.length !== this.plugin.data.shelf.length) { this.plugin.data.shelf = live; this.plugin.save(); }
    // The shelf in the reader's chosen order; a folder nobody placed follows in name order.
    const rank = new Map(this.plugin.data.shelf.map((p, i) => [p, i] as const));
    const all = [...shelf.nodes.filter(n => n.kind === 'folder'), ...empty]
      .sort((a, b) => (rank.get(a.path) ?? Infinity) - (rank.get(b.path) ?? Infinity) || naturalCompare(a.name, b.name));
    const put = new Set(this.plugin.data.archived);
    const books = all.filter(n => !put.has(n.path));
    const archived = all.filter(n => put.has(n.path));

    // A shelf with nothing on it says so, and says what to do about it: an empty list with
    // a heading over it looks like something that failed to load.
    if (!books.length && !archived.length) {
      const none = el.createDiv({ cls: 'sb-lib-none' });
      const mark = none.createDiv({ cls: 'sb-lib-none-i' });
      setIcon(mark, 'book-plus');
      none.createDiv({ cls: 'sb-lib-none-t', text: 'No books yet' });
      none.createDiv({
        cls: 'sb-lib-none-h',
        text: 'A book is a folder of notes, read two pages at a time. Make one and StudyBook can write the chapters for you, bring in notes you already have, or start it empty.',
      });
      const go = none.createEl('button', { cls: 'sb-lib-none-btn', attr: { type: 'button' } });
      setIcon(go.createSpan({ cls: 'sb-lib-none-btn-i' }), 'plus');
      go.createSpan({ text: 'Make your first book' });
      go.onclick = () => this.plugin.newBook();
      return;
    }

    const head = el.createDiv({ cls: 'sb-lib-head' });
    this.heading(head, shelf.title);
    const total = this.stats({ kind: 'folder', path: '', name: '', num: '', title: '', depth: 0, children: books, chapter: -1 });
    this.bar(head, total, 'sb-lib-total');
    head.createDiv({ cls: 'sb-lib-sub', text: `${this.pct(total)}% studied · ${books.length} books` });

    // Making a book belongs here, where the books are: a plus on the shelf's own heading,
    // which is where somebody looking at their books would reach for it.
    const label = el.createDiv({ cls: 'sb-lib-label' });
    label.createSpan({ text: 'Books' });
    const make = label.createEl('button', {
      cls: 'sb-lib-new',
      attr: { type: 'button', 'aria-label': 'New book' },
    });
    setIcon(make, 'plus');
    make.onclick = () => this.plugin.newBook();
    const list = el.createDiv({ cls: 'sb-lib-list' });
    books.forEach(n => this.book(list, n, 0, books));

    const whole = list.createDiv({ cls: 'sb-lib-book sb-a-none is-whole' });
    const cover = whole.createDiv({ cls: 'sb-lib-cover' });
    setIcon(cover, 'library');
    const info = whole.createDiv({ cls: 'sb-lib-info' });
    info.createDiv({ cls: 'sb-lib-title', text: `All of ${shelf.title}` });
    info.createDiv({ cls: 'sb-lib-meta', text: 'Every folder as one book' });
    whole.onclick = () => void this.plugin.openBook('');
    whole.ondblclick = e => { e.preventDefault(); void this.plugin.presentBook(''); };
    whole.oncontextmenu = e => {
      e.preventDefault();
      const menu = new Menu();
      menu.addItem(i => i.setTitle('Open').setIcon('book-open').onClick(() => void this.plugin.openBook('')));
      menu.addItem(i => i.setTitle('Open in new tab').setIcon('plus-square').onClick(() => void this.plugin.openBook('', undefined, true)));
      if (!Platform.isMobile) menu.addItem(i => i.setTitle('Open in a floating window').setIcon('picture-in-picture-2').onClick(() => void this.plugin.floatBook('')));
      menu.showAtMouseEvent(e);
    };

    if (archived.length) {
      const fold = el.createDiv({ cls: 'sb-lib-archived-head' });
      const twist = fold.createSpan({ cls: 'sb-lib-twist' + (this.showArchived ? ' is-open' : '') });
      setIcon(twist, 'chevron-right');
      fold.createSpan({ text: 'Archived' });
      fold.createSpan({ cls: 'sb-lib-archived-count', text: String(archived.length) });
      fold.onclick = () => { this.showArchived = !this.showArchived; this.render(); };
      if (this.showArchived) {
        const box = el.createDiv({ cls: 'sb-lib-list is-archived' });
        archived.forEach(n => this.book(box, n, 0, archived, true));
      }
    }
  }

  private archive(path: string, on: boolean) {
    const list = this.plugin.data.archived.filter(p => p !== path);
    if (on) list.push(path);
    this.plugin.data.archived = list;
    this.plugin.save();
    this.render();
  }

  private paint(el: HTMLElement, folder: string) {
    const hex = this.plugin.colorOf(folder);
    el.style.setProperty('--sb-a-light', hex);
    el.style.setProperty('--sb-accent', hex);
  }

  private move(books: BookNode[], path: string, to: number) {
    const order = books.map(b => b.path);
    const from = order.indexOf(path);
    if (from < 0) return;
    order.splice(from, 1);
    order.splice(Math.max(0, Math.min(order.length, to)), 0, path);
    this.plugin.data.shelf = order;
    this.plugin.save();
    this.render();
    void this.renumberFolders(order);
  }

  // The folders' own numbers follow the shelf, so the vault, the covers and every other
  // place that sorts by name agree with the order chosen here. Obsidian's own rename is
  // used, so links to the notes inside are kept and the plugin's data follows the paths.
  private async renumberFolders(order: string[]) {
    const names = order.map(basename);
    const next = renumber(names);
    const todo = order.map((from, i) => ({ from, to: (dirname(from) ? dirname(from) + '/' : '') + next[i] }))
      .filter(r => r.from !== r.to);
    if (!todo.length) return;
    const vault = this.app.vault;
    const go = async (from: string, to: string) => {
      const f = vault.getAbstractFileByPath(from);
      if (f instanceof TFolder) await this.app.fileManager.renameFile(f, to);
    };
    try {
      // A name another folder still holds waits for it to move; a ring of them breaks
      // through a temporary name.
      while (todo.length) {
        const i = todo.findIndex(r => !vault.getAbstractFileByPath(r.to));
        if (i >= 0) { const [r] = todo.splice(i, 1); await go(r.from, r.to); continue; }
        const r = todo[0];
        const tmp = `${r.from} (moving)`;
        await go(r.from, tmp);
        r.from = tmp;
      }
    } catch (e) {
      new Notice(`StudyBook could not renumber the folders: ${(e as Error).message}`);
    }
    this.render();
  }

  private book(parent: HTMLElement, n: BookNode, depth: number, shelf: BookNode[], isArchived = false) {
    const st = this.stats(n);
    const files = filesUnder(n).length;
    const sub = n.children.filter(c => c.kind === 'folder');
    const row = parent.createDiv({ cls: 'sb-lib-book' + (depth ? ' is-nested' : '') });
    row.style.setProperty('--depth', String(depth));
    this.paint(row, n.path);
    row.oncontextmenu = e => {
      e.preventDefault();
      const menu = new Menu();
      menu.addItem(i => i.setTitle('Open').setIcon('book-open').onClick(() => void this.plugin.openBook(n.path)));
      menu.addItem(i => i.setTitle('Open in new tab').setIcon('plus-square').onClick(() => void this.plugin.openBook(n.path, undefined, true)));
      if (!Platform.isMobile) menu.addItem(i => i.setTitle('Open in a floating window').setIcon('picture-in-picture-2').onClick(() => void this.plugin.floatBook(n.path)));
      menu.addItem(i => i.setTitle('Copy location').setIcon('copy').onClick(() => this.plugin.copyLocation(n.path)));
      menu.addItem(i => i.setTitle('Rename…').setIcon('pencil-line').onClick(() => this.plugin.renameBook(n.path)));
      menu.addItem(i => i.setTitle('Colour…').setIcon('palette').onClick(() =>
        new ColorModal(this.app, n.title, this.plugin.colorOf(n.path), !!this.plugin.data.colors[n.path], hex => this.plugin.setColor(n.path, hex)).open()));
      if (isArchived) {
        menu.addSeparator();
        menu.addItem(i => i.setTitle('Unarchive').setIcon('archive-restore').onClick(() => this.archive(n.path, false)));
      } else if (depth === 0) {
        const at = shelf.indexOf(n);
        menu.addSeparator();
        if (at > 0) menu.addItem(i => i.setTitle('Move up').setIcon('arrow-up').onClick(() => this.move(shelf, n.path, at - 1)));
        if (at < shelf.length - 1) menu.addItem(i => i.setTitle('Move down').setIcon('arrow-down').onClick(() => this.move(shelf, n.path, at + 1)));
        if (at > 0) menu.addItem(i => i.setTitle('Move to top').setIcon('arrow-up-to-line').onClick(() => this.move(shelf, n.path, 0)));
        if (this.plugin.data.shelf.length) menu.addItem(i => i.setTitle('Back to name order').setIcon('arrow-down-a-z').onClick(() => { this.plugin.data.shelf = []; this.plugin.save(); this.render(); }));
        menu.addSeparator();
        menu.addItem(i => i.setTitle('Archive').setIcon('archive').onClick(() => this.archive(n.path, true)));
      }
      menu.showAtMouseEvent(e);
    };
    // Dragging a book along the shelf.
    if (depth === 0 && !isArchived) {
      row.draggable = true;
      row.addEventListener('dragstart', e => { e.dataTransfer?.setData('text/sb-book', n.path); row.addClass('is-dragging'); });
      row.addEventListener('dragend', () => row.removeClass('is-dragging'));
      row.addEventListener('dragover', e => {
        if (!e.dataTransfer?.types.includes('text/sb-book')) return;
        e.preventDefault();
        const r = row.getBoundingClientRect();
        const below = e.clientY > r.top + r.height / 2;
        row.toggleClass('drop-below', below);
        row.toggleClass('drop-above', !below);
      });
      row.addEventListener('dragleave', () => { row.removeClass('drop-above'); row.removeClass('drop-below'); });
      row.addEventListener('drop', e => {
        const from = e.dataTransfer?.getData('text/sb-book');
        const below = row.hasClass('drop-below');
        row.removeClass('drop-above'); row.removeClass('drop-below');
        if (!from || from === n.path) return;
        e.preventDefault();
        const others = shelf.filter(b => b.path !== from);
        const at = others.indexOf(n) + (below ? 1 : 0);
        this.move(shelf, from, at);
      });
    }
    const cover = row.createDiv({ cls: 'sb-lib-cover' });
    cover.createDiv({ cls: 'sb-lib-cover-num', text: n.num || n.title.slice(0, 1).toUpperCase() });
    if (st.total > 0 && st.done >= st.total) cover.createDiv({ cls: 'sb-lib-cover-done' });

    const info = row.createDiv({ cls: 'sb-lib-info' });
    info.createDiv({ cls: 'sb-lib-title', text: n.title });
    const meta = info.createDiv({ cls: 'sb-lib-meta', text: files ? `${files} ${files === 1 ? 'note' : 'notes'}` : 'No notes yet' });
    // The book being read: a ribbon on its cover and a word beside its count, so the row
    // keeps the same height as every other.
    if (this.plugin.data.lastBook === n.path) {
      row.addClass('is-reading');
      cover.createDiv({ cls: 'sb-lib-ribbon' });
      meta.createSpan({ cls: 'sb-lib-reading', text: 'Reading' });
    }
    this.bar(info, st, '');
    row.createDiv({ cls: 'sb-lib-pct', text: `${this.pct(st)}%` });

    if (sub.length) {
      const twist = row.createDiv({ cls: 'sb-lib-twist clickable-icon', attr: { 'aria-label': 'Books inside' } });
      setIcon(twist, 'chevron-right');
      const open = this.expanded.has(n.path);
      twist.toggleClass('is-open', open);
      twist.onclick = e => { e.stopPropagation(); open ? this.expanded.delete(n.path) : this.expanded.add(n.path); this.render(); };
      if (open) sub.forEach(c => this.book(parent, c, depth + 1, shelf));
    }
    row.onclick = () => void this.plugin.openBook(n.path);
    row.ondblclick = e => { e.preventDefault(); void this.plugin.presentBook(n.path); };
  }

  private bar(parent: HTMLElement, st: Stats, cls: string) {
    const bar = parent.createDiv({ cls: `sb-lib-bar ${cls}` });
    bar.createDiv({ cls: 'sb-lib-fill' }).style.width = `${this.pct(st)}%`;
  }

  private pct(st: Stats): number {
    return st.total ? Math.round((st.done / st.total) * 100) : 0;
  }
}
