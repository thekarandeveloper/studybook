// Revise: what was ticked lately, as one list to go through.
//
// It is the whole screen and nothing but the list. The arrow beside a topic puts it away and
// opens the book there. It is a panel over the workspace rather than a leaf of it, so the book
// behind is left as it was.

import { Menu, Scope, setIcon } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { parseName } from '../core/names.ts';
import { look, revise, SPANS, toRevise, type Group, type Span, type Topic } from '../core/revise.ts';
import type { KeyedHeading } from '../core/headings.ts';

const titleOf = (path: string) => parseName(path.split('/').pop() || path).title || path;
const idOf = (path: string, key: string) => `${path}\n${key}`;

export class Revise {
  private shown = false;
  private span: Span = 'sessions';
  private book = '';
  private groups: Group[] = [];
  private notes = new Map<string, KeyedHeading[]>();
  private shut = new Set<string>();
  /** Whether the full screen is one it asked for, and so has to give back. */
  private screen = false;
  private el!: HTMLElement;
  private headEl!: HTMLElement;
  private listEl!: HTMLElement;
  private scope: Scope | null = null;
  private turn = 0;

  constructor(private plugin: StudyBookPlugin) {}

  async open() {
    if (this.shown) return;
    // Asked for first: the window gives the whole screen only to a press just made.
    this.fill();
    await this.plugin.closeChat();
    this.make();
    this.shown = true;
    this.keys(true);
    await this.refresh();
  }

  private make() {
    const body = this.doc.body;
    this.el = body.createDiv({ cls: 'sb-root sb-revise', attr: { role: 'dialog', 'aria-label': 'Revise' } });
    this.headEl = this.el.createDiv({ cls: 'sb-revise-head' });
    this.listEl = this.el.createDiv({ cls: 'sb-revise-list' });
  }

  private get doc() { return this.plugin.app.workspace.containerEl.ownerDocument; }

  private fill() {
    const doc = this.doc;
    if (doc.fullscreenElement) return;
    this.screen = true;
    doc.documentElement.requestFullscreen().catch(() => { this.screen = false; });
  }

  /** The screen was given back by the system: Escape, or the window's own button. The list
   *  goes with it. */
  left() {
    if (!this.screen || this.doc.fullscreenElement) return;
    this.screen = false;
    this.close();
  }

  close() {
    if (!this.shown) return;
    this.shown = false;
    this.turn++;
    this.keys(false);
    this.el.remove();
    if (this.screen) { this.screen = false; if (this.doc.fullscreenElement) void this.doc.exitFullscreen(); }
  }

  // The keys are its own: Escape closes it, and none of them turn the page
  // behind it.
  private keys(on: boolean) {
    const map = this.plugin.app.keymap;
    if (this.scope) { map.popScope(this.scope); this.scope = null; }
    if (!on) return;
    this.scope = new Scope();
    this.scope.register([], 'Escape', () => { this.close(); return false; });
    map.pushScope(this.scope);
  }

  /** Reads the ticks again. Called whenever one changes, so the list is never behind. */
  async refresh() {
    if (!this.shown) return;
    const turn = ++this.turn;
    const { progress } = this.plugin.data;
    const paths = this.shelf().flatMap(b => this.plugin.api.filesOf(b.root).map(f => f.path)).filter(p => progress[p]);
    const notes: { path: string; headings: KeyedHeading[] }[] = [];
    for (const path of new Set(paths)) {
      const file = this.plugin.app.vault.getFileByPath(path);
      if (file) notes.push({ path, headings: await this.plugin.index.get(file) });
    }
    if (turn !== this.turn) return;
    this.notes = new Map(notes.map(n => [n.path, n.headings]));
    this.groups = toRevise(progress, notes, this.span);
    this.draw();
  }

  private books() { return this.plugin.api.books().filter(b => !b.archived && b.done > 0); }

  private shelf() {
    const all = this.books();
    const one = all.filter(b => b.root === this.book);
    if (!one.length) this.book = '';
    return one.length ? one : all;
  }

  private bookOf(path: string) {
    return this.plugin.api.books().filter(b => path.startsWith(`${b.root}/`)).sort((a, b) => b.root.length - a.root.length)[0];
  }

  // ── drawing ─────────────────────────────────────────────────────────────

  private button(host: HTMLElement, icon: string, label: string, run: () => void, cls: string) {
    const b = host.createEl('button', { cls, attr: { type: 'button', 'aria-label': label } });
    setIcon(b, icon);
    b.onclick = run;
    return b;
  }

  private pick(host: HTMLElement, label: string, items: { name: string; on: boolean; run: () => void }[]) {
    const b = host.createEl('button', { cls: 'sb-revise-pick', attr: { type: 'button', 'aria-haspopup': 'menu' } });
    b.createSpan({ text: label });
    setIcon(b.createSpan({ cls: 'sb-revise-chev' }), 'chevron-down');
    b.onclick = () => {
      const menu = new Menu();
      for (const it of items) menu.addItem(i => i.setTitle(it.name).setChecked(it.on).onClick(() => { it.run(); void this.refresh(); }));
      const r = b.getBoundingClientRect();
      menu.showAtPosition({ x: r.left, y: r.bottom + 4 }, b.ownerDocument);
    };
  }

  private draw() {
    const h = this.headEl;
    h.empty();
    const top = h.createDiv({ cls: 'sb-revise-top' });
    top.createDiv({ cls: 'sb-revise-title', text: 'Revise' });
    this.button(top, 'x', 'Close', () => this.close(), 'sb-revise-ib');

    const picks = h.createDiv({ cls: 'sb-revise-picks' });
    this.pick(picks, SPANS.find(s => s.id === this.span)!.name, SPANS.map(s => ({ name: s.name, on: s.id === this.span, run: () => { this.span = s.id; } })));
    const books = this.books();
    this.pick(picks, books.find(b => b.root === this.book)?.title ?? 'All books', [
      { name: 'All books', on: !this.book, run: () => { this.book = ''; } },
      ...books.map(b => ({ name: b.title, on: b.root === this.book, run: () => { this.book = b.root; } })),
    ]);

    const topics = this.groups.flatMap(g => g.topics);
    const done = topics.filter(t => t.fresh).length;
    if (topics.length) {
      const sum = h.createDiv({ cls: 'sb-revise-sum' });
      sum.createSpan({ text: `${done} of ${topics.length} revised` });
      h.createDiv({ cls: 'sb-revise-bar' }).createDiv().style.width = `${done / topics.length * 100}%`;
    }

    const list = this.listEl;
    const y = list.scrollTop;
    list.empty();
    if (!topics.length) {
      const none = list.createDiv({ cls: 'sb-revise-none' });
      setIcon(none, 'check-check');
      none.createDiv({ text: 'Nothing ticked' });
      return;
    }
    for (const g of this.groups) this.drawGroup(list, g);
    list.scrollTop = y;
  }

  private drawGroup(list: HTMLElement, g: Group) {
    const box = list.createDiv({ cls: 'sb-revise-group' });
    const head = box.createEl('button', { cls: 'sb-revise-note', attr: { type: 'button' } });
    setIcon(head.createSpan({ cls: 'sb-revise-chev' }), 'chevron-down');
    head.createSpan({ cls: 'sb-revise-name', text: titleOf(g.path) });
    head.createSpan({ cls: 'sb-revise-book', text: this.bookOf(g.path)?.title ?? '' });
    const fold = () => {
      const shut = this.shut.has(g.path);
      box.toggleClass('is-shut', shut);
      head.setAttr('aria-expanded', String(!shut));
    };
    head.onclick = () => { if (!this.shut.delete(g.path)) this.shut.add(g.path); fold(); };
    fold();
    const rows = box.createDiv({ cls: 'sb-revise-rows' });
    for (const t of g.topics) this.drawTopic(rows, g.path, t);
  }

  private drawTopic(rows: HTMLElement, path: string, t: Topic) {
    const id = idOf(path, t.key);
    const row = rows.createDiv({ cls: 'sb-revise-row' });
    row.dataset.id = id;
    row.toggleClass('is-fresh', t.fresh);
    // The star a heading ends with, for what is asked most, is drawn small and red as in the book.
    const said = t.text || titleOf(path);
    const name = said.replace(/\s*[★⭐]\uFE0F?\s*$/u, '');
    const tick = this.button(row, t.fresh ? 'check-check' : 'check', `Revised: ${name}`, () => this.mark(path, t), 'sb-revise-tick');
    tick.setAttr('aria-pressed', String(t.fresh));
    const text = row.createSpan({ cls: 'sb-revise-text', text: name });
    if (name !== said) text.createSpan({ cls: 'sb-revise-star', text: '★' });
    this.button(row, 'arrow-right', `Open ${name}`, () => void this.go(path, t), 'sb-revise-go');
  }

  // ── what is done with a topic ───────────────────────────────────────────

  private mark(path: string, t: Topic) {
    this.plugin.trackProgress([path], () => revise(this.plugin.data.progress, path, this.notes.get(path) || [], t.key, !t.fresh));
  }

  /** The book, at that heading. Having to look costs the topic
   *  some of what was thought known. */
  private async go(path: string, t: Pick<Topic, 'key' | 'index'>) {
    look(this.plugin.data.progress, path, t.key);
    this.plugin.save();
    this.close();
    await this.plugin.openAt(this.bookOf(path)?.root ?? '', path, t.index < 0 ? undefined : t.index);
  }
}
